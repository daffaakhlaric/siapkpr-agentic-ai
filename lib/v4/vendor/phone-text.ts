// Helper cek nomor HP yang aman dipakai di browser (tanpa node:crypto).
/** SEMENTARA (TODO, tunggu BTN): poin usia nomor dari lama terdaftar atas NIK pemohon. ≥5 th 10, 2–5 th 6, <2 th 2. */
export const phoneAgeProvisional = true;
export function phoneAgePoints(days: number | null): number | null {
  if (days === null) return null;
  const y = days / 365;
  return y >= 5 ? 10 : y >= 2 ? 6 : 2;
}
export const yearsText = (days: number | null) => (days === null ? "—" : days < 365 ? `${Math.max(1, Math.round(days / 30))} bulan` : `${(Math.floor((days / 365) * 10) / 10).toLocaleString("id-ID")} tahun`);
