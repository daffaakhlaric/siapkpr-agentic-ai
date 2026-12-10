import type { StatementTransaction } from "./bank-statements";

export type DayRow = {
  date: string;
  credit: number;
  debit: number;
  closing: number | null;
  rows: StatementTransaction[];
};
export type MonthRow = {
  month: string;
  credit: number;
  debit: number;
  net: number;
  count: number;
  closing: number | null;
  days: DayRow[];
};
export type MutationFilter = {
  direction?: "all" | "credit" | "debit";
  category?: string;
  query?: string;
};

/** Transactions the analyst should see: excluded rows are left out, then filters apply. */
export function filterMutations(rows: StatementTransaction[], f: MutationFilter = {}) {
  const q = (f.query || "").trim().toLowerCase();
  return rows.filter(
    (r) =>
      !r.excluded &&
      (!f.direction || f.direction === "all" || r.direction === f.direction) &&
      (!f.category || f.category === "all" || r.category === f.category) &&
      (!q || `${r.description} ${r.reference}`.toLowerCase().includes(q)),
  );
}

/** Groups transactions by month, then by day. Order is chronological; the day closing balance is the last row's balance. */
export function groupMutations(rows: StatementTransaction[]): MonthRow[] {
  const days = new Map<string, StatementTransaction[]>();
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.page - b.page || a.line - b.line))
    days.set(r.date, [...(days.get(r.date) || []), r]);
  const months = new Map<string, MonthRow>();
  for (const [date, list] of days) {
    const credit = list.reduce((s, r) => s + (r.direction === "credit" ? r.amount : 0), 0);
    const debit = list.reduce((s, r) => s + (r.direction === "debit" ? r.amount : 0), 0);
    const last = [...list].reverse().find((r) => typeof r.balance === "number");
    const day: DayRow = { date, credit, debit, closing: last?.balance ?? null, rows: list };
    const key = date.slice(0, 7);
    const m = months.get(key) || { month: key, credit: 0, debit: 0, net: 0, count: 0, closing: null, days: [] };
    m.credit += credit;
    m.debit += debit;
    m.net = m.credit - m.debit;
    m.count += list.length;
    m.closing = day.closing ?? m.closing;
    m.days.push(day);
    months.set(key, m);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

const names = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
export function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return `${names[(m || 1) - 1] || key} ${y}`;
}
