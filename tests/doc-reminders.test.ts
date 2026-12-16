// Tahap D: tangga pengingat dokumen dengan jam palsu (skenario 41 sampai 48).
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { dispatch, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { inWindow, promisedTime, reminderCycle } from "../lib/v4/companion/doc-reminders";

const phone = "6281200000001";
const at = (s: string) => new Date(s + "+07:00");
const T0 = at("2026-12-10T09:30:00");
const plus = (d: Date, ms: number) => new Date(d.getTime() + ms);
const H = 3_600_000, D = 24 * H;

async function setup(over: Record<string, unknown> = {}) {
  const store = new MemoryStore([{ lead_id: "lead-1", name: "Budi Santoso", state: emptyState() as any, bi_consent_expires: null, created_at: "2026-12-01T09:00:00+07:00" }]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", perDay: 1000, perMinute: 1000, docReminder: { enabled: true, gapsDays: [1, 3, 7, 14], startHour: 9, endHour: 19, pauseDays: 3 }, ...over } as any;
  store.agentActor = { id: "agent-user", role: "finance" };
  await optIn(store, "lead-1", phone, "formulir", "admin-1", at("2026-12-01T09:00:00"));
  const wa = new MockTransport();
  await wa.connect();
  const ask = await store.insertAction({ lead_id: "lead-1", kind: "answer_question", trigger: "Minta dokumen", dedupe_key: "docs-ask:lead-1:x", status: "terkirim", autonomy: "otomatis", reason: null, body: "Mohon kirim dokumennya", data: { docs: true }, recipient: "customer", reply: false, not_after: null }, T0);
  await store.updateAction(ask!.id, { sent_at: T0.toISOString() });
  return { store, wa };
}
const reminders = (s: MemoryStore) => s.actionRows.filter((a) => a.data.reminder);
const inbound = (s: MemoryStore, body: string, when: Date) => s.insertMessage({ lead_id: "lead-1", direction: "in", author: "customer", body, status: "diterima", wa_id: `i-${when.getTime()}`, action_id: null, at: when.toISOString() } as any);
/** Jalankan satu putaran: jadwalkan lalu kirim yang sudah waktunya pada jam itu. */
async function tick(s: MemoryStore, wa: MockTransport, now: Date) {
  await reminderCycle(s, now);
  for (let i = 0; i < 4; i++) if (!(await dispatch(s, wa, now))) break;
}
const sentReminders = (s: MemoryStore) => reminders(s).filter((a) => a.status === "terkirim");

test("41/42: diam 23 jam tidak ada pengingat; tangga 1/3/7/14 hari berjalan tepat waktu, maksimum 4, lalu tertunda ke admin", async () => {
  const { store, wa } = await setup();
  await tick(store, wa, plus(T0, 23 * H));
  assert.equal(reminders(store).length, 0, "belum 24 jam");
  let t = plus(T0, 25 * H); // 11 Des 10.30
  await tick(store, wa, t);
  assert.equal(sentReminders(store).length, 1);
  assert.match(wa.sent.at(-1)!.text, /tinggal|belum masuk|kurang/i);
  const gaps = [3, 7, 14];
  for (const [i, d] of gaps.entries()) {
    await tick(store, wa, plus(t, d * D - H)); // sehari kurang sedikit: belum
    assert.equal(sentReminders(store).length, i + 1);
    t = plus(t, d * D + H);
    await tick(store, wa, t);
    assert.equal(sentReminders(store).length, i + 2);
  }
  assert.match(wa.sent.at(-1)!.text, /terakhir/i);
  await tick(store, wa, plus(t, 20 * D)); // tangga habis: tidak ada pengingat kelima
  assert.equal(sentReminders(store).length, 4);
  assert.ok(store.actionRows.some((a) => a.recipient === "admin" && /tertunda/i.test(a.trigger)), "masuk antrean admin");
});

test("43: nasabah mengirim pesan sebelum pengingat terkirim: pengingat batal, tangga mengulang dari awal", async () => {
  const { store, wa } = await setup();
  const t = plus(T0, 25 * H);
  await reminderCycle(store, t);
  assert.equal(reminders(store).filter((a) => a.status === "disetujui").length, 1);
  await inbound(store, "ini saya kirim nanti sore ya filenya", plus(t, 5 * 60_000));
  await dispatch(store, wa, plus(t, 6 * H));
  assert.equal(reminders(store)[0].status, "dibatalkan");
  assert.equal(wa.sent.length, 0);
  await tick(store, wa, plus(t, 30 * H)); // belum 24 jam sejak aktivitas terakhir?  aktivitas ada di t+5m, jadi ini sudah >24 jam
  assert.equal(sentReminders(store).length, 1);
});

test("44: 'besok jam 8 pagi ya' menjadwalkan satu pengingat di 09.00 (jendela kirim) dan menahan tangga standar", async () => {
  const { store, wa } = await setup();
  const said = at("2026-12-10T22:00:00");
  await inbound(store, "besok jam 8 pagi ya saya kirim", said);
  const p = promisedTime("besok jam 8 pagi ya saya kirim", said)!;
  assert.equal(p.at.toISOString(), at("2026-12-11T08:00:00").toISOString());
  await reminderCycle(store, plus(said, 60_000));
  const r = reminders(store);
  assert.equal(r.length, 1);
  assert.equal(r[0].data.reminder_kind, "janji");
  assert.equal(r[0].next_attempt_at, at("2026-12-11T09:00:00").toISOString(), "08.00 di luar jendela, digeser 09.00");
  await reminderCycle(store, at("2026-12-11T05:00:00"));
  assert.equal(reminders(store).length, 1, "tidak ada pengingat tangga selama janji menunggu");
  // aturan satu pesan otomatis per 24 jam dari permintaan awal (09.30) tetap berlaku
  const sent = await dispatch(store, wa, at("2026-12-11T09:35:00"));
  assert.ok(sent, JSON.stringify(reminders(store).map((a) => [a.status, a.reason])));
  assert.match(wa.sent.at(-1)!.text, /sesuai janji/);
});

test("45: waktu jatuh di jam senyap digeser ke 09.00 berikutnya", () => {
  assert.equal(inWindow(at("2026-12-10T21:30:00"), 9, 19).toISOString(), at("2026-12-11T09:00:00").toISOString());
  assert.equal(inWindow(at("2026-12-11T05:00:00"), 9, 19).toISOString(), at("2026-12-11T09:00:00").toISOString());
  assert.equal(inWindow(at("2026-12-11T15:00:00"), 9, 19).toISOString(), at("2026-12-11T15:00:00").toISOString());
});

test("46: pengingat dokumen dan pesan proaktif lain di hari yang sama: hanya satu terkirim per hari", async () => {
  const { store, wa } = await setup();
  const t = plus(T0, 25 * H);
  const other = await store.insertAction({ lead_id: "lead-1", kind: "saving_reminder" as never, trigger: "Setoran", dedupe_key: "sv:1", status: "terkirim", autonomy: "otomatis", reason: null, body: "Pengingat setoran uji", data: {}, recipient: "customer", reply: false, not_after: null }, t);
  await store.updateAction(other!.id, { sent_at: plus(t, -H).toISOString() });
  await tick(store, wa, t);
  assert.equal(wa.sent.length, 0, "setoran sudah terkirim hari ini, pengingat dokumen menunggu");
  await tick(store, wa, plus(t, 24 * H));
  assert.equal(sentReminders(store).length, 1, "terkirim keesokan harinya");
});

test("47: STOP di antara pengingat: tidak ada pesan otomatis lagi", async () => {
  const { store, wa } = await setup();
  const t = plus(T0, 25 * H);
  await reminderCycle(store, t);
  const c = store.consentRows[0];
  c.opted_out_at = plus(t, 60_000).toISOString();
  await dispatch(store, wa, plus(t, 2 * H));
  assert.equal(wa.sent.length, 0, "pengingat terjadwal tidak terkirim setelah STOP");
  assert.equal(await reminderCycle(store, plus(t, 10 * D)), 0, "penjadwal tidak membuat pengingat baru");
});

test("bawaan mati: tanpa pengaturan docReminder.enabled tidak ada pengingat", async () => {
  const { store } = await setup({ docReminder: { enabled: false, gapsDays: [1, 3, 7, 14], startHour: 9, endHour: 19, pauseDays: 3 } });
  assert.equal(await reminderCycle(store, plus(T0, 5 * D)), 0);
});

test("'NANTI' menunda pengingat berikutnya 3 hari dan tidak mengulang tangga", async () => {
  const { store, wa } = await setup();
  const t = plus(T0, 25 * H);
  await tick(store, wa, t);
  assert.equal(sentReminders(store).length, 1);
  await inbound(store, "NANTI", plus(t, 2 * D)); // sebelum pengingat ke-2 (hari ke-3): ditunda sampai hari ke-5
  await tick(store, wa, plus(t, 3 * D + 2 * H));
  assert.equal(sentReminders(store).length, 1, "masih ditunda");
  await tick(store, wa, plus(t, 5 * D + 2 * H));
  assert.equal(sentReminders(store).length, 2);
});
