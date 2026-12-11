// Pengumpul bukti untuk router dokumen: membaca isi berkas (teks PDF, OCR foto) dengan pembaca yang sudah ada.
// Tidak memutuskan apa pun; keputusan ada di document-router.ts.
import { createHash } from "node:crypto";
import { extractDocumentFields, type ExtractResult } from "../document-extract";
import { parseStatementPages, type PdfItem, type StatementPage } from "../statement-parser";
import { extractStatementMeta } from "../statement-meta";
import type { Evidence } from "./document-router";

export type EvidenceDeps = {
  /** OCR foto. Tanpa ini foto dikenali dari keterangan pengirim saja. */
  ocr?: (bytes: Uint8Array) => Promise<{ text: string; confidence: number }>;
  /** OCR halaman PDF pindaian. */
  ocrPdf?: (bytes: Uint8Array) => Promise<{ page: number; text: string }[]>;
  /** Pengganti pdfjs getDocument (untuk tes). */
  getDocument?: (opts: Record<string, unknown>) => { promise: Promise<any>; destroy(): Promise<void> };
};

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PAGES = 100;
export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const isPdfBytes = (b: Uint8Array) => b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

/** Slip gaji beberapa bulan dalam satu file: ambil halaman terbaru dan kumpulkan gaji bersih per bulan (seperti extractDocumentPdf). */
function salaryExtract(pages: StatementPage[], text: string): ExtractResult {
  if (pages.length <= 1) return extractDocumentFields("salary", text);
  const years = text.match(/\b20\d{2}\b/g) || [];
  const hint = [...years].sort((a, b) => years.filter((v) => v === b).length - years.filter((v) => v === a).length)[0];
  const per = pages.map((p) => extractDocumentFields("salary", p.text, hint)).filter((r) => r.status !== "needs_ocr");
  if (!per.length) return extractDocumentFields("salary", text);
  const best = [...per].sort((a, b) => String(b.fields.payment_date ?? "").localeCompare(String(a.fields.payment_date ?? "")) || b.confidence - a.confidence)[0];
  const byMonth = new Map<string, number>();
  for (const r of per) {
    const d = String(r.fields.payment_date ?? "");
    const m = /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : String(r.fields.period_month ?? "");
    if (/^\d{4}-\d{2}$/.test(m) && typeof r.fields.net === "number") byMonth.set(m, r.fields.net);
  }
  const series = [...byMonth].sort((a, b) => a[0].localeCompare(b[0])).map(([m, n]) => `${m}:${n}`).join(";");
  return { ...best, fields: { ...best.fields, ...(byMonth.size > 1 ? { net_series: series } : {}) } };
}

function analyse(base: Evidence, pages: StatementPage[]): Evidence {
  const text = pages.map((p) => p.text).join("\n");
  const out: Evidence = { ...base, text, pages: pages.map((p) => ({ text: p.text })) };
  if (text.trim().length < 40) return out;
  try {
    const parsed = parseStatementPages(pages);
    out.statement = {
      transactions: parsed.transactions.length,
      periods: parsed.periods.map((p) => ({ month: p.month, count: p.count, reconciled: p.reconciled, balance_errors: p.balance_errors })),
      meta: extractStatementMeta(pages),
    };
  } catch {
    out.statement = { transactions: 0, periods: [], meta: extractStatementMeta(pages) };
  }
  out.extract = { salary: salaryExtract(pages, text), employment: extractDocumentFields("employment", text) };
  return out;
}

/** Baca isi berkas. PDF bersandi dan berkas yang tidak terbaca tetap menghasilkan bukti (bukan galat) supaya router bisa menjawab nasabah. */
export async function readEvidence(bytes: Uint8Array, mime: string, name: string, deps: EvidenceDeps = {}): Promise<Evidence> {
  const isPdf = isPdfBytes(bytes);
  const base: Evidence = { hash: sha256(bytes), mime, name, isPdf, encrypted: false, scanned: false, ocr: false, text: "", pages: [] };
  if (bytes.length > MAX_BYTES) return { ...base, scanned: true };

  if (!isPdf) {
    // Foto: hanya OCR yang bisa membaca isinya.
    let text = "";
    let ocr = false;
    if (deps.ocr) {
      try {
        text = (await deps.ocr(bytes)).text;
        ocr = text.trim().length > 0;
      } catch {
        text = "";
      }
    }
    return analyse({ ...base, scanned: true, ocr }, text ? [{ page: 1, text, ocr: true }] : []);
  }

  let task: { promise: Promise<any>; destroy(): Promise<void> };
  let pdf: any;
  try {
    const getDocument = deps.getDocument ?? (await import("pdfjs-dist/legacy/build/pdf.mjs")).getDocument;
    task = getDocument({ data: bytes.slice(), useSystemFonts: true }) as typeof task;
    pdf = await task.promise;
  } catch (e) {
    if ((e as { name?: string })?.name === "PasswordException") return { ...base, encrypted: true };
    return { ...base, scanned: true };
  }
  try {
    const pages: StatementPage[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      const lines = new Map<number, PdfItem[]>();
      for (const item of content.items as any[])
        if ("str" in item && item.str.trim()) {
          const baseline = Math.round(item.transform[5]);
          const y = [...lines.keys()].find((v) => Math.abs(v - baseline) <= 3) ?? baseline;
          (lines.get(y) ?? lines.set(y, []).get(y)!).push({ x: item.transform[4], y, width: item.width, text: item.str });
        }
      const sorted = [...lines.entries()].sort((a, b) => b[0] - a[0]);
      pages.push({
        page: n,
        text: sorted.map(([, l]) => l.sort((a, b) => a.x - b.x).map((v) => v.text).join(" ")).join("\n").slice(0, 100_000),
        rows: sorted.map(([y, items]) => ({ y, items: items.sort((a, b) => a.x - b.x) })),
      });
    }
    // PDF pindaian (hampir tanpa teks): bila OCR tersedia, baca dengan OCR; hasilnya boleh salah baca.
    if (pages.reduce((n, p) => n + p.text.trim().length, 0) < 200) {
      if (deps.ocrPdf) {
        try {
          const ocr = await deps.ocrPdf(bytes);
          if (ocr.length) return analyse({ ...base, scanned: true, ocr: true }, ocr.map((p) => ({ page: p.page, text: p.text, ocr: true })));
        } catch {
          /* jatuh ke bukti kosong */
        }
      }
      return analyse({ ...base, scanned: pages.length > 0 }, pages);
    }
    return analyse(base, pages);
  } finally {
    await task.destroy().catch(() => undefined);
  }
}
