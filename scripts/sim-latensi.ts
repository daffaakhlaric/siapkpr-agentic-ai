// npm run sim:latensi: ukur waktu per tahap jalur pesan masuk -> balasan memakai penyimpanan memori dan transport tiruan (tidak ada pesan nyata).
// Yang diukur: kode kita (penyaringan, antrean, pemetaan berkas, pengiriman). Waktu panggilan model dan jaringan WhatsApp tidak ikut:
// itu diukur di produksi lewat baris log {"t":"lat"} yang dicatat worker. Gagal (exit 1) bila p95 melewati batas atau urutan balasan salah.
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { emptyState } from "../lib/v4/engine";
import { dispatch, handleInbound, latencySink, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";

const N = Number(process.env.SIM_N || 200);
const LIMIT = { proses_pesan: 300, proses_berkas: 2500, balasan_antre: 300, kirim: 500 } as Record<string, number>;
const samples = new Map<string, number[]>();
const rec = (stage: string, ms: number) => samples.set(stage, [...(samples.get(stage) ?? []), ms]);
latencySink.fn = rec;
const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0; };

const base = new Date("2026-12-10T13:19:00+07:00");
async function stmtPage(i: number) {
  const src = await PDFDocument.load(await readFile("tests/fixtures/pdf/six-month-statement.pdf"));
  const out = await PDFDocument.create();
  for (const p of await out.copyPages(src, [i])) out.addPage(p);
  return new Uint8Array(await out.save());
}

async function world(i: number) {
  const phone = `62812${String(i).padStart(8, "0")}`;
  const store = new MemoryStore([{ lead_id: `lead-${i}`, name: "Budi Santoso", state: emptyState() as any, bi_consent_expires: null, created_at: "2026-12-01T09:00:00+07:00" }]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal" } as any;
  store.agentActor = { id: "agent-user", role: "finance" };
  await optIn(store, `lead-${i}`, phone, "formulir", "admin-1", new Date("2026-12-01T09:00:00+07:00"));
  const wa = new MockTransport();
  await wa.connect();
  return { store, wa, phone };
}

let failures = 0;
async function main() {
const pages = [await stmtPage(1), await stmtPage(2), await stmtPage(3)];
let id = 0;
const texts = ["halo", "terima kasih", "kapan jatuh tempo?", "berapa setoran saya", "masih kurang apa saja?"];

for (let i = 0; i < N; i++) {
  const { store, wa, phone } = await world(i);
  const kind = i % 4; // 0 teks, 1 teks + antrean proaktif lebih dulu, 2 satu berkas, 3 tiga berkas
  if (kind === 1) {
    // pesan proaktif massal lebih dulu di antrean: balasan atas pesan masuk tetap harus didahulukan
    await store.insertAction({ lead_id: `lead-${i}`, kind: "saving_reminder" as any, trigger: "uji", dedupe_key: `p:${i}`, status: "disetujui", autonomy: "otomatis", reason: null, body: "Pengingat uji", data: {}, recipient: "customer", reply: false, not_after: null }, base);
  }
  const t0 = Date.now();
  if (kind <= 1) await handleInbound(store, { from: phone, text: texts[i % texts.length], wa_id: `w${++id}` }, base);
  else for (const p of kind === 2 ? pages.slice(0, 1) : pages) await handleInbound(store, { from: phone, text: "", wa_id: `w${++id}`, document: { bytes: p, mime: "application/pdf", name: "x.pdf" } }, base);
  rec(kind <= 1 ? "proses_pesan" : "proses_berkas", Date.now() - t0);
  // Jam simulasi maju ke saat tindakan berikutnya boleh dikirim (jendela gelombang dihormati), 0,3 detik setelah siap.
  let clock = base.getTime() + 300;
  for (let k = 0; k < 12; k++) {
    const due = store.actionRows.filter((a) => a.status === "disetujui").map((a) => (a.next_attempt_at ? Date.parse(a.next_attempt_at) : 0));
    if (!due.length) break;
    clock = Math.max(clock, Math.min(...due) + 300);
    if (!(await dispatch(store, wa, new Date(clock)))) break;
  }
  if (kind === 1 && wa.sent.length && /Pengingat uji/.test(wa.sent[0].text) && wa.sent.length > 1) { failures++; console.error(`urutan salah: pengingat proaktif mendahului balasan (percakapan ${i})`); }
  if (kind === 3) {
    const waves = store.actionRows.filter((a) => a.data.wave);
    if (waves.length !== 1) { failures++; console.error(`gelombang tiga berkas menghasilkan ${waves.length} ringkasan (percakapan ${i})`); }
  }
}

console.log(`\nsim:latensi, ${N} percakapan simulasi (tanpa model dan jaringan WhatsApp)\n`);
console.log("tahap".padEnd(18) + "n".padStart(6) + "p50 ms".padStart(10) + "p95 ms".padStart(10) + "batas p95".padStart(12));
for (const [stage, a] of [...samples].sort()) {
  const p95 = pct(a, 0.95);
  const lim = LIMIT[stage];
  const bad = lim !== undefined && p95 > lim;
  if (bad) failures++;
  console.log(stage.padEnd(18) + String(a.length).padStart(6) + String(pct(a, 0.5)).padStart(10) + String(p95).padStart(10) + String(lim ?? "-").padStart(12) + (bad ? "  GAGAL" : ""));
}
console.log(failures ? `\nGAGAL: ${failures} pelanggaran` : "\nLULUS");
process.exit(failures ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
