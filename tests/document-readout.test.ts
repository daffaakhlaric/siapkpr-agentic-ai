import assert from "node:assert/strict";
import test from "node:test";
import { crossChecks, employmentRows, identityRows, salaryRows, statementSummaries } from "../lib/v4/document-readout";

const doc = (kind: string, month: string, metadata: any, extra: any = {}): any => ({ id: kind + month, kind, owner: "borrower", month, path: "p", name: "n", metadata, status: "verified", history: [], created_at: "", ...extra });
const docs = [
  doc("salary", "2026-10", { employee: "Budi Santoso", employer: "PT Maju", net: 9_000_000 }),
  doc("salary", "2026-11", { employee: "Budi Santoso", employer: "PT Maju", net: 9_000_000 }),
  doc("statement", "2026-10", { employee: "BUDI SANTOSO", bank: "BTN", opening: 1_000_000, incoming: 9_500_000, outgoing: 8_000_000, closing: 2_500_000, salary_credits: 9_000_000 }),
  doc("statement", "2026-11", { employee: "Budi Santoso", opening: 2_500_000, incoming: 9_000_000, outgoing: 8_000_000, closing: 3_000_000, salary_credits: 8_000_000 }),
  doc("salary", "2026-09", { net: 1 }, { status: "superseded" }),
];
test("rows skip superseded and sort by month", () => {
  assert.deepEqual(salaryRows(docs, "borrower").map((r) => r.month), ["2026-10", "2026-11"]);
  assert.equal(statementSummaries(docs, "borrower")[0].balanced, true);
  assert.equal(statementSummaries(docs, "borrower")[1].balanced, false);
});
test("cross checks separate match, mismatch and unknown", () => {
  const c = crossChecks(docs, "borrower", "Budi Santoso");
  const by = (l: string) => c.find((x) => x.label === l)!;
  assert.equal(by("Nama sesuai di semua dokumen").status, "match");
  assert.equal(by("Pemberi kerja konsisten").status, "match");
  assert.equal(by("Gaji bersih 2026-10 masuk ke rekening").status, "match");
  assert.equal(by("Gaji bersih 2026-11 masuk ke rekening").status, "mismatch");
  assert.equal(by("Saldo 2026-11 seimbang").status, "mismatch");
  assert.equal(crossChecks(docs, "borrower", "Orang Lain")[0].status, "mismatch");
  assert.equal(crossChecks(docs, "borrower")[0].status, "unknown");
  assert.equal(crossChecks([], "borrower", "X")[1].status, "unknown");
});
test("employment, KTP and KK rows keep OCR source and masked numbers", () => {
  const d = [
    doc("employment", "2026-10", { employee: "Budi", employer: "PT Maju", position: "Staf", ocr_source: "ocr", ocr_confidence: 0.93 }),
    doc("ktp", "2026-10", { employee: "Budi", nik_masked: "3175••••••••0001", ocr_source: "manual" }),
    doc("kk", "2026-10", { family_head: "Budi", member_count: 3 }),
  ];
  assert.equal(employmentRows(d, "borrower")[0].confidence, 0.93);
  assert.equal(identityRows(d, "borrower").ktp[0].nik, "3175••••••••0001");
  assert.equal(identityRows(d, "borrower").kk[0].members, 3);
  assert.equal(employmentRows(d, "co_borrower").length, 0);
});
test("document schema accepts new kinds and rejects unmasked-looking NIK text", async () => {
  const { financialDocumentSchema } = await import("../lib/v4/financial-documents");
  const base = { kind: "ktp", owner: "borrower", month: "2026-10", path: "p", name: "n" };
  assert.ok(financialDocumentSchema.safeParse({ ...base, metadata: { nik_masked: "3175••••••••0001", ocr_source: "ocr", ocr_confidence: 0.9 } }).success);
  assert.equal(financialDocumentSchema.safeParse({ ...base, metadata: { nik_masked: "NIK 3175" } }).success, false);
  assert.ok(financialDocumentSchema.safeParse({ ...base, kind: "kk", metadata: { family_head: "Budi", member_count: 4 } }).success);
});
