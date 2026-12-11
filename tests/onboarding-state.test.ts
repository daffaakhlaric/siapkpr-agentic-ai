import test from "node:test";
import assert from "node:assert/strict";
import { onboardingState, type OnboardingSnapshot } from "../lib/v4/companion/onboarding";

const base: OnboardingSnapshot = { consented: true, noticeSent: true, ktpReceived: false, jobStep: null, slikDone: false, resultSent: false, profileDone: false, docGaps: 2, programBuilt: false, declined: false };
const at = (p: Partial<OnboardingSnapshot>) => onboardingState({ ...base, ...p });

test("onboardingState: urutan tahap dari data", () => {
  assert.equal(at({ consented: false }).ask, "izin");
  assert.equal(at({}).ask, "ktp");
  assert.equal(at({ ktpReceived: true, jobStep: "received" }).stage, 3);
  assert.equal(at({ ktpReceived: true, jobStep: "awaiting_confirm" }).ask, "konfirmasi_ktp");
  assert.equal(at({ ktpReceived: true, jobStep: "confirmed" }).stage, 5);
  assert.equal(at({ ktpReceived: true, jobStep: "done", slikDone: true }).stage, 6);
  assert.equal(at({ ktpReceived: true, slikDone: true, resultSent: true }).ask, "profil");
  assert.equal(at({ ktpReceived: true, slikDone: true, resultSent: true, profileDone: true }).ask, "dokumen");
  assert.equal(at({ ktpReceived: true, slikDone: true, resultSent: true, profileDone: true, docGaps: 0 }).ask, "tidak_ada");
});

test("invarian: KTP tidak pernah diminta bila sudah diterima atau sedang diproses; profil dan dokumen tidak ditanya sebelum hasil SLIK terkirim", () => {
  for (const jobStep of ["received", "awaiting_confirm", "confirmed", "ready_check", "done", "uncertain"])
    assert.notEqual(at({ ktpReceived: true, jobStep }).ask, "ktp", jobStep);
  for (const slikDone of [false, true])
    for (const jobStep of [null, "received", "confirmed", "done"]) {
      const s = at({ ktpReceived: true, jobStep, slikDone, resultSent: false });
      assert.ok(s.ask !== "profil" && s.ask !== "dokumen", `${jobStep}/${slikDone}`);
    }
  assert.equal(at({ ktpReceived: true, jobStep: "failed" }).ask, "ktp", "OCR gagal: boleh minta kirim ulang");
  assert.equal(at({ ktpReceived: true, slikDone: true, jobStep: "failed" }).ask === "ktp", false, "SLIK sudah ada: tidak minta KTP lagi");
});

test("tahap tanpa permintaan punya kalimat status", () => {
  for (const s of [at({ ktpReceived: true, jobStep: "received" }), at({ ktpReceived: true, jobStep: "confirmed" })]) assert.ok(s.status.length > 10);
});
