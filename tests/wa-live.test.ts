import test from "node:test";
import assert from "node:assert/strict";
import { Guard, GuardError, loadConfig, mask, normalize } from "../scripts/wa-live/guard";
import { runScenario, type LiveClient } from "../scripts/wa-live/runner";

const ok = { ALLOW_WA_LIVE_TEST: "1", WA_TEST_ALLOWLIST: "0812-0000-1111, 6281200002222", WA_TEST_TARGET: "081200001111" };
test("konfigurasi: menolak produksi, tanpa izin, tanpa daftar putih, target di luar daftar", () => {
  assert.throws(() => loadConfig({ ...ok, NODE_ENV: "production" }), GuardError);
  assert.throws(() => loadConfig({ ...ok, ALLOW_WA_LIVE_TEST: undefined }), /ALLOW_WA_LIVE_TEST/);
  assert.throws(() => loadConfig({ ...ok, WA_TEST_ALLOWLIST: "" }), /kosong/);
  assert.throws(() => loadConfig({ ...ok, WA_TEST_TARGET: "081299990000" }), /tidak ada di WA_TEST_ALLOWLIST/);
  assert.equal(loadConfig(ok).target, "6281200001111");
});
test("guard: nomor di luar daftar putih ditolak, jeda minimal ditunggu, batas per run, stop", async () => {
  let t = 0; const slept: number[] = [];
  const g = new Guard({ allow: ["6281200001111"], target: "6281200001111", minGapMs: 3000, maxPerRun: 2 }, () => t, async (ms) => { slept.push(ms); t += ms; });
  await g.beforeSend("081200001111");
  t += 1000; await g.beforeSend("6281200001111");
  assert.deepEqual(slept, [2000]);
  await assert.rejects(g.beforeSend("6281200001111"), /batas pesan/);
  await assert.rejects(new Guard({ allow: ["6281200001111"], target: "x", minGapMs: 0, maxPerRun: 9 }).beforeSend("6289999999999"), /daftar putih/);
  const s = new Guard({ allow: ["6281200001111"], target: "x", minGapMs: 0, maxPerRun: 9 }); s.stop();
  await assert.rejects(s.beforeSend("6281200001111"), /Dihentikan/);
});
test("nomor disamarkan", () => { assert.equal(mask("081200001111"), "62812****1111"); assert.equal(normalize("+62 812-0000"), "628120000"); });
test("runner: mencatat waktu dan menilai harapan dengan klien tiruan", async () => {
  let t = 1_000_000; const got: { at: number; text: string }[] = [];
  const c: LiveClient = { send: async (_to, text) => { const at = t; setTimeout(() => {}, 0); got.push({ at: at + 4000, text: "Ada *Bumi Cendana* (CE-0216)" }); void text; return at; }, inbox: (since) => got.filter((m) => m.at >= since), firstTyping: (s) => s + 1500, readAt: (s) => s + 600, wait: async (ms) => { t += ms; }, now: () => t };
  const g = new Guard({ allow: ["6281200001111"], target: "6281200001111", minGapMs: 0, maxPerRun: 9 });
  const r = await runScenario({ id: "x", judul: "y", langkah: [{ kirim: "ada subsidi?" }], harapan: { harus_memuat: ["CE-0216"], balasan_maks_detik: 10, ada_ketik: true } }, c, g, "6281200001111", 2000);
  assert.equal(r.lulus, true); assert.equal(r.langkah[0].baca_ms, 600); assert.equal(r.langkah[0].ketik_ms, 1500);
  const bad = await runScenario({ id: "x", judul: "y", langkah: [{ kirim: "q" }], harapan: { tidak_boleh_memuat: ["bumi cendana"] } }, c, g, "6281200001111", 2000);
  assert.equal(bad.lulus, false);
});
