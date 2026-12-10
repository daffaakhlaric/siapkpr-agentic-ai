// Matriks skoring RAC seperti lembar bobot BTN (Excel): kategori, bobot, dan empat pita skor 100/75/50/25.
// Teks pita disalin dari lembar bobot yang diberikan pemilik; skor dan bobot SISTEM tetap dari lib/v4/rac.ts dan simple-rac.ts.
// Baris "rumus" tidak punya pita: skornya dihitung dari data (SLIK, rekening koran, DTI).
export type MatrixRow = { key: string; no: number; category: string; bands: [string, string, string, string] | null; note?: string };
const F = null;
export const racMatrix: MatrixRow[] = [
  { key: "age", no: 1, category: "Usia / Age", bands: ["21–40 th", "41–45 th", "< 21 th", "> 46 th"] },
  {
    key: "occupation", no: 2, category: "Stabilitas pekerjaan / Occupation stability",
    bands: [
      "Pemerintahan; Pendidikan (guru, dosen); Bluechip (Indofood, BCA, Sinarmas dll)",
      "Middle company (Samudera Indonesia, TEMAS, MAP dll); Pabrik/manufaktur; Usaha (perdagangan, jual beli, online shop)",
      "Technology (start-up mis. Tokopedia, Shopee dll); Mining (pertambangan); Transportasi (pelaut, pilot, sopir dll)",
      "High profile (direktur, komisaris); Terafiliasi partai politik; PEP (Political Exposed Person)",
    ],
    note: "Pilihan bidang usaha di form saat ini menggabungkan manufaktur dan teknologi (skor 50). Lembar bobot memisahkannya (manufaktur 75, teknologi 50). Menunggu keputusan BTN.",
  },
  { key: "geolocation", no: 3, category: "Geolokasi (jarak domisili ke perumahan yang dibeli)", bands: ["< 10 km", "11–20 km", "25–40 km", "> 40 km"], note: "Celah 10–11 km dan 20–25 km tidak ada di lembar bobot: nilai sementara." },
  { key: "education", no: 4, category: "Pendidikan / Education level", bands: ["S3, S2", "S1 / sederajat", "SMA / sederajat", "SMP, SD"] },
  { key: "dependents", no: 5, category: "Jumlah tanggungan dan usianya", bands: ["Tanggungan 0 (anak sudah > 21 th)", "Istri + 1 anak", "Istri + 2 anak", "Istri + 3 anak"] },
  { key: "marital", no: 6, category: "Status pernikahan / Marital status", bands: ["Single", "Janda / Duda", "Menikah", "—"] },
  { key: "dual_income", no: 7, category: "Single / Dual income", bands: ["Joint income", "Single income", "—", "—"] },
  { key: "income_consistency", no: 8, category: "Income consistency", bands: F },
  { key: "dti", no: 9, category: "RPC (DTI) ratio", bands: F },
  { key: "slik", no: 10, category: "SLIK score", bands: F },
  { key: "recent_credit", no: 11, category: "Recent credit application", bands: F },
  { key: "saving", no: 12, category: "Saving pattern", bands: F, note: "Lembar bobot: 10%. Sistem: 12,5% (bobot tes psikometri 2,5% dipindah ke sini pada 3 Des)." },
  { key: "payment", no: 13, category: "Payment behaviour", bands: F },
  { key: "digital", no: 14, category: "Digital footprint", bands: ["—", "—", "—", "—"], note: "Lembar bobot tidak memuat pita; sistem memakai aturan INDICATOR 3.A dan 3.B." },
];
/** Indeks pita (0..3) dari skor: 100, 75, 50, 25. Selain itu null. */
export const bandIndex = (score: number | null | undefined): number | null => (score === 100 ? 0 : score === 75 ? 1 : score === 50 ? 2 : score === 25 ? 3 : null);
