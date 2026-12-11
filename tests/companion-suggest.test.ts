// Saran isian untuk petugas yang mengunggah di tab Dokumen: jenis, pemilik, dan periode dari isi berkas.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { emptyState } from "../lib/v4/engine";
import { readEvidence, sha256 } from "../lib/v4/companion/document-evidence";
import { suggestFromEvidence } from "../lib/v4/companion/document-suggest";
import type { Customer } from "../lib/v4/agent/types";

const customer: Customer = { lead_id: "l1", name: "Budi Santoso", state: emptyState(), bi_consent_expires: null };
const ctx = (over: Record<string, unknown> = {}) => ({ customer, today: "2026-12-10", existingHashes: new Set<string>(), wanted: [] as string[], ...over });
async function pages(idx: number[]) {
  const src = await PDFDocument.load(await readFile("tests/fixtures/pdf/six-month-statement.pdf"));
  const out = await PDFDocument.create();
  for (const p of await out.copyPages(src, idx)) out.addPage(p);
  return new Uint8Array(await out.save());
}

test("PDF rekening koran Juni sampai Agustus: jenis, pemilik, dan tiga bulan terisi", async () => {
  const bytes = await pages([1, 2, 3]);
  const s = suggestFromEvidence(await readEvidence(bytes, "application/pdf", "a.pdf"), ctx());
  assert.equal(s.kind, "statement");
  assert.equal(s.owner, "borrower");
  assert.deepEqual(s.periods, ["2026-06", "2026-07", "2026-08"]);
  assert.ok(s.confidence >= 0.9);
  assert.equal(s.warning, null);
});

test("berkas ganda memberi peringatan tetapi tetap boleh disimpan petugas", async () => {
  const bytes = await pages([1]);
  const s = suggestFromEvidence(await readEvidence(bytes, "application/pdf", "a.pdf"), ctx({ existingHashes: new Set([sha256(bytes)]) }));
  assert.equal(s.kind, "statement");
  assert.match(s.warning ?? "", /sudah pernah/i);
});

test("jenis tidak dikenali: tidak ada saran, formulir tetap manual", async () => {
  const empty = await PDFDocument.create();
  empty.addPage([300, 300]);
  const s = suggestFromEvidence(await readEvidence(new Uint8Array(await empty.save()), "application/pdf", "a.pdf"), ctx());
  assert.equal(s.kind, null);
  assert.deepEqual(s.periods, []);
});

test("saran hanya jenis yang bisa dipilih di formulir (KK tidak ada di pilihan)", async () => {
  const ev: any = { hash: "k", mime: "application/pdf", name: "kk.pdf", isPdf: true, encrypted: false, scanned: false, ocr: false, text: "KARTU KELUARGA Kepala Keluarga : Budi Santoso", pages: [] };
  assert.equal(suggestFromEvidence(ev, ctx()).kind, null);
});

test("nama di berkas bukan pemohon: peringatan, pemilik tidak diisi", async () => {
  const ev: any = { hash: "x", mime: "application/pdf", name: "a.pdf", isPdf: true, encrypted: false, scanned: false, ocr: false, text: "REKENING KORAN", pages: [], statement: { transactions: 5, periods: [{ month: "2026-07", count: 5, reconciled: true, balance_errors: 0 }], meta: { holder: "SITI RAHAYU" } } };
  const s = suggestFromEvidence(ev, ctx());
  assert.equal(s.owner, null);
  assert.match(s.warning ?? "", /nama/i);
});
