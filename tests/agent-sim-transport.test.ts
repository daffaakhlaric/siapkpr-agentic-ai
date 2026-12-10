import test from "node:test";
import assert from "node:assert/strict";
import { SimTransport } from "../lib/v4/agent/sim-transport";
import { MockTransport } from "../lib/v4/agent/transport";

test("hanya ke nomor admin, diberi penanda [SIMULASI], dengan jeda 1–3 detik", async () => {
  const inner = new MockTransport();
  await inner.connect();
  const waits: number[] = [];
  const t = new SimTransport(inner, "6281200000001", { delay: async (ms) => void waits.push(ms), random: () => 0.5 });
  await t.sendText("081200000001", "Halo Budi");
  assert.equal(inner.sent[0].text, "[SIMULASI] Halo Budi");
  assert.deepEqual(waits, [2000]);
  await assert.rejects(t.sendText("6281299999999", "x"), /hanya boleh mengirim ke nomor admin/);
  await assert.rejects(t.sendDocument("6281299999999", new Uint8Array([1]), "a.pdf", "application/pdf", "x"), /hanya boleh mengirim ke nomor admin/);
  assert.equal(inner.sent.length, 1);
  await t.sendDocument("+62 812-0000-0001", new Uint8Array([1]), "a.pdf", "application/pdf", "Surat");
  assert.equal(inner.sent[1].text, "[SIMULASI] Surat");
  assert.equal(t.status().state, "connected");
});
