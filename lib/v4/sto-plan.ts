// Perencana program Save to Own terpadu (admin SiapKPR): tabungan DP dan pelunasan utang SLIK berjalan bersamaan.
// Fungsi murni. Semua angka dan tanggal dihitung di sini, bukan oleh AI, supaya SP, tab program, dan pesan agen selalu sama.
import { monthDate } from "../v2/calculations";
import { allocate } from "./finance";
import { facilities } from "./bank-detail";

export const STO_PERIODS = [3, 6, 12] as const;
export type StoPeriod = (typeof STO_PERIODS)[number];
export type StoDebtInput = { owner: "borrower" | "co_borrower"; id: string; lender: string; kol: number; outstanding: number };
export type StoTask = { id: string; kind: "deposit" | "no_new_debt" | "debt" | "account" | "custom"; label: string; facility?: string };
export type StoRowDebt = { facility: string; lender: string; amount: number; final: boolean };
export type StoRow = { month: number; due: string; saving: number; fee: number; debt: number; total: number; debts: StoRowDebt[]; tasks: StoTask[] };
export type StoPlanInput = {
  period: StoPeriod;
  deposit_day: number;
  /** yyyy-mm-dd; bulan setoran pertama (tanggalnya diganti tanggal setor). */
  start: string;
  target: number;
  initial: number;
  fee_basis_amount: number;
  /** Sisa penghasilan per bulan untuk setoran + pelunasan; null bila penghasilan belum diketahui. */
  budget: number | null;
  bank: string;
  debts: StoDebtInput[];
  /** true: pakai urutan utang dari admin, bukan urutan prioritas otomatis. */
  keepOrder?: boolean;
};
export type StoPlan = { rows: StoRow[]; order: string[]; warnings: string[]; suggestedPeriod: StoPeriod | null };

export const facilityKey = (d: { owner: string; id: string }) => `${d.owner}:${d.id}`;

/** KOL terburuk dulu, lalu sisa utang terkecil, lalu nama kreditur. */
export function prioritizeDebts(debts: StoDebtInput[]): StoDebtInput[] {
  return [...debts].sort((a, b) => b.kol - a.kol || a.outstanding - b.outstanding || a.lender.localeCompare(b.lender, "id"));
}

/** Gaji + tambahan − biaya hidup − cicilan berjalan. Null bila penghasilan belum diisi. */
export function stoBudget(profile: { salary: number; additional: number; expenses: number } | null, installments: number): number | null {
  if (!profile || profile.salary + profile.additional <= 0) return null;
  return Math.max(0, profile.salary + profile.additional - profile.expenses - installments);
}

const dueDate = (start: string, day: number, i: number) => monthDate(`${start.slice(0, 8)}${String(day).padStart(2, "0")}`, i);

/** Penempatan utang ke bulan; mengembalikan sisa yang tidak muat dalam periode. */
function place(rows: StoRow[], debts: StoDebtInput[], free: number[] | null): number {
  let overflow = 0;
  let cursor = 0; // tanpa data penghasilan: satu utang mulai per bulan
  const fullMonth = free ? Math.max(0, ...free) : 0; // sisa anggaran satu bulan penuh, sebelum ada utang
  for (const d of debts) {
    const key = facilityKey(d);
    const push = (m: number, amount: number) => rows[m].debts.push({ facility: key, lender: d.lender, amount, final: false });
    if (!free) {
      push(Math.min(cursor++, rows.length - 1), d.outstanding);
    } else {
      const whole = d.outstanding <= fullMonth ? free.findIndex((f) => f >= d.outstanding) : -1;
      if (whole >= 0) {
        free[whole] -= d.outstanding;
        push(whole, d.outstanding);
      } else {
        // Lebih besar dari sisa anggaran satu bulan: dicicil mulai bulan pertama yang masih punya sisa.
        let left = d.outstanding;
        for (let m = free.findIndex((f) => f > 0); m >= 0 && m < rows.length && left > 0; m++) {
          const take = Math.min(left, free[m]);
          if (take > 0) {
            push(m, take);
            free[m] -= take;
            left -= take;
          }
        }
        if (left > 0) {
          overflow += left;
          const last = rows[rows.length - 1].debts.find((x) => x.facility === key);
          if (last) last.amount += left;
          else push(rows.length - 1, left);
        }
      }
    }
    // Bulan terakhir pembayaran utang ini menjadi bulan lunas.
    const lastMonth = rows.reduce((m, r, i) => (r.debts.some((x) => x.facility === key) ? i : m), -1);
    rows[lastMonth].debts.find((x) => x.facility === key)!.final = true;
  }
  return overflow;
}

function build(input: StoPlanInput): { rows: StoRow[]; order: string[]; overflow: number; short: boolean } {
  const n = input.period;
  const savings = allocate(Math.max(0, input.target - input.initial), n);
  const feeTotal = Number((BigInt(input.fee_basis_amount) * 2n + 50n) / 100n);
  const fees = allocate(feeTotal, n);
  const rows: StoRow[] = savings.map((saving, i) => ({ month: i + 1, due: dueDate(input.start, input.deposit_day, i), saving, fee: fees[i], debt: 0, total: 0, debts: [], tasks: [] }));
  const open = input.debts.filter((d) => d.outstanding > 0);
  const ordered = input.keepOrder ? open : prioritizeDebts(open);
  const free = input.budget === null ? null : rows.map((r) => input.budget! - r.saving - r.fee);
  const short = !!free && free.some((f) => f < 0);
  const overflow = place(rows, ordered, free?.map((f) => Math.max(0, f)) ?? null);
  const bank = input.bank.trim() || "bank program";
  for (const r of rows) {
    r.debt = r.debts.reduce((a, d) => a + d.amount, 0);
    r.total = r.saving + r.fee + r.debt;
    const m = `m${r.month}`;
    r.tasks.push({ id: `${m}-deposit`, kind: "deposit", label: `Melakukan setoran tabungan program menabung ${bank} tepat waktu setiap tanggal ${input.deposit_day}` });
    r.tasks.push({ id: `${m}-no_new_debt`, kind: "no_new_debt", label: "Tidak menambah utang dalam bentuk apa pun" });
    if (r.month === 1) r.tasks.push({ id: `${m}-account`, kind: "account", label: `Membuka rekening ${bank} untuk pendebetan setoran` });
    for (const d of r.debts.filter((x) => x.final))
      r.tasks.push({ id: `${m}-debt-${d.facility}`, kind: "debt", facility: d.facility, label: `Melunasi ${d.lender} dan melampirkan bukti bayar atau bukti lunas` });
  }
  return { rows, order: ordered.map(facilityKey), overflow, short };
}

export function planSto(input: StoPlanInput): StoPlan {
  const { rows, order, overflow, short } = build(input);
  const warnings: string[] = [];
  if (input.budget === null) warnings.push("Penghasilan belum diketahui");
  if (short) warnings.push("Sisa penghasilan tidak cukup untuk setoran tabungan dan biaya program setiap bulan.");
  if (overflow > 0) warnings.push(`Pelunasan utang tidak muat dalam ${input.period} bulan; sisa Rp ${overflow.toLocaleString("id-ID")} ditumpuk di bulan terakhir.`);
  let suggestedPeriod: StoPeriod | null = null;
  if (input.budget !== null && (short || overflow > 0)) {
    const longer = STO_PERIODS.filter((p) => p > input.period);
    suggestedPeriod = longer.find((p) => { const b = build({ ...input, period: p }); return !b.short && b.overflow === 0; }) ?? longer.at(-1) ?? null;
  }
  return { rows, order, warnings, suggestedPeriod };
}

/** Utang SLIK (snapshot credits SkorPintar) yang masih berjalan dan belum tercatat sebagai kewajiban: payload obligation-save. */
export function slikDebtsToImport(credits: any[], saved: { id: string; owner: string }[], owner: "borrower" | "co_borrower", today: string) {
  return facilities(credits, today)
    .filter((f) => f.active && (f.baki ?? 0) > 0 && !saved.some((o) => o.id === f.id && o.owner === owner))
    .map((f) => ({ id: f.id, owner, lender: f.org, kol: f.kolNow ?? 1, outstanding: Math.round(f.baki!), monthly: f.cicilan === null ? null : Math.round(f.cicilan), active: true, source: "SLIK SkorPintar", evidence: "" }));
}
