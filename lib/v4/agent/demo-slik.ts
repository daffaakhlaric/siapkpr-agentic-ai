// Hasil BI Checking contoh untuk demo portal BRI bila SkorPintar error. Isinya sama dengan contoh PDF "Contoh-Hasil-SLIK-SiapKPR"
// (nama kreditur samaran, bukan data nasabah). Snapshot ditandai demo_fallback supaya jelas bukan hasil penyedia.
import { randomUUID } from "node:crypto";

const z = (d: string) => `${d}T00:00:00Z`;
const base = { is_visible: true, estimasi_cicilan: null, tgl_macet: null, frek_tunggakan: 0, frek_restrukturisasi: 0, tunggakan_bunga: 0, denda: 0 };
export const DEMO_CREDITS = [
  { ...base, credit_id: "c1", organisasi: "PT Adira Dinamika Multi Finance Tbk", jenis_kredit: "Others", sektor: "HOUSEHOLD FOR MOTORCYCLE OWNERSHIP", status: "Paid Off", kolektabilitas: "1", kol_terburuk: "4", tgl_kol_terburuk: z("2025-12-31"), waktu_pinjam: `${z("2023-03-20")} - ${z("2025-08-20")}`, plafon_awal: 17_757_796, baki_debit: 0, total_outstanding: 0, bunga: "38.5" },
  { ...base, credit_id: "c2", organisasi: "PT Bank Seabank Indonesia", jenis_kredit: "Cash Loan - Non Fintech (i.e. Banks)", sektor: "HOUSEHOLD FOR MULTIPURPOSES", status: "Paid Off", kolektabilitas: "1", kol_terburuk: "1", tgl_kol_terburuk: z("2025-09-11"), waktu_pinjam: `${z("2025-06-11")} - ${z("2025-09-11")}`, plafon_awal: 742_500, baki_debit: 0, total_outstanding: 0, bunga: "35.1" },
  { ...base, credit_id: "c3", organisasi: "PT Lentera Dana Nusantara", jenis_kredit: "Others - Fintech", sektor: "OTHER PERSONAL SERVICE ACTIVITIES", status: "Paid Off", kolektabilitas: "1", kol_terburuk: "5", tgl_kol_terburuk: z("2026-05-31"), waktu_pinjam: `${z("2025-08-16")} - ${z("2025-11-17")}`, plafon_awal: 7_500, baki_debit: 0, total_outstanding: 0, bunga: "25.5", frek_tunggakan: 1 },
  { ...base, credit_id: "c4", organisasi: "PT Bank Seabank Indonesia", jenis_kredit: "Cash Loan - Non Fintech (i.e. Banks)", sektor: "HOUSEHOLD FOR MULTIPURPOSES", status: "Written Off", kolektabilitas: "5", kol_terburuk: "5", tgl_kol_terburuk: z("2026-05-31"), waktu_pinjam: `${z("2025-08-16")} - ${z("2025-11-16")}`, plafon_awal: 742_500, baki_debit: 254_676, tunggakan_bunga: 7_458, denda: 0, total_outstanding: 262_134, bunga: "35.1", tgl_macet: z("2026-03-17"), frek_tunggakan: 1 },
  { ...base, credit_id: "c5", organisasi: "PT Anugerah Digital Indonesia", jenis_kredit: "Others - Fintech", sektor: "OTHER PERSONAL SERVICE ACTIVITIES", status: "Active Facilities", kolektabilitas: "1", kol_terburuk: "5", tgl_kol_terburuk: z("2026-04-30"), waktu_pinjam: `${z("2025-09-07")} - ${z("2026-03-05")}`, plafon_awal: 110_000, baki_debit: 126_492, estimasi_cicilan: 12_649, tunggakan_bunga: 16_500, denda: 80_292, total_outstanding: 223_284, bunga: "48", frek_tunggakan: 12 },
  { ...base, credit_id: "c6", organisasi: "PT Pinjaman Kemakmuran Rakyat", jenis_kredit: "Others - Fintech", sektor: "OTHER PERSONAL SERVICE ACTIVITIES", status: "Written Off", kolektabilitas: "5", kol_terburuk: "5", tgl_kol_terburuk: z("2026-05-31"), waktu_pinjam: `${z("2025-09-07")} - ${z("2026-01-05")}`, plafon_awal: 700_000, baki_debit: 700_000, tunggakan_bunga: 20_440, denda: 301_000, total_outstanding: 1_021_440, bunga: "108", tgl_macet: z("2025-09-23"), frek_tunggakan: 6 },
  { ...base, credit_id: "c7", organisasi: "PT Allo Bank Indonesia Tbk", jenis_kredit: "Others", sektor: "OTHER PERSONAL SERVICE ACTIVITIES", status: "Active Facilities", kolektabilitas: "1", kol_terburuk: "1", tgl_kol_terburuk: z("2025-09-12"), waktu_pinjam: `${z("2025-09-12")} - ${z("2026-09-12")}`, plafon_awal: 1_000, baki_debit: 0, total_outstanding: 0, bunga: "54" },
];

/** Bentuk sama dengan SkorPintarClient.credits(): dipakai PDF, resume portal, dan layar detail. */
export function demoCreditsSnapshot() {
  return {
    credits: structuredClone(DEMO_CREDITS),
    total: DEMO_CREDITS.length,
    bi_check_run_id: randomUUID(),
    visible_summary: { kolektabilitas: "5", historical_worst_kol: "5", total_pinjaman_aktif: 126_492, estimasi_cicilan_berjalan: 12_649 },
    all_summary: null,
    merged_summary: null,
    demo_fallback: true,
  };
}
