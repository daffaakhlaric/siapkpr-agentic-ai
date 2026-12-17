// Alur KPR dari portal rumah (demo Bank BRI): katalog contoh, simulasi KPR, dan bentuk status percakapan. Fungsi murni, tanpa database.
// Semua nama proyek, harga, promo, dan angka di sini ilustrasi untuk demo; bukan penawaran resmi bank.

import type { PortalBank } from "../portal-bank";
export type Listing = { code: string; name: string; cluster: string; lb: number; lt: number; kt: number; km: number; price: number; developer: string; promos: string[] };

export const LISTINGS: Listing[] = [
  { code: "KI-0181", name: "Kirana Residence", cluster: "Cluster Arumdalu", lb: 100, lt: 120, kt: 3, km: 2, price: 750_000_000, developer: "PT Kirana Land", promos: ["Subsidi BPHTB 50%","Cashback Rp 25 juta"] },
  { code: "NI-0188", name: "Taman Nirwana", cluster: "Cluster Sakura", lb: 90, lt: 105, kt: 3, km: 2, price: 650_000_000, developer: "PT Nirwana Graha", promos: ["Gratis biaya KPR & notaris"] },
  { code: "LA-0195", name: "Lavanya Park", cluster: "Cluster Orchid", lb: 110, lt: 128, kt: 4, km: 3, price: 950_000_000, developer: "PT Lavanya Properti", promos: ["Free AC 3 unit + kanopi"] },
  { code: "SA-0202", name: "Griya Samara", cluster: "Cluster Lotus", lb: 85, lt: 98, kt: 3, km: 2, price: 400_000_000, developer: "PT Samara Bangun", promos: ["Diskon 5% unit ready"] },
  { code: "AN-0209", name: "Puri Anggrek", cluster: "Tipe Melati", lb: 54, lt: 72, kt: 2, km: 1, price: 350_000_000, developer: "PT Anggrek Persada", promos: ["Promo KPR BRI","Subsidi BPHTB 50%"] },
  { code: "CE-0216", name: "Bumi Cendana", cluster: "Tipe 45", lb: 45, lt: 84, kt: 2, km: 1, price: 185_000_000, developer: "PT Cendana Asri", promos: ["Promo KPR BRI","Subsidi BPHTB 50%"] },
  { code: "HA-0223", name: "Harmoni Hills", cluster: "Cluster Edelweis", lb: 120, lt: 150, kt: 4, km: 3, price: 1000_000_000, developer: "PT Harmoni Land", promos: [] },
  { code: "SE-0230", name: "Sentosa Garden", cluster: "Cluster Kenari", lb: 70, lt: 90, kt: 3, km: 2, price: 500_000_000, developer: "PT Sentosa Jaya", promos: ["Promo KPR BRI","Subsidi BPHTB 50%"] },
  { code: "AR-0237", name: "Arunika Village", cluster: "Tipe Sora", lb: 105, lt: 120, kt: 3, km: 3, price: 850_000_000, developer: "PT Arunika Kreasi", promos: ["Promo KPR BRI","Subsidi BPHTB 50%"] },
];
/** Kode lama dari versi awal demo; tetap dikenali. */
const LEGACY: Record<string, string> = {
  "BRI-KIR-01": "KI-0181",
  "BRI-TNR-02": "NI-0188",
  "BRI-LVP-03": "LA-0195",
  "BRI-GSM-04": "SA-0202",
};
export const BANK_PROMOS = ["Bunga fix 4,75% selama 3 tahun", "Gratis biaya provisi untuk pengajuan lewat portal", "DP mulai 10% untuk rumah pertama"];
/** Kode rumah di portal: dua huruf dan empat angka, misalnya KI-0181 (boleh didahului "BRI"). */
export const LISTING_RE = /(?<![A-Z0-9])(?:(?:BRI|BTN)[-\s]?)?([A-Z]{2})[-\s]?(\d{4})(?!\d)/i;
const LEGACY_RE = /\bBRI[-\s]?([A-Z]{3})[-\s]?(\d{2})\b/i;

/** Kode rumah dari teks pesan ("... kode KI-0181"); null bila tidak ada atau tidak dikenal. */
export function listingFromText(text: string): Listing | null {
  const t = text || "";
  const m = LISTING_RE.exec(t);
  if (m) {
    const code = `${m[1].toUpperCase()}-${m[2]}`;
    const hit = LISTINGS.find((l) => l.code === code);
    if (hit) return hit;
  }
  const o = LEGACY_RE.exec(t);
  if (o) {
    const code = LEGACY[`BRI-${o[1].toUpperCase()}-${o[2]}`];
    return LISTINGS.find((l) => l.code === code) ?? null;
  }
  return null;
}
export const listingByCode = (code: string | undefined | null) => LISTINGS.find((l) => l.code === code) ?? null;

export const SIM = { dpPct: 0.1, tenorYears: 20, promoRate: 0.0475, promoYears: 3, floatRate: 0.11, adminFee: 1_500_000, insuranceRate: 0.0045 } as const;
/** Angsuran bulanan anuitas. */
export const pmt = (principal: number, annualRate: number, years: number) => {
  const i = annualRate / 12, n = years * 12;
  return (principal * i) / (1 - Math.pow(1 + i, -n));
};
export const DP_CHOICES = [10, 15, 20, 30], TENOR_CHOICES = [10, 15, 20, 25];
/** DP (%) dan tenor (tahun) yang dipilih di portal, dibaca dari pesan ("DP 15%, tenor 25 th"); selain pilihan yang ada diabaikan. */
export function simChoice(text: string): { dp?: number; tenor?: number } {
  const dp = Number(/\bDP\s*(\d{2})\s*%/i.exec(text || "")?.[1]), tenor = Number(/\btenor\s*(\d{2})\s*(?:th|tahun)/i.exec(text || "")?.[1]);
  return { dp: DP_CHOICES.includes(dp) ? dp : undefined, tenor: TENOR_CHOICES.includes(tenor) ? tenor : undefined };
}
export function simulate(price: number, dpPercent: number = SIM.dpPct * 100, tenorYears: number = SIM.tenorYears) {
  const dp = price * (dpPercent / 100), loan = price - dp;
  return { price, dpPercent, dp, loan, tenor: tenorYears, promoInstallment: pmt(loan, SIM.promoRate, tenorYears), floatInstallment: pmt(loan, SIM.floatRate, tenorYears) };
}

/** Hasil simulasi KPR yang dikirim ke nasabah di chat, disimpan di sistem (status portal dan profil properti). */
export type SimSnapshot = { code: string; price: number; dp_pct: number; dp: number; loan: number; tenor: number; promo_rate: number; promo_installment: number; float_rate: number; float_installment: number; saved_at: string };
export function simSnapshot(l: Listing, st: { dp?: number; tenor?: number } | undefined, now: Date): SimSnapshot {
  const s = simulate(l.price, st?.dp, st?.tenor);
  return { code: l.code, price: s.price, dp_pct: s.dpPercent, dp: Math.round(s.dp), loan: Math.round(s.loan), tenor: s.tenor, promo_rate: SIM.promoRate, promo_installment: Math.round(s.promoInstallment), float_rate: SIM.floatRate, float_installment: Math.round(s.floatInstallment), saved_at: now.toISOString() };
}
/** Batas DBR demo BRI: total cicilan per bulan (KPR dari simulasi + cicilan berjalan di SLIK) dibagi penghasilan bersih per bulan. */
export const DBR_MAX = 0.33;
export const DBR_STRESS_MAX = 0.4;

export const rp = (n: number) => "Rp " + Math.round(n).toLocaleString("id-ID");
export const short = (n: number) => (n >= 1e9 ? "Rp " + (n / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 2 }) + " M" : "Rp " + Math.round(n / 1e6).toLocaleString("id-ID") + " jt");

/** Tahap percakapan dari portal. Tahap KTP, SLIK, profil, dan dokumen mengikuti onboarding yang sudah ada; di sini hanya yang khusus KPR. */
export type PortalStage = "rumah" | "berjalan" | "penghasilan" | "dokumen" | "ditolak" | "persetujuan" | "sp3k" | "akad" | "selesai";
/** Preferensi nasabah yang dicatat agen selama menjelajah rumah. */
export type PortalPrefs = { area?: string; maxPrice?: number; minKt?: number; rejected: { code: string; reason?: string }[]; pendingSwitch?: string; /** rumah yang terakhir dibahas (hasil cari, banding, serupa); "kemahalan" merujuk ke sini */ lastShown?: string[] };
export type PortalState = {
  code: string;
  /** bank portal asal pengajuan; kosong = BRI (data lama) */
  bank?: PortalBank;
  /** pilihan DP (%) dan tenor (tahun) dari portal; bawaan 10% dan 20 tahun */
  dp?: number;
  tenor?: number;
  stage: PortalStage;
  prefs?: PortalPrefs;
  started_at: string;
  app_no?: string;
  applied_at?: string;
  /** simulasi KPR yang dikirim ke nasabah; dibekukan saat AJUKAN */
  sim?: SimSnapshot;
  /** hasil SLIK terburuk (Kol) dan alasan penutupan bila tidak layak */
  closed?: { reason: string; at: string };
  rac?: { at: string; checks: { label: string; value: string; ok: boolean }[]; passed: boolean };
  score?: { value: number; components: { label: string; value: number }[] };
  approval?: { status: "menunggu" | "disetujui" | "info" | "ditolak"; at?: string; by?: string; note?: string };
  sp3k_at?: string;
  accepted_at?: string;
  akad?: { slots: string[]; chosen?: string };
  done_at?: string;
  /** penghasilan bersih per bulan dari jawaban nasabah (juga disimpan ke profil di sistem) */
  income?: number;
  /** kelengkapan tujuh dokumen portal: id berkas -> "ada" (diterima) atau "lewati" */
  docs?: Record<string, "ada" | "lewati">;
  /** kontak HRD yang ditulis nasabah */
  hrd?: string;
  /** berkas yang menunggu jawaban nomor dokumennya */
  pending_file?: { path: string; name: string };
  /** Berkas berikutnya yang belum dikenali; ditanyakan satu per satu setelah berkas yang menunggu dijawab. */
  queue?: { path: string; name: string }[];
  /** Jumlah berkas per dokumen (rekening koran dan slip gaji bisa banyak file) dan waktu berkas terakhir masuk; balasan dikirim sekali setelah nasabah berhenti mengirim. */
  docs_count?: Record<string, number>;
  docs_touch_at?: string;
  docs_done_at?: string;
};

/** Tujuh dokumen yang diminta di alur portal, urut sama dengan skenario prototipe. */
export const PORTAL_DOC_SLOTS = [
  { id: "kk", label: "Kartu Keluarga" },
  { id: "pasangan", label: "KTP pasangan & buku nikah" },
  { id: "npwp", label: "NPWP" },
  { id: "slip", label: "Slip gaji 3 bulan terakhir" },
  { id: "rekening", label: "Rekening koran 6 bulan" },
  { id: "skk", label: "Surat keterangan kerja" },
  { id: "hrd", label: "Kontak HRD (nama, email, telepon)" },
] as const;
