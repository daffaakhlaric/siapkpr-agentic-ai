// SP3K ilustrasi untuk demo alur KPR dari portal rumah (Bank BRI). Bukan dokumen resmi bank; format resmi mengikuti templat bank.
// Dua halaman: ringkasan persetujuan, fasilitas, objek, biaya; lalu syarat akad, ketentuan, masa berlaku, dan tanda tangan.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, degrees, rgb, type PDFFont } from "pdf-lib";
import { FONT_DATA } from "../fonts/font-data";
import { BANKS, type PortalBank } from "./portal-bank";

export type Sp3kFee = [label: string, value: string, note?: string];
export type Sp3kData = {
  /** bank portal; kosong = BRI */
  bank?: PortalBank;
  number: string; date: string; validUntil: string; name: string; product: string; object: string; price: string; loan: string; tenor: string; rate: string; installment: string;
  provision: string; admin: string; insurance: string; developer: string; debtor?: [string, string][]; scoreLine?: string;
  /** Tambahan untuk templat dua halaman. Bila kosong, bagian terkait memakai nilai bawaan. */
  appNo?: string; appDate?: string; dp?: string; dpPct?: string; ltv?: string; unitSpec?: string; fees?: Sp3kFee[]; feesTotal?: string; floatInstallment?: string; autodebitDay?: number;
};

const W = 595.28, H = 841.89, M = 44, CW = W - M * 2;
const b64 = (k: string) => Uint8Array.from(Buffer.from(FONT_DATA[k], "base64"));

export async function portalSp3kPdf(d: Sp3kData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const opts = { subset: false, features: { liga: false, clig: false, calt: false } };
  const reg = await pdf.embedFont(b64("plus-jakarta-sans-latin-400-normal"), opts);
  const semi = await pdf.embedFont(b64("plus-jakarta-sans-latin-600-normal"), opts);
  const bold = await pdf.embedFont(b64("plus-jakarta-sans-latin-700-normal"), opts);
  const xbold = await pdf.embedFont(b64("plus-jakarta-sans-latin-800-normal"), opts);
  const mono = await pdf.embedFont(b64("jetbrains-mono-latin-400-normal"), opts);

  const bk = BANKS[d.bank ?? "bri"];
  const blue = rgb(...bk.color), orange = rgb(...bk.accent), ink = rgb(0.082, 0.137, 0.18), ink2 = rgb(0.2, 0.286, 0.353), mute = rgb(0.373, 0.431, 0.486), line = rgb(0.89, 0.91, 0.93), soft = rgb(0.957, 0.969, 0.98), white = rgb(1, 1, 1);

  const sets = new Map<PDFFont, Set<number>>();
  const clean = (s: string, f: PDFFont) => { let c = sets.get(f); if (!c) { c = new Set(f.getCharacterSet()); sets.set(f, c); } return Array.from(s).map((ch) => (c!.has(ch.codePointAt(0)!) ? ch : "?")).join(""); };
  const wid = (s: string, f: PDFFont, size: number) => f.widthOfTextAtSize(clean(s, f), size);
  const wrap = (s: string, f: PDFFont, size: number, maxW: number): string[] => {
    const out: string[] = [];
    for (const para of String(s).split("\n")) {
      let cur = "";
      for (const w of para.split(/\s+/).filter(Boolean)) {
        const t = cur ? cur + " " + w : w;
        if (wid(t, f, size) <= maxW || !cur) cur = t; else { out.push(cur); cur = w; }
      }
      out.push(cur);
    }
    return out;
  };

  const dv = (k: string) => d.debtor?.find(([a]) => a === k)?.[1] ?? "";
  const job = dv("Pekerjaan"), self = /wiraswasta|usaha|dagang|pedagang|pengusaha/i.test(job);
  const appNo = d.appNo ?? "-";
  const docId = d.number.replace(/^SP3K\//, "SPK-");
  const total = 2;

  const mk = (n: number) => {
    const page = pdf.addPage([W, H]);
    const Y = (t: number) => H - t; // koordinat dari atas halaman
    const text = (s: string, x: number, t: number, size: number, f: PDFFont, color = ink) => page.drawText(clean(s, f), { x, y: Y(t), size, font: f, color });
    const right = (s: string, xr: number, t: number, size: number, f: PDFFont, color = ink) => text(s, xr - wid(s, f, size), t, size, f, color);
    const center = (s: string, t: number, size: number, f: PDFFont, color = ink) => text(s, (W - wid(s, f, size)) / 2, t, size, f, color);
    const hline = (t: number, x1 = M, x2 = W - M, color = line, th = 0.6) => page.drawLine({ start: { x: x1, y: Y(t) }, end: { x: x2, y: Y(t) }, thickness: th, color });
    const para = (s: string, x: number, t: number, maxW: number, size: number, f: PDFFont, color = ink2, lh = size * 1.5) => { const ls = wrap(s, f, size, maxW); ls.forEach((l, i) => text(l, x, t + i * lh, size, f, color)); return t + ls.length * lh; };
    // watermark
    const wm = "CONTOH · DEMO", wmS = 74;
    page.drawText(clean(wm, xbold), { x: W / 2 - (wid(wm, xbold, wmS) / 2) * Math.cos(Math.PI * 32 / 180), y: H / 2 - (wid(wm, xbold, wmS) / 2) * Math.sin(Math.PI * 32 / 180), size: wmS, font: xbold, color: blue, opacity: 0.055, rotate: degrees(32) });
    // kop
    page.drawRectangle({ x: 0, y: Y(36), width: W, height: 36, color: blue });
    page.drawRectangle({ x: 0, y: Y(39), width: 150, height: 3, color: orange });
    text(bk.caps, M, 22, 12.5, xbold, white);
    text("Kredit Pemilikan Rumah", M + 62, 22, 9.5, reg, rgb(0.82, 0.9, 0.97));
    right(docId, W - M - 150, 22, 8, mono, rgb(0.82, 0.9, 0.97));
    page.drawRectangle({ x: W - M - 138, y: Y(29), width: 138, height: 17, color: rgb(0.992, 0.925, 0.875) });
    text("CONTOH · TIDAK BERLAKU", W - M - 138 + 8, 23.5, 7.5, xbold, rgb(0.706, 0.314, 0.043));
    // footer
    hline(H - 40, M, W - M);
    text("Dokumen contoh yang dibuat otomatis untuk demo. Bukan persetujuan kredit dan tidak mengikat. Data nasabah fiktif.", M, H - 28, 7, reg, mute);
    right(`Hal. ${n} / ${total}`, W - M, H - 28, 7.5, semi, mute);
    return { page, Y, text, right, center, hline, para };
  };

  const sectionTitle = (c: ReturnType<typeof mk>, num: string, title: string, x: number, t: number) => {
    c.page.drawCircle({ x: x + 8, y: c.Y(t - 3.5), size: 8, color: blue });
    c.text(num, x + 8 - wid(num, xbold, 8.5) / 2, t - 0.5, 8.5, xbold, white);
    c.text(title, x + 22, t, 10.5, xbold, ink);
    return t + 14;
  };
  const table = (c: ReturnType<typeof mk>, rows: [string, string][], x: number, t: number, w: number, size = 8.6) => {
    for (const [k, v] of rows) {
      const lw = w * 0.4, vw = w * 0.58;
      const ks = wrap(k, reg, size, lw), vs = wrap(v, bold, size, vw), n = Math.max(ks.length, vs.length), lh = size * 1.35;
      ks.forEach((l, i) => c.text(l, x, t + i * lh, size, reg, mute));
      vs.forEach((l, i) => c.right(l, x + w, t + i * lh, size, bold, ink));
      const bottom = t + (n - 1) * lh + 6.5;
      c.hline(bottom, x, x + w);
      t = bottom + 9.5;
    }
    return t;
  };

  // ---------- Halaman 1 ----------
  const p1 = mk(1);
  p1.center("SURAT PENEGASAN PERSETUJUAN", 72, 14.5, xbold);
  p1.center("PENYEDIAAN KREDIT (SP3K)", 90, 14.5, xbold);
  p1.center(`Nomor ${d.number}  ·  ${d.date}  ·  Perihal: Persetujuan Kredit Pemilikan Rumah`, 106, 8.5, reg, mute);

  let t = 134;
  p1.text("KEPADA YTH.", M, t, 7.5, bold, mute);
  p1.text("RUJUKAN PERMOHONAN", M + CW / 2 + 8, t, 7.5, bold, mute);
  let tl = t + 14;
  p1.text(d.name.toUpperCase(), M, tl, 11, xbold); tl += 14;
  const addr = dv("Alamat sesuai KTP");
  if (addr) tl = p1.para(addr, M, tl, CW / 2 - 8, 8.6, reg, ink2, 11.5);
  const sub = [dv("NIK") && `NIK ${dv("NIK")}`, job].filter(Boolean).join("  ·  ");
  if (sub) { p1.text(sub, M, tl + 1, 8, reg, mute); tl += 12; }
  let tr = t + 14;
  const refRows: [string, string][] = [["No. aplikasi", appNo], ["Tanggal permohonan", d.appDate ?? d.date], ["Kanal", "Portal Rumah · WhatsApp Jennie"]];
  for (const [k, v] of refRows) { p1.text(k, M + CW / 2 + 8, tr, 8.6, reg, mute); p1.right(v, W - M, tr, 8.6, bold); tr += 14; }
  t = Math.max(tl, tr) + 8;

  t = p1.para("Dengan hormat, menunjuk permohonan kredit Saudara tersebut di atas, kami beritahukan bahwa permohonan Kredit Pemilikan Rumah Saudara DISETUJUI dengan ketentuan dan syarat sebagai berikut.", M, t, CW, 9.2, reg, ink2, 13.5) + 8;

  // kotak ringkasan
  const kh = 52, kw = CW / 4;
  p1.page.drawRectangle({ x: M, y: p1.Y(t + kh), width: CW, height: kh, color: rgb(0.96, 0.976, 0.992), borderColor: rgb(0.81, 0.878, 0.945), borderWidth: 0.8 });
  const cells: [string, string, string][] = [
    ["PLAFON KREDIT", d.loan.replace(/\.000\.000$/, " jt"), d.ltv ? `LTV ${d.ltv} dari harga` : ""],
    ["JANGKA WAKTU", d.tenor, `${parseInt(d.tenor, 10) * 12 || ""} bulan`],
    ["SUKU BUNGA", (d.rate.match(/^[\d,]+%/) ?? [d.rate])[0], d.rate.replace(/^[\d,]+%\s*/, "")],
    ["ANGSURAN TH 1-3", d.installment, "per bulan · autodebet"],
  ];
  cells.forEach(([l, v, n], i) => {
    const x = M + i * kw + 10;
    if (i) p1.page.drawLine({ start: { x: M + i * kw, y: p1.Y(t + 8) }, end: { x: M + i * kw, y: p1.Y(t + kh - 8) }, thickness: 0.6, color: rgb(0.81, 0.878, 0.945) });
    p1.text(l, x, t + 13, 6.8, bold, mute);
    let size = 12.5; while (wid(v, xbold, size) > kw - 16 && size > 8) size -= 0.5;
    p1.text(v, x, t + 29, size, xbold, blue);
    if (n) p1.text(n, x, t + 42, 7, reg, mute);
  });
  t += kh + 18;

  // dua kolom: fasilitas & objek
  const colW = (CW - 24) / 2, xR = M + colW + 24;
  const t0 = sectionTitle(p1, "1", "Fasilitas kredit", M, t);
  sectionTitle(p1, "2", "Objek & agunan", xR, t);
  const fac: [string, string][] = [
    ["Jenis kredit", d.product], ["Tujuan", "Pembelian rumah tinggal pertama"], ["Plafon", d.loan], ["Jangka waktu", `${d.tenor} (${parseInt(d.tenor, 10) * 12 || ""} bulan)`], ["Suku bunga", d.rate], ["Angsuran th 1-3", d.installment],
    ...(d.floatInstallment ? [["Perkiraan angsuran bunga 11%", d.floatInstallment] as [string, string]] : []),
    ["Cara bayar", `Autodebet tgl ${d.autodebitDay ?? 10} tiap bulan`],
  ];
  const col: [string, string][] = [
    ["Objek", d.object], ...(d.unitSpec ? [["Luas", d.unitSpec] as [string, string]] : []), ["Developer", d.developer], ["Harga jual", d.price], [`Uang muka${d.dpPct ? ` (${d.dpPct})` : ""}`, d.dp ?? "-"], ["Bukti hak", "SHGB, dipecah & balik nama a.n. debitur"], ["Pengikatan", "Hak Tanggungan peringkat I"],
  ];
  const e1 = table(p1, fac, M, t0 + 6, colW), e2 = table(p1, col, xR, t0 + 6, colW);
  t = Math.max(e1, e2) + 6;

  // biaya
  t = sectionTitle(p1, "3", "Biaya-biaya yang menjadi beban debitur", M, t) + 6;
  const fees: Sp3kFee[] = d.fees ?? [["Biaya provisi", d.provision, "promo portal"], ["Biaya administrasi", d.admin], ["Asuransi jiwa dan kebakaran (perkiraan)", d.insurance]];
  for (const [k, v, n] of fees) {
    p1.text(k, M, t, 8.8, reg, mute);
    if (n) p1.text("· " + n, M + wid(k, reg, 8.8) + 5, t, 7.8, reg, rgb(0.54, 0.592, 0.639));
    p1.right(v, W - M, t, 8.8, bold);
    p1.hline(t + 6.5); t += 16;
  }
  if (d.feesTotal) {
    p1.hline(t - 4, M, W - M, ink, 1.2);
    p1.text("Total biaya (di luar uang muka)", M, t + 6, 9.2, xbold);
    p1.right(d.feesTotal, W - M, t + 6, 9.2, xbold);
    t += 22;
  }
  const noteTxt = `Biaya notaris, pengikatan, dan asuransi adalah perkiraan; jumlah final mengikuti tagihan notaris dan polis yang terbit.${d.dp ? ` Uang muka ${d.dp} dibayarkan langsung kepada developer.` : ""}`;
  const nl = wrap(noteTxt, reg, 7.8, CW - 20);
  p1.page.drawRectangle({ x: M, y: p1.Y(t + 8 + nl.length * 11), width: CW, height: nl.length * 11 + 10, color: soft });
  nl.forEach((l, i) => p1.text(l, M + 10, t + 8 + i * 11 - 1, 7.8, reg, mute));
  t += nl.length * 11 + 20;
  if (d.scoreLine) p1.text(d.scoreLine, M, t + 4, 8.6, bold, blue);

  // ---------- Halaman 2 ----------
  const p2 = mk(2);
  let u = 62;
  p2.text(`SP3K · Nomor ${d.number} · lanjutan`, M, u, 8.5, reg, mute);
  u += 22;
  u = sectionTitle(p2, "4", "Syarat yang harus dipenuhi sebelum akad kredit", M, u) + 4;
  const pre = [
    `Bukti pembayaran uang muka${d.dp ? " " + d.dp : ""} kepada developer.`,
    self ? "Surat keterangan usaha dari kelurahan atau Nomor Induk Berusaha (NIB)." : "Surat keterangan kerja terbaru dan slip gaji 3 bulan terakhir (asli).",
    "Rekening koran 6 bulan terakhir atas nama debitur.",
    "Membuka rekening angsuran dan menandatangani surat kuasa autodebet.",
    "Asli KTP, Kartu Keluarga, dan buku nikah diperlihatkan saat akad.",
    "Polis asuransi jiwa dan kebakaran dengan bank sebagai penerima manfaat (banker's clause).",
  ];
  for (const s of pre) {
    const ls = wrap(s, reg, 9, CW - 24);
    p2.page.drawRectangle({ x: M + 1, y: p2.Y(u + 2.5), width: 9, height: 9, borderColor: blue, borderWidth: 1.1 });
    ls.forEach((l, i) => p2.text(l, M + 22, u + i * 12, 9, reg, ink2));
    u += ls.length * 12 + 4; p2.hline(u - 2); u += 8;
  }
  u += 4;
  u = sectionTitle(p2, "5", "Ketentuan lain", M, u) + 4;
  const oth = [
    "Rumah digunakan sebagai tempat tinggal debitur dan tidak dialihkan atau disewakan tanpa persetujuan tertulis bank.",
    "Setelah masa bunga tetap berakhir, suku bunga mengikuti ketentuan bank yang berlaku dan angsuran dapat berubah.",
    "Pelunasan dipercepat sebagian atau seluruhnya dapat dilakukan sesuai ketentuan dan biaya yang berlaku di bank.",
    "Keterlambatan pembayaran angsuran dikenakan denda sesuai ketentuan bank.",
    "Debitur wajib memberitahukan perubahan alamat, pekerjaan, atau usaha kepada bank.",
  ];
  oth.forEach((s, i) => {
    const ls = wrap(s, reg, 9, CW - 24);
    p2.text(`${i + 1}.`, M + 2, u, 9, xbold, blue);
    ls.forEach((l, j) => p2.text(l, M + 22, u + j * 12, 9, reg, ink2));
    u += ls.length * 12 + 4; p2.hline(u - 2); u += 8;
  });
  u += 4;
  u = sectionTitle(p2, "6", "Masa berlaku", M, u) + 2;
  u = p2.para(`SP3K ini berlaku sampai ${d.validUntil}. Apabila sampai tanggal tersebut akad kredit belum dilaksanakan atau syarat pada butir 4 belum dipenuhi, persetujuan ini batal dengan sendirinya. Bank berhak meninjau kembali persetujuan apabila di kemudian hari diketahui data atau dokumen yang disampaikan tidak benar.`, M, u, CW, 9, reg, ink2, 13) + 8;
  u = sectionTitle(p2, "7", "Pernyataan persetujuan debitur", M, u) + 2;
  u = p2.para("Saya telah membaca, memahami, dan menyetujui seluruh ketentuan dan syarat dalam SP3K ini, termasuk besaran angsuran setelah masa bunga tetap berakhir yang mengikuti suku bunga yang berlaku di bank.", M, u, CW, 9, reg, ink2, 13) + 12;

  // tanda tangan
  const bw = (CW - 28) / 2, bh = 128;
  const sigY = Math.max(u + 10, 560);
  const box = (x: number, label: string, subtitle: string, name: string, role: string, ph: boolean, mid: (cx: number, cy: number) => void) => {
    p2.page.drawRectangle({ x, y: p2.Y(sigY + bh), width: bw, height: bh, borderColor: line, borderWidth: 0.9 });
    p2.text(label, x + 12, sigY + 16, 7.5, bold, mute);
    p2.text(subtitle, x + 12, sigY + 28, 7.8, reg, mute);
    mid(x + bw / 2, sigY + 66);
    p2.hline(sigY + bh - 26, x + 12, x + bw - 12, ink, 0.8);
    p2.text(name, x + 12, sigY + bh - 14, 9, ph ? reg : bold, ph ? rgb(0.54, 0.592, 0.639) : ink);
    p2.text(role, x + 12, sigY + bh - 4.5, 7.4, reg, mute);
  };
  const dashed = (cx: number, cy: number, w: number, h: number, label: string[]) => {
    p2.page.drawRectangle({ x: cx - w / 2, y: p2.Y(cy + h / 2), width: w, height: h, borderColor: rgb(0.72, 0.769, 0.812), borderWidth: 1, borderDashArray: [3, 2] });
    label.forEach((l, i) => p2.text(l, cx - wid(l, reg, 6.8) / 2, cy - (label.length - 1) * 4.5 + i * 9 + 2.5, 6.8, reg, rgb(0.54, 0.592, 0.639)));
  };
  box(M, "BANK", d.date, "[Nama pejabat pemutus]", "[Jabatan] · sesuai batas wewenang", true, (cx, cy) => dashed(cx, cy, 84, 58, ["QR verifikasi", "keaslian dokumen"]));
  box(M + bw + 28, "DEBITUR", "Menyetujui, tanggal ____________", d.name.toUpperCase(), "Debitur", false, (cx, cy) => dashed(cx, cy, 70, 46, ["Meterai", "Rp 10.000"]));

  const tem = `Tembusan: arsip bank · developer (${d.developer}) · notaris rekanan. Salinan digital dikirim ke nasabah lewat WhatsApp oleh Jennie, asisten AI SiapKPR, setelah ditandatangani pemutus.`;
  const tl2 = wrap(tem, reg, 7.8, CW - 20), ty = sigY + bh + 14;
  p2.page.drawRectangle({ x: M, y: p2.Y(ty + tl2.length * 11 + 8), width: CW, height: tl2.length * 11 + 8, color: soft });
  tl2.forEach((l, i) => p2.text(l, M + 10, ty + 11 + i * 11 - 1, 7.8, reg, mute));

  return pdf.save();
}
