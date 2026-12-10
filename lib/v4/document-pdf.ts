import { createHash } from "node:crypto";
import { extractDocumentFields, type ExtractKind } from "./document-extract";
/** Baca teks PDF digital lalu ekstrak isian dokumen. Tanpa OCR: foto atau pindaian dikembalikan sebagai needs_ocr. */
export async function extractDocumentPdf(kind: ExtractKind, bytes: Uint8Array) {
  if (bytes.length > 10 * 1024 * 1024) throw Error("PDF melebihi 10 MB");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const pdf = await task.promise;
  try {
    if (pdf.numPages > 10) throw Error("Maksimal 10 halaman per dokumen");
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      const rows = new Map<number, { x: number; t: string }[]>();
      for (const it of content.items) if ("str" in it && it.str.trim()) {
        const base = Math.round(it.transform[5]);
        const y = [...rows.keys()].find((v) => Math.abs(v - base) <= 3) ?? base;
        (rows.get(y) || rows.set(y, []).get(y)!).push({ x: it.transform[4], t: it.str });
      }
      pages.push([...rows].sort((a, b) => b[0] - a[0]).map(([, r]) => r.sort((a, b) => a.x - b.x).map((v) => v.t).join(" ")).join("\n"));
    }
    const hash = createHash("sha256").update(bytes).digest("hex");
    // Slip gaji beberapa bulan dalam satu file (satu halaman per bulan): pakai halaman dengan tanggal bayar terbaru.
    if (kind === "salary" && pages.length > 1) {
      const allYears = pages.join("\n").match(/\b20\d{2}\b/g) || [];
      const hintYear = allYears.sort((x, y) => allYears.filter((v) => v === y).length - allYears.filter((v) => v === x).length)[0];
      const per = pages.map((t) => extractDocumentFields(kind, t, hintYear)).filter((r) => r.status !== "needs_ocr");
      const best = [...per].sort((a, b) => String(b.fields.payment_date ?? "").localeCompare(String(a.fields.payment_date ?? "")) || b.confidence - a.confidence)[0];
      // Gaji bersih per bulan dari tiap halaman (tanggal bayar -> bulan), dipakai untuk konsistensi pendapatan.
      const byMonth = new Map<string, number>();
      for (const r of per) { const d = String(r.fields.payment_date ?? ""); const m = /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : String(r.fields.period_month ?? ""); const n = r.fields.net; if (/^\d{4}-\d{2}$/.test(m) && typeof n === "number" && n > 0) byMonth.set(m, n); }
      const net_series = [...byMonth].sort((x, y) => x[0].localeCompare(y[0])).map(([m, n]) => m + ":" + n).join(";");
      if (best) return { hash, ...best, fields: { ...best.fields, ...(byMonth.size > 1 ? { net_series } : {}) } };
    }
    return { hash, ...extractDocumentFields(kind, pages.join("\n")) };
  } finally {
    await task.destroy();
  }
}
