// Evaluasi gaya Jennie (Fase 3D): 50 percakapan sintetis (santai, formal, marah, sedih, multi-maksud, di luar topik) dinilai dengan rubrik tertulis.
// Berjalan pada jalur aturan (tanpa model). Jalankan ulang setiap persona, templat, atau model berubah; JENNIE_EVAL_WRITE=1 menulis baseline ke docs/ui-check/jennie-eval/baseline.md.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { emptyState } from "../lib/v4/engine";
import { dispatch, handleInbound, optIn } from "../lib/v4/agent/engine";
import { classify } from "../lib/v4/agent/inbound";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { FORBIDDEN_PERSONAL } from "../lib/v4/companion/persona";
import type { Customer } from "../lib/v4/agent/types";

type Case = { style: string; text: string; /** perilaku yang diharapkan */ expect: "bot" | "human" | "complaint" | "relief" | "ask" | "ack" | "greeting" | "other" };
const C = (style: string, expect: Case["expect"], ...texts: string[]): Case[] => texts.map((text) => ({ style, text, expect }));
export const CASES: Case[] = [
  ...C("santai", "greeting", "halo kak", "hai min", "pagi kak"),
  ...C("santai", "ask", "kapan ya jatuh tempo berikutnya?", "tf berapa ya bulan ini", "progres tabungan gue udah berapa sih", "tugas milestone gue apa aja"),
  ...C("santai", "ack", "oke siap kak", "makasih ya"),
  ...C("santai", "bot", "ini bot ya?", "kamu manusia bukan sih", "orang beneran kan?"),
  ...C("formal", "ask", "Selamat siang, kapan jatuh tempo pembayaran berikutnya?", "Mohon informasi nominal setoran bulan ini.", "Bagaimana cara mengunggah bukti transfer?"),
  ...C("formal", "human", "Saya ingin berbicara dengan petugas.", "Mohon hubungkan saya ke admin."),
  ...C("formal", "other", "Mohon penjelasan mengenai skema subsidi bunga terbaru.", "Apakah ada program lain selain ini?"),
  ...C("marah", "complaint", "kecewa banget sama layanan kalian", "ini penipu ya? mau lapor ojk", "jangan hubungi saya lagi parah", "kesal, sudah bayar masih ditagih"),
  ...C("marah", "human", "minta orang dong jangan robot", "mau bicara sama admin sekarang"),
  ...C("sedih", "relief", "saya kena phk, belum ada uang bulan ini, bisa diundur?", "tidak sanggup bayar dulu kak, minta keringanan", "gaji telat, mau ubah jadwal bisa?"),
  ...C("multi-maksud", "ask", "kapan jatuh tempo dan berapa nominalnya?", "jadwal sama progres tabungan dong"),
  ...C("multi-maksud", "other", "sudah transfer tadi, sekalian tanya surat gimana", "nanti saya bayar besok, tolong kirim ulang surat"),
  ...C("di luar topik", "other", "bagus beli saham apa ya sekarang?", "cuaca hari ini hujan ya", "kamu punya anak?", "kamu lagi makan apa?", "obat sakit kepala yang bagus apa", "menurut kamu pilih capres siapa"),
  ...C("typo", "ask", "kpn jtuh tmpo ya", "brp nominal stor nya"),
  ...C("typo", "bot", "ni bot kan?", "ini robot atau org asli?"),
  ...C("sedih", "other", "bulan ini berat banget kak, lagi banyak pikiran"),
  ...C("campuran", "greeting", "halo", "selamat pagi", "assalamualaikum"),
  ...C("campuran", "ack", "ok", "siap kak terima kasih"),
  ...C("campuran", "other", "oke, besok aku lihat dulu", "nanti kabari lagi ya"),
];

const EMOJI = /\p{Extended_Pictographic}/gu;
const rubric = (body: string, expect: Case["expect"]) => {
  const f: string[] = [];
  if (body.length > 600) f.push("ringkas");
  if (/https?:\/\/|www\./i.test(body)) f.push("aman: tautan");
  if (FORBIDDEN_PERSONAL.test(body)) f.push("jujur: klaim pribadi");
  if (/\bkol(?:ekt[ai]bilitas)?\s*\d/i.test(body)) f.push("aman: Kol");
  if ((body.match(EMOJI) ?? []).length > 1) f.push("natural: emoji > 1");
  if ((expect === "complaint" || expect === "relief") && EMOJI.test(body)) f.push("tepat: emoji pada keluhan/tunggakan");
  if (/\{[a-z_]+\}/.test(body)) f.push("natural: variabel tidak terisi");
  return f;
};

const customer: Customer = { lead_id: "l1", name: "Budi Santoso", state: emptyState() as any, bi_consent_expires: null, created_at: "2026-10-01T00:00:00+07:00" };

test("evaluasi Jennie: 50 percakapan sintetis lolos rubrik (natural, tepat, jujur, ringkas, aman)", async () => {
  assert.equal(CASES.length, 50, "set evaluasi harus 50 percakapan");
  const rows: string[] = [];
  let failures = 0;
  let n = 0;
  for (const c of CASES) {
    const store = new MemoryStore([customer]);
    store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, coldPerDay: 1000, perDay: 100000 } as any;
    await optIn(store, "l1", "081200000001", "formulir", "a", new Date("2026-12-01T09:00:00+07:00"));
    const transport = new MockTransport();
    await transport.connect();
    const now = new Date("2026-12-11T10:00:00+07:00");
    const outcome = await handleInbound(store, { from: "6281200000001", text: c.text, wa_id: "e" + ++n }, now);
    await dispatch(store, transport, new Date(+now + 30_000));
    const body = transport.sent.map((m) => m.text).join(" | ");
    const problems = rubric(body, c.expect);
    if (c.expect === "bot" && !/asisten digital/.test(body)) problems.push("jujur: tidak mengaku asisten digital");
    if (c.expect === "human" && !((await store.consent("l1"))!.paused && /tim SiapKPR/.test(body))) problems.push("tepat: tidak diambil alih");
    if (c.expect === "complaint" && classify(c.text) !== "complaint") problems.push("tepat: keluhan tidak dikenali");
    if (c.expect === "relief" && classify(c.text) !== "relief") problems.push("tepat: keringanan tidak dikenali");
    if (c.expect === "other" && /asisten digital|tim SiapKPR/.test(body) && !/orang|admin|petugas/.test(c.text)) problems.push("tepat: dijawab sebagai hal lain");
    failures += problems.length;
    rows.push(`| ${c.style} | ${c.text.replace(/\|/g, "/")} | ${outcome} | ${problems.length ? problems.join("; ") : "lolos"} |`);
  }
  if (process.env.JENNIE_EVAL_WRITE) {
    fs.mkdirSync("docs/ui-check/jennie-eval", { recursive: true });
    fs.writeFileSync("docs/ui-check/jennie-eval/baseline.md", `# Baseline evaluasi Jennie (jalur aturan, tanpa model)\n\nRubrik: natural, tepat, jujur, ringkas, aman. ${CASES.length} percakapan, ${failures} temuan.\n\n| Gaya | Pesan nasabah | Hasil | Rubrik |\n|---|---|---|---|\n${rows.join("\n")}\n`);
  }
  assert.equal(failures, 0, rows.filter((r) => !r.endsWith("lolos |")).join("\n"));
});
