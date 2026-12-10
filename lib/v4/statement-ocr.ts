// OCR lokal untuk rekening koran hasil pindai (PDF berisi gambar, tanpa lapisan teks).
// Berjalan sepenuhnya di server: halaman dirender, dibaca tesseract.js dengan data bahasa dari lib/ocr-data.
// Tidak ada data yang dikirim ke pihak luar. Hasil OCR bisa salah baca angka, jadi baris yang saldonya tidak cocok
// ditandai tidak dikenali oleh pengurai (tidak ditebak) dan petugas wajib mencocokkan dengan dokumen asli.
import path from "node:path";
import type { StatementPage } from "./statement-parser";

export const OCR_PARSER_SUFFIX = "+ocr-tesseract-v1";
/** Halaman dibaca dengan skala ini (1 = 72 dpi). 2,5 menjaga angka kecil tetap terbaca tanpa terlalu lambat. */
const SCALE = 2.5;
export const OCR_MAX_PAGES = 40;

type Progress = (done: number, total: number) => void;

/** Halaman yang tampak seperti tabel rekening koran: ada kata saldo dan debit/kredit. */
export const looksLikeStatement = (text: string) => {
  // Judul tabel sering rusak di OCR (latar berwarna), jadi andalkan isi: banyak baris berawalan tanggal dan nominal bergaya uang.
  const lines = text.split(/\r?\n/);
  const dated = lines.filter((l) => /^\W{0,2}\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.test(l.trim())).length;
  const money = (text.match(/\d{1,3}(?:[.,]\d{3})*[.,]\d{2}\b/g) || []).length;
  const summary = /saldo\s+(awal|akhir)|opening\s+balance/i.test(text);
  return money >= 3 && ((dated >= 1 && money >= 6) || (summary && money >= 3) || dated >= 3);
};

/** OCR semua halaman (urutan asli). */
export async function ocrAllPages(bytes: Uint8Array, onProgress?: Progress): Promise<StatementPage[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const { createWorker, PSM } = await import("tesseract.js");
  const sharp = (await import("sharp")).default;
  const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
  const pdf = await task.promise;
  const worker = await createWorker("eng", 1, { langPath: path.join(process.cwd(), "lib", "ocr-data"), gzip: false, cacheMethod: "none" });
  try {
    if (pdf.numPages > OCR_MAX_PAGES) throw Error(`PDF pindaian maksimal ${OCR_MAX_PAGES} halaman`);
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    const pages: StatementPage[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: SCALE });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: canvas.getContext("2d") as any, canvas: canvas as any, viewport }).promise;
      const png = canvas.toBuffer("image/png");
      let { data } = await worker.recognize(png);
      let raw = String(data.text || "");
      // Halaman dengan baris yang rantai salonya tidak konsisten dibaca ulang setelah praproses (abu-abu, kontras); ambil yang lebih baik.
      const q1 = pageQuality(raw);
      if (q1.bad > 0) {
        const pre = await sharp(png).grayscale().normalise().sharpen().png().toBuffer();
        const second = String((await worker.recognize(pre)).data.text || "");
        const q2 = pageQuality(second);
        if (q2.good - 2 * q2.bad > q1.good - 2 * q1.bad) raw = second;
      }
      data = { ...data, text: raw } as typeof data;
      const text = String(data.text || "").replace(/[ \t]+/g, " ").trim();
      page.cleanup();
      pages.push({ page: n, text });
      onProgress?.(n, pdf.numPages);
    }
    return pages;
  } finally {
    await worker.terminate();
    await task.destroy();
  }
}

/** OCR lalu hanya simpan halaman yang tampak seperti tabel rekening koran; KTP, KK, surat, dan halaman lain dilewati. */
export async function ocrStatementPages(bytes: Uint8Array, onProgress?: Progress): Promise<StatementPage[]> {
  return (await ocrAllPages(bytes, onProgress)).filter((p) => looksLikeStatement(p.text)).map((p) => ({ page: p.page, text: cleanOcrText(p.text), ocr: true }));
}

/** Rapikan salah baca OCR yang umum pada baris transaksi, tanpa mengubah nilai angka yang jelas. */
export function cleanOcrText(text: string): string {
  const en = /\d{1,3}(?:,\d{3})+\.\d{2}\b/.test(text);
  return text
    .split(/\r?\n/)
    .map((raw) => raw.trim())
    // Cap waktu cetak dokumen (mis. "06/29/2026 10:17:13 AM") bukan transaksi.
    .filter((l) => !/^\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}:\d{2}:\d{2}\s*(AM|PM)\s*$/i.test(l))
    .map((l) => {
      // Ringkasan bulan: koma terakhir pada nominal bergaya Inggris yang berkelompok ribuan adalah titik desimal.
      if (!/^\W{0,2}\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.test(l)) return en ? l.replace(/(\d{1,3}(?:,\d{3})+),(\d{2})(?!\d)/g, "$1.$2") : l;
      const toks = l.replace(/^\W{0,2}(?=\d)/, "").split(/\s+/);
      // Bersihkan hanya ekor baris (kolom nominal): empat token terakhir.
      const start = Math.max(1, toks.length - 5);
      for (let i = start; i < toks.length; i++) {
        let t = toks[i].replace(/^[‘’“”'"`$§+|_~¢]+|[‘’“”'"`|_~]+$/g, "");
        // "3,773,000,00" atau "0,00" pada halaman berformat Inggris: koma terakhir sebenarnya titik desimal.
        if (en && /^\d{1,3}(?:,\d{3})*,\d{2}$/.test(t)) t = t.replace(/,(\d{2})$/, ".$1");
        toks[i] = t;
      }
      // "8 487,952.40" -> "8,487,952.40": angka 1-3 digit terpisah spasi dari kelompok ribuan.
      for (let i = start; i < toks.length - 1; i++) {
        if (/^\d{1,3}$/.test(toks[i]) && /^\d{3}(?:,\d{3})*\.\d{2}$/.test(toks[i + 1]) && i >= toks.length - 4) {
          toks.splice(i, 2, toks[i] + "," + toks[i + 1]);
          break;
        }
      }
      // Token ekor yang hanya tanda baca (mis. ".") bukan nominal.
      while (toks.length > 1 && /^[^\w]+$/.test(toks[toks.length - 1])) toks.pop();
      return toks.join(" ");
    })
    .join("\n");
}

/** Mutu halaman: baris transaksi yang tiga nominal ujungnya utuh dan rantai salonya cocok (good) atau tidak (bad). */
export function pageQuality(text: string): { good: number; bad: number } {
  const money = /\d{1,3}(?:[.,]\d{3})*[.,]\d{2}/.source;
  const tail = new RegExp(`(${money})\s+(${money})\s+(${money})\s*$`);
  const num = (x: string) => Number(x.replace(/[.,](?=\d{3}\b)/g, "").replace(/[.,](\d{2})$/, ".$1"));
  let good = 0, bad = 0, prev: number | null = null;
  for (const l of cleanOcrText(text).split("\n")) {
    if (!/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.test(l)) continue;
    const m = tail.exec(l);
    if (!m) { bad++; prev = null; continue; }
    const [d, c, b] = [num(m[1]), num(m[2]), num(m[3])];
    if (prev !== null && Math.abs(prev - d + c - b) > 0.005) bad++; else good++;
    prev = b;
  }
  return { good, bad };
}
