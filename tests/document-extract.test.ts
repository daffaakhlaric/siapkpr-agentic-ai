import test from "node:test";
import assert from "node:assert/strict";
import { extractDocumentFields, parseDateId } from "../lib/v4/document-extract";

test("tanggal Indonesia", () => {
  assert.equal(parseDateId("15 Maret 2019"), "2019-03-15");
  assert.equal(parseDateId("05-11-2020"), "2020-11-05");
});
test("surat keterangan kerja dari teks PDF", () => {
  const r = extractDocumentFields("employment", "SURAT KETERANGAN KERJA\nNama : Budi Santoso\nJabatan : Supervisor\nStatus Karyawan : Tetap\nTanggal mulai bekerja : 2 Januari 2018\nPerusahaan : PT Contoh Sejahtera");
  assert.equal(r.status, "ok");
  assert.deepEqual([r.fields.employee, r.fields.employee_status, r.fields.start_date], ["Budi Santoso", "permanent", "2018-01-02"]);
});
test("KTP: NIK disamarkan, tanggal lahir terbaca", () => {
  const r = extractDocumentFields("ktp", "PROVINSI DKI JAKARTA\nNIK : 3174010101800001\nNama : Budi Santoso\nTempat/Tgl Lahir : Jakarta, 01-01-1980\nAlamat : Jl. Mawar No 1 Jakarta");
  assert.equal(r.status, "ok");
  assert.equal(r.fields.nik_masked, "31••••••••••0001");
  assert.equal(r.fields.birth_date, "1980-01-01");
});
test("KK menghitung anggota", () => {
  const r = extractDocumentFields("kk", "KARTU KELUARGA No. 3174010101800099\nKepala Keluarga : Budi Santoso\n1 Budi Santoso 3174010101800001\n2 Sari Dewi 3174014101820002\n3 Ani Santoso 3174014101100003");
  assert.equal(r.fields.member_count, 3);
});
test("foto atau pindaian tanpa teks butuh OCR, bukan tebakan", () => {
  const r = extractDocumentFields("ktp", "  ");
  assert.equal(r.status, "needs_ocr");
  assert.deepEqual(r.fields, {});
});
test("data kurang ditandai partial", () => {
  const r = extractDocumentFields("employment", "SURAT KETERANGAN KERJA\nNama : Budi Santoso\nJabatan : Supervisor\nDiterbitkan untuk keperluan pengajuan kredit pemilikan rumah.");
  assert.equal(r.status, "partial");
  assert.ok(r.missing.includes("start_date"));
});

test("slip gaji tabel tanpa titik dua: nominal, perusahaan dari kop, tanggal bayar", () => {
  const text = ["PT CONTOH SEJAHTERA", "SLIP GAJI", "Nama Karyawan : CONTOH DEBITUR", "Periode Juni 2026", "Gaji Pokok Rp 10.000.000", "Tunjangan 3.000.000", "Potongan 500.000,00", "Gaji Bersih Rp. 12.500.000,00", "Tanggal Pembayaran 27/06/2026"].join("\n");
  const r = extractDocumentFields("salary", text);
  assert.equal(r.status, "ok");
  assert.equal(r.fields.employer, "PT CONTOH SEJAHTERA");
  assert.equal(r.fields.base, 10_000_000);
  assert.equal(r.fields.deductions, 500_000);
  assert.equal(r.fields.net, 12_500_000);
  assert.equal(r.fields.payment_date, "2026-06-27");
});
test("slip gaji format Inggris: Take Home Pay 12,500,000.00", () => {
  const r = extractDocumentFields("salary", "PT CONTOH GLOBAL\nEmployee Name : CONTOH\nNama : CONTOH DEBITUR\nBasic Salary 10,000,000.00\nTake Home Pay 12,500,000.00");
  assert.equal(r.fields.base, 10_000_000);
  assert.equal(r.fields.net, 12_500_000);
});
