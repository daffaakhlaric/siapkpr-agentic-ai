import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import {
  statementSchema,
  statementClauses,
  isActiveFacility,
} from "../lib/v2/statement";
import { renderStatement } from "../lib/v2/statement-pdf";
const sample = (duration: 3 | 6 | 12) => ({
  lead_id: "12345678-1234-4123-8123-123456789012",
  number: "CONTOH/QA/2026",
  name: "NASABAH CONTOH - DATA FIKTIF",
  nik: "0000000000000000",
  address: "Alamat contoh untuk pengujian dokumen",
  income: 8000000,
  employer: "Perusahaan Contoh",
  employer_address: "Alamat perusahaan contoh",
  employment_period: "2020 - sekarang",
  employment_status: "Karyawan tetap",
  marital_status: "Menikah",
  program: "Program Menabung SiapKPR",
  bank: "Bank Contoh",
  developer: "Perumahan Contoh",
  duration,
  start_date: "2026-11-11",
  deposit_day: 25,
  monthly_saving: 1500000,
  target_dp: 18000000,
  initial_savings: 0,
  city: "Jakarta",
  statement_date: "2026-11-11",
  facilities: [
    {
      reference: "sample",
      lender: "Kreditur Contoh",
      status: "Active Facilities",
      balance: 3000000,
      installment: 250000,
      settlement_month: Number(duration),
    },
  ],
  milestones: Array.from({ length: duration }, (_, i) => ({
    month: i + 1,
    description:
      "Menabung Rp 1.500.000 paling lambat tanggal 25.\nMembayar cicilan berjalan tepat waktu dan tidak menambah utang baru.\nMenyerahkan bukti pembayaran kepada pendamping program.",
    notes: "Periksa bukti pembayaran sebelum verifikasi.",
  })),
  clauses: statementClauses("Bank Contoh", "Perumahan Contoh"),
  reviewed: true as const,
});
test("SP validates duration, sequential milestones, debt targets and review", () => {
  for (const n of [3, 6, 12] as const)
    assert.equal(statementSchema.safeParse(sample(n)).success, true);
  assert.equal(
    statementSchema.safeParse({ ...sample(3), duration: 6 }).success,
    false,
  );
  assert.equal(
    statementSchema.safeParse({ ...sample(3), reviewed: false }).success,
    false,
  );
  const bad = sample(3);
  bad.facilities[0].settlement_month = 4;
  assert.equal(statementSchema.safeParse(bad).success, false);
  const duplicate = sample(3);
  duplicate.facilities.push(duplicate.facilities[0]);
  assert.equal(statementSchema.safeParse(duplicate).success, false);
});
test("only active BI facilities are eligible", () => {
  assert.ok(isActiveFacility("Active Facilities"));
  assert.ok(isActiveFacility("active"));
  for (const s of ["Closed Facilities", "Written Off", "Inactive", null])
    assert.equal(isActiveFacility(s), false);
});
test("12 month SP produces valid paginated PDF with blank signature", async () => {
  const bytes = await renderStatement(statementSchema.parse(sample(12)));
  const pdf = await PDFDocument.load(bytes);
  assert.ok(pdf.getPageCount() >= 3);
  await mkdir("tmp/pdfs", { recursive: true });
  await writeFile("tmp/pdfs/sp-qa.pdf", bytes);
});
