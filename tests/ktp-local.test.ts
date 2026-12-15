import assert from "node:assert/strict";
import test from "node:test";
import { parseKtpText, readKtpLocal } from "../lib/v4/agent/ktp-local";
import { demoCreditsSnapshot, DEMO_CREDITS } from "../lib/v4/agent/demo-slik";
import { EXAMPLE_CREDITS } from "./fixtures/slik-example";
import { buildSlikReport } from "../lib/v4/slik-report";

const today = new Date("2026-12-15T00:00:00Z");
test("KTP lokal: membaca NIK, nama, dan tanggal lahir dari teks OCR", () => {
  const r = parseKtpText("PROVINSI JAWA BARAT\nKOTA BANDUNG\nNIK : 3273O1O1O19OOOO1\nNama : BUDI SANTOSO\nTempat/Tgl Lahir : BANDUNG, 01-01-1990\nJenis Kelamin : LAKI-LAKI", today);
  assert.deepEqual(r, { nik: "3273010101900001", name: "BUDI SANTOSO", dob: "1990-01-01" });
});
test("KTP lokal: bulan huruf dan baris tanggal terpisah", () => {
  const r = parseKtpText("NIK 3273 0101 0190 0001\nNama: Siti Aminah\nTempat/Tgl Lahir: Jakarta\n17 Agustus 1995", today);
  assert.equal(r.nik, "3273010101900001"); assert.equal(r.name, "SITI AMINAH"); assert.equal(r.dob, "1995-08-17");
});
test("KTP lokal: tidak menebak bagian yang tidak terbaca", () => {
  const r = parseKtpText("blur blur\nNIK : 12345", today);
  assert.deepEqual(r, { nik: null, name: null, dob: null });
});
test("KTP lokal: OCR yang melempar galat menghasilkan null, bukan crash", async () => {
  assert.deepEqual(await readKtpLocal(new Uint8Array(), async () => { throw new Error("x"); }), { nik: null, name: null, dob: null });
});
test("BI contoh: isi sama dengan contoh PDF dan menghasilkan laporan yang sama", () => {
  assert.deepEqual(DEMO_CREDITS, EXAMPLE_CREDITS);
  const snap = demoCreditsSnapshot();
  const a = buildSlikReport({ credits: snap.credits, checkDate: "2026-12-15", printDate: "2026-12-15", checkNo: "X", name: "Nasabah" });
  const b = buildSlikReport({ credits: EXAMPLE_CREDITS, checkDate: "2026-12-15", printDate: "2026-12-15", checkNo: "X", name: "Nasabah" });
  assert.deepEqual(a, b); assert.equal(snap.demo_fallback, true); assert.ok(snap.bi_check_run_id);
});
