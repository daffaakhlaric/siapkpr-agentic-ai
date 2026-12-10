// Pertanyaan/kabar soal berkas pengajuan dijawab dengan daftar berkas, bukan "tidak ada surat".
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { handleInbound, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { Simulator } from "../lib/v4/agent/simulator";

const phone = "6281200000001";
const now = new Date("2026-12-10T13:52:00+07:00");
async function fresh() {
  const s = emptyState() as any;
  s.profiles = [{ owner: "borrower", employment: "karyawan tetap" }];
  const store = new MemoryStore([{ lead_id: "lead-1", name: "Budi Contoh", state: s, bi_consent_expires: null }]);
  store.settingsValue = { ...store.settingsValue, enabled: true };
  await optIn(store, "lead-1", phone, "formulir", "admin", new Date("2026-12-01T09:00:00+07:00"));
  return store;
}
const replies = (store: MemoryStore) => store.actionRows.filter((a) => a.kind === "answer_question").map((a) => a.body ?? "");

test("produksi: 'saya hanya ada Rekening Koran Juni' (tanpa program) dijawab daftar berkas", async () => {
  const store = await fresh();
  await handleInbound(store, { from: phone, text: "saya hanya ada Rekening Koran Juni", wa_id: "a" }, now);
  const r = replies(store).join(" | ");
  assert.match(r, /kirim yang Anda punya dulu/);
  assert.match(r, /rekening koran/);
  assert.ok(!/tidak ada surat/.test(r), r);
});

test("produksi: AI mengelompokkan sebagai ask_document tanpa surat menunggu -> daftar berkas", async () => {
  const store = await fresh();
  await handleInbound(store, { from: phone, text: "itu yang diminta apa aja ya", wa_id: "b" }, now, { llm: async () => "ask_document" });
  assert.match(replies(store).join(" | "), /Yang masih kami perlukan/);
});

test("simulasi onboarding: kabar berkas dijawab dari daftar berkas simulasi (yang sudah diterima tidak disebut)", async () => {
  const sim = await Simulator.create("saving", "2026-12-10", { stage: "onboarding", deps: { llm: async () => "ask_document" } });
  await sim.receive({ from: "6281200000000", text: "rek koran", wa_id: "f1", document: { bytes: new Uint8Array([1]), mime: "application/pdf", name: "rk.pdf" } });
  await sim.receive({ from: "6281200000000", text: "saya hanya ada slip gaji bulan ini", wa_id: "t1" });
  const last = [...sim.view().transcript].reverse().find((m) => m.from === "agen")!.body;
  assert.match(last, /kirim yang Anda punya dulu/);
  assert.match(last, /slip gaji/);
  assert.ok(!/rekening koran/.test(last), last);
});
