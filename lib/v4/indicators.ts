// Registri indikator RAC: satu fungsi skor per indikator, sumber aturan, dan status sementara.
// Aturan diambil apa adanya dari lib/v4/simple-rac.ts (dokumen INDICATOR dan lembar bobot BTN 3 Des). Jangan ubah tanpa dokumen baru.
//
// Cara menambah aturan baru (misalnya setelah bagian 3.B dokumen INDICATOR diterima):
// 1. Tulis fungsi skor murni di simple-rac.ts (input -> 0..100 atau null bila belum bisa dinilai).
// 2. Tambahkan entri di `indicatorRegistry` dengan `source` menunjuk bagian dokumen.
// 3. Tambahkan baris tabel di tests/indicator-table.test.ts (input, skor yang diharapkan).
// 4. Hapus entri terkait dari `pendingIndicatorSections`.
import { ageScore, categoryScore, digitalActivityScore, geolocationInputScore, geolocationKmScore, geolocationProvisional, type DigitalActivity, type GeolocationInput } from "./simple-rac";

export type IndicatorScorer = {
  key: string;
  label: string;
  /** Bagian dokumen sumber aturan. */
  source: string;
  score: (value: unknown, config?: Record<string, unknown>) => number | null;
  /** true bila sebagian nilainya masih sementara (perlu nilai resmi BTN). */
  provisional?: (value: unknown) => boolean;
};

const category = (key: string) => (v: unknown, config: Record<string, unknown> = {}) => categoryScore(key, v, config);

export const indicatorRegistry: Record<string, IndicatorScorer> = {
  age: { key: "age", label: "Usia", source: "Lembar bobot BTN 3 Des (pita usia)", score: (v) => (typeof v === "number" ? ageScore(v) : null) },
  dependents: { key: "dependents", label: "Tanggungan", source: "INDICATOR: tanggungan", score: category("dependents") },
  geolocation_km: {
    key: "geolocation_km",
    label: "Jarak rumah ke kantor (km)",
    source: "RAC Sheet1 baris 5; celah 10-11 dan 20-25 km sementara",
    score: (v, config) => (typeof v === "number" ? geolocationKmScore(v, config) : null),
    provisional: (v) => typeof v === "number" && geolocationProvisional(v),
  },
  geolocation: {
    key: "geolocation",
    label: "Geolokasi (dasar perhitungan)",
    source: "ADDRESS-VERIFICATION.md",
    score: (v, config) => (v && typeof v === "object" ? geolocationInputScore(v as GeolocationInput, config) : null),
    provisional: (v) => {
      const g = v as GeolocationInput | null;
      return !!g && [g.home_office_km, g.project_office_km].some((k) => typeof k === "number" && geolocationProvisional(k));
    },
  },
  dual_income: { key: "dual_income", label: "Single / Dual income", source: "Lembar bobot BTN 3 Des: single 75, joint 100", score: category("dual_income") },
  tenure: { key: "tenure", label: "Masa kerja (tahun)", source: "INDICATOR: masa kerja", score: category("tenure") },
  employee: { key: "employee", label: "Status karyawan", source: "INDICATOR: status karyawan", score: category("employee") },
  business: { key: "business", label: "Bidang usaha", source: "INDICATOR: bidang usaha", score: category("business") },
  marital: { key: "marital", label: "Status pernikahan", source: "RAC Sheet1", score: category("marital") },
  education: { key: "education", label: "Pendidikan", source: "RAC Sheet1", score: category("education") },
  digital: {
    key: "digital",
    label: "Jejak digital (frekuensi)",
    source: "INDICATOR 3.A PayLater dan 3.B OVO/GoPay",
    score: (v) => (v && typeof v === "object" ? digitalActivityScore(v as DigitalActivity) : category("digital")(v)),
  },
};

/** Bagian dokumen INDICATOR yang belum diterima. Jangan menebak aturannya; tambahkan saat dokumen diterima. */
export const pendingIndicatorSections = ["INDICATOR setelah bagian 3.B (gambar terpotong)"] as const;

export function scoreIndicator(key: string, value: unknown, config: Record<string, unknown> = {}) {
  const s = indicatorRegistry[key];
  if (!s) return { score: null, provisional: false, known: false as const };
  return { score: s.score(value, config), provisional: !!s.provisional?.(value), known: true as const };
}
