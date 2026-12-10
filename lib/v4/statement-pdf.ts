import { createHash } from "node:crypto";
import { parseStatementPages, STATEMENT_PARSER_ID } from "./statement-parser";
import { extractStatementMeta } from "./statement-meta";
export async function extractStatementPdf(bytes: Uint8Array) {
  if (bytes.length > 10 * 1024 * 1024) throw Error("PDF melebihi 10 MB");
  const hash = createHash("sha256").update(bytes).digest("hex");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const pdf = await task.promise;
  try {
    if (pdf.numPages > 100)
      throw Error("Maksimal 100 halaman per rekening koran");
    const pages: import("./statement-parser").StatementPage[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n),
        content = await page.getTextContent();
      const lines = new Map<number, import("./statement-parser").PdfItem[]>();
      for (const item of content.items)
        if ("str" in item && item.str.trim()) {
          const baseline=Math.round(item.transform[5]);
          const y=[...lines.keys()].find(v=>Math.abs(v-baseline)<=3)??baseline;
          const line = lines.get(y) || [];
          line.push({ x: item.transform[4], y, width:item.width, text: item.str });
          lines.set(y, line);
        }
      const text = [...lines.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([, line]) =>
          line
            .sort((a, b) => a.x - b.x)
            .map((v) => v.text)
            .join(" "),
        )
        .join("\n");
      if (text.length > 100000) throw Error("Teks halaman terlalu besar");
      pages.push({ page: n, text, rows:[...lines.entries()].sort((a,b)=>b[0]-a[0]).map(([y,items])=>({y,items:items.sort((a,b)=>a.x-b.x)})) });
    }
    // PDF pindaian (gambar tanpa lapisan teks): baca dengan OCR lokal. Hasil OCR bisa salah baca, jadi petugas wajib mencocokkan.
    let scanned = false;
    if (pages.reduce((n, p) => n + p.text.trim().length, 0) < 200) {
      // Hanya PDF yang berisi gambar halaman (hasil pindai) yang dibaca dengan OCR; PDF teks pendek tidak.
      const { OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
      for (let n = 1; n <= Math.min(pdf.numPages, 5) && !scanned; n++) {
        const ops = await (await pdf.getPage(n)).getOperatorList();
        scanned = ops.fnArray.some((fn: number) => fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject);
      }
    }
    if (scanned) {
      const { ocrStatementPages, OCR_PARSER_SUFFIX } = await import("./statement-ocr");
      const ocrPages = await ocrStatementPages(bytes);
      if (!ocrPages.length) throw Error("PDF pindaian ini tidak berisi tabel rekening koran yang bisa dikenali");
      const parsed = parseStatementPages(ocrPages);
      return {
        hash,
        parser: STATEMENT_PARSER_ID + OCR_PARSER_SUFFIX,
        pages: ocrPages.map(({ page, text }) => ({ page, text })),
        meta: extractStatementMeta(ocrPages),
        original: parsed.transactions,
        warning: ("Dibaca dengan OCR dari PDF pindaian: angka bisa salah baca. Cocokkan dengan dokumen asli. " + (parsed.warning || "")).trim(),
        periods: parsed.periods, unrecognized: parsed.unrecognized,
      };
    }
    const parsed = parseStatementPages(pages);
    return {
      hash,
      parser: STATEMENT_PARSER_ID,
      meta: extractStatementMeta(pages),
      pages,
      original: parsed.transactions,
      warning: parsed.warning,
      periods:parsed.periods,unrecognized:parsed.unrecognized,
    };
  } finally {
    await task.destroy();
  }
}
