// Resume paket pengajuan (PDF) untuk admin: dibuat saat diunduh, dari data saat itu. Tidak dikirim otomatis.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { programRow } from "../program-summary";
import { readiness } from "./insights";
import { documentList, missingDocuments } from "./playbook-engine";
import { rupiah, tanggal } from "./text";
import { getSavingsSummary } from "./tools";
import type { Customer } from "./types";

/** Font bawaan PDF hanya mengenal Latin-1. */
const safe = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

export async function packagePdf(c: Customer, reference: string, today: string) {
  const r = readiness(c.state, today);
  const saving = getSavingsSummary(c, today);
  const row = programRow(c.state, { needsData: false, stage: "profiling", kolCurrent: null, docs: { missing: [] } }, today);
  const missing = missingDocuments(c, today, false);
  const verified = (c.state?.financial_documents || []).filter((d) => d.owner === "borrower" && d.status === "verified");
  const sections: [string, string[]][] = [
    ["Resume", [`Nama: ${c.name}`, `ID nasabah: ${reference}`, `Skor RAC: ${row.score ?? "belum lengkap"}`, `Kolektibilitas terburuk yang belum ditutup: ${row.kol ?? "tidak ada data"}`, saving ? `Tabungan DP: ${rupiah(saving.collected)} dari ${rupiah(saving.target)} (${saving.percent}%)` : "Tabungan DP: program tidak aktif"]],
    ["Checklist dokumen", [`Terverifikasi: ${verified.length} dokumen`, missing.length ? `Belum valid: ${documentList(missing)}` : "Tidak ada dokumen wajib yang kurang"]],
    ["Catatan risiko", r?.blockers.length ? r.blockers : ["Tidak ada penghalang dari data program"]],
  ];
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]),
    y = 790;
  const write = (text: string, size = 10, f = font) => {
    let line = "";
    const flush = () => {
      if (y < 60) {
        page = pdf.addPage([595, 842]);
        y = 790;
      }
      page.drawText(line, { x: 50, y, size, font: f, color: rgb(0.02, 0.24, 0.26) });
      y -= size * 1.6;
    };
    for (const word of safe(text).split(" ")) {
      if (line && f.widthOfTextAtSize(`${line} ${word}`, size) > 495) {
        flush();
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    flush();
  };
  write("Paket pengajuan KPR", 16, bold);
  write(`Disusun ${tanggal(today)} oleh SiapKPR. Keputusan tetap ada pada bank.`);
  for (const [title, lines] of sections) {
    y -= 8;
    write(title, 12, bold);
    for (const l of lines) write(l);
  }
  return pdf.save();
}
