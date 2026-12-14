// SP3K ilustrasi untuk demo alur KPR dari portal rumah (Bank BRI). Bukan dokumen resmi bank; format resmi mengikuti templat bank.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import { FONT_DATA } from "../fonts/font-data";

export type Sp3kData = { number: string; date: string; validUntil: string; name: string; product: string; object: string; price: string; loan: string; tenor: string; rate: string; installment: string; provision: string; admin: string; insurance: string; developer: string; debtor?: [string, string][]; scoreLine?: string };

const b64 = (k: string) => Uint8Array.from(Buffer.from(FONT_DATA[k], "base64"));
export async function portalSp3kPdf(d: Sp3kData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const opts = { subset: false, features: { liga: false, clig: false, calt: false } };
  const reg = await pdf.embedFont(b64("plus-jakarta-sans-latin-400-normal"), opts);
  const bold = await pdf.embedFont(b64("plus-jakarta-sans-latin-700-normal"), opts);
  const page = pdf.addPage([595.28, 841.89]);
  const blue = rgb(0, 0.32, 0.6), ink = rgb(0.1, 0.12, 0.15), mute = rgb(0.4, 0.44, 0.5), line = rgb(0.85, 0.88, 0.92);
  const set = new Map<PDFFont, Set<number>>();
  const clean = (s: string, f: PDFFont) => { let c = set.get(f); if (!c) { c = new Set(f.getCharacterSet()); set.set(f, c); } return Array.from(s).map((ch) => (c!.has(ch.codePointAt(0)!) ? ch : "?")).join(""); };
  const text = (s: string, x: number, y: number, size: number, f: PDFFont, color = ink) => page.drawText(clean(s, f), { x, y, size, font: f, color });
  const center = (s: string, y: number, size: number, f: PDFFont, color = ink) => text(s, (595.28 - f.widthOfTextAtSize(clean(s, f), size)) / 2, y, size, f, color);
  page.drawRectangle({ x: 0, y: 800, width: 595.28, height: 42, color: blue });
  text("BANK BRI  ·  Kredit Pemilikan Rumah", 42, 816, 12, bold, rgb(1, 1, 1));
  center("SURAT PENEGASAN PERSETUJUAN PENYEDIAAN KREDIT", 760, 13, bold);
  center(`No. ${d.number}  ·  ${d.date}`, 742, 9.5, reg, mute);
  const rows: [string, string][] = [...(d.debtor ?? []), ["Debitur", d.name], ["Jenis kredit", d.product], ["Objek", d.object], ["Developer", d.developer], ["Harga rumah", d.price], ["Plafon kredit", d.loan], ["Jangka waktu", d.tenor], ["Suku bunga", d.rate], ["Angsuran tahun 1-3", d.installment], ["Biaya provisi", d.provision], ["Biaya administrasi", d.admin], ["Asuransi jiwa dan kebakaran (perkiraan)", d.insurance], ["Berlaku sampai", d.validUntil]];
  let y = 700;
  const step = rows.length > 15 ? 21 : 26;
  for (const [k, v] of rows) {
    text(k, 42, y, 10, reg, mute);
    text(v, 595.28 - 42 - bold.widthOfTextAtSize(clean(v, bold), 10), y, 10, bold);
    page.drawLine({ start: { x: 42, y: y - 7 }, end: { x: 553.28, y: y - 7 }, thickness: 0.5, color: line });
    y -= step;
  }
  if (d.scoreLine) text(d.scoreLine, 42, y - 4, 9.5, bold, blue);
  text("Dokumen ini contoh hasil pembuatan otomatis untuk demo. Angka berasal dari simulasi ilustrasi dan belum mengikat.", 42, y - 22, 8.5, reg, mute);
  text("Persetujuan akhir tetap pada pemutus kredit bank.", 42, y - 36, 8.5, reg, mute);
  text("Pemutus kredit", 400, y - 70, 9.5, reg, mute);
  page.drawLine({ start: { x: 400, y: y - 118 }, end: { x: 553, y: y - 118 }, thickness: 0.6, color: mute });
  text("Bank BRI (contoh)", 400, y - 130, 9, reg, mute);
  return pdf.save();
}
