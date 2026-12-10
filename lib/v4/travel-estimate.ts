// Perkiraan jarak jalan dan waktu tempuh dari jarak garis lurus antartitik peta.
// Tanpa layanan rute (tidak ada koordinat nasabah yang dikirim ke pihak luar): faktor jalan dan kecepatan rata-rata tetap.
// TODO(BTN): SEMENTARA. Faktor jalan 1,4 dan kecepatan rata-rata (motor 30 km/jam, mobil 20 km/jam) belum ditetapkan BTN;
// ganti dengan nilai resmi atau layanan rute yang disetujui. Ditampilkan dengan badge "sementara".
export const travelProvisional = true;
export const ROAD_FACTOR = 1.4;
export const SPEED_KMH = { motor: 30, car: 20 } as const;

export type TravelEstimate = { straightKm: number; roadKm: number; motorMin: number; carMin: number };

export function travelEstimate(straightKm: number | null | undefined): TravelEstimate | null {
  if (typeof straightKm !== "number" || !Number.isFinite(straightKm) || straightKm < 0) return null;
  const roadKm = Math.round(straightKm * ROAD_FACTOR * 10) / 10;
  const min = (kmh: number) => Math.max(1, Math.round((roadKm / kmh) * 60));
  return { straightKm, roadKm, motorMin: min(SPEED_KMH.motor), carMin: min(SPEED_KMH.car) };
}

/** "45 menit" atau "1 jam 20 menit". */
export function minutesText(m: number | null | undefined): string {
  if (typeof m !== "number") return "—";
  const h = Math.floor(m / 60), r = m % 60;
  return h ? `${h} jam${r ? ` ${r} menit` : ""}` : `${r} menit`;
}
