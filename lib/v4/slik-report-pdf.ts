// Menggambar "Ringkasan Hasil SLIK" versi SiapKPR menjadi PDF A4 (pdf-lib + font tertanam). Perhitungan ada di slik-report.ts.
// Tanpa logo. NIK, nomor rekening, dan nomor fasilitas tidak dicetak: yang masuk hanya apa yang ada di SlikReport.
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { FONT_DATA } from "../fonts/font-data";
import { dateId, plain, rupiah, type ReportFacility, type SlikReport } from "./slik-report";

const W = 595.28, H = 841.89, MX = 42, TOP = 40, BOTTOM = 52;
const CW = W - MX * 2;
const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const C = { teal: "#087C80", dark: "#0B2E31", ink: "#10282A", muted: "#5B6F72", line: "#D5DEDF", red: "#B42318", pink: "#FDF1F0", yellow: "#8A5300", yellowBg: "#FDF0D5", chip: "#E6ECEC", tint: "#F2F8F8", amber: "#D68910", grey: "#A3B1B3", white: "#FFFFFF", tealChip: "#DDF1F1" };

export type TextBox = { page: number; x: number; top: number; w: number; h: number; text: string };
export type SlikPdf = { bytes: Uint8Array; pages: number; boxes: TextBox[]; size: [number, number] };
type Fonts = Record<"reg" | "semi" | "bold" | "xbold" | "mono" | "monoSemi" | "monoBold", PDFFont>;
type Style = { font?: keyof Fonts; size?: number; color?: string };

const b64 = (k: string) => Uint8Array.from(Buffer.from(FONT_DATA[k], "base64"));

export async function slikReportPdf(r: SlikReport): Promise<SlikPdf> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // subset: false supaya glif tidak rusak pada font statis hasil konversi.
  const f: Fonts = {
    reg: await pdf.embedFont(b64("plus-jakarta-sans-latin-400-normal"), { subset: false, features: { liga: false, clig: false, calt: false } }),
    semi: await pdf.embedFont(b64("plus-jakarta-sans-latin-600-normal"), { subset: false, features: { liga: false, clig: false, calt: false } }),
    bold: await pdf.embedFont(b64("plus-jakarta-sans-latin-700-normal"), { subset: false, features: { liga: false, clig: false, calt: false } }),
    xbold: await pdf.embedFont(b64("plus-jakarta-sans-latin-800-normal"), { subset: false, features: { liga: false, clig: false, calt: false } }),
    mono: await pdf.embedFont(b64("jetbrains-mono-latin-400-normal"), { subset: false, features: { liga: false, clig: false, calt: false } }),
    monoSemi: await pdf.embedFont(b64("jetbrains-mono-latin-600-normal"), { subset: false, features: { liga: false, clig: false, calt: false } }),
    monoBold: await pdf.embedFont(b64("jetbrains-mono-latin-700-normal"), { subset: false, features: { liga: false, clig: false, calt: false } }),
  };
  const sets = new Map<PDFFont, Set<number>>();
  const clean = (s: string, font: PDFFont) => {
    let set = sets.get(font);
    if (!set) { set = new Set(font.getCharacterSet()); sets.set(font, set); }
    return Array.from(s.replace(/[\r\n\t]+/g, " ")).map((ch) => (set!.has(ch.codePointAt(0)!) ? ch : "?")).join("");
  };

  const pages: PDFPage[] = [];
  const boxes: TextBox[] = [];
  let page!: PDFPage, y = TOP, section = "RINGKASAN HASIL PEMERIKSAAN KREDIT (SLIK)";
  const headerLeft = () => `SIAPKPR · ${section}`;

  const textWidth = (s: string, st: Style) => f[st.font ?? "reg"].widthOfTextAtSize(clean(s, f[st.font ?? "reg"]), st.size ?? 9);
  const wrap = (s: string, maxW: number, st: Style) => {
    const font = f[st.font ?? "reg"], size = st.size ?? 9, out: string[] = [];
    const w = (t: string) => font.widthOfTextAtSize(clean(t, font), size);
    for (const para of s.split("\n")) {
      let line = "";
      for (let word of para.split(/\s+/).filter(Boolean)) {
        while (w(word) > maxW) { // kata lebih panjang dari lebar kolom: potong per huruf
          let k = word.length; while (k > 1 && w(word.slice(0, k)) > maxW) k--;
          if (line) { out.push(line); line = ""; }
          out.push(word.slice(0, k)); word = word.slice(k);
        }
        const next = line ? `${line} ${word}` : word;
        if (line && w(next) > maxW) { out.push(line); line = word; } else line = next;
      }
      out.push(line);
    }
    return out;
  };
  const lh = (st: Style) => (st.size ?? 9) * ((st.size ?? 9) >= 18 ? 1.2 : 1.42);
  /** Menggambar satu baris dengan batas atas `top`; kotak teks dicatat untuk tes batas halaman. */
  const put = (s: string, x: number, top: number, st: Style = {}, align: "l" | "r" | "c" = "l", boxW = 0) => {
    const font = f[st.font ?? "reg"], size = st.size ?? 9, t = clean(s, font);
    if (!t) return 0;
    const w = font.widthOfTextAtSize(t, size);
    const px = align === "l" ? x : align === "r" ? x + boxW - w : x + (boxW - w) / 2;
    page.drawText(t, { x: px, y: H - top - size * 0.82, size, font, color: hex(st.color ?? C.ink) });
    boxes.push({ page: pages.length, x: px, top, w, h: size * 1.2, text: t });
    return w;
  };
  /** Paragraf berbungkus; mengembalikan tinggi yang dipakai. */
  const para = (s: string, x: number, top: number, maxW: number, st: Style = {}) => {
    const lines = wrap(s, maxW, st);
    lines.forEach((l, i) => put(l, x, top + i * lh(st), st));
    return lines.length * lh(st);
  };
  const paraH = (s: string, maxW: number, st: Style = {}) => wrap(s, maxW, st).length * lh(st);

  const rect = (x: number, top: number, w: number, h: number, o: { fill?: string; stroke?: string; r?: number; sw?: number } = {}) => {
    const r = Math.min(o.r ?? 0, w / 2, h / 2);
    const d = r > 0 ? `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z` : `M 0 0 H ${w} V ${h} H 0 Z`;
    page.drawSvgPath(d, { x, y: H - top, color: o.fill ? hex(o.fill) : undefined, borderColor: o.stroke ? hex(o.stroke) : undefined, borderWidth: o.stroke ? (o.sw ?? 0.7) : 0 });
  };
  const hline = (top: number, x1 = MX, x2 = W - MX, color = C.line, th = 0.7) => page.drawLine({ start: { x: x1, y: H - top }, end: { x: x2, y: H - top }, thickness: th, color: hex(color) });
  const chip = (s: string, x: number, top: number, fg: string, bg: string, st: Style = {}) => {
    const size = st.size ?? 7, font = st.font ?? "bold", w = textWidth(s, { font, size }) + 9;
    rect(x, top, w, size + 6, { fill: bg, r: 3 });
    put(s, x + 4.5, top + 3, { font, size, color: fg });
    return w;
  };

  function newPage() {
    page = pdf.addPage([W, H]);
    pages.push(page);
    put(headerLeft(), MX, TOP - 6, { font: "bold", size: 7.5, color: C.teal });
    if (pages.length === 1) {
      const nw = put(r.checkNo, W - MX - 220, TOP - 8, { font: "mono", size: 7.5 }, "r", 220);
      put("No. pengecekan", W - MX - 220 - nw - 5, TOP - 8, { size: 7.5, color: C.muted }, "r", 220);
      put(`Dicetak ${dateId(r.printDate)}`, W - MX - 140, TOP + 3, { size: 7.5, color: C.muted }, "r", 140);
    } else put(`${r.name} · ${r.checkNo}`, W - MX - 260, TOP - 8, { size: 7.5, color: C.muted }, "r", 260);
    hline(TOP + 15, MX, W - MX, C.teal, 1.6);
    y = TOP + 30;
  }
  const ensure = (h: number) => { if (y + h > H - BOTTOM) newPage(); };
  const gap = (n: number) => { y += n; };
  const label = (s: string, x: number, top: number, color = C.muted) => put(s.toUpperCase(), x, top, { font: "bold", size: 6.8, color });

  // ===== Halaman 1: ringkasan =====
  newPage();
  label("Untuk tim SiapKPR dan nasabah · Rahasia", MX, y - 6);
  gap(10);
  y += para(r.title, MX, y, CW, { font: "xbold", size: 25, color: C.ink }) + 2;
  y += para(r.lead, MX, y, CW, { size: 10.5, color: C.muted }) + 8;
  const meta: [string, string][] = [["Nama", r.name.toUpperCase()], ["Tanggal cek", dateId(r.checkDate)], ["Usia", r.age === null ? "-" : `${r.age} tahun`], ["Sumber", r.source]];
  meta.forEach(([k, v], i) => { const x = MX + (CW / 4) * i; label(k, x, y); para(v, x, y + 11, CW / 4 - 8, { font: "bold", size: 10 }); });
  y += 40;

  // blok gelap Kol
  const kolText = r.kol.headline, kolSub = r.kol.detail;
  const hhead = paraH(kolText, CW - 110, { font: "bold", size: 12.5 }), hsub = kolSub ? paraH(kolSub, CW - 110, { size: 8.8 }) : 0;
  const blockH = Math.max(74, 22 + hhead + hsub + 10);
  rect(MX, y, CW, blockH, { fill: C.dark, r: 10 });
  const kolColor = r.kol.now === null ? C.grey : r.kol.now >= 3 ? C.red : r.kol.now === 2 ? C.amber : C.teal;
  rect(MX + 16, y + 14, 56, 56, { fill: kolColor, r: 6 });
  put("KOL", MX + 16, y + 20, { font: "bold", size: 7, color: C.white }, "c", 56);
  put(r.kol.now === null ? "-" : String(r.kol.now), MX + 16, y + 29, { font: "xbold", size: 24, color: C.white }, "c", 56);
  put("SAAT INI", MX + 16, y + 58, { font: "bold", size: 6, color: C.white }, "c", 56);
  const tx = MX + 88, tw = CW - 104;
  let ty = y + 14;
  ty += para(kolText, tx, ty, tw, { font: "bold", size: 12.5, color: C.white }) + 3;
  if (kolSub) para(kolSub, tx, ty, tw, { size: 8.8, color: "#C8DADB" });
  y += blockH + 12;

  // empat angka
  const stats: [string, string, string][] = [
    ["Perlu diselesaikan", rupiah(r.totals.settle), `${r.totals.actionable} fasilitas`],
    ["Pokok tersisa", rupiah(r.totals.pokok), `dari plafon ${rupiah(r.totals.plafon)}`],
    ["Bunga + denda", rupiah(r.totals.bungaDenda), `bunga ${plain(r.totals.bunga)} · denda ${plain(r.totals.denda)}`],
    ["Cicilan berjalan", rupiah(r.totals.installment), `per bulan, ${r.totals.installmentCount} fasilitas`],
  ];
  const sw = CW / 4;
  rect(MX, y, CW, 56, { stroke: C.line, r: 8 });
  stats.forEach(([k, v, n], i) => {
    const x = MX + sw * i + 12;
    if (i) page.drawLine({ start: { x: MX + sw * i, y: H - y - 8 }, end: { x: MX + sw * i, y: H - y - 48 }, thickness: 0.6, color: hex(C.line) });
    label(k, x, y + 9);
    put(v, x, y + 21, { font: "xbold", size: 13.5 });
    put(n, x, y + 41, { size: 7.4, color: C.muted });
  });
  y += 70;

  // dua kolom: jalur dan gambaran
  const colGap = 14, lw = CW * 0.54 - colGap / 2, rw = CW - lw - colGap, rx = MX + lw + colGap;
  const MAXLIST = 6;
  const shown = r.repayOrder.slice(0, MAXLIST);
  const items = shown.map((o, i) => ({ n: i + 1, head: `${o.org}`, tail: ` · ${rupiah(o.total)}. ${o.reason}` }));
  const lx = MX + 14, lwi = lw - 28, numW = 14;
  let leftH = 14 + 9 + 6 + paraH(r.pathLabel, lwi, { font: "xbold", size: 13 }) + 5 + 6;
  const itemH = (it: { head: string; tail: string }) => paraH(it.head + it.tail, lwi - numW, { size: 8.8 }) + 3;
  if (r.repayOrder.length) {
    leftH += paraH("Urutan pelunasan, dari yang paling memberatkan:", lwi, { size: 8.8 }) + 3;
    for (const it of items) leftH += itemH(it);
    if (r.repayOrder.length > MAXLIST) leftH += paraH(`Dan ${r.repayOrder.length - MAXLIST} pinjaman lain; urutan lengkap mengikuti tabel di halaman berikutnya.`, lwi, { size: 8.3 }) + 3;
    leftH += paraH("Minta surat keterangan lunas dari tiap lembaga, lalu pemeriksaan SLIK ulang untuk memastikan status sudah diperbarui.", lwi - numW, { size: 8.8 }) + 3;
    leftH += paraH("Nominal pelunasan akhir mengikuti tagihan resmi lembaga, yang bisa berbeda dari angka SLIK karena bunga dan denda terus berjalan.", lwi, { size: 7.6 }) + 6;
  } else leftH += paraH(r.empty ? "Belum ada riwayat kredit, jadi langkah pertama adalah membangun kebiasaan menabung yang tercatat." : "Tidak ada pinjaman yang perlu diselesaikan. Tim membahas tujuan dan kemampuan bayar bersama nasabah.", lwi, { size: 8.8 }) + 6;
  const rightH = 14 + 9 + 4 + 18 + 12 + 3 * 15 + 8 + 14 + r.perLender.length * 15 + 12 + 9 + paraH(r.rpc, rw - 28, { size: 8.8 }) + 14;
  const boxH = Math.max(leftH, rightH);
  ensure(boxH);
  rect(MX, y, lw, boxH, { fill: C.tint, stroke: C.teal, r: 8, sw: 1 });
  label("Jalur yang disarankan", lx, y + 12, C.teal);
  let ly = y + 26;
  ly += para(r.pathLabel, lx, ly, lwi, { font: "xbold", size: 13 }) + 5;
  if (r.repayOrder.length) {
    ly += para("Urutan pelunasan, dari yang paling memberatkan:", lx, ly, lwi, { size: 8.8, color: C.muted }) + 3;
    for (const it of items) {
      put(`${it.n}.`, lx, ly, { size: 8.8 });
      const lines = wrap(it.head + it.tail, lwi - numW, { size: 8.8 });
      lines.forEach((l, i) => {
        if (i === 0) { const hw = Math.min(textWidth(it.head, { font: "bold", size: 8.8 }), textWidth(l, { size: 8.8 })); const headPart = l.startsWith(it.head) ? it.head : ""; put(headPart, lx + numW, ly, { font: "bold", size: 8.8 }); put(l.slice(headPart.length), lx + numW + (headPart ? hw : 0), ly, { size: 8.8 }); }
        else put(l, lx + numW, ly + i * lh({ size: 8.8 }), { size: 8.8 });
      });
      ly += lines.length * lh({ size: 8.8 }) + 3;
    }
    if (r.repayOrder.length > MAXLIST) ly += para(`Dan ${r.repayOrder.length - MAXLIST} pinjaman lain; urutan lengkap mengikuti tabel di halaman berikutnya.`, lx, ly, lwi, { size: 8.3, color: C.muted }) + 3;
    put(`${items.length + 1}.`, lx, ly, { size: 8.8 });
    ly += para("Minta surat keterangan lunas dari tiap lembaga, lalu pemeriksaan SLIK ulang untuk memastikan status sudah diperbarui.", lx + numW, ly, lwi - numW, { size: 8.8 }) + 3;
    para("Nominal pelunasan akhir mengikuti tagihan resmi lembaga, yang bisa berbeda dari angka SLIK karena bunga dan denda terus berjalan.", lx, ly, lwi, { size: 7.6, color: C.muted });
  } else para(r.empty ? "Belum ada riwayat kredit, jadi langkah pertama adalah membangun kebiasaan menabung yang tercatat." : "Tidak ada pinjaman yang perlu diselesaikan. Tim membahas tujuan dan kemampuan bayar bersama nasabah.", lx, ly, lwi, { size: 8.8 });

  rect(rx, y, rw, boxH, { stroke: C.line, r: 8 });
  const rxi = rx + 14, rwi = rw - 28;
  label("Gambaran fasilitas", rxi, y + 12);
  put(`${r.totals.facilities} fasilitas di ${r.totals.lenders} lembaga`, rxi, y + 25, { font: "xbold", size: 12 });
  const segs: [string, number, string][] = [["Lunas", r.statusCounts.lunas, C.grey], ["Hapus buku (macet)", r.statusCounts.hapus_buku, C.red], ["Aktif", r.statusCounts.aktif, C.amber], ["Lainnya", r.statusCounts.lain, C.muted]];
  const total = segs.reduce((a, s) => a + s[1], 0) || 1;
  let bx = rxi;
  for (const [, n, col] of segs) if (n) { const w = (rwi * n) / total; rect(bx, y + 46, w, 8, { fill: col }); bx += w; }
  let sy = y + 62;
  for (const [k, n, col] of segs.filter((s) => s[1] > 0)) { rect(rxi, sy + 2, 7, 7, { fill: col, r: 1.5 }); put(k, rxi + 12, sy, { size: 8.5 }); put(String(n), rxi, sy, { size: 8.5, font: "semi" }, "r", rwi); sy += 15; }
  sy += 6;
  hline(sy, rxi, rxi + rwi);
  label("Sisa kewajiban per jenis lembaga", rxi, sy + 8);
  sy += 22;
  for (const p of r.perLender) { put(p.label, rxi, sy, { size: 8.5 }); put(rupiah(p.total), rxi, sy, { font: "monoSemi", size: 8 }, "r", rwi); sy += 15; }
  sy += 2;
  hline(sy, rxi, rxi + rwi);
  label("Kemampuan bayar (RPC)", rxi, sy + 8);
  para(r.rpc, rxi, sy + 21, rwi, { size: 8.8 });
  y += boxH + 14;

  // ===== Skor SLIK dan kolektibilitas 5 tahun (sama dengan layar detail) =====
  if (!r.empty && r.score.score !== null) {
    section = "SKOR SLIK DAN RIWAYAT KOL";
    newPage();
    const sc = r.score;
    const scoreColor = (sc.score ?? 0) >= 80 ? C.teal : (sc.score ?? 0) >= 60 ? C.amber : C.red;
    put("Skor SLIK", MX, y, { font: "xbold", size: 13 });
    chip("sementara", MX + 66, y - 1, C.yellow, C.yellowBg, { size: 6.8 });
    y += 17;
    y += para("Dihitung otomatis dari kol saat ini dan kol terburuk tiap fasilitas. Rumus resmi masih draf, jadi angka ini gambaran awal.", MX, y, CW, { size: 8.4, color: C.muted }) + 8;
    const bad = sc.items.filter((i) => i.penalty > 0).sort((a, b) => b.penalty - a.penalty);
    const okCount = sc.items.length - bad.length;
    const MAXPEN = 10;
    const penRows = bad.slice(0, MAXPEN), moreBad = bad.length - penRows.length;
    const lx0 = MX + 14, numW0 = 104, px0 = lx0 + numW0 + 8, pw0 = CW - (px0 - MX) - 14, amtW = 36;
    const rowsH = penRows.map((i) => paraH(`${i.org} ${i.note}`, pw0 - amtW, { size: 8.4 }) + 4);
    let bodyH = rowsH.reduce((a, h) => a + h, 0);
    if (!penRows.length) bodyH += lh({ size: 8.4 }) + 4;
    if (moreBad > 0) bodyH += lh({ size: 8.2 }) + 4;
    if (okCount > 0 && bad.length > 0) bodyH += lh({ size: 8.2 }) + 4;
    const cardH = Math.max(78, bodyH + 24);
    ensure(cardH + 8);
    rect(MX, y, CW, cardH, { stroke: C.line, r: 8 });
    put(String(sc.score), lx0, y + 14, { font: "monoBold", size: 40, color: scoreColor }, "c", numW0);
    put("/ 100 · sementara", lx0, y + 14 + 50, { size: 7.6, color: C.muted }, "c", numW0);
    let py = y + 12;
    if (!penRows.length) { put("Tidak ada penalti: seluruh fasilitas lancar.", px0, py, { size: 8.4, color: C.muted }); py += lh({ size: 8.4 }) + 4; }
    penRows.forEach((it, i) => {
      const lines = wrap(`${it.org} ${it.note}`, pw0 - amtW, { size: 8.4 });
      lines.forEach((l, k) => {
        if (k === 0 && l.startsWith(it.org)) { const ow = textWidth(it.org, { font: "bold", size: 8.4 }); put(it.org, px0, py, { font: "bold", size: 8.4 }); put(l.slice(it.org.length), px0 + ow, py, { size: 8.4, color: C.muted }); }
        else put(l, px0, py + k * lh({ size: 8.4 }), { size: 8.4, color: k === 0 ? C.ink : C.muted });
      });
      put(`-${Math.round(it.penalty * 10) / 10}`.replace(".", ","), px0, py, { font: "monoBold", size: 8.4, color: C.red }, "r", pw0);
      py += rowsH[i];
    });
    if (moreBad > 0) { put(`Dan ${moreBad} fasilitas lain dengan penalti.`, px0, py, { size: 8.2, color: C.muted }); py += lh({ size: 8.2 }) + 4; }
    if (okCount > 0 && bad.length > 0) put(`${okCount} fasilitas lain lancar (tanpa penalti).`, px0, py, { size: 8.2, color: C.muted });
    y += cardH + 10;
    const calc = `Cara hitung. 100 − total penalti ${sc.totalPenalty ?? 0} = ${sc.rawScore ?? sc.score}${(sc.rawScore ?? 0) < 0 ? `. Skor dibatasi minimal 0 karena skala 0–100; penalti sudah melampaui batas.` : "."}`;
    const calcH = paraH(calc, CW - 28, { size: 8.6 }) + 14;
    ensure(calcH + 22);
    rect(MX, y, CW, calcH, { fill: C.tint, r: 6 });
    para(calc, MX + 14, y + 7, CW - 28, { size: 8.6 });
    y += calcH + 6;
    y += para("Per fasilitas, kol terburuk dan kol saat ini dihitung yang terbesar (bukan dijumlah).", MX, y, CW, { size: 7.6, color: C.muted }) + 16;

    // grid kol 5 tahun
    const MN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    const g = r.kolGrid, labW = 32, gcw = (CW - labW) / 12, ch = 17;
    const gridH = 20 + 14 + g.years.length * (ch + 3) + 8 + 16 + 40;
    ensure(gridH);
    put("Kolektibilitas per bulan, 5 tahun", MX, y, { font: "xbold", size: 13 });
    chip("sementara", MX + 205, y - 1, C.yellow, C.yellowBg, { size: 6.8 });
    y += 17;
    y += para("Sumber hanya memberi kol saat ini serta kol terburuk dan tanggalnya per fasilitas. Bulan tanpa data ditandai “?”, bukan dianggap lancar.", MX, y, CW, { size: 8.4, color: C.muted }) + 8;
    MN.forEach((m, i) => put(m, MX + labW + gcw * i, y, { size: 7.4, color: C.muted }, "c", gcw));
    y += 13;
    const kolFill: Record<number, [string, string]> = { 1: ["#0E6B4F", C.white], 2: ["#E3B52A", C.ink], 3: ["#E08A1E", C.ink], 4: ["#E2552B", C.white], 5: ["#C62828", C.white] };
    g.years.forEach((yr, yi) => {
      put(String(yr), MX, y + 4, { font: "bold", size: 8 });
      g.cells[yi].forEach((k, mi) => {
        const x = MX + labW + gcw * mi + 1.2, w = gcw - 2.4;
        if (k === null) { rect(x, y, w, ch, { fill: "#F4F6F6", r: 3 }); return; }
        if (k === "unknown") { rect(x, y, w, ch, { fill: "#E6F0EF", r: 3 }); put("?", x, y + 4.5, { font: "bold", size: 7.6, color: C.muted }, "c", w); return; }
        const [bg, fg] = kolFill[k] ?? kolFill[1];
        rect(x, y, w, ch, { fill: bg, r: 3 });
        put(`${k}${g.partial[yi][mi] ? "*" : ""}`, x, y + 4.5, { font: "bold", size: 7.6, color: fg }, "c", w);
      });
      y += ch + 3;
    });
    y += 6;
    let lgx = MX;
    for (const k of [1, 2, 3, 4, 5]) { rect(lgx, y + 1, 12, 8, { fill: kolFill[k][0], r: 2 }); put(`Kol ${k}`, lgx + 16, y, { size: 7.6 }); lgx += 52; }
    rect(lgx, y + 1, 12, 8, { fill: "#E6F0EF", r: 2 }); put("berjalan, kol tidak tersedia", lgx + 16, y, { size: 7.6 });
    y += 16;
    y += para("* kol terburuk dari fasilitas yang diketahui; ada fasilitas berjalan lain tanpa data kol bulan itu. Bulan mulai pinjaman hapus buku Kol 5 ditandai Kol 5 (asumsi petugas); bulan lain hanya dari data yang ada.", MX, y, CW, { size: 7.6, color: C.muted }) + 10;
  }

  // ===== Daftar fasilitas =====
  if (r.facilities.length) {
    section = "DAFTAR FASILITAS KREDIT";
    newPage();
    put("Semua fasilitas, yang perlu tindakan di atas", MX, y, { font: "xbold", size: 13 });
    gap(24);
    const cols: { k: string; w: number; align: "l" | "r" }[] = [
      { k: "NO", w: 24, align: "l" }, { k: "LEMBAGA DAN JENIS", w: 128, align: "l" }, { k: "STATUS", w: 58, align: "l" }, { k: "KOL", w: 36, align: "l" },
      { k: "JATUH TEMPO", w: 52, align: "l" }, { k: "POKOK", w: 60, align: "r" }, { k: "TOTAL TAGIHAN*", w: 66, align: "r" }, { k: "BUNGA", w: 38, align: "r" }, { k: "TINDAKAN", w: 49, align: "r" },
    ];
    const colX: number[] = []; cols.reduce((a, c) => (colX.push(a), a + c.w), MX);
    const drawHead = () => {
      ensure(32);
      cols.forEach((c, i) => { const s = c.k.toUpperCase(); const st: Style = { font: "bold", size: 6.2, color: C.muted }; if (c.align === "l") put(s, colX[i], y, st); else put(s, colX[i], y, st, "r", c.w - 4); });
      y += 12; hline(y, MX, W - MX, C.ink, 1); y += 1;
    };
    drawHead();
    const kolChip = (k: number | null, x: number, top: number) => { if (k === null) return put("-", x, top + 1, { size: 8 }); const [fg, bg] = k >= 3 ? [C.white, C.red] : k === 2 ? [C.yellow, C.yellowBg] : [C.teal, C.tealChip]; return chip(`Kol ${k}`, x, top, fg, bg, { size: 6.8 }); };
    const statusChip = (s: ReportFacility, x: number, top: number) => { const [fg, bg] = s.statusKey === "hapus_buku" ? [C.red, "#FCE3E0"] : s.statusKey === "aktif" ? [C.yellow, C.yellowBg] : [C.muted, C.chip]; return chip(s.status, x, top, fg, bg, { size: 6.6 }); };
    for (const fac of r.facilities) {
      const nameLines = wrap(fac.org, cols[1].w - 6, { font: "bold", size: 8.2 });
      const typeLines = wrap(fac.typeLabel, cols[1].w - 6, { size: 7.6 });
      const rowH = Math.max(nameLines.length * lh({ size: 8.2 }) + typeLines.length * lh({ size: 7.6 }) + 8, 24);
      if (y + rowH > H - BOTTOM) { newPage(); drawHead(); }
      if (fac.actionable) rect(MX, y, CW, rowH, { fill: C.pink });
      const ty0 = y + 4;
      put(String(fac.no), colX[0] + 2, ty0, { font: "semi", size: 8 });
      nameLines.forEach((l, i) => put(l, colX[1], ty0 + i * lh({ size: 8.2 }), { font: "bold", size: 8.2 }));
      typeLines.forEach((l, i) => put(l, colX[1], ty0 + nameLines.length * lh({ size: 8.2 }) + i * lh({ size: 7.6 }), { size: 7.6, color: C.muted }));
      statusChip(fac, colX[2], ty0 - 1);
      kolChip(fac.kolNow, colX[3], ty0 - 1);
      para(dateId(fac.end), colX[4], ty0, cols[4].w - 4, { size: 7.8 });
      put(plain(fac.pokok), colX[5], ty0, { font: "monoSemi", size: 7.6 }, "r", cols[5].w - 4);
      put(plain(fac.total), colX[6], ty0, { font: "monoSemi", size: 7.6 }, "r", cols[6].w - 4);
      put(fac.rate === null ? "-" : `${String(Math.round(fac.rate * 10) / 10).replace(".", ",")}%`, colX[7], ty0, { font: "mono", size: 7.4 }, "r", cols[7].w - 4);
      put(fac.action, colX[8], ty0, { font: fac.action === "Lunasi" ? "bold" : "reg", size: 7.8 }, "r", cols[8].w - 4);
      y += rowH;
      hline(y, MX, W - MX);
    }
    ensure(30);
    hline(y + 1, MX, W - MX, C.ink, 1);
    put("Total", colX[1], y + 7, { font: "bold", size: 8.5 });
    put(plain(r.facilities.reduce((a, x) => a + x.pokok, 0)), colX[5], y + 7, { font: "monoBold", size: 7.8 }, "r", cols[5].w - 4);
    put(plain(r.facilities.reduce((a, x) => a + x.total, 0)), colX[6], y + 7, { font: "monoBold", size: 7.8 }, "r", cols[6].w - 4);
    y += 24;
    y += para("*Total tagihan = pokok + tunggakan bunga + denda, sesuai baki debit pada detail fasilitas. No sesuai urutan dokumen SLIK.", MX, y, CW, { size: 7.4, color: C.muted }) + 12;

    // ===== Kartu detail =====
    if (r.actionable.length) {
      ensure(40);
      put("Detail fasilitas yang perlu diselesaikan", MX, y, { font: "xbold", size: 13 });
      y += 22;
      for (const fac of r.actionable) {
        const inner = CW - 28, colw = inner / 4;
        const cells: [string, string][] = [
          ["Masa pinjam", `${dateId(fac.start)} – ${dateId(fac.end)}`], ["Plafon awal", rupiah(fac.plafon)], ["Tunggakan bunga", rupiah(fac.bungaTunggak)], ["Denda", rupiah(fac.denda)],
          fac.macet ? ["Tanggal macet", dateId(fac.macet)] : fac.cicilan ? ["Cicilan", `${rupiah(fac.cicilan)} / bulan`] : ["Jatuh tempo", dateId(fac.end)],
          ["Frekuensi tunggakan", fac.freq === null ? "-" : `${fac.freq} kali`],
          ["Kol terburuk", fac.kolWorst === null ? "-" : `Kol ${fac.kolWorst}${fac.worstDate ? ` (${dateId(fac.worstDate)})` : ""}`],
          ["Restrukturisasi", (fac.restruk ?? 0) > 0 ? `${fac.restruk} kali${fac.restrukSince ? ` (sejak ${dateId(fac.restrukSince)})` : ""}` : "Belum pernah"],
        ];
        const cellH = (c: [string, string]) => 10 + paraH(c[1], colw - 8, { size: 8.6 });
        const row1 = Math.max(...cells.slice(0, 4).map(cellH)), row2 = Math.max(...cells.slice(4).map(cellH));
        const reasonH = paraH(fac.reason, inner - 20, { size: 8.4 }) + 12;
        const cardH = 14 + 22 + row1 + 6 + row2 + reasonH + 12;
        ensure(cardH + 8);
        rect(MX, y, CW, cardH, { stroke: C.line, r: 8 });
        const kcol = (fac.kolNow ?? 1) >= 3 ? [C.white, C.red] : (fac.kolNow ?? 1) === 2 ? [C.yellow, C.yellowBg] : [C.teal, C.tealChip];
        let hx = MX + 14;
        hx += chip(`Kol ${fac.kolNow ?? "-"}`, hx, y + 11, kcol[0], kcol[1], { size: 7 }) + 6;
        const nm = `${fac.no} · ${fac.org}`;
        const nmw = Math.min(textWidth(nm, { font: "bold", size: 10 }), inner - 120);
        put(wrap(nm, inner - 120, { font: "bold", size: 10 })[0], hx, y + 11.5, { font: "bold", size: 10 });
        statusChip(fac, hx + nmw + 8, y + 11);
        let cy = y + 36;
        [cells.slice(0, 4), cells.slice(4)].forEach((rowCells, ri) => {
          rowCells.forEach((c, i) => { const cx = MX + 14 + colw * i; put(c[0], cx, cy, { size: 7, color: C.muted }); para(c[1], cx, cy + 10, colw - 8, { size: 8.6 }); });
          cy += ri === 0 ? row1 + 6 : row2;
        });
        rect(MX + 12, cy + 2, CW - 24, reasonH - 2, { fill: "#F1F5F5", r: 5 });
        para(fac.reason, MX + 22, cy + 7, inner - 20, { size: 8.4 });
        y += cardH + 10;
      }
    }

    // ===== Fasilitas lunas dan aktif tanpa sisa =====
    if (r.clear.length) {
      section = "FASILITAS LUNAS DAN CATATAN";
      ensure(70);
      put("Fasilitas lunas dan aktif tanpa sisa", MX, y, { font: "xbold", size: 13 });
      y += 22;
      const cc = [{ k: "Lembaga", w: 170 }, { k: "Masa pinjam", w: 130 }, { k: "Plafon awal", w: 66 }, { k: "Status", w: 52 }, { k: "Riwayat terburuk", w: CW - 418 }];
      const cx: number[] = []; cc.reduce((a, c) => (cx.push(a), a + c.w), MX);
      const head = () => { ensure(30); cc.forEach((c, i) => label(c.k, cx[i], y)); y += 12; hline(y, MX, W - MX, C.ink, 1); y += 1; };
      head();
      for (const fac of r.clear) {
        const name = `${fac.no} · ${fac.org}`;
        const worst = fac.kolWorst === null ? "-" : `Kol ${fac.kolWorst}${fac.worstDate && fac.kolWorst > 1 ? ` (${dateId(fac.worstDate)})` : ""}${(fac.freq ?? 0) > 0 ? `, tunggakan ${fac.freq} kali` : ""}`;
        const nl = wrap(name, cc[0].w - 8, { size: 8.2 }), pl = wrap(`${dateId(fac.start)} – ${dateId(fac.end)}`, cc[1].w - 8, { size: 8 }), wl = wrap(worst, cc[4].w - 4, { size: 8 });
        const rowH = Math.max(nl.length, pl.length, wl.length) * lh({ size: 8.2 }) + 9;
        if (y + rowH > H - BOTTOM) { newPage(); head(); }
        const t0 = y + 4;
        nl.forEach((l, i) => put(l, cx[0], t0 + i * lh({ size: 8.2 }), { size: 8.2 }));
        pl.forEach((l, i) => put(l, cx[1], t0 + i * lh({ size: 8 }), { size: 8 }));
        put(plain(fac.plafon), cx[2], t0, { font: "monoSemi", size: 7.6 }, "r", cc[2].w - 6);
        statusChip(fac, cx[3], t0 - 1);
        wl.forEach((l, i) => put(l, cx[4], t0 + i * lh({ size: 8 }), { size: 8 }));
        y += rowH; hline(y);
      }
      y += 14;
    }
  }

  // ===== Catatan pemeriksaan data =====
  if (r.notes.length) {
    section = "FASILITAS LUNAS DAN CATATAN";
    const bw = CW - 28;
    const h = 36 + r.notes.reduce((a, n) => a + paraH(n, bw - 12, { size: 8.4 }) + 3, 0) + 6;
    ensure(h + 6);
    rect(MX, y, CW, h, { fill: "#FFF7E8", r: 6 });
    page.drawRectangle({ x: MX, y: H - y - h, width: 3, height: h, color: hex(C.amber) });
    put("Catatan pemeriksaan data", MX + 14, y + 8, { font: "xbold", size: 10 });
    let ny = y + 22;
    para("Perlu dicek tim sebelum hasil ini dipakai untuk keputusan:", MX + 14, ny, bw, { font: "bold", size: 8.4 });
    ny += 13;
    for (const n of r.notes) { put("•", MX + 14, ny, { size: 8.4 }); ny += para(n, MX + 26, ny, bw - 12, { size: 8.4 }) + 3; }
    y += h + 14;
  }

  // ===== Cara membaca =====
  const guide: [string, string][] = [
    ["Kol (kolektibilitas)", "Kol 1 lancar, Kol 2 dalam perhatian khusus, Kol 3 kurang lancar, Kol 4 diragukan, Kol 5 macet."],
    ["Hapus buku", "lembaga sudah menghapus pinjaman dari pembukuannya, tetapi kewajiban nasabah dan catatannya di SLIK tetap ada sampai diselesaikan."],
    ["Total tagihan", "pokok + tunggakan bunga + denda per tanggal cek. Tagihan resmi bisa lebih besar karena bunga dan denda terus berjalan."],
    ["Jalur yang disarankan", "dihitung dari aturan tetap SiapKPR (Kol 3–5 aktif atau hapus buku: pelunasan dulu), bukan keputusan bank."],
  ];
  const srcLine = `Sumber: dokumen daftar kredit hasil pemeriksaan SLIK melalui mitra pemeriksaan, tanggal cek ${dateId(r.checkDate)}, ${r.totals.facilities} fasilitas, tanpa filter.`;
  let gh = 24 + guide.reduce((a, [k, v]) => a + paraH(`${k}: ${v}`, CW - 16, { size: 8.4 }) + 2, 0) + paraH(srcLine, CW - 16, { size: 8.4 }) + 4;
  ensure(gh);
  put("Cara membaca laporan ini", MX, y, { font: "xbold", size: 11.5 });
  let gy = y + 20;
  for (const [k, v] of guide) {
    put("•", MX + 2, gy, { size: 8.4 });
    const lines = wrap(`${k}: ${v}`, CW - 16, { size: 8.4 });
    lines.forEach((l, i) => {
      if (i === 0 && l.startsWith(`${k}:`)) { const kw = textWidth(`${k}:`, { font: "bold", size: 8.4 }); put(`${k}:`, MX + 14, gy, { font: "bold", size: 8.4 }); put(l.slice(k.length + 1), MX + 14 + kw, gy, { size: 8.4 }); }
      else put(l, MX + 14, gy + i * lh({ size: 8.4 }), { size: 8.4 });
    });
    gy += lines.length * lh({ size: 8.4 }) + 2;
  }
  put("•", MX + 2, gy, { size: 8.4 });
  gy += para(srcLine, MX + 14, gy, CW - 16, { size: 8.4 }) + 4;
  y = gy + 8;

  // ===== Langkah berikutnya =====
  const next = "Tim SiapKPR menyusun rencana pelunasan bersama nasabah, lalu melengkapi data penghasilan untuk menghitung kemampuan bayar. Mengikuti program tidak menjamin KPR disetujui. Keputusan tetap di bank.";
  const nh = 16 + 10 + paraH(next, CW - 28, { size: 9.4 }) + 12;
  ensure(nh);
  rect(MX, y, CW, nh, { stroke: C.line, r: 8 });
  label("Langkah berikutnya", MX + 14, y + 10);
  para(next, MX + 14, y + 24, CW - 28, { size: 9.4 });
  y += nh + 6;

  // ===== Kaki halaman (setelah jumlah halaman diketahui) =====
  const pageCount = pages.length;
  pages.forEach((p, i) => {
    page = p;
    hline(H - BOTTOM + 14, MX, W - MX, C.line, 0.7);
    put("SiapKPR · Ringkasan pendukung, bukan pengganti dokumen SLIK resmi · Rahasia", MX, H - BOTTOM + 21, { size: 7.2, color: C.muted });
    put(`Halaman ${i + 1} dari ${pageCount}`, MX, H - BOTTOM + 21, { size: 7.2, color: C.muted }, "r", CW);
  });
  // catatan: put() memakai pages.length untuk nomor halaman kotak; koreksi untuk kotak kaki
  const footerBoxes = boxes.splice(boxes.length - pageCount * 2);
  footerBoxes.forEach((b, i) => boxes.push({ ...b, page: Math.floor(i / 2) + 1 }));

  pdf.setTitle(`Ringkasan Hasil SLIK ${r.checkNo}`);
  pdf.setAuthor("SiapKPR");
  pdf.setSubject("Ringkasan hasil pemeriksaan kredit (SLIK)");
  return { bytes: await pdf.save(), pages: pageCount, boxes, size: [W, H] };
}
