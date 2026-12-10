import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Declaration } from "./declarations";
import type { Program } from "./engine";
import { stoDebtNumbers } from "./sto-sp";
/** chat: salinan untuk WhatsApp. Deret angka panjang disamarkan dan data kreditur (SLIK) tidak dicetak. */
export async function declarationPdf(d: Declaration, program?: Program, { chat = false }: { chat?: boolean } = {}) {
  if (d.type === "sto" && program) return stoPdf(d, program, chat);
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold),
    logo = await pdf.embedPng(
      await readFile(path.join(process.cwd(), "public/brand/siapkpr-logo.png")),
    );
  let page = pdf.addPage([595.28, 841.89]),
    y = 730;
  const safe = (s: string) =>
    s.replace(/[\u2010-\u2015]/g, "-").replace(/[^\x20-\x7e\xa0-\xff\n]/g, "?");
  function header() {
    page.drawImage(logo, {
      x: 48,
      y: 777,
      width: 153,
      height: (153 * logo.height) / logo.width,
    });
    page.drawText(
      d.template.legal_approved
        ? "BELUM DITANDATANGANI"
        : "DRAF TEMPLATE - REVIEW LEGAL DIPERLUKAN",
      { x: 260, y: 795, size: 7, font: bold, color: rgb(0.4, 0.4, 0.4) },
    );
    page.drawLine({
      start: { x: 48, y: 760 },
      end: { x: 547, y: 760 },
      thickness: 0.5,
      color: rgb(0.8, 0.88, 0.88),
    });
  }
  header();
  function fresh() {
    page = pdf.addPage([595.28, 841.89]);
    y = 730;
    header();
  }
  const mask = (s: string) => (chat ? s.replace(/\d(?:[ -]?\d){8,}/g, (m) => "**** " + m.replace(/\D/g, "").slice(-4)) : s);
  function line(text: string, b = false, size = 10) {
    for (const para of safe(mask(text)).split("\n")) {
      let current = "";
      const tokens = para.split(/\s+/).flatMap((word) => {
        const parts: string[] = [];
        let part = "";
        for (const char of word) {
          if (font.widthOfTextAtSize(part + char, size) > 480) {
            parts.push(part);
            part = "";
          }
          part += char;
        }
        parts.push(part);
        return parts;
      });
      for (const word of tokens) {
        if (
          font.widthOfTextAtSize(current + " " + word, size) > 490 &&
          current
        ) {
          draw(current);
          current = word;
        } else current += (current ? " " : "") + word;
      }
      draw(current);
    }
    y -= 6;
    function draw(v: string) {
      if (y < 85) fresh();
      page.drawText(v, {
        x: 48,
        y,
        size,
        font: b ? bold : font,
        color: rgb(0.06, 0.16, 0.18),
      });
      y -= size * 1.5;
    }
  }
  line(d.template.title.toUpperCase(), true, 13);
  line(
    "Versi template: " + d.template.version + " | Dokumen: " + d.id,
    false,
    8,
  );
  if (chat) line("Salinan untuk WhatsApp: nomor identitas disamarkan dan rincian kreditur tidak dicantumkan.", false, 8);
  line(
    d.template.legal_approved
      ? "Template memiliki referensi review: " + d.template.review_reference
      : "Naskah contoh untuk review. Bukan perjanjian final yang telah disahkan.",
    false,
    9,
  );
  const names: Record<string, string> = {
    name: "Nama nasabah",
    identity_reference: "Referensi identitas",
    spouse_name: "Nama pasangan",
    purpose: "Tujuan",
    city: "Kota",
    date: "Tanggal dokumen",
    retention: "Retensi data",
    recipients: "Penerima data",
    expires: "Berlaku sampai",
    notes: "Catatan",
    address: "Alamat identitas", birth_date:"Tanggal lahir", marital:"Status perkawinan", employer:"Pemberi kerja", employer_address:"Alamat pekerjaan", employment:"Status pekerjaan", tenure:"Masa kerja / tanggal mulai", income:"Penghasilan bulanan terverifikasi (Rp)",financial_status:"Status profil",
  };
  for (const [key, value] of Object.entries(d.fields))
    if (value) line((names[key] || key) + ": " + value);
  if(d.source_snapshot&&program&&!chat){
    line('Ringkasan kewajiban tersimpan (bukan kewajiban tambahan program)',true,11);
    for(const raw of d.source_snapshot.obligations){const o=raw as any;line(`${o.lender} | KOL ${o.kol} | Outstanding Rp ${Number(o.outstanding).toLocaleString('id-ID')} | ${o.closed?'Penutupan tercatat':'Belum ditutup'}`)}
    fresh();
  }
  line("Pernyataan", true, 11);
  line(
    d.template.body.replace(
      /\{\{\s*(\w+)\s*\}\}/g,
      (_, key) => d.fields[key] || "[BELUM DIISI]",
    ),
  );
  if (program) {
    line("Lampiran ketentuan program", true, 11);
    line(
      "Jenis: " +
        (program.kind === "saving" ? "Save to Own" : "Debt Recovery") +
        " | Status saat dokumen dibuat: " +
        program.status,
    );
    if (program.kind === "saving")
      line(
        "Properti: " +
          program.terms.property +
          " | Target DP: Rp " +
          program.terms.target.toLocaleString("id-ID") +
          " | Biaya platform: Rp " +
          program.terms.calculation.fee.toLocaleString("id-ID"),
      );
    if(program.kind==='debt'&&!chat){
      line('LOAN REPAYMENT PLAN - RENCANA PELUNASAN UTANG',true,11);
      line('Pembayaran terverifikasi tidak otomatis membuktikan fasilitas telah ditutup. Konfirmasi resmi kreditur tetap diperlukan.');
      for(const f of program.terms.facilities){line('Kreditur: '+f.lender+' | Pemilik: '+(f.owner==='co_borrower'?'Pasangan':'Debitur')+' | KOL '+f.kol,true);line('Fasilitas: '+f.id+' | Outstanding sumber: '+(f.outstanding==null?'Belum tersedia':'Rp '+f.outstanding.toLocaleString('id-ID')));line('Quote: Rp '+f.settlement.toLocaleString('id-ID')+' | Biaya tambahan: Rp '+(f.charges||0).toLocaleString('id-ID')+' | '+(f.quote_verified?'Terverifikasi petugas':'Belum terverifikasi'));line('Tanggal quote: '+(f.quote_date||'Belum tersedia')+' | Berlaku sampai: '+(f.quote_expires||'Belum tersedia')+' | Target: '+f.target);line('Bukti quote: '+f.quote, false,8)}
      line('Jadwal pembayaran terencana',true,11);
    }
    const widths=[34,74,176,135,80],headers=['No.','Target tanggal','Kewajiban','Bukti yang diperlukan','Status'];
    function tableRow(values:string[],heading=false){
      const cells=values.map((value,index)=>{const rows:string[]=[];let current='';for(const word of safe(value).split(/\s+/)){if(font.widthOfTextAtSize((current+' '+word).trim(),8)>widths[index]-12&&current){rows.push(current);current=word}else current+=(current?' ':'')+word}rows.push(current);return rows});
      const height=Math.max(...cells.map(c=>c.length))*11+14;
      if(y-height<90){fresh();tableRow(headers,true)}
      let x=48;
      cells.forEach((cell,index)=>{page.drawRectangle({x,y:y-height,width:widths[index],height,borderWidth:.5,borderColor:rgb(.8,.87,.87),...(heading?{color:rgb(.92,.97,.96)}:{})});cell.forEach((text,j)=>page.drawText(text,{x:x+6,y:y-13-j*11,size:8,font:heading?bold:font,color:rgb(.06,.16,.18)}));x+=widths[index]});y-=height;
    }
    tableRow(headers,true);
    for(const row of program.schedule){
      const snapshot=d.source_snapshot?.schedule.find((r:any)=>r.month===row.month&&r.facility===row.facility) as any;
      const status:Record<string,string>={upcoming:'Terjadwal',due:'Jatuh tempo',overdue:'Terlambat',completed:'Selesai',partial:'Sebagian',pending:'Menunggu verifikasi',planned:'Rencana'};
      tableRow([String(row.month),row.due,program.kind==='saving'?`Setoran DP Rp ${row.saving.toLocaleString('id-ID')}; biaya platform Rp ${row.fee.toLocaleString('id-ID')}`:`Pelunasan Rp ${row.debt.toLocaleString('id-ID')}; biaya Rp ${row.fee.toLocaleString('id-ID')}${row.facility&&!chat?'; fasilitas '+row.facility:''}`,snapshot?.evidence||'Bukti pembayaran dan verifikasi petugas',status[snapshot?.status]||'Belum tersedia']);
    }

  }
  if(d.source_snapshot&&program){fresh();line('Pernyataan dan penandatanganan',true,12);line(d.template.body.replace(/\{\{\s*(\w+)\s*\}\}/g,(_,key)=>d.fields[key]||'[BELUM DIISI]'));line('Area meterai apabila dipersyaratkan oleh template yang disetujui.');}
  if(program?.kind==='debt'){line('Asumsi: jumlah mengikuti quote dan biaya yang ditinjau; tidak ada diskon kreditur yang diasumsikan.');if(y<200)fresh();line('Review rencana oleh petugas: ____________________');line('Tanggal review / persetujuan: ____________________');}
  if (y < 240) fresh();
  y -= 15;
  line(d.fields.city + ", " + d.fields.date);
  line("Yang menyatakan,");
  y -= 65;
  line("________________________________");
  line(d.fields.name);
  if (d.type === "joint") {
    y -= 35;
    line("________________________________");
    line(d.fields.spouse_name || "Pasangan");
  }
  pdf.getPages().forEach((p, i) => {
    p.drawText("SIAPKPR | Dokumen privat | Tanda tangan diunggah terpisah", {
      x: 48,
      y: 45,
      size: 8,
      font,
    });
    p.drawText(`${i + 1} / ${pdf.getPageCount()}`, {
      x: 510,
      y: 45,
      size: 8,
      font,
    });
  });
  return pdf.save();
}

/* ---------- SP Save to Own terpadu (mengikuti contoh SP SiapKPR) ---------- */
const COMPANY = "PT. MELAYANI SEPENUH HATI";
const COMPANY_ADDRESS = "18 Office Park Lantai 10 Unit A, Jalan TB Simatupang Nomor 18, Kebagusan, Pasar Minggu, Jakarta 12520";
const maskLong = (s: string) => s.replace(/\d(?:[ -]?\d){8,}/g, (m) => "**** " + m.replace(/\D/g, "").slice(-4));

/** Baris identitas SP: [label, nilai]. Salinan chat menyamarkan NIK dan tidak mencantumkan baki debet. */
export function stoIdentityLines(d: Declaration, chat: boolean): [string, string][] {
  const f = d.fields;
  const debts = (f.debts || "")
    .split("\n")
    .filter(Boolean)
    // Salinan chat: tanpa nama kreditur dan baki debet, cukup nomor pinjaman sesuai SP.
    .map((l, i) => (chat ? `${i + 1}. Pinjaman ke-${i + 1}` : l))
    .join("\n");
  const rows: [string, string][] = [
    ["Nama", f.name],
    ["Nomor Identitas (KTP)", chat ? maskLong(f.identity_reference || "") : f.identity_reference],
    ["Alamat", f.address],
    ["Gaji yang diterima setiap bulan", f.salary],
    ["Bekerja di (nama perusahaan)", f.employer],
    ["Alamat perusahaan", f.employer_address],
    ["Periode bekerja", f.tenure],
    ["Status karyawan", f.employment],
    ["Utang yang harus diselesaikan", debts],
    ["Status menikah", f.marital],
    ["Nama program", f.program_name],
    ["Periode program", f.period],
  ];
  return rows.map(([k, v]) => [k, (v || "").trim() || "-"]);
}

/** Baris tabel milestone SP: satu baris per bulan, tugas bernomor. */
export function stoMilestoneLines(program: Program, { chat = false }: { chat?: boolean } = {}): { no: number; items: string[]; target: string }[] {
  const numbers = stoDebtNumbers(program);
  return (program.schedule as any[]).map((r) => ({
    no: r.month,
    target: `Bulan ke-${r.month}`,
    items: ((r.tasks || []) as { label: string; kind?: string; facility?: string }[]).map((t, i) => {
      const label = chat && t.kind === "debt" ? `Melunasi pinjaman ke-${numbers.get(t.facility || "") ?? "?"} dan melampirkan bukti bayar atau bukti lunas` : t.label;
      return `${i + 1}. ${label}`;
    }),
  }));
}

async function stoPdf(d: Declaration, program: Program, chat: boolean) {
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold),
    serif = await pdf.embedFont(StandardFonts.TimesRomanBold),
    logo = await pdf.embedPng(await readFile(path.join(process.cwd(), "public/brand/siapkpr-logo.png")));
  const W = 595.28, H = 841.89, L = 70, R = W - 70, ink = rgb(0.05, 0.05, 0.05);
  const safe = (s: string) => s.replace(/[‐-―]/g, "-").replace(/[☐]/g, "").replace(/[^\x20-\x7e\xa0-\xff\n]/g, "?");
  let page = pdf.addPage([W, H]);
  let y = 0;
  const frame = () => {
    page.drawImage(logo, { x: L, y: H - 95, width: 150, height: (150 * logo.height) / logo.width });
    const cw = serif.widthOfTextAtSize(COMPANY, 11);
    page.drawText(COMPANY, { x: (W - cw) / 2, y: 62, size: 11, font: serif, color: ink });
    const aw = font.widthOfTextAtSize(COMPANY_ADDRESS, 7.5);
    page.drawText(COMPANY_ADDRESS, { x: (W - aw) / 2, y: 48, size: 7.5, font, color: ink });
    y = H - 125;
  };
  frame();
  const newPage = () => { page = pdf.addPage([W, H]); frame(); };
  const wrap = (text: string, f = font, size = 10, width = R - L) => {
    const out: string[] = [];
    for (const para of safe(text).split("\n")) {
      let cur = "";
      for (const word of para.split(/\s+/)) {
        if (cur && f.widthOfTextAtSize(cur + " " + word, size) > width) { out.push(cur); cur = word; }
        else cur += (cur ? " " : "") + word;
      }
      out.push(cur);
    }
    return out;
  };
  const text = (s: string, { f = font, size = 10, x = L, width = R - L, center = false, gap = 4 } = {}) => {
    for (const ln of wrap(s, f, size, width)) {
      if (y < 95) newPage();
      const tx = center ? (W - f.widthOfTextAtSize(ln, size)) / 2 : x;
      page.drawText(ln, { x: tx, y, size, font: f, color: ink });
      y -= size * 1.35;
    }
    y -= gap;
  };

  const bank = (d.fields.bank || "").toUpperCase();
  text(`${d.template.title.toUpperCase()} ${bank}`.trim(), { f: bold, size: 12, center: true, width: R - L - 40, gap: 4 });
  if (d.fields.number) text(d.fields.number, { size: 11, center: true, gap: chat ? 4 : 14 });
  if (chat) text("Salinan untuk WhatsApp: nomor identitas disamarkan, nama kreditur dan baki debet tidak dicantumkan.", { size: 8, center: true, gap: 10 });
  text("Saya, yang bertanda tangan di bawah ini :", { gap: 8 });
  for (const [label, value] of stoIdentityLines(d, chat)) {
    const lines = wrap(value, font, 10, R - L - 190);
    if (y - lines.length * 13.5 < 95) newPage();
    page.drawText(safe(label), { x: L, y, size: 10, font: bold, color: ink });
    lines.forEach((ln, i) => page.drawText((i ? "  " : ": ") + ln, { x: L + 180, y: y - i * 13.5, size: 10, font, color: ink }));
    y -= lines.length * 13.5 + 4;
  }
  y -= 6;
  const body = d.template.body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => d.fields[k] || "[BELUM DIISI]");
  const [intro, clauses = ""] = body.split("[[MILESTONE]]");
  text(intro.trim(), { gap: 10 });

  // Tabel milestone: No | Tahapan / Milestone | Target Waktu | Status | Catatan
  const widths = [34, 250, 80, 46, R - L - 34 - 250 - 80 - 46];
  const cellLines = (s: string, w: number, f = font) => wrap(s, f, 9, w - 10);
  const row = (cells: string[], heading = false) => {
    const lines = cells.map((c, i) => cellLines(c, widths[i], heading ? bold : font));
    const h = Math.max(...lines.map((l) => l.length)) * 11.5 + 12;
    if (y - h < 95) { newPage(); if (!heading) row(["No.", "Tahapan / Milestone", "Target Waktu", "Status", "Catatan"], true); }
    let x = L;
    lines.forEach((ls, i) => {
      page.drawRectangle({ x, y: y - h, width: widths[i], height: h, borderWidth: 0.7, borderColor: ink });
      const top = heading || i === 1 ? y - 13 : y - h / 2 - ((ls.length - 1) * 11.5) / 2 - 3;
      ls.forEach((t, j) => page.drawText(t, { x: x + 5, y: top - j * 11.5, size: 9, font: heading ? bold : font, color: ink }));
      if (!heading && i === 3) page.drawRectangle({ x: x + widths[i] / 2 - 4, y: y - h / 2 - 4, width: 8, height: 8, borderWidth: 0.7, borderColor: ink });
      x += widths[i];
    });
    y -= h;
  };
  row(["No.", "Tahapan / Milestone", "Target Waktu", "Status", "Catatan"], true);
  for (const m of stoMilestoneLines(program, { chat })) row([String(m.no), m.items.join("\n"), m.target, "", ""]);
  y -= 16;

  for (const c of clauses.split("\n").map((s) => s.trim()).filter(Boolean)) {
    const s = c.replace(/^-\s*/, "");
    const lines = wrap(s, font, 10, R - L - 18);
    if (y - lines.length * 13.5 < 95) newPage();
    page.drawText("-", { x: L, y, size: 10, font, color: ink });
    lines.forEach((ln, i) => page.drawText(ln, { x: L + 18, y: y - i * 13.5, size: 10, font, color: ink }));
    y -= lines.length * 13.5 + 8;
  }
  if (y < 260) newPage();
  y -= 14;
  text("Yang Menyatakan,", { gap: 40 });
  text("Materai 10.000", { gap: 40 });
  text(`Nama: ${d.fields.name || ""}`, { gap: 2 });
  text("Tanggal:", { gap: 2 });
  return pdf.save();
}
