// Cadangan baca KTP lokal (Tesseract) untuk demo portal bila OCR SkorPintar error. Tidak pernah menebak:
// bagian yang tidak terbaca tetap null, jadi nasabah diminta kirim ulang seperti jalur biasa. Tanggal lahir tidak diturunkan dari NIK.
import { tesseractOcr, type ProofOcr } from "./ocr";

export type KtpReading = { nik: string | null; name: string | null; dob: string | null };

// Huruf yang sering salah dibaca sebagai angka pada kolom NIK.
const DIGIT: Record<string, string> = { O: "0", o: "0", D: "0", Q: "0", I: "1", l: "1", "|": "1", i: "1", "!": "1", Z: "2", z: "2", S: "5", s: "5", b: "6", G: "6", T: "7", B: "8" };
const digitsOf = (s: string) => s.replace(/[OoDQIl|i!ZzSsbGTB]/g, (c) => DIGIT[c] ?? c).replace(/\D/g, "");
const MONTHS: Record<string, string> = { jan: "01", januari: "01", feb: "02", februari: "02", mar: "03", maret: "03", apr: "04", april: "04", mei: "05", jun: "06", juni: "06", jul: "07", juli: "07", agu: "08", agt: "08", agustus: "08", sep: "09", sept: "09", september: "09", okt: "10", oktober: "10", nov: "11", november: "11", des: "12", desember: "12" };

function validDate(y: number, m: number, d: number, today: Date) {
  if (y < 1920 || y > today.getUTCFullYear() - 15 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function findDob(line: string, today: Date): string | null {
  const l = line.replace(/[Oo]/g, "0");
  const num = /(\d{1,2})\s*[-/.,\s]\s*(\d{1,2})\s*[-/.,\s]\s*((?:19|20)\d{2})/.exec(l);
  if (num) { const r = validDate(Number(num[3]), Number(num[2]), Number(num[1]), today); if (r) return r; }
  const txt = /(\d{1,2})\s+([A-Za-z]{3,9})\s+((?:19|20)\d{2})/.exec(line);
  if (txt && MONTHS[txt[2].toLowerCase()]) { const r = validDate(Number(txt[3]), Number(MONTHS[txt[2].toLowerCase()]), Number(txt[1]), today); if (r) return r; }
  return null;
}

export function parseKtpText(text: string, today = new Date()): KtpReading {
  const lines = String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // NIK: baris berlabel NIK lebih dulu, lalu deret 16 digit di mana pun.
  let nik: string | null = null;
  for (const l of lines) {
    if (!/\bn\s*[il1]\s*k\b/i.test(l)) continue;
    const d = digitsOf(l.replace(/^.*?\bn\s*[il1]\s*k\b\s*[:;.\-]?/i, ""));
    if (d.length >= 16) { nik = d.slice(0, 16); break; }
  }
  if (!nik) nik = /\b(\d{16})\b/.exec(text.replace(/(\d)[\s.]+(?=\d)/g, "$1"))?.[1] ?? null;
  // Nama: baris "Nama : ..." (tanpa label bahasa lain). Hanya huruf, spasi, titik, koma, apostrof, tanda hubung.
  let name: string | null = null;
  for (const l of lines) {
    const m = /^\W*nama\b\s*[:;.\-]?\s*(.+)$/i.exec(l);
    if (!m) continue;
    const v = m[1].replace(/[^A-Za-z .,'\-]/g, " ").replace(/\s+/g, " ").trim();
    if (v.replace(/[^A-Za-z]/g, "").length >= 3) { name = v.toUpperCase(); break; }
  }
  // Tanggal lahir: baris "Tempat/Tgl Lahir", lalu baris sesudahnya bila tanggalnya terpotong ke baris lain.
  let dob: string | null = null;
  for (let i = 0; i < lines.length && !dob; i++) {
    if (!/lahir|tgl|tempat/i.test(lines[i])) continue;
    dob = findDob(lines[i], today) ?? (lines[i + 1] ? findDob(lines[i + 1], today) : null);
  }
  return { nik, name, dob };
}

/** Membaca foto KTP dengan Tesseract lokal. Gagal baca = semua null, tidak melempar. */
export async function readKtpLocal(bytes: Uint8Array, ocr: ProofOcr = tesseractOcr, today = new Date()): Promise<KtpReading> {
  try {
    const { text } = await ocr(bytes);
    return parseKtpText(text, today);
  } catch {
    return { nik: null, name: null, dob: null };
  }
}
