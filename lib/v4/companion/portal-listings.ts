// Alur KPR dari portal rumah (demo Bank BRI): katalog contoh, simulasi KPR, dan bentuk status percakapan. Fungsi murni, tanpa database.
// Semua nama proyek, harga, promo, dan angka di sini ilustrasi untuk demo; bukan penawaran resmi bank.

export type Listing = { code: string; name: string; cluster: string; lb: number; lt: number; kt: number; km: number; price: number; developer: string; promos: string[] };

export const LISTINGS: Listing[] = [
  { code: "BRI-KIR-01", name: "Kirana Residence", cluster: "Cluster Arumdalu", lb: 100, lt: 120, kt: 3, km: 2, price: 985_000_000, developer: "PT Kirana Land", promos: ["Subsidi BPHTB 50%", "Cashback Rp 25 juta"] },
  { code: "BRI-TNR-02", name: "Taman Nirwana", cluster: "Cluster Sakura", lb: 90, lt: 105, kt: 3, km: 2, price: 920_000_000, developer: "PT Nirwana Graha", promos: ["Gratis biaya KPR dan notaris"] },
  { code: "BRI-LVP-03", name: "Lavanya Park", cluster: "Cluster Orchid", lb: 110, lt: 128, kt: 4, km: 3, price: 1_050_000_000, developer: "PT Lavanya Properti", promos: ["Free AC 3 unit dan kanopi"] },
  { code: "BRI-GSM-04", name: "Griya Samara", cluster: "Cluster Lotus", lb: 85, lt: 98, kt: 3, km: 2, price: 870_000_000, developer: "PT Samara Bangun", promos: ["Diskon 5% unit ready"] },
];
export const BANK_PROMOS = ["Bunga fix 4,75% selama 3 tahun", "Gratis biaya provisi untuk pengajuan lewat portal", "DP mulai 10% untuk rumah pertama"];
export const LISTING_RE = /\bBRI[-\s]?([A-Z]{3})[-\s]?(\d{2})\b/i;

/** Kode rumah dari teks pesan ("... kode BRI-KIR-01"); null bila tidak ada atau tidak dikenal. */
export function listingFromText(text: string): Listing | null {
  const m = LISTING_RE.exec(text || "");
  if (!m) return null;
  const code = `BRI-${m[1].toUpperCase()}-${m[2]}`;
  return LISTINGS.find((l) => l.code === code) ?? null;
}
export const listingByCode = (code: string | undefined | null) => LISTINGS.find((l) => l.code === code) ?? null;

export const SIM = { dpPct: 0.1, tenorYears: 20, promoRate: 0.0475, promoYears: 3, floatRate: 0.11, adminFee: 1_500_000, insuranceRate: 0.0045 } as const;
/** Angsuran bulanan anuitas. */
export const pmt = (principal: number, annualRate: number, years: number) => {
  const i = annualRate / 12, n = years * 12;
  return (principal * i) / (1 - Math.pow(1 + i, -n));
};
export function simulate(price: number) {
  const dp = price * SIM.dpPct, loan = price - dp;
  return { price, dp, loan, tenor: SIM.tenorYears, promoInstallment: pmt(loan, SIM.promoRate, SIM.tenorYears), floatInstallment: pmt(loan, SIM.floatRate, SIM.tenorYears) };
}

export const rp = (n: number) => "Rp " + Math.round(n).toLocaleString("id-ID");
export const short = (n: number) => (n >= 1e9 ? "Rp " + (n / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 2 }) + " M" : "Rp " + Math.round(n / 1e6).toLocaleString("id-ID") + " jt");

/** Tahap percakapan dari portal. Tahap KTP, SLIK, profil, dan dokumen mengikuti onboarding yang sudah ada; di sini hanya yang khusus KPR. */
export type PortalStage = "rumah" | "berjalan" | "ditolak" | "persetujuan" | "sp3k" | "akad" | "selesai";
export type PortalState = {
  code: string;
  stage: PortalStage;
  started_at: string;
  app_no?: string;
  applied_at?: string;
  /** hasil SLIK terburuk (Kol) dan alasan penutupan bila tidak layak */
  closed?: { reason: string; at: string };
  rac?: { at: string; checks: { label: string; value: string; ok: boolean }[]; passed: boolean };
  score?: { value: number; components: { label: string; value: number }[] };
  approval?: { status: "menunggu" | "disetujui" | "info"; at?: string; by?: string; note?: string };
  sp3k_at?: string;
  accepted_at?: string;
  akad?: { slots: string[]; chosen?: string };
  done_at?: string;
};
