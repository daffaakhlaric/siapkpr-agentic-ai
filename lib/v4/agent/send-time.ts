// Jam kirim cerdas: jam dari kebiasaan membalas, hindari hari libur (daftar diisi admin) dan tanggal gajian saat menagih.
import { wibDate } from "./policy";
import type { Settings } from "./types";

const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);
const wibHour = (iso: string) => new Date(Date.parse(iso) + 7 * 3_600_000).getUTCHours();

/** Jam tengah (median) pesan masuk nasabah; null bila riwayatnya belum cukup. */
export function replyHour(inbound: string[], s: Settings) {
  if (inbound.length < 3) return null;
  const hours = inbound.map(wibHour).sort((a, b) => a - b);
  const earliest = Number(s.quietEnd.slice(0, 2)) + 1,
    latest = Number(s.quietStart.slice(0, 2)) - 1;
  return Math.min(latest, Math.max(earliest, hours[Math.floor(hours.length / 2)]));
}

/** Kapan pesan otomatis sebaiknya keluar; null = sekarang. */
export function sendAt(s: Settings, input: { now: Date; inbound?: string[]; billing?: boolean; skipHolidays?: boolean }): Date | null {
  const today = wibDate(input.now);
  const avoid = (date: string) => ((s.smartSend || input.skipHolidays) && s.holidays.includes(date)) || (s.smartSend && !!input.billing && s.payday > 0 && Number(date.slice(8)) === s.payday);
  let date = today;
  for (let i = 0; i < 14 && avoid(date); i++) date = addDays(date, 1);
  const hour = s.smartSend ? replyHour(input.inbound ?? [], s) : null;
  if (date === today && hour === null) return null;
  const at = new Date(`${date}T${String(hour ?? 9).padStart(2, "0")}:00:00+07:00`);
  return at.getTime() > input.now.getTime() ? at : null;
}
