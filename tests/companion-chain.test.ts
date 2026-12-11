// Fase 3D sisa: perkenalan Jennie, pengingat berantai, dan level otonomi yang benar-benar menahan pesan.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { approve, dispatch, optIn, plan } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { introduce, referToPrevious } from "../lib/v4/companion/message-shape";
import { runLevels, setLevelLock } from "../lib/v4/companion/autonomy-admin";

const at = (s: string) => new Date(s + "+07:00");
function saver() {
  const s = emptyState() as any;
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z", terms: { price: 5e8, target: 5e7, calculation: { fee: 0, initial: 0 } },
    schedule: [{ month: 1, due: "2026-12-18", saving: 8_333_333, fee: 0, debt: 0, total: 8_333_333 }] }];
  return { lead_id: "l1", name: "Budi Santoso", state: s, bi_consent_expires: null, created_at: "2026-10-01T00:00:00+07:00" };
}
async function setup() {
  const store = new MemoryStore([saver() as any]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, coldPerDay: 1000, perDay: 100000 } as any;
  await optIn(store, "l1", "081200000001", "formulir", "a", at("2026-12-01T09:00:00"));
  const wa = new MockTransport();
  await wa.connect();
  return { store, wa };
}

test("introduce: pesan pertama memperkenalkan Jennie sebagai asisten digital, yang sudah menyebut Jennie tidak digandakan", () => {
  assert.equal(introduce("Halo Budi, setoran besok.", "Budi"), "Halo Budi, saya Jennie, asisten digital SiapKPR. Setoran besok.");
  assert.equal(introduce("Baik Budi, kami tunggu ya.", "Budi"), "Halo, saya Jennie, asisten digital SiapKPR. Baik Budi, kami tunggu ya.");
  assert.equal(introduce("Halo, saya Jennie dari SiapKPR.", "Budi"), "Halo, saya Jennie dari SiapKPR.");
});

test("referToPrevious: pengingat lanjutan merujuk pesan sebelumnya", () => {
  const now = at("2026-12-18T09:00:00");
  assert.match(referToPrevious("Halo Budi, setoran hari ini.", "Budi", at("2026-12-17T09:00:00").toISOString(), now), /^Halo Budi, sebagai tindak lanjut pesan saya kemarin: setoran hari ini\.$/);
  assert.match(referToPrevious("Halo Budi, x.", "Budi", at("2026-12-10T09:00:00").toISOString(), now), /tanggal 10 Desember/);
});

test("pengingat setoran: pesan pertama memperkenalkan Jennie, pengingat berikutnya merujuk pengingat sebelumnya", async () => {
  const { store, wa } = await setup();
  await plan(store, at("2026-12-15T09:00:00"));
  await dispatch(store, wa, at("2026-12-15T09:05:00"));
  assert.match(wa.sent[0].text, /Jennie, asisten digital SiapKPR/);
  await plan(store, at("2026-12-17T09:00:00"));
  await dispatch(store, wa, at("2026-12-17T09:05:00"));
  assert.equal(wa.sent.length, 2);
  assert.doesNotMatch(wa.sent[1].text, /asisten digital/, "perkenalan hanya sekali");
  await plan(store, at("2026-12-18T09:00:00"));
  await dispatch(store, wa, at("2026-12-18T09:05:00"));
  assert.equal(wa.sent.length, 3);
  assert.match(wa.sent[2].text, /tindak lanjut pesan saya/);
});

test("level 1 (dikunci pemilik) menahan pengingat sampai admin menyetujui; tanpa kunci tetap otomatis", async () => {
  const a = await setup();
  await plan(a.store, at("2026-12-15T09:00:00"));
  assert.equal(a.store.actionRows.find((x) => x.kind === "saving_reminder")!.status, "disetujui", "tanpa kunci: otomatis seperti biasa");

  const { store, wa } = await setup();
  await runLevels(store, at("2026-12-14T09:00:00"));
  await setLevelLock(store, "saving_reminder", 1, "owner", at("2026-12-14T09:00:00"));
  await plan(store, at("2026-12-15T09:00:00"));
  const row = store.actionRows.find((x) => x.kind === "saving_reminder")!;
  assert.equal(row.status, "diusulkan");
  await plan(store, at("2026-12-15T09:30:00"));
  assert.equal(store.actionRows.find((x) => x.id === row.id)!.status, "diusulkan", "tidak disetujui otomatis");
  await dispatch(store, wa, at("2026-12-15T09:40:00"));
  assert.ok(!wa.sent.some((m) => /setoran/.test(m.text)), "belum dikirim");
  await approve(store, row.id, "admin-1");
  await dispatch(store, wa, at("2026-12-16T09:45:00"));
  assert.ok(wa.sent.some((m) => /setoran/.test(m.text)));
});

test("level 0 hanya menyusun pesan tanpa mengirim", async () => {
  const { store, wa } = await setup();
  await runLevels(store, at("2026-12-14T09:00:00"));
  await setLevelLock(store, "saving_reminder", 0, "owner", at("2026-12-14T09:00:00"));
  await plan(store, at("2026-12-15T09:00:00"));
  const row = store.actionRows.find((x) => x.kind === "saving_reminder")!;
  assert.equal(row.status, "selesai");
  assert.equal(row.data.shadow, true);
  await dispatch(store, wa, at("2026-12-15T09:10:00"));
  assert.ok(!wa.sent.some((m) => /setoran/.test(m.text)));
});
