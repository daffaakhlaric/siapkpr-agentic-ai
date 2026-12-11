// Resume bulanan satu halaman untuk nasabah (Fase 4). Dibuat dari data saat dikirim.
// Aturan sama dengan salinan surat: nomor panjang disamarkan, tanpa nama kreditur, nominal utang, atau Kol.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { maskNumbers } from "./journey";
import { nextSteps } from "./next-steps";
import { missingDocuments, documentList } from "./playbook-engine";
import { rupiah, tanggal } from "./text";
import { getMilestoneStatus, getRescoreResult, getSavingsSummary, getStoStatus } from "./tools";
import type { Customer } from "./types";

/** Font bawaan PDF hanya mengenal Latin-1. */
const safe = (s: string) => maskNumbers(s).replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
const STATUS: Record<string, string> = { next: "berikutnya", rejected: "ditolak, kirim ulang buktinya", paid: "lunas", pending: "menunggu pemeriksaan", overdue: "terlambat", due: "belum dibayar", upcoming: "belum jatuh tempo" };

type Row = { month: number; due: string; total: number; status: string; tasks?: { kind?: string; done: boolean }[] };

/** Isi resume sebagai bagian berjudul; dipisah dari penggambaran supaya mudah diuji. */
export function resumeSections(c: Customer, today: string): [string, string[]][] {
  const sto = getStoStatus(c, today), saving = getSavingsSummary(c, today), debt = getMilestoneStatus(c, today);
  const rows: Row[] = ((sto?.rows ?? saving?.rows ?? debt?.rows ?? []) as unknown) as Row[];
  const month = today.slice(0, 7);
  const sections: [string, string[]][] = [];
  if (sto) sections.push(["Progres tabungan DP", [`Terkumpul ${rupiah(sto.collected)} dari target ${rupiah(sto.target ?? 0)} (${sto.percent}%)`, `Pinjaman yang sudah dilunasi: ${sto.settled} dari ${sto.facilities}`]]);
  else if (saving) sections.push(["Progres tabungan DP", [`Terkumpul ${rupiah(saving.collected)} dari target ${rupiah(saving.target)} (${saving.percent}%)`, `Sisa ${rupiah(saving.remaining)}`]]);
  else if (debt) sections.push(["Progres pelunasan", [`Tugas selesai ${debt.done} dari ${debt.total}, tersisa ${debt.remaining}`]]);
  const thisMonth = rows.filter((r) => r.due.startsWith(month));
  sections.push(["Pembayaran bulan ini", thisMonth.length ? thisMonth.map((r) => `Bulan ke-${r.month}: ${rupiah(r.total)}, jatuh tempo ${tanggal(r.due)}, ${STATUS[r.status] ?? r.status}`) : ["Tidak ada jatuh tempo bulan ini"]]);
  const tasks = rows.flatMap((r) => r.tasks ?? []);
  if (tasks.length) sections.push(["Tugas milestone", [`Selesai ${tasks.filter((t) => t.done).length} dari ${tasks.length}`]]);
  const missing = missingDocuments(c, today, true);
  sections.push(["Dokumen", missing.length ? [`Masih kurang: ${documentList(missing)}`] : ["Tidak ada dokumen wajib yang kurang"]]);
  const slik: string[] = [];
  if (c.bi_consent_expires) slik.push(c.bi_consent_expires.slice(0, 10) < today ? "Persetujuan pemeriksaan SLIK sudah berakhir dan perlu diperbarui" : `Persetujuan pemeriksaan SLIK berlaku sampai ${tanggal(c.bi_consent_expires)}`);
  const r = getRescoreResult(c);
  if (r) slik.push(`Arah skor terakhir: ${r.direction}`);
  sections.push(["Status SLIK ringkas", slik.length ? slik : ["Belum ada pembaruan"]]);
  // Tugas pelunasan disebut menurut surat pernyataan: nama kreditur tidak ikut ke PDF.
  const steps = nextSteps(c, today).map((x) => x.replace(/^(bulan ke-\d+): (?:melunasi|lunasi|pelunasan).*$/i, "$1: pelunasan pinjaman sesuai surat pernyataan, lampirkan bukti lunas"));
  sections.push(["Langkah bulan depan", steps.length ? steps.map((x) => x.charAt(0).toUpperCase() + x.slice(1)) : ["Lanjutkan jadwal program"]]);
  return sections;
}

export async function resumePdf(c: Customer, today: string) {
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
  write("Resume program bulanan", 16, bold);
  write(`${c.name} - disusun ${tanggal(today)} oleh SiapKPR`);
  for (const [title, lines] of resumeSections(c, today)) {
    y -= 6;
    write(title, 12, bold);
    for (const l of lines) write("- " + l);
  }
  y -= 8;
  write("Resume ini ringkasan program, bukan keputusan bank. Persetujuan KPR sepenuhnya wewenang bank.", 8);
  return pdf.save();
}
