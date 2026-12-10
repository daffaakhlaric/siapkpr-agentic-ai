import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { StatementInput } from "./statement";
export async function renderStatement(v: StatementInput) {
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(
    await readFile(path.join(process.cwd(), "public/brand/siapkpr-logo.png")),
  );
  const width = 595.28,
    height = 841.89,
    left = 48,
    right = width - 48,
    content = right - left;
  let page = doc.addPage([width, height]),
    y = height - 100;
  const safe = (s: string) =>
    s
      .replace(/[\u2010-\u2015]/g, "-")
      .replace(/\u00a0/g, " ")
      .replace(/[^\x20-\x7e\xa0-\xff\n]/g, "?");
  function lines(text: string, size = 10, b = false, max = content) {
    const f = b ? bold : font;
    return safe(text)
      .split("\n")
      .flatMap((par) => {
        const out: string[] = [];
        let line = "";
        for (const word of par.split(/\s+/)) {
          if (f.widthOfTextAtSize(word, size) > max) {
            if (line) {
              out.push(line);
              line = "";
            }
            let part = "";
            for (const ch of word) {
              if (f.widthOfTextAtSize(part + ch, size) > max) {
                out.push(part);
                part = "";
              }
              part += ch;
            }
            line = part;
            continue;
          }
          if (line && f.widthOfTextAtSize(line + " " + word, size) > max) {
            out.push(line);
            line = word;
          } else line += (line ? " " : "") + word;
        }
        out.push(line);
        return out;
      });
  }
  function header() {
    page.drawImage(logo, { x: left, y: height - 66, width: 153, height: 32 });
    page.drawText("DRAF - BELUM DITANDATANGANI", {
      x: right - 182,
      y: height - 50,
      size: 8,
      font: bold,
      color: rgb(0.4, 0.45, 0.45),
    });
    page.drawLine({
      start: { x: left, y: height - 79 },
      end: { x: right, y: height - 79 },
      color: rgb(0.85, 0.9, 0.9),
      thickness: 0.5,
    });
  }
  header();
  function next() {
    page = doc.addPage([width, height]);
    y = height - 100;
    header();
  }
  function ensure(h: number) {
    if (y - h < 82) next();
  }
  function paragraph(text: string, size = 10, b = false) {
    for (const line of lines(text, size, b)) {
      ensure(size * 1.5);
      page.drawText(line, {
        x: left,
        y,
        size,
        font: b ? bold : font,
        color: rgb(0.08, 0.14, 0.15),
      });
      y -= size * 1.5;
    }
    y -= 7;
  }
  function section(title: string) {
    ensure(40);
    paragraph(title, 12, true);
  }
  const money = (n: number) => "Rp " + Math.round(n).toLocaleString("id-ID");
  const date = (s: string) =>
    new Date(s + "T12:00:00+07:00").toLocaleDateString("id-ID", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Asia/Jakarta",
    });
  paragraph(
    "SURAT PERNYATAAN KESANGGUPAN MENGIKUTI PROGRAM MENABUNG",
    12,
    true,
  );
  paragraph(v.program, 11, true);
  paragraph(v.number, 10);
  y -= 8;
  paragraph("Saya, yang bertanda tangan di bawah ini:");
  for (const [k, value] of [
    ["Nama", v.name],
    ["Nomor Identitas (KTP)", v.nik],
    ["Alamat", v.address],
    ["Gaji per bulan", money(v.income)],
    ["Bekerja di", v.employer],
    ["Alamat perusahaan", v.employer_address],
    ["Periode bekerja", v.employment_period],
    ["Status karyawan", v.employment_status],
    ["Status perkawinan", v.marital_status],
    ["Nama program", v.program],
    ["Periode program", v.duration + " bulan, mulai " + date(v.start_date)],
    ["Bank / perumahan", v.bank + " / " + v.developer],
    [
      "Setoran bulanan",
      money(v.monthly_saving) + " setiap tanggal " + v.deposit_day,
    ],
    [
      "Target DP / tabungan awal",
      money(v.target_dp) + " / " + money(v.initial_savings),
    ],
  ])
    paragraph(k + ": " + value);
  section("Fasilitas kredit yang dimasukkan dalam program");
  if (!v.facilities.length)
    paragraph("Tidak ada fasilitas kredit yang dipilih untuk program ini.");
  for (const [i, f] of v.facilities.entries())
    paragraph(
      `${i + 1}. ${f.lender} | ${f.status}\nSaldo pelunasan: ${money(f.balance)}; cicilan bulanan: ${money(f.installment)}; target penyelesaian: bulan ke-${f.settlement_month}.`,
    );
  paragraph(
    `Menyatakan bersedia mengikuti ${v.program} di ${v.bank}, kerja sama antara PT. Melayani Sepenuh Hati (SiapKPR), ${v.bank}, dan ${v.developer}. Dengan ini saya menyanggupi untuk melaksanakan dan memenuhi pencapaian berikut:`,
  );
  next();
  section("Tahapan / Milestone Program");
  function tableHeader() {
    ensure(38);
    page.drawRectangle({
      x: left,
      y: y - 10,
      width: content,
      height: 25,
      color: rgb(0.92, 0.96, 0.95),
    });
    for (const [x, label] of [
      [left + 7, "Bulan"],
      [left + 52, "Tahapan / target"],
      [left + 355, "Status / catatan"],
    ] as const)
      page.drawText(label, { x, y, font: bold, size: 9 });
    y -= 28;
  }
  tableHeader();
  for (const m of v.milestones) {
    const tasks = lines(m.description, 9, false, 290),
      notes = lines("Belum diverifikasi. " + (m.notes || ""), 9, false, 130);
    const count = Math.max(tasks.length, notes.length);
    if (count * 15 + 12 < 600 && y - count * 15 - 12 < 82) {
      next();
      tableHeader();
    }
    for (let i = 0; i < count; i++) {
      if (y - 17 < 82) {
        next();
        tableHeader();
      }
      for (const [x, value] of [
        [left + 7, i === 0 ? String(m.month) : ""],
        [left + 52, tasks[i] || ""],
        [left + 355, notes[i] || ""],
      ] as const)
        page.drawText(value, { x, y, font, size: 9 });
      for (const x of [left, left + 45, left + 348, right])
        page.drawLine({
          start: { x, y: y + 11 },
          end: { x, y: y - 5 },
          color: rgb(0.85, 0.9, 0.9),
          thickness: 0.5,
        });
      y -= 15;
    }
    page.drawLine({
      start: { x: left, y: y + 8 },
      end: { x: right, y: y + 8 },
      color: rgb(0.85, 0.9, 0.9),
      thickness: 0.5,
    });
    y -= 12;
  }
  y -= 14;
  section("Pernyataan dan ketentuan");
  for (const clause of v.clauses.split(/\n\s*\n/)) paragraph("- " + clause);
  ensure(190);
  y -= 10;
  paragraph(v.city + ", " + date(v.statement_date));
  paragraph("Yang menyatakan,");
  y -= 35;
  paragraph("Meterai Rp 10.000", 9);
  y -= 35;
  paragraph(v.name, 10, true);
  paragraph("Tanggal tanda tangan: ____________________", 9);
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    p.drawLine({
      start: { x: left, y: 65 },
      end: { x: right, y: 65 },
      color: rgb(0.85, 0.9, 0.9),
      thickness: 0.5,
    });
    p.drawText("PT. MELAYANI SEPENUH HATI", {
      x: left,
      y: 49,
      font: bold,
      size: 9,
    });
    p.drawText(
      "18 Office Park Lt. 10 Unit A, Jl. TB Simatupang No. 18, Jakarta 12520",
      { x: left, y: 35, font, size: 7 },
    );
    p.drawText(`${i + 1} / ${pages.length}`, {
      x: right - 30,
      y: 49,
      font,
      size: 8,
    });
  });
  doc.setTitle("Draf Surat Pernyataan - " + v.number);
  doc.setCreator("SiapKPR");
  return doc.save();
}
