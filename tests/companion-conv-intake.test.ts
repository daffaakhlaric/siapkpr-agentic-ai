// Percakapan Jennie di dalam handleInbound (Fase 3): kapan model dipakai, kapan tidak pernah, dan apa yang terjadi bila gagal.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { handleInbound, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import type { ChatBlock } from "../lib/llm";
import type { ConversationModel } from "../lib/v4/companion/conversation";
import type { Customer } from "../lib/v4/agent/types";

const phone = "6281200000001";
const now = new Date("2026-12-15T13:19:00+07:00");
const at = (s: string) => new Date(s + "+07:00");

function customer(withLetter = false): Customer {
  const s: any = emptyState();
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z", terms: { price: 500_000_000, target: 20_000_000, calculation: { fee: 0, initial: 0 } }, schedule: [["2026-12-18", 1], ["2027-01-18", 2]].map(([due, month]) => ({ month, due, saving: 10_000_000, fee: 0, debt: 0, total: 10_000_000 })) }];
  if (withLetter) s.declarations = [{ id: "d1", type: "saving", program: "p1", status: "awaiting_signature", fields: {}, history: [], created_at: "", template: { title: "Pernyataan Program Save to Own" } }];
  return { lead_id: "lead-1", name: "Budi Santoso", state: s, bi_consent_expires: null, created_at: "2026-10-01T00:00:00+07:00" };
}
async function setup(over: Record<string, unknown> = {}, c = customer()) {
  const store = new MemoryStore([c]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", convAi: true, ...over } as any;
  await optIn(store, "lead-1", phone, "formulir", "admin-1", at("2026-12-01T09:00:00"));
  return store;
}
let id = 0;
const use = (name: string, input: Record<string, unknown> = {}): ChatBlock => ({ type: "tool_use", id: `tu_${++id}`, name, input });
function model(steps: ChatBlock[][]) {
  const seen: { messages: unknown }[] = [];
  let i = 0;
  const m: ConversationModel = async (req) => {
    seen.push({ messages: structuredClone(req.messages) });
    return { blocks: steps[Math.min(i++, steps.length - 1)], stop: "tool_use" };
  };
  return { m, seen };
}
const good = () => model([[use("jadwal_berikutnya")], [use("jawab", { teks: "Halo {nama}, setoran ke-1 sebesar Rp 10.000.000 jatuh tempo 18 Des 2026.", fakta_dipakai: ["jadwal_berikutnya"] })]]);
const bodies = (s: MemoryStore) => s.actionRows.filter((a) => a.recipient === "customer").map((a) => a.body ?? "");
const kinds = (s: MemoryStore) => s.actionRows.map((a) => a.kind);
const msg = (text: string, wa = "w" + ++id) => ({ from: phone, text, wa_id: wa });

test("sakelar convAi mati: model tidak dipanggil, jawaban templat lama", async () => {
  const store = await setup({ convAi: false });
  const { m, seen } = good();
  await handleInbound(store, msg("kapan jatuh tempo setoran?"), now, { conversation: { model: m } });
  assert.equal(seen.length, 0);
  assert.match(bodies(store).join("\n"), /18 Des 2026/, "templat answer_schedule");
});

test("tanpa model terpasang (tanpa kunci AI): templat lama utuh", async () => {
  const store = await setup();
  await handleInbound(store, msg("kapan jatuh tempo setoran?"), now);
  assert.match(bodies(store).join("\n"), /18 Des 2026/);
});

test("convAi menyala: model menjawab, jawaban masuk antrean kirim sebagai balasan, jejak tercatat", async () => {
  const store = await setup();
  const { m } = good();
  const r = await handleInbound(store, msg("kapan jatuh tempo setoran?"), now, { conversation: { model: m } });
  assert.equal(r, "answered");
  const reply = store.actionRows.find((a) => a.recipient === "customer")!;
  assert.equal(reply.body, "Halo Budi Santoso, setoran ke-1 sebesar Rp 10.000.000 jatuh tempo 18 Des 2026.");
  assert.equal(reply.status, "disetujui");
  assert.equal(reply.reply, true, "balasan atas pesan masuk: tidak terkena batas satu pesan per 24 jam");
  assert.equal(reply.data.conversation, true);
  const trace = store.actionRows.find((a) => a.kind === ("conversation" as any))!;
  assert.equal(trace.data.outcome, "answer");
  assert.deepEqual(trace.data.tools, ["jadwal_berikutnya"]);
  assert.equal(trace.data.first_pass, true);
});

test("keringanan dan keluhan tidak pernah sampai ke model", async () => {
  for (const text of ["saya minta keringanan, belum ada uang", "saya kecewa, ini penipu"]) {
    const store = await setup();
    const { m, seen } = good();
    const r = await handleInbound(store, msg(text), now, { conversation: { model: m } });
    assert.equal(r, "escalated", text);
    assert.equal(seen.length, 0, text);
    assert.equal((await store.consent("lead-1"))!.paused, true);
  }
});

test("nomor yang dipakai beberapa nasabah: model tidak dipanggil", async () => {
  const store = new MemoryStore([customer(), { ...customer(), lead_id: "lead-2", name: "Orang Lain" }]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", convAi: true } as any;
  await optIn(store, "lead-1", phone, "formulir", "a", at("2026-12-01T09:00:00"));
  await optIn(store, "lead-2", phone, "formulir", "a", at("2026-12-01T09:00:00"));
  const { m, seen } = good();
  await handleInbound(store, msg("kapan jatuh tempo?"), now, { conversation: { model: m } });
  assert.equal(seen.length, 0);
});

test("ok, ya, halo, dan STOP tidak memakai model", async () => {
  for (const text of ["ok", "halo kak", "STOP"]) {
    const store = await setup();
    const { m, seen } = good();
    await handleInbound(store, msg(text), now, { conversation: { model: m } });
    assert.equal(seen.length, 0, text);
  }
});

test("minta surat saat surat ditunggu tetap lewat jalur kirim ulang surat, bukan model", async () => {
  const store = await setup({}, customer(true));
  const { m, seen } = good();
  await handleInbound(store, msg("tolong kirim lagi suratnya"), now, { conversation: { model: m } });
  assert.equal(seen.length, 0);
});

test("model gagal dua kali: jatuh ke templat lama untuk maksud yang sama", async () => {
  const store = await setup();
  const bad = model([[use("jadwal_berikutnya")], [use("jawab", { teks: "Setoran Rp 99.000.000 besok." })], [use("jawab", { teks: "Setoran Rp 98.000.000 lusa." })]]);
  await handleInbound(store, msg("kapan jatuh tempo setoran?"), now, { conversation: { model: bad.m } });
  const sent = bodies(store).join("\n");
  assert.match(sent, /18 Des 2026/, "templat answer_schedule");
  assert.ok(!/99\.000\.000|98\.000\.000/.test(sent));
  assert.equal(store.actionRows.find((a) => a.kind === ("conversation" as any))!.data.outcome, "fallback");
});

test("model melempar galat: templat lama, tidak ada pesan yang hilang", async () => {
  const store = await setup();
  const boom: ConversationModel = async () => { throw new Error("jaringan"); };
  await handleInbound(store, msg("kapan jatuh tempo setoran?"), now, { conversation: { model: boom } });
  assert.match(bodies(store).join("\n"), /18 Des 2026/);
});

test("mode bayangan: jawaban model hanya dicatat di jejak, jawaban templat tetap berjalan, tanpa efek", async () => {
  const store = await setup({ mode: "bayangan" });
  const promise = model([[use("catat_janji_bayar", { tanggal: "2026-12-18" })], [use("jawab", { teks: "Halo {nama}, janji bayar 18 Des 2026 kami catat.", fakta_dipakai: ["catat_janji_bayar"] })]]);
  await handleInbound(store, msg("saya bayar tanggal 18 ya"), now, { conversation: { model: promise.m } });
  const trace = store.actionRows.find((a) => a.kind === ("conversation" as any))!;
  assert.equal(trace.data.shadow, true);
  assert.match(String(trace.data.text), /janji bayar 18 Des 2026/);
  assert.ok(!store.actionRows.some((a) => a.kind === "escalation"), "efek janji tidak dijalankan di bayangan");
  assert.ok(!store.actionRows.some((a) => a.data.conversation === true), "jawaban model tidak dikirim");
});

test("janji bayar: dicatat sebagai tugas admin tanpa menghentikan agen", async () => {
  const store = await setup();
  const promise = model([[use("catat_janji_bayar", { tanggal: "2026-12-18" })], [use("jawab", { teks: "Halo {nama}, janji bayar 18 Des 2026 kami catat ya.", fakta_dipakai: ["catat_janji_bayar"] })]]);
  const r = await handleInbound(store, msg("saya bayar tanggal 18 ya"), now, { conversation: { model: promise.m } });
  assert.equal(r, "answered");
  const esc = store.actionRows.find((a) => a.kind === "escalation")!;
  assert.match(esc.reason!, /18 Des 2026/);
  assert.equal((await store.consent("lead-1"))!.paused, false, "agen tetap aktif");
});

test("minta_admin bersama jawaban: nasabah dibalas jujur, admin dapat tugas, agen tidak berhenti", async () => {
  const store = await setup();
  const ask = model([[use("minta_admin", { alasan: "Nasabah tanya syarat KPR subsidi" })], [use("jawab", { teks: "Halo {nama}, soal syarat KPR subsidi belum ada datanya di saya, saya teruskan ke tim ya.", fakta_dipakai: [] })]]);
  await handleInbound(store, msg("apa syarat KPR subsidi?"), now, { conversation: { model: ask.m } });
  assert.match(bodies(store).join("\n"), /saya teruskan ke tim/);
  assert.match(store.actionRows.find((a) => a.kind === "escalation")!.reason!, /KPR subsidi/);
  assert.equal((await store.consent("lead-1"))!.paused, false);
});

test("minta_admin tanpa jawaban: tim diberi tahu sekali, nasabah dijawab jujur belum ada info", async () => {
  const store = await setup();
  const ask = model([[use("minta_admin", { alasan: "Tidak ada datanya" })]]);
  const r = await handleInbound(store, msg("apa syarat KPR subsidi?"), now, { conversation: { model: ask.m } });
  assert.equal(r, "answered");
  assert.equal(store.actionRows.filter((a) => a.kind === "escalation").length, 1, "tidak eskalasi ganda");
  assert.match(bodies(store).join("\n"), /belum punya informasinya/);
});

test("riwayat ke model berisi pesan sebelumnya, bukan pesan yang sedang dijawab dua kali", async () => {
  const store = await setup();
  await handleInbound(store, msg("halo kak"), new Date(+now - 3_600_000));
  const { m, seen } = good();
  await handleInbound(store, msg("kapan jatuh tempo setoran?"), now, { conversation: { model: m } });
  const first = JSON.stringify(seen[0].messages);
  assert.match(first, /halo kak/);
  assert.equal((first.match(/kapan jatuh tempo setoran/g) ?? []).length, 1);
});

test("cari_pengetahuan memakai basis pengetahuan yang disetujui; draf tidak pernah dipakai", async () => {
  const { importKnowledge, approveKnowledge } = await import("../lib/v4/companion/knowledge-admin");
  const store = await setup();
  await importKnowledge(store, "## K-001 — Jam layanan\nTim melayani Senin sampai Jumat pagi hingga sore.", "admin-1", now);
  const ask = (name: string) => model([[use("cari_pengetahuan", { pertanyaan: "jam layanan kapan?" })], [use("jawab", { teks: "Halo {nama}, tim kami melayani Senin sampai Jumat pagi hingga sore.", fakta_dipakai: ["cari_pengetahuan"] })]]);
  // Draf: hasil kosong, jawaban yang menyebut isinya ditolak validator? Tidak ada angka, tetapi alat tidak mengembalikan hasil.
  const draftRun = ask("draf");
  await handleInbound(store, msg("jam layanan kapan ya?"), now, { conversation: { model: draftRun.m } });
  assert.match(JSON.stringify(draftRun.seen[1].messages), /Tidak ada di basis pengetahuan/);
  // Disetujui: hasil berisi butir.
  await approveKnowledge(store, 1, "admin-1", now);
  const live = ask("disetujui");
  await handleInbound(store, msg("jam layanan kapan sih?"), now, { conversation: { model: live.m } });
  assert.match(JSON.stringify(live.seen[1].messages), /Senin sampai Jumat/);
  assert.match(JSON.stringify(live.seen[1].messages), /K-001/);
});
