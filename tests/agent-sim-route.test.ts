import test from "node:test";
import assert from "node:assert/strict";
import { simProxy } from "../lib/v4/agent/worker-client";

test("simProxy: worker mati 503, galat validasi worker tetap 422, sesi berakhir 409, berhasil 200", () => {
  assert.deepEqual(simProxy({ reachable: false, error: "Worker WhatsApp tidak berjalan." }), { status: 503, body: { error: "Worker WhatsApp tidak berjalan." } });
  assert.deepEqual(simProxy({ reachable: false, code: 422, error: "Berkas belum lengkap." }), { status: 422, body: { error: "Berkas belum lengkap." } });
  const ended = simProxy({ reachable: true, view: null }, "run");
  assert.equal(ended.status, 409);
  assert.match((ended.body as any).error, /sudah berakhir/);
  assert.equal(simProxy({ reachable: true, view: null }, "status").status, 200);
  const ok = simProxy({ reachable: true, view: { stage: "onboarding" }, available: { ok: true } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { view: { stage: "onboarding" }, available: { ok: true } });
});
