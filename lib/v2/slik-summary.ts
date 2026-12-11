// Ringkasan Hasil SLIK (PDF SiapKPR) per lead: dibuat dari hasil BI Checking terakhir, disimpan sebagai dokumen lead
// (kategori slik_summary) satu kali per nomor cek, lalu dipakai ulang. Auditor hanya membaca: PDF dibuat tanpa disimpan.
import { createHash } from "node:crypto";
import { HttpError, audit, insert, latestSnapshot, type Context } from "@/lib/v2/server";
import { normalizeDob, jakartaDate } from "@/lib/v4/birth-date";
import { buildSlikReport } from "@/lib/v4/slik-report";
import { slikReportPdf } from "@/lib/v4/slik-report-pdf";

const PLACEHOLDER = /^(draf|draft|prospek\b|nama belum tersedia)/i;
const pickRun = (v: unknown) => (Array.isArray(v) ? v : []).find((r: any) => ["borrower", "ktp"].includes(r?.scope)) as { extracted_fields?: Record<string, unknown> } | undefined;

export type SlikSummaryResult = { name: string; check_no: string; stored: boolean; url?: string; base64?: string };

export async function slikSummary(c: Context, id: string, l: { name: string }): Promise<SlikSummaryResult> {
  const snap = await latestSnapshot(c, id, "credits-borrower");
  const value = snap?.value as { credits?: unknown[]; bi_check_run_id?: string } | undefined;
  if (!snap || !value || !Array.isArray(value.credits)) throw new HttpError(404, "Belum ada hasil BI Checking untuk nasabah ini.");
  const checkDate = jakartaDate(new Date(snap.created_at));
  const checkNo = `SLIK-${checkDate.replaceAll("-", "")}-${String(value.bi_check_run_id ?? snap.created_at).replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase()}`;
  const fileName = `Ringkasan-SLIK-${checkNo}.pdf`;

  const canStore = c.role !== "auditor";
  const sign = async (path: string) => {
    const { data, error } = await c.db.storage.from("lead-documents").createSignedUrl(path, 60);
    if (error) throw new HttpError(500, "Dokumen gagal dibuka.");
    return data.signedUrl as string;
  };
  const { data: existing } = await c.db.from("v2_documents").select("path").eq("organization_id", c.org).eq("lead_id", id).eq("category", "slik_summary").eq("name", fileName).limit(1).maybeSingle();
  if (existing?.path) {
    await audit(c, "document:access", id);
    return { name: fileName, check_no: checkNo, stored: true, url: await sign(existing.path) };
  }

  // Nama dan tanggal lahir dari KTP (hasil OCR) atau detail lead; nama lead lokal bisa berupa "Draft" atau "Prospek ····1234".
  const ocr = pickRun((await latestSnapshot(c, id, "ocr"))?.value)?.extracted_fields;
  const detail = (await latestSnapshot(c, id, "detail"))?.value as { borrower_name?: string; id_card_extract?: Record<string, unknown> } | undefined;
  const candidates = [ocr?.full_name, ocr?.name, detail?.id_card_extract?.full_name, detail?.borrower_name, l.name].map((x) => (typeof x === "string" ? x.trim() : "")).filter((x) => x && !PLACEHOLDER.test(x));
  const birth = [ocr?.date_of_birth, detail?.id_card_extract?.date_of_birth, ocr?.tanggal_lahir].map((x) => normalizeDob(x, checkDate)).find(Boolean) ?? null;
  const report = buildSlikReport({ credits: value.credits, checkDate, printDate: jakartaDate(), checkNo, name: candidates[0] ?? "Nasabah", birthDate: birth });
  const pdf = await slikReportPdf(report);

  if (!canStore) {
    await audit(c, "document:slik-summary-view", id);
    return { name: fileName, check_no: checkNo, stored: false, base64: Buffer.from(pdf.bytes).toString("base64") };
  }
  const path = `${c.org}/${id}/${crypto.randomUUID()}`;
  const { error } = await c.db.storage.from("lead-documents").upload(path, pdf.bytes, { contentType: "application/pdf" });
  if (error) throw new HttpError(500, "Ringkasan SLIK gagal disimpan.");
  try {
    const doc = await insert(c, "v2_documents", { lead_id: id, path, name: fileName, mime: "application/pdf", size: pdf.bytes.length, category: "slik_summary", sha256: createHash("sha256").update(pdf.bytes).digest("hex") });
    await audit(c, "document:slik-summary", id, doc.id);
  } catch (e) {
    await c.db.storage.from("lead-documents").remove([path]);
    throw e;
  }
  return { name: fileName, check_no: checkNo, stored: true, url: await sign(path) };
}
