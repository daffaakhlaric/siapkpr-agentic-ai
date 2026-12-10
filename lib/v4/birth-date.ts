import { ageOn } from "./simple-rac";
export const jakartaDate = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
export function normalizeDob(
  value: unknown,
  today = jakartaDate(),
): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  let date = s;
  const local = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  if (local) date = `${local[3]}-${local[2]}-${local[1]}`;
  else if (/^\d{4}-\d{2}-\d{2}T/.test(s)) date = s.slice(0, 10);
  return ageOn(date, today) === null ? null : date;
}
export function sourceDob(source: any, today = jakartaDate()) {
  // Explicit identity fields only. Never infer a date from NIK.
  const identity = source?.id_card_extract;
  for (const value of [
    identity?.date_of_birth,
    identity?.tanggal_lahir,
    identity?.birth_date,
    source?.date_of_birth,
    source?.birth_date,
  ]) {
    const date = normalizeDob(value, today);
    if (date) return date;
  }
  return null;
}
