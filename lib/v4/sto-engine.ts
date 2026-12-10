// Aksi mesin untuk program Save to Own terpadu (kind "sto"). Khusus admin SiapKPR.
import { z } from "zod";
import type { State } from "./engine";
import { idr } from "./finance";
import { STO_PERIODS, facilityKey, type StoRow } from "./sto-plan";

export const STO_ADMIN_ROLES = ["organization_admin", "super_admin"];
function need(v: unknown, message: string): asserts v {
  if (!v) throw new Error(message);
}

const taskSchema = z.object({ id: z.string().min(1).max(200), kind: z.enum(["deposit", "no_new_debt", "debt", "account", "custom"]), label: z.string().trim().min(1).max(300), facility: z.string().max(200).optional() });
const rowSchema = z.object({
  month: z.number().int().min(1).max(12),
  due: z.iso.date(),
  saving: idr,
  fee: idr,
  debt: idr,
  total: idr,
  debts: z.array(z.object({ facility: z.string().min(1).max(200), lender: z.string().max(200), amount: idr.refine((n) => n > 0), final: z.boolean() })).max(30),
  tasks: z.array(taskSchema).max(30),
});
const saveSchema = z.object({
  period: z.union(STO_PERIODS.map((p) => z.literal(p)) as [z.ZodLiteral<3>, z.ZodLiteral<6>, z.ZodLiteral<12>]),
  deposit_day: z.number().int().min(1).max(28),
  start: z.iso.date(),
  target: idr.refine((n) => n > 0),
  initial: idr,
  fee_basis: z.enum(["property", "plafond"]),
  fee_basis_amount: idr,
  bank: z.string().trim().min(1, "Isi nama bank program").max(200),
  developer: z.string().trim().min(1, "Isi nama developer / perumahan").max(200),
  rows: z.array(rowSchema).min(3).max(12),
});

/** true bila aksi ditangani di sini. */
export function applySto(s: State, action: string, b: any, actor: string, role: string, at: string, eventId: string): boolean {
  if (!action.startsWith("sto-")) return false;
  need(STO_ADMIN_ROLES.includes(role), "Program Save to Own hanya untuk admin SiapKPR");
  if (action === "sto-save") {
    const v = saveSchema.parse(b);
    const rows = v.rows as StoRow[];
    need(rows.length === v.period, "Jumlah bulan tidak sesuai periode");
    rows.forEach((r, i) => {
      need(r.month === i + 1, "Urutan bulan tidak valid");
      need(r.debt === r.debts.reduce((a, d) => a + d.amount, 0), "Total utang bulan " + r.month + " tidak sesuai rinciannya");
      need(r.total === r.saving + r.fee + r.debt, "Total bulan " + r.month + " tidak sesuai");
    });
    need(rows.reduce((a, r) => a + r.saving, 0) === v.target - v.initial, "Rencana tidak sesuai target DP");
    // Fasilitas dan nilainya diambil dari data SLIK tersimpan, bukan dari isian klien.
    const keys = [...new Set(rows.flatMap((r) => r.debts.map((d) => d.facility)))];
    const facilities = keys.map((key) => {
      const o = s.obligations.find((x) => facilityKey(x) === key && !x.closed);
      need(o, "Fasilitas tidak ditemukan atau sudah ditutup");
      const planned = rows.reduce((a, r) => a + r.debts.filter((d) => d.facility === key).reduce((x, d) => x + d.amount, 0), 0);
      need(planned === o.outstanding, `Nilai pelunasan ${o.lender} harus sama dengan baki debet SLIK`);
      return { owner: o.owner, id: o.id, lender: o.lender, kol: o.kol, outstanding: o.outstanding };
    });
    const schedule = rows.map((r) => ({ ...r, debts: r.debts.map((d) => ({ ...d, lender: facilities.find((f) => facilityKey(f) === d.facility)!.lender })) }));
    // Draf lama diganti: SP-nya ikut digantikan supaya agen tidak menagih tanda tangan untuk rencana yang sudah tidak berlaku.
    const replaced = new Set(s.programs.filter((p) => p.kind === "sto" && p.status === "draft").map((p) => p.id));
    for (const d of s.declarations || [])
      if (d.type === ("sto" as any) && d.program && replaced.has(d.program) && d.status !== "superseded") {
        d.status = "superseded";
        d.history.push({ action: "declaration-supersede", actor, at });
      }
    s.programs = s.programs.filter((p) => !replaced.has(p.id));
    s.programs.push({
      id: eventId,
      kind: "sto",
      status: "draft",
      terms: { period: v.period, deposit_day: v.deposit_day, start: v.start, target: v.target, initial: v.initial, fee_basis: v.fee_basis, fee_basis_amount: v.fee_basis_amount, bank: v.bank, developer: v.developer, facilities, task_status: {} },
      schedule: schedule as any,
      created_at: at,
      version: "sto-terpadu-v1",
    });
    return true;
  }
  if (action === "sto-task") {
    const v = z.object({ program: z.string(), task: z.string(), done: z.boolean(), note: z.string().max(500).optional() }).parse(b);
    const p = s.programs.find((x) => x.id === v.program && x.kind === "sto");
    need(p, "Program tidak ditemukan");
    const task = (p.schedule as any as StoRow[]).flatMap((r) => r.tasks).find((t) => t.id === v.task);
    need(task, "Tugas tidak ditemukan");
    need(!["deposit", "debt"].includes(task.kind), "Tugas setoran dan pelunasan selesai otomatis dari pembayaran dan konfirmasi lunas");
    p.terms.task_status = { ...p.terms.task_status, [v.task]: { done: v.done, note: v.note ?? "", actor, at } };
    return true;
  }
  throw new Error("Aksi tidak didukung");
}

/** Fasilitas (owner:id) yang dipakai program aktif/selesai: dikunci dari perubahan. */
export const lockedFacilityKeys = (s: State) =>
  new Set(
    s.programs
      .filter((p) => p.status !== "draft" && (p.kind === "debt" || p.kind === "sto"))
      .flatMap((p) => (p.terms.facilities as { owner: string; id: string }[]).map(facilityKey)),
  );
