import test from "node:test";
import assert from "node:assert/strict";
import { dispatch, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { registerProspects } from "../lib/v4/companion/prospect";
import { queueSlikPdf } from "../lib/v4/companion/slik-pdf-send";
import { prospectSlikCycle } from "../lib/v4/companion/prospect-slik";
import { EXAMPLE_CREDITS } from "./fixtures/slik-example";

const now = new Date("2026-12-11T10:00:00+07:00");
async function world(approved: boolean) {
  const store = new MemoryStore([]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, prospectApproved: true, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, perDay: 100000, slikPdfApproved: approved } as never;
  const t = new MockTransport();
  await t.connect();
  await registerProspects(store, [{ phone: "081200000009", nickname: "Sari", source: "formulir_situs", project: "Perumahan Contoh" }], { attested: true }, "a", now);
  const lead = (await store.prospects())[0].lead_id;
  await optIn(store, lead, "081200000009", "formulir_situs", "a", now);
  store.slikRows.set(lead, [{ at: "2026-12-11T03:30:00Z", raw: { credits: EXAMPLE_CREDITS, bi_check_run_id: "abcdef12-0000-4000-8000-000000000000" } }]);
  return { store, t, lead };
}

test("PDF SLIK lengkap ke nasabah ditolak selama sakelar legal mati (bawaan)", async () => {
  const { store, lead } = await world(false);
  assert.equal(store.settingsValue.slikPdfApproved, false);
  const out = await queueSlikPdf(store, lead, "admin", now);
  assert.equal(out.ok, false);
  assert.match(out.ok ? "" : out.reason, /belum disetujui legal/);
  assert.equal(store.actionRows.filter((a) => a.data.slik_report).length, 0);
});

test("sakelar menyala: satu klik mengantrekan pesan; terkirim dengan lampiran PDF; klik kedua tidak menggandakan; tercatat di audit", async () => {
  const { store, t, lead } = await world(true);
  const out = await queueSlikPdf(store, lead, "admin", now);
  assert.deepEqual([out.ok, out.ok && out.queued], [true, true]);
  const again = await queueSlikPdf(store, lead, "admin", now);
  assert.equal(again.ok && again.queued, false, "tidak dobel untuk hasil cek yang sama");
  assert.equal(store.actionRows.filter((a) => a.data.slik_report).length, 1);
  assert.ok(store.auditRows.some((x) => x.kind === "slik_pdf" && x.actor === "admin"));
  await dispatch(store, t, now);
  const sent = t.sent.find((m) => m.document);
  assert.ok(sent, "dokumen terkirim");
  assert.match(sent!.document!, /^Ringkasan-SLIK-20261211-ABCDEF12\.pdf$/);
  assert.equal(Buffer.from(sent!.bytes!.slice(0, 4)).toString(), "%PDF");
});

test("tanpa hasil BI Checking atau tanpa opt-in: ditolak dengan alasan jelas", async () => {
  const { store, lead } = await world(true);
  store.slikRows.delete(lead);
  assert.match((await queueSlikPdf(store, lead, "admin", now) as { reason: string }).reason, /Belum ada hasil BI Checking/);
  const c = (await store.consents())[0];
  await store.saveConsent({ ...c, opted_out_at: now.toISOString() });
  assert.match((await queueSlikPdf(store, lead, "admin", now) as { reason: string }).reason, /opt-in|berhenti/);
});

test("hasil SLIK prospek: resume teks lalu PDF menyusul bila sakelar menyala; tanpa sakelar hanya teks", async () => {
  for (const approved of [true, false]) {
    const { store, t, lead } = await world(approved);
    assert.equal(await prospectSlikCycle(store, now), 1);
    assert.equal(store.actionRows.filter((a) => a.data.slik_report).length, approved ? 1 : 0);
    await dispatch(store, t, now);
    assert.ok(t.sent.some((m) => /Resume hasil pemeriksaan SLIK/.test(m.text)), "resume teks terkirim");
    await dispatch(store, t, new Date(now.getTime() + 60_000)); // satu pesan per nasabah per putaran; PDF menyusul di putaran berikutnya
    assert.equal(t.sent.filter((m) => m.document).length, approved ? 1 : 0);
    // Siklus kedua tidak mengirim ulang (resume sekali per prospek, PDF sekali per hasil cek).
    assert.equal(await prospectSlikCycle(store, now), 0);
    assert.equal(store.actionRows.filter((a) => a.data.slik_report).length, approved ? 1 : 0);
    void lead;
  }
});
