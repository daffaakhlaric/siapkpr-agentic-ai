// Membaca data dokumen dari lapisan teks PDF (tanpa OCR), cara kerjanya sama seperti rekening koran.
// Berlaku untuk PDF digital. Foto atau pindaian (KTP/KK yang difoto) tidak punya lapisan teks: hasilnya "needs_ocr"
// dan petugas mengisi manual atau memakai OCR nanti.
/** Waktu revisi terakhir aturan baca dokumen. Dokumen PDF yang dibaca sebelum waktu ini dibaca ulang sekali otomatis. Naikkan setiap pembaca berubah. */
export const DOCUMENT_EXTRACTOR_REVISION = "2026-12-07T16:00:00Z";
export type ExtractKind = "employment" | "salary" | "ktp" | "kk";
export type ExtractResult = {
  status: "ok" | "partial" | "needs_ocr";
  fields: Record<string, string | number>;
  missing: string[];
  source: "pdf_text";
  confidence: number;
};

const MONTHS = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember"];
const clean = (s: string) => s.normalize("NFKC").replace(/ /g, " ").replace(/[ \t]+/g, " ");

export function parseDateId(s: string): string | null {
  const t = clean(s).trim().toLowerCase();
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /(\d{1,2})\s+([a-z]+)\s+(\d{4})/.exec(t);
  if (m && MONTHS.includes(m[2])) return `${m[3]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}
function parseIdr(s: string): number | null {
  const v = s.replace(/^Rp\.?\s*/i, "").replace(/\s/g, "");
  return /^\d{1,3}(\.\d{3})+(,00)?$|^\d+$/.test(v) ? Number(v.replace(/\.|,00$/g, "")) : null;
}
// Ambil nilai setelah label ("Nama : Budi"), sampai akhir baris.
function after(text: string, labels: RegExp): string | null {
  const m = new RegExp(`(?:${labels.source})\\s*[:：]\\s*([^\\n]+)`, "i").exec(text);
  return m ? m[1].trim() : null;
}
// Nominal setelah label pada baris yang sama, dengan atau tanpa titik dua ("Gaji Pokok  Rp 10.000.000", "Gaji Bersih : 12.500.000,00").
function moneyAfter(text: string, labels: RegExp): number | null {
  const m = new RegExp(`(?:${labels.source})[^\\n\\d]{0,40}?(?:Rp\\.?\\s*)?(\\d{1,3}(?:\\.\\d{3})+(?:,\\d{2})?|\\d{1,3}(?:,\\d{3})+(?:\\.\\d{2})?|\\d{4,})`, "i").exec(text);
  if (!m) return null;
  const raw = m[1];
  // Format Indonesia 12.500.000,00 atau format Inggris 12,500,000.00: buang desimal lalu pemisah ribuan.
  const v = (/,\d{3}/.test(raw) && !/\.\d{3}/.test(raw) ? raw.replace(/\.\d{2}$/, "") : raw.replace(/,\d{2}$/, "")).replace(/[.,]/g, "");
  return Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null;
}
// Nama perusahaan dari kop dokumen bila tidak ada label: baris pertama berawalan PT/CV/Perum/Koperasi.
const companyLine = (text: string) => text.split("\n").map((l) => l.trim().split(/\s+\|\s+/)[0].trim()).find((l) => /^(PT\.?|CV\.?|PERUM|PERSERO|KOPERASI|YAYASAN)\s+\S/i.test(l) && l.length <= 80) ?? null;
// Nilai setelah label di awal baris tanpa titik dua ("Nama   NASABAH CONTOH"). Ditolak bila sisa baris tampak seperti label lain atau angka.
function lineValue(text: string, label: RegExp): string | null {
  for (const line of text.split("\n")) {
    const m = new RegExp(`^\\s*(?:${label.source})\\s+(.+)$`, "i").exec(line.trim());
    if (m && !/[:：]/.test(m[1]) && !/^\d/.test(m[1].trim()) && !/^(karyawan|pegawai|perusahaan|id|nik|npwp|jabatan|bank)\b/i.test(m[1].trim())) return m[1].trim();
  }
  return null;
}
const maskNik = (n: string) => (n.length >= 6 ? n.slice(0, 2) + "•".repeat(n.length - 6) + n.slice(-4) : n);

const required: Record<ExtractKind, string[]> = {
  employment: ["employee", "employer", "position", "employee_status", "start_date"],
  salary: ["employee", "employer", "base", "net"],
  ktp: ["employee", "nik_masked", "birth_date", "address"],
  kk: ["family_head", "kk_number_masked", "member_count"],
};

/** hintYear: tahun dari dokumen lain (mis. halaman lain pada PDF yang sama) bila halaman ini tidak menyebut tahun. */
export function extractDocumentFields(kind: ExtractKind, rawText: string, hintYear?: string): ExtractResult {
  const text = clean(rawText);
  if (text.replace(/\s/g, "").length < 40) return { status: "needs_ocr", fields: {}, missing: required[kind], source: "pdf_text", confidence: 0 };
  const f: Record<string, string | number> = {};
  const set = (k: string, v: string | number | null) => { if (v !== null && v !== "") f[k] = v; };
  if (kind === "employment") {
    set("employee", after(text, /nama(?: karyawan| lengkap)?/));
    set("employer", after(text, /perusahaan|pemberi kerja|nama perusahaan/) ?? companyLine(text));
    set("position", after(text, /jabatan|posisi/));
    const st = after(text, /status(?: karyawan| kepegawaian| pekerjaan)?/);
    if (st) set("employee_status", /tetap|permanen/i.test(st) ? "permanent" : /kontrak|pkwt/i.test(st) ? "contract" : st);
    const d = after(text, /(?:tanggal |tgl\.? )?(?:mulai bekerja|bergabung|masuk kerja)/);
    set("start_date", d ? parseDateId(d) : null);
  } else if (kind === "salary") {
    set("employee", after(text, /nama(?: karyawan| pegawai)?/) ?? lineValue(text, /nama(?: karyawan| pegawai)?/));
    set("employer", after(text, /perusahaan|pemberi kerja/) ?? companyLine(text));
    const money = (re: RegExp) => { const v = after(text, re); return (v ? parseIdr(v) : null) ?? moneyAfter(text, re); };
    set("base", money(/gaji pokok|upah pokok|gaji dasar|basic salary|base salary/)); set("allowances", money(/total tunjangan|tunjangan/)); set("bonus", money(/bonus|insentif/));
    set("deductions", money(/total potongan|potongan|total deductions?|deductions?/)); set("net", money(/gaji bersih|penghasilan bersih|pendapatan bersih|gaji diterima|take home pay|thp|total diterima|jumlah diterima|jumlah dibayar|penerimaan bersih|net salary|net pay|net income|total pembayaran karyawan|total pembayaran gaji|total pembayaran|total penerimaan|jumlah(?! anggota)/));
    const pay = after(text, /tanggal (?:pembayaran|transfer|dibayar)|tgl\.? (?:bayar|transfer)/) ?? /(?:tanggal (?:pembayaran|transfer|dibayar)|tgl\.? (?:bayar|transfer))\s+([^\n]+)/i.exec(text)?.[1] ?? null;
    set("payment_date", pay ? parseDateId(pay) : null);
    // Bulan slip dari "PERIODE : Oktober [2026]" atau "periode September 2026"; tahun dari teks bila tidak disebut di baris itu.
    const mo = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus", "september", "oktober", "november", "desember"];
    const per = /periode\s*:?\s*([A-Za-z]+)(?:\s+(20\d{2}))?/i.exec(text);
    const mi = per ? mo.indexOf(per[1].toLowerCase()) : -1;
    if (mi >= 0) {
      const years = (text.match(/\b20\d{2}\b/g) || []);
      const common = years.sort((x, y) => years.filter((v) => v === y).length - years.filter((v) => v === x).length)[0];
      const yr = per![2] || common || hintYear;
      if (yr) set("period_month", yr + "-" + String(mi + 1).padStart(2, "0"));
    }
  } else if (kind === "ktp") {
    set("employee", after(text, /nama/));
    const nik = /\b(\d{16})\b/.exec(text.replace(/(\d)\s(?=\d)/g, "$1"))?.[1];
    set("nik_masked", nik ? maskNik(nik) : null);
    const ttl = after(text, /tempat\/?\s*tgl\.? lahir|tempat,? tanggal lahir|tgl\.? lahir/);
    set("birth_date", ttl ? parseDateId(ttl) : null);
    set("address", after(text, /alamat/));
  } else {
    set("family_head", after(text, /kepala keluarga/));
    const no = /(?:no\.?|nomor)\s*(?:kk)?\s*[:：]?\s*(\d{16})/i.exec(text)?.[1] ?? /\b(\d{16})\b/.exec(text)?.[1];
    set("kk_number_masked", no ? maskNik(no) : null);
    const rows = text.split("\n").filter((l) => /^\s*\d{1,2}\s+[A-Za-z]/.test(l) && /\b\d{16}\b/.test(l));
    set("member_count", rows.length || null);
  }
  const missing = required[kind].filter((k) => !(k in f));
  const confidence = Math.round(((required[kind].length - missing.length) / required[kind].length) * 100) / 100;
  return { status: missing.length ? "partial" : "ok", fields: f, missing, source: "pdf_text", confidence };
}
