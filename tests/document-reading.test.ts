import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { extractDocumentPdf } from "../lib/v4/document-pdf";
import { fromPdfText, imageReadout, ktpFromOcr, mergeReadout, kkDependents, profileDependents, ocrSupported } from "../lib/v4/document-reading";
import { crossChecks } from "../lib/v4/document-readout";
import { emptyState } from "../lib/v4/engine";
import { run } from "./fixtures/bank-statements";

const AT = "2026-12-03T08:00:00.000Z";
// PDF digital sintetis dengan lapisan teks (bukan data orang sungguhan).
async function textPdf(lines: string[]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  lines.forEach((t, i) => page.drawText(t, { x: 50, y: 780 - i * 22, size: 12, font }));
  return new Uint8Array(await pdf.save());
}
// PDF tanpa teks: hanya gambar, seperti foto KTP yang dijadikan PDF.
async function imageOnlyPdf() {
  const pdf = await PDFDocument.create();
  const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
  const img = await pdf.embedPng(png);
  pdf.addPage([595, 842]).drawImage(img, { x: 50, y: 400, width: 300, height: 200 });
  return new Uint8Array(await pdf.save());
}

test("surat keterangan kerja PDF digital terbaca tanpa OCR", async () => {
  const bytes = await textPdf(["SURAT KETERANGAN KERJA", "Nama : Contoh Pegawai", "Jabatan : Analis", "Status Karyawan : Tetap", "Tanggal mulai bekerja : 2 Januari 2018", "Perusahaan : PT Sintetis Makmur"]);
  const r = fromPdfText("employment", await extractDocumentPdf("employment", bytes), AT, "petugas");
  assert.equal(r.status, "ok");
  assert.equal(r.source, "pdf_text");
  assert.deepEqual([r.fields.employee, r.fields.employer, r.fields.employee_status, r.fields.start_date], ["Contoh Pegawai", "PT Sintetis Makmur", "permanent", "2018-01-02"]);
  assert.equal(r.confidence, 1);
});
test("slip gaji PDF digital sebagian terbaca ditandai partial, bukan ditebak", async () => {
  const bytes = await textPdf(["SLIP GAJI NOVEMBER 2026", "Nama : Contoh Pegawai", "Perusahaan : PT Sintetis Makmur", "Gaji Pokok : Rp 8.000.000", "Keterangan tambahan untuk pengujian saja."]);
  const r = fromPdfText("salary", await extractDocumentPdf("salary", bytes), AT, "petugas");
  assert.equal(r.status, "partial");
  assert.equal(r.fields.base, 8000000);
  assert.ok(r.missing.includes("net"));
  assert.equal("net" in r.fields, false);
  assert.match(r.note, /Lengkapi manual/);
});
test("KK PDF digital: anggota dihitung, nomor KK tersamar", async () => {
  const bytes = await textPdf(["KARTU KELUARGA No. 3100000000000099", "Kepala Keluarga : Contoh Kepala", "1 Contoh Kepala 3100000000000001", "2 Contoh Pasangan 3100000000000002", "3 Contoh Anak 3100000000000003"]);
  const r = fromPdfText("kk", await extractDocumentPdf("kk", bytes), AT, "petugas");
  assert.equal(r.fields.member_count, 3);
  assert.equal(r.fields.kk_number_masked, "31••••••••••0099");
  assert.equal(JSON.stringify(r).includes("3100000000000099"), false, "nomor KK utuh tidak boleh tersimpan");
});
test("PDF berisi foto tanpa teks tidak pernah ditebak", async () => {
  const r = fromPdfText("kk", await extractDocumentPdf("kk", await imageOnlyPdf()), AT, "petugas");
  assert.equal(r.status, "needs_ocr");
  assert.deepEqual(r.fields, {});
  assert.equal(r.source, "manual");
  assert.match(r.note, /OCR SkorPintar belum mendukung/);
  const img = imageReadout("salary", AT, "petugas");
  assert.deepEqual(img.fields, {});
  assert.equal(img.status, "manual");
  assert.equal(ocrSupported("ktp"), true);
  assert.equal(ocrSupported("kk"), false);
});
test("KTP dari OCR SkorPintar: NIK tersamar, tanggal lahir dinormalkan, confidence", () => {
  const r = ktpFromOcr({ nik: "3100000101900001", name: "Contoh Debitur", date_of_birth: "20-05-1990", address: "Jl. Fiktif 1" }, AT, "petugas", "2026-12-03");
  assert.equal(r.source, "ocr");
  assert.equal(r.status, "ok");
  assert.equal(r.fields.nik_masked, "31••••••••••0001");
  assert.equal(r.fields.birth_date, "1990-05-20");
  assert.equal(JSON.stringify(r).includes("3100000101900001"), false);
  assert.equal(r.confidence_basis, "coverage");
  assert.equal(ktpFromOcr({ name: "A", confidence: 87 }, AT, "p").confidence, 0.87);
  assert.equal(ktpFromOcr({ name: "A", confidence: 87 }, AT, "p").confidence_basis, "provider");
  const none = ktpFromOcr(undefined, AT, "p");
  assert.equal(none.status, "needs_ocr");
  assert.deepEqual(none.fields, {});
  // NIK tidak dipakai untuk menebak tanggal lahir.
  assert.equal("birth_date" in ktpFromOcr({ nik: "3100004105900001" }, AT, "p").fields, false);
});
test("isian manual petugas tidak ditimpa hasil baca", () => {
  const r = ktpFromOcr({ name: "Dari OCR", address: "Alamat OCR" }, AT, "p");
  const m = mergeReadout({ employee: "Diketik Petugas" }, r);
  assert.equal(m.employee, "Diketik Petugas");
  assert.equal(m.address, "Alamat OCR");
  assert.equal(m.ocr_source, "ocr");
  assert.equal(mergeReadout({}, imageReadout("kk", AT, "p")).ocr_source, "manual");
});
test("unggah dengan hasil baca: metadata terisi, verifikasi butuh konfirmasi petugas", () => {
  const readout = ktpFromOcr({ name: "Contoh Debitur", nik: "3100000101900001", date_of_birth: "1990-05-20", address: "Jl. Fiktif 1" }, AT, "petugas");
  let s: any = run(emptyState(), "financial-document-save", { kind: "ktp", owner: "borrower", month: "2026-11", path: "synthetic/ktp.jpg", name: "ktp.jpg", metadata: {}, readout });
  const id = s.financial_documents[0].id;
  assert.equal(s.financial_documents[0].metadata.employee, "Contoh Debitur");
  assert.equal(s.financial_documents[0].metadata.ocr_source, "ocr");
  s = run(s, "financial-document-submit", { id });
  // Verifikasi = petugas sudah mencocokkan dengan dokumen asli: hasil baca otomatis dianggap dikonfirmasi.
  s = run(s, "financial-document-verify", { id });
  assert.equal(s.financial_documents[0].status, "verified");
  assert.ok(s.financial_documents[0].readout_confirmed_at);
});
test("koreksi metadata membatalkan konfirmasi; dokumen manual tidak butuh konfirmasi", () => {
  let s: any = run(emptyState(), "financial-document-save", { kind: "employment", owner: "borrower", month: "2026-11", path: "synthetic/skk.pdf", name: "skk.pdf", metadata: {}, readout: fromPdfText("employment", { status: "ok", fields: { employee: "A" }, missing: [], source: "pdf_text", confidence: 1 }, AT, "p") });
  const id = s.financial_documents[0].id;
  s = run(s, "financial-document-confirm-readout", { id });
  s = run(s, "financial-document-metadata", { id, metadata: { employee: "B", ocr_source: "pdf_text" } });
  assert.equal(s.financial_documents[0].readout_confirmed_at, undefined);
  let m: any = run(emptyState(), "financial-document-save", { kind: "kk", owner: "borrower", month: "2026-11", path: "synthetic/kk.jpg", name: "kk.jpg", metadata: { family_head: "A", ocr_source: "manual" } });
  const mid = m.financial_documents[0].id;
  m = run(m, "financial-document-submit", { id: mid });
  m = run(m, "financial-document-verify", { id: mid });
  assert.equal(m.financial_documents[0].status, "verified");
  assert.throws(() => run(emptyState() as any, "financial-document-confirm-readout", { id: "x" }), /tidak ditemukan/);
});
test("cocok silang nama, tanggal lahir, dan tanggungan KK", () => {
  const doc = (kind: string, metadata: any) => ({ id: kind, kind, owner: "borrower", month: "2026-11", path: "p", name: "n", status: "uploaded", created_at: AT, history: [], metadata }) as any;
  const docs = [doc("ktp", { employee: "Contoh Debitur", birth_date: "1990-05-20" }), doc("kk", { member_count: 3 }), doc("employment", { employee: "Contoh  Debitur" })];
  const c = crossChecks(docs, "borrower", "Contoh Debitur", { birth_date: "1990-05-20", dependent_category: "spouse1" });
  const by = (l: string) => c.find((x) => x.label.startsWith(l))!.status;
  assert.equal(by("Nama"), "match");
  assert.equal(by("Tanggal lahir"), "match");
  assert.equal(by("Jumlah tanggungan"), "match");
  const bad = crossChecks(docs, "borrower", "Orang Lain", { birth_date: "1991-01-01", dependent_category: "none" });
  assert.equal(bad.find((x) => x.label.startsWith("Nama"))!.status, "mismatch");
  assert.equal(bad.find((x) => x.label.startsWith("Tanggal lahir"))!.status, "mismatch");
  assert.equal(bad.find((x) => x.label.startsWith("Jumlah tanggungan"))!.status, "mismatch");
  assert.equal(crossChecks([], "borrower", "X", { dependent_category: "other" }).find((x) => x.label.startsWith("Jumlah tanggungan"))!.status, "unknown");
  assert.deepEqual([kkDependents(1), kkDependents(0), profileDependents("spouse3"), profileDependents("other")], [0, null, 4, null]);
});

test("satu file banyak bulan: rekening koran dan slip gaji menutup semua bulan cakupannya", async () => {
  const { documentGaps, expectedMonths } = await import("../lib/v4/financial-documents");
  const today = "2026-12-03";
  const months = expectedMonths(today, 6);
  let s: any = run(emptyState(), "financial-document-save", { kind: "statement", owner: "borrower", month: months[0], periods: [...months].reverse(), path: "synthetic/rk.pdf", name: "rk-6-bulan.pdf", metadata: { bank: "Bank Contoh", employee: "A", opening: 1, closing: 1, incoming: 0, outgoing: 0 } });
  const doc = s.financial_documents[0];
  assert.deepEqual(doc.periods, months);
  assert.equal(doc.month, months[5]);
  s = run(s, "financial-document-submit", { id: doc.id });
  s = run(s, "financial-document-verify", { id: doc.id });
  s = run(s, "enrichment-save", { data: { borrower: { employment: "Karyawan Tetap" } } });
  const sal = expectedMonths(today, 3);
  s = run(s, "financial-document-save", { kind: "salary", owner: "borrower", month: sal[0], periods: sal, path: "synthetic/slip.pdf", name: "slip-3-bulan.pdf", metadata: { employee: "A", employer: "B", net: 1, payment_date: "2026-11-25" } });
  const sid = s.financial_documents[1].id;
  s = run(s, "financial-document-submit", { id: sid });
  s = run(s, "financial-document-verify", { id: sid });
  const gaps = documentGaps(s, "borrower", today);
  assert.equal(gaps.some((g: string) => g.startsWith("Rekening koran")), false);
  assert.equal(gaps.some((g: string) => g.startsWith("Slip gaji")), false);
  assert.throws(() => run(emptyState(), "financial-document-save", { kind: "statement", owner: "borrower", month: "2026-11", periods: ["2026-11", "2026-11"], path: "p", name: "n", metadata: {} }), /ganda/);
});
