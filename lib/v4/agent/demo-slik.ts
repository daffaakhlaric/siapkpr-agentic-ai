// Hasil BI Checking contoh untuk demo portal BRI bila SkorPintar error. Riwayat lancar (semua Kol 1, dua fasilitas aktif) supaya alur portal lanjut.
// Data karangan, bukan data nasabah. Snapshot ditandai demo_fallback supaya jelas bukan hasil penyedia.
import { randomUUID } from "node:crypto";

const z = (d: string) => `${d}T00:00:00Z`;
const base = { is_visible: true, estimasi_cicilan: null, tgl_macet: null, frek_tunggakan: 0, frek_restrukturisasi: 0, tunggakan_bunga: 0, denda: 0 };
export const DEMO_CREDITS = [
  { ...base, credit_id: "c1", organisasi: "PT Adira Dinamika Multi Finance Tbk", jenis_kredit: "Others", sektor: "HOUSEHOLD FOR MOTORCYCLE OWNERSHIP", status: "Paid Off", kolektabilitas: "1", kol_terburuk: "1", tgl_kol_terburuk: z("2024-12-10"), waktu_pinjam: `${z("2022-01-10")} - ${z("2024-12-10")}`, plafon_awal: 14_200_000, baki_debit: 0, total_outstanding: 0, bunga: "28.5" },
  { ...base, credit_id: "c2", organisasi: "PT Bank Mandiri (Persero) Tbk", jenis_kredit: "Credit Card", sektor: "HOUSEHOLD FOR MULTIPURPOSES", status: "Active Facilities", kolektabilitas: "1", kol_terburuk: "1", tgl_kol_terburuk: z("2026-11-30"), waktu_pinjam: `${z("2023-05-01")} - ${z("2027-05-01")}`, plafon_awal: 15_000_000, baki_debit: 3_800_000, estimasi_cicilan: 190_000, total_outstanding: 3_800_000, bunga: "21" },
  { ...base, credit_id: "c3", organisasi: "PT BFI Finance Indonesia Tbk", jenis_kredit: "Others", sektor: "HOUSEHOLD FOR MOTORCYCLE OWNERSHIP", status: "Active Facilities", kolektabilitas: "1", kol_terburuk: "1", tgl_kol_terburuk: z("2026-11-30"), waktu_pinjam: `${z("2024-06-15")} - ${z("2027-06-15")}`, plafon_awal: 18_500_000, baki_debit: 9_400_000, estimasi_cicilan: 780_000, total_outstanding: 9_400_000, bunga: "24" },
  { ...base, credit_id: "c4", organisasi: "PT Bank Seabank Indonesia", jenis_kredit: "Cash Loan - Non Fintech (i.e. Banks)", sektor: "HOUSEHOLD FOR MULTIPURPOSES", status: "Paid Off", kolektabilitas: "1", kol_terburuk: "1", tgl_kol_terburuk: z("2025-09-11"), waktu_pinjam: `${z("2025-06-11")} - ${z("2025-09-11")}`, plafon_awal: 742_500, baki_debit: 0, total_outstanding: 0, bunga: "35.1" },
  { ...base, credit_id: "c5", organisasi: "PT Akulaku Silvrr Indonesia", jenis_kredit: "BNPL", sektor: "OTHER PERSONAL SERVICE ACTIVITIES", status: "Paid Off", kolektabilitas: "1", kol_terburuk: "1", tgl_kol_terburuk: z("2025-03-20"), waktu_pinjam: `${z("2024-12-20")} - ${z("2025-03-20")}`, plafon_awal: 1_200_000, baki_debit: 0, total_outstanding: 0, bunga: "0" },
];

/** Bentuk sama dengan SkorPintarClient.credits(): dipakai PDF, resume portal, dan layar detail. */
export function demoCreditsSnapshot() {
  return {
    credits: structuredClone(DEMO_CREDITS),
    total: DEMO_CREDITS.length,
    bi_check_run_id: randomUUID(),
    visible_summary: { kolektabilitas: "1", historical_worst_kol: "1", total_pinjaman_aktif: 13_200_000, estimasi_cicilan_berjalan: 970_000 },
    all_summary: null,
    merged_summary: null,
    demo_fallback: true,
  };
}
