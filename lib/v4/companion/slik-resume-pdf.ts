// Resume hasil SLIK satu halaman untuk prospek. Disamarkan seperti pesan teksnya: hanya jumlah dan jenis, tanpa nama kreditur, nominal, atau Kol.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { maskNumbers } from "../agent/journey";
import { tanggal } from "../agent/text";
import { PATH_LABEL, recommendPath, slikFacts, slikMessageVars } from "./recommend";

const safe = (s: string) => maskNumbers(s).replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

/** Isi resume sebagai bagian berjudul; dipisah dari penggambaran supaya mudah diuji. */
export function slikResumeSections(raw: unknown, today: string): [string, string[]][] {
  const f = slikFacts(raw, today), path = recommendPath(f), v = slikMessageVars(f, path);
  const hist = f.historyMonths === null ? "belum ada riwayat kredit tercatat" : f.historyMonths < 12 ? `${f.historyMonths} bulan (masih tipis)` : `${Math.floor(f.historyMonths / 12)} tahun ${f.historyMonths % 12} bulan`;
  return [
    ["Kondisi umum", [`Status: ${v.status}`, `Pinjaman aktif: ${v.aktif}`, `Pinjaman bermasalah: ${v.bermasalah}`, `Lama riwayat kredit: ${hist}`]],
    ["Artinya untuk KPR Kakak", [v.arti]],
    ["Jalur yang kami sarankan", [PATH_LABEL[path]]],
    ["Langkah berikutnya", ["Saya lanjut menanyakan beberapa data Kakak satu per satu lewat WhatsApp, lalu meminta dokumen pendukungnya.", "Setelah semuanya lengkap, tim kami menyiapkan surat pernyataan programnya.", "Rincian per pemberi pinjaman disampaikan tim kami langsung kepada Kakak."]],
  ];
}

export async function slikResumePdf(name: string, raw: unknown, today: string) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595, 842]);
  let y = 800;
  const write = (text: string, size = 10, f = font) => {
    let line = "";
    const flush = () => { page.drawText(line, { x: 50, y, size, font: f, color: rgb(0.02, 0.24, 0.26) }); y -= size * 1.55; };
    for (const word of safe(text).split(" ")) {
      if (line && f.widthOfTextAtSize(`${line} ${word}`, size) > 495) { flush(); line = word; } else line = line ? `${line} ${word}` : word;
    }
    flush();
  };
  write("Resume hasil pemeriksaan SLIK", 16, bold);
  write(`${name} - disusun ${tanggal(today)} oleh SiapKPR`);
  for (const [title, lines] of slikResumeSections(raw, today)) {
    y -= 6;
    write(title, 12, bold);
    for (const l of lines) write("- " + l);
  }
  y -= 8;
  write("Resume ini ringkasan, bukan keputusan bank. Persetujuan KPR sepenuhnya wewenang bank.", 8);
  return pdf.save();
}
