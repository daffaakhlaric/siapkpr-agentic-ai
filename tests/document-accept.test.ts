import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition } from "../lib/v4/engine";
import { acceptDocument } from "../lib/v4/document-accept";
import { STATEMENT_PARSER_ID } from "../lib/v4/statement-parser";
import { runAddressCheck } from "../lib/v4/address-verification";

// Engine sungguhan di balik act(), seperti di halaman: tiap aksi mengembalikan { state }.
function harness(role = "bank_admin") {
  let s: any = emptyState(), n = 0;
  const act = async (action: string, data: any) => { s = transition(s, { action, data } as any, "petugas", role, `2026-12-04T03:${String(10 + n).padStart(2, "0")}:00Z`, "x" + n++); return { state: s }; };
  return { act, get s() { return s; }, set s(v) { s = v; } };
}
const readout = (fields: Record<string, any>, missing: string[] = []) => ({ status: missing.length ? "partial" : "ok", source: "pdf_text", fields, missing, confidence: null, confidence_basis: null, note: "", at: "2026-12-04T03:00:00Z", actor: "sistem" });

test("Data sesuai: slip gaji terbaca sebagian, petugas melengkapi pemberi kerja, langsung terverifikasi", async () => {
  const h = harness();
  await h.act("financial-document-save", { kind: "salary", owner: "borrower", month: "2026-11", path: "x/slip.pdf", name: "slip.pdf", metadata: {}, readout: readout({ employee: "CONTOH", net: 10_000_000, payment_date: "2026-11-01" }, ["employer"]) });
  const doc = h.s.financial_documents[0];
  const keys = ["employee", "employer", "base", "allowances", "deductions", "net", "payment_date"];
  const form = Object.fromEntries(keys.map((k) => [k, doc.metadata[k] ?? null]));
  form.employer = "PT CONTOH FIKTIF";
  const d = await acceptDocument(doc, { keys, form, dirty: true, verifier: true }, h.act);
  assert.equal(d.status, "verified");
  assert.equal(h.s.financial_documents[0].metadata.employer, "PT CONTOH FIKTIF");
  assert.ok(h.s.financial_documents[0].readout_confirmed_at);
});

test("Data sesuai: rekening koran setelah baca mutasi (total dari periode), non-verifikator hanya mengajukan", async () => {
  const h = harness("organization_admin");
  await h.act("financial-document-save", { kind: "statement", owner: "borrower", month: "2026-11", path: "x/rk.pdf", name: "rk.pdf", metadata: {} });
  const id = h.s.financial_documents[0].id;
  const tx = { id: "t1", date: "2026-11-01", description: "GAJI", amount: 10_000_000, direction: "credit", category: "income", reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null, page: 1, line: 1, balance: 15_000_000 };
  await h.act("statement-extracted", { document_id: id, hash: "h", parser: STATEMENT_PARSER_ID, pages: [{ page: 1, text: "x" }], original: [tx], warning: "", periods: [{ month: "2026-11", opening: 5_000_000, closing: 15_000_000, debit: 0, credit: 10_000_000, reported_debit: null, reported_credit: null, count: 1, reconciled: true, balance_errors: 0 }] });
  const doc = h.s.financial_documents.find((d: any) => d.id === id);
  assert.equal(doc.metadata.opening, 5_000_000);
  const keys = ["bank", "employee", "account_last4", "opening", "closing", "incoming", "outgoing"];
  const form = { ...Object.fromEntries(keys.map((k) => [k, doc.metadata[k] ?? null])), bank: "BANK CONTOH", employee: "NASABAH CONTOH" };
  const d = await acceptDocument(doc, { keys, form, dirty: true, verifier: false }, h.act);
  assert.equal(d.status, "pending");
  // verifikator lalu memverifikasi dari layar yang sama (tidak ada perubahan)
  const v = harness();
  v.s = h.s;
  const d2 = await acceptDocument(d, { keys, form, dirty: false, verifier: true }, v.act);
  assert.equal(d2.status, "verified");
});

test("Data sesuai: KTP dengan hasil OCR tidak menyimpan ulang isian, cukup konfirmasi lalu verifikasi", async () => {
  const h = harness();
  await h.act("financial-document-save", { kind: "ktp", owner: "borrower", month: "2026-12", path: "x/ktp.jpg", name: "ktp.jpg", metadata: {}, readout: { ...readout({ nik_masked: "3175••••••••0001", address: "JL CONTOH" }), source: "ocr" } });
  const doc = h.s.financial_documents[0];
  const d = await acceptDocument(doc, { keys: [], form: {}, dirty: false, verifier: true }, h.act);
  assert.equal(d.status, "verified");
  assert.ok(!h.s.financial_documents[0].metadata_history?.length);
});

test("cek alamat: tiga titik peta manual menghasilkan jarak rumah/kantor ke proyek", () => {
  const c = runAddressCheck({ home_address: "", office_address: "", project_address: "", points: { home: { lat: -6.2, lng: 106.8 }, office: { lat: -6.21, lng: 106.82 }, project: { lat: -6.3, lng: 106.7 } } } as any, { mode: "dummy" });
  assert.ok(c.distances.home_to_project_km !== null && c.distances.home_to_project_km > 10);
  assert.ok(c.distances.project_to_office_km !== null);
  assert.equal(c.places.project?.source, "manual");
});

test("kelengkapan dokumen: pilihan 3/6/12 bulan mengubah syarat, selain itu ditolak", async () => {
  const { coverageMonths, documentGaps } = await import("../lib/v4/financial-documents");
  const h = harness();
  assert.deepEqual(coverageMonths(h.s), { statement: 6, salary: 3 });
  const pol = { salary_months: 3, statement_months: 3, institution: "Persyaratan standar SIAPKPR", program: "Semua program" };
  await h.act("document-policy", pol);
  assert.deepEqual(coverageMonths(h.s), { statement: 3, salary: 3 });
  assert.equal(documentGaps(h.s, "borrower", "2026-12-04").filter((g) => g.startsWith("Rekening koran")).length, 3);
  await h.act("document-policy", { ...pol, statement_months: 12 });
  assert.equal(documentGaps(h.s, "borrower", "2026-12-04").filter((g) => g.startsWith("Rekening koran")).length, 12);
  await assert.rejects(() => h.act("document-policy", { ...pol, statement_months: 5 }), /3, 6, atau 12/);
});
