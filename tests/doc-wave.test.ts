// Gelombang kiriman berkas: satu ack, satu ringkasan, ditunda jendela tunggu, balasan lain tidak tertahan.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { emptyState } from "../lib/v4/engine";
import { dispatch, handleInbound, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { waveBody } from "../lib/v4/companion/doc-wave";

const phone = "6281200000001";
const t0 = new Date("2026-12-10T13:19:00+07:00");
const ms = (n: number) => new Date(t0.getTime() + n);
let n = 0;

async function setup() {
  const store = new MemoryStore([{ lead_id: "lead-1", name: "Budi Santoso", state: emptyState() as any, bi_consent_expires: null, created_at: "2026-12-01T09:00:00+07:00" }]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal" } as any;
  store.agentActor = { id: "agent-user", role: "finance" };
  await optIn(store, "lead-1", phone, "formulir", "admin-1", new Date("2026-12-01T09:00:00+07:00"));
  return store;
}
async function page(i: number) {
  const src = await PDFDocument.load(await readFile("tests/fixtures/pdf/six-month-statement.pdf"));
  const out = await PDFDocument.create();
  for (const p of await out.copyPages(src, [i])) out.addPage(p);
  return new Uint8Array(await out.save());
}
const file = (bytes: Uint8Array) => ({ from: phone, text: "", wa_id: `w-${++n}`, document: { bytes, mime: "application/pdf", name: "x.pdf" } });
const out = (s: MemoryStore) => s.actionRows.filter((a) => a.recipient === "customer");

test("tiga berkas beruntun: satu ack dan satu ringkasan yang memuat ketiganya", async () => {
  const store = await setup();
  for (const [i, p] of [1, 2, 3].entries()) await handleInbound(store, file(await page(p)), ms(i * 5000));
  const acks = out(store).filter((a) => a.data.ack);
  const waves = out(store).filter((a) => a.data.wave);
  assert.equal(acks.length, 1, "satu ack per gelombang");
  assert.equal(waves.length, 1, "satu ringkasan per gelombang");
  assert.match(waves[0].body!, /Sudah saya terima 3 file/);
  assert.match(waves[0].body!, /Juni 2026/);
  assert.match(waves[0].body!, /Agustus 2026/);
  assert.match(waves[0].body!, /Masih kurang/);
});

test("ringkasan menunggu jendela tunggu, ack langsung, dan pesan lain tidak tertahan", async () => {
  const store = await setup();
  const wa = new MockTransport();
  await wa.connect();
  await handleInbound(store, file(await page(1)), ms(0));
  const first = await dispatch(store, wa, ms(1000));
  assert.equal(first?.data.ack, true, "ack terkirim lebih dulu");
  assert.equal(await dispatch(store, wa, ms(10_000)), null, "ringkasan belum waktunya");
  await handleInbound(store, file(await page(2)), ms(12_000));
  assert.equal(await dispatch(store, wa, ms(25_000)), null, "berkas baru memperpanjang jendela");
  const sent = await dispatch(store, wa, ms(40_000));
  assert.equal(sent?.data.wave, true);
  assert.match(wa.sent.at(-1)!.text, /Sudah saya terima 2 file/);
});

test("jendela tidak diperpanjang melewati 2 menit", async () => {
  const store = await setup();
  await handleInbound(store, file(await page(1)), ms(0));
  for (let i = 1; i <= 8; i++) await handleInbound(store, file(await page(1 + (i % 4))), ms(i * 18_000));
  const wave = out(store).find((a) => a.data.wave)!;
  assert.ok(Date.parse(wave.next_attempt_at!) <= t0.getTime() + 120_000);
});

test("ringkasan lengkap: tanpa daftar kurang", () => {
  assert.match(waveBody("Budi", [{ ok: true, text: "KTP sudah masuk" }], ""), /sudah lengkap/);
  assert.match(waveBody("", [{ ok: false, text: "Foto buram" }], "slip gaji (Okt)"), /\? Foto buram[\s\S]*Masih kurang: slip gaji \(Okt\)\./);
});

test("jalur cepat (onlyReplies): hanya balasan yang dikirim, pesan proaktif tetap menunggu putaran worker", async () => {
  const store = await setup();
  const wa = new MockTransport();
  await wa.connect();
  await store.insertAction({ lead_id: "lead-1", kind: "saving_reminder" as never, trigger: "uji", dedupe_key: "p:1", status: "disetujui", autonomy: "otomatis", reason: null, body: "Pengingat proaktif", data: {}, recipient: "customer", reply: false, not_after: null }, ms(0));
  assert.equal(await dispatch(store, wa, ms(1000), { onlyReplies: true }), null);
  assert.equal(wa.sent.length, 0);
  await store.insertAction({ lead_id: "lead-1", kind: "answer_question", trigger: "uji", dedupe_key: "r:1", status: "disetujui", autonomy: "otomatis", reason: null, body: "Balasan", data: {}, recipient: "customer", reply: true, not_after: null }, ms(0));
  const out = await dispatch(store, wa, ms(1000), { onlyReplies: true });
  assert.equal(out?.reply, true);
  assert.match(wa.sent[0].text, /Balasan/);
});
