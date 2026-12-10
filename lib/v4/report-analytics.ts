// Angka halaman Laporan & Analitik admin SiapKPR. Fungsi murni, dijalankan di server setelah data didekripsi.
// Definisi KPI mengikuti halaman laporan sebelumnya (components/v4/v42-report.tsx): tanggal pembayaran (payment.date),
// hanya pembayaran terverifikasi, "Program aktif" menghitung program, "Menunggu verifikasi" menghitung pembayaran pending.
// Semua widget, tabel, dan ekspor memakai satu hasil saringan yang sama sehingga angkanya selalu cocok.
import { milestones, type State } from "./engine";
import { filterReport } from "./reporting";
import { programLabels, programView, type ProgramRow } from "./program-summary";

export const reportPeriods = ["7d", "30d", "month", "custom"] as const;
export type ReportPeriod = (typeof reportPeriods)[number];
export type ReportQuery = { period: ReportPeriod; from: string; to: string; q: string; project: string; program: "" | "saving" | "debt"; status: "" | "draft" | "active" | "completed"; page: number };
export const pageSize = 8;
export const UNMAPPED = "belum-dipetakan";
export const programStatusText = { draft: "Draf", active: "Aktif", completed: "Selesai" } as const;
export const periodText: Record<ReportPeriod, string> = { "7d": "7 hari terakhir", "30d": "30 hari terakhir", month: "Bulan ini", custom: "Rentang kustom" };

export type ReportLead = { id: string; name: string; reference: string; external_id: string | null; project: { id: string; name: string }; state: State | null; program: ProgramRow };

const DAY = 86_400_000;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
export const wibDay = (iso: string) => (isoDate.test(iso) ? iso : new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }));
export const shiftDay = (date: string, days: number) => new Date(Date.parse(date + "T00:00:00Z") + days * DAY).toISOString().slice(0, 10);
const span = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / DAY) + 1;
const validDate = (v: string) => isoDate.test(v) && !Number.isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().startsWith(v);

/** Filter dari query string; nilai yang tidak dikenal diabaikan. */
export function parseReportQuery(p: URLSearchParams): ReportQuery {
  const pick = <T extends string>(v: string | null, all: readonly T[], fallback: T) => (all.includes(v as T) ? (v as T) : fallback);
  const from = p.get("from") || "",
    to = p.get("to") || "";
  let period = pick(p.get("period"), reportPeriods, "30d");
  if (period === "custom" && !(validDate(from) && validDate(to) && from <= to && span(from, to) <= 1100)) period = "30d";
  return {
    period,
    from: period === "custom" ? from : "",
    to: period === "custom" ? to : "",
    q: (p.get("q") || "").trim().slice(0, 100),
    project: (p.get("project") || "").slice(0, 200),
    program: pick(p.get("program"), ["", "saving", "debt"] as const, ""),
    status: pick(p.get("status"), ["", "draft", "active", "completed"] as const, ""),
    page: Math.max(1, Math.floor(Number(p.get("page")) || 1)),
  };
}
export function toSearchParams(q: ReportQuery) {
  const p = new URLSearchParams();
  if (q.period !== "30d") p.set("period", q.period);
  if (q.period === "custom") { p.set("from", q.from); p.set("to", q.to); }
  for (const key of ["q", "project", "program", "status"] as const) if (q[key]) p.set(key, q[key]);
  if (q.page > 1) p.set("page", String(q.page));
  return p;
}

/** Rentang terpilih dan periode sebelumnya dengan panjang sama. */
export function reportRange(q: Pick<ReportQuery, "period" | "from" | "to">, today: string) {
  const to = q.period === "custom" ? q.to : today;
  const from = q.period === "custom" ? q.from : q.period === "7d" ? shiftDay(today, -6) : q.period === "30d" ? shiftDay(today, -29) : today.slice(0, 8) + "01";
  const length = span(from, to);
  return { from, to, length, prevFrom: shiftDay(from, -length), prevTo: shiftDay(from, -1) };
}

export type Change = { kind: "baru" } | { kind: "sama" } | { kind: "persen"; value: number } | { kind: "selisih"; value: number };
export function percentChange(value: number, previous: number): Change {
  if (previous === 0) return value === 0 ? { kind: "sama" } : { kind: "baru" };
  const pct = Math.round(((value - previous) / previous) * 100);
  return pct === 0 ? { kind: "sama" } : { kind: "persen", value: pct };
}

type Fund = "saving" | "fee" | "debt";
const funds: Fund[] = ["saving", "debt", "fee"];
export const fundLabels: Record<Fund, string> = { saving: "Setoran DP", debt: "Pembayaran utang", fee: "Fee" };
type Entry = { lead: string; date: string; saving: number; fee: number; debt: number; unapplied: number };

const verifiedEntries = (lead: string, state: State): Entry[] =>
  state.payments
    .filter((p) => p.status === "verified")
    .map((p) => ({ lead, date: p.date, saving: p.allocation?.saving || 0, fee: p.allocation?.fee || 0, debt: p.allocation?.debt || 0, unapplied: p.allocation?.unapplied || 0 }));
const inRange = (date: string, from: string, to: string) => date >= from && date <= to;
const total = (rows: Entry[], key: Fund | "unapplied", from: string, to: string) => rows.reduce((a, r) => (inRange(r.date, from, to) ? a + r[key] : a), 0);

/** Tujuh potongan berurutan yang berakhir di akhir periode (rentang pendek dilebarkan ke tujuh hari). */
function buckets(from: string, to: string) {
  const start = span(from, to) < 7 ? shiftDay(to, -6) : from;
  const length = span(start, to);
  return Array.from({ length: 7 }, (_, i) => ({ from: shiftDay(start, Math.floor((i * length) / 7)), to: shiftDay(start, Math.floor(((i + 1) * length) / 7) - 1) }));
}

/** Satu saringan untuk seluruh laporan. Riwayat pembayaran (semua tanggal) ikut dibawa untuk pembanding dan tren. */
export function scopeReport(leads: ReportLead[], q: ReportQuery) {
  const term = q.q.toLowerCase();
  const matched = leads.filter(
    (l) => (!q.project || l.project.id === q.project) && (!term || l.name.toLowerCase().includes(term) || l.reference.toLowerCase().includes(term) || l.id === term || (l.external_id || "").toLowerCase() === term),
  );
  const empty = { programs: [], payments: [] } as unknown as State;
  const byId = new Map(matched.map((l) => [l.id, l]));
  const rows = filterReport(
    matched.map((l) => ({ lead_id: l.id, name: l.name, state: l.state ?? empty })),
    { lead: "", project: "", program: q.program, status: q.status, from: "", to: "" },
  );
  return rows.map((r) => ({ lead: byId.get(r.lead_id)!, state: r.state }));
}
type Scoped = ReturnType<typeof scopeReport>;

function nextMilestone(state: State | null, today: string) {
  if (!state?.programs.length) return "Belum aktif";
  try {
    return milestones(state, today).find((m) => m.status !== "completed")?.title || "Belum aktif";
  } catch {
    return "Belum tersedia";
  }
}

/** Satu baris per nasabah; dipakai tabel (satu halaman) dan ekspor (semua). */
export function reportRows(scoped: Scoped, range: { from: string; to: string }, today: string) {
  return scoped
    .map(({ lead, state }) => {
      const entries = verifiedEntries(lead.id, state);
      const sum = { saving: total(entries, "saving", range.from, range.to), fee: total(entries, "fee", range.from, range.to), debt: total(entries, "debt", range.from, range.to), unapplied: total(entries, "unapplied", range.from, range.to) };
      const pending = state.payments.filter((p) => p.status === "pending" && inRange(p.date, range.from, range.to)).length;
      const task = lead.program.status === "action" || pending > 0;
      return {
        id: lead.id,
        reference: lead.reference,
        name: lead.name,
        project: lead.project.name,
        programs: state.programs.map((p) => ({ kind: p.kind, status: p.status, label: `${programLabels[p.kind]} · ${programStatusText[p.status]}` })),
        active: state.programs.filter((p) => p.status === "active").length,
        score: lead.program.score,
        milestone: nextMilestone(lead.state, today),
        ...sum,
        collected: sum.saving + sum.debt + sum.fee,
        pending,
        action: task ? (pending > 0 ? ("payment" as const) : lead.program.reasonKind ?? ("payment" as const)) : null,
      };
    })
    .sort((a, b) => Number(!!b.action) - Number(!!a.action) || a.name.localeCompare(b.name, "id"));
}

/** Setoran Save to Own yang sudah jatuh tempo: tepat waktu bila terverifikasi dengan tanggal bayar tidak melewati jatuh tempo. */
export function depositDues(state: State | null, today: string) {
  if (!state) return [] as { due: string; onTime: boolean }[];
  return state.programs
    .filter((p) => p.kind === "saving" && p.status !== "draft")
    .flatMap((p) =>
      p.schedule
        .filter((r) => r.due < today)
        .map((r) => {
          const paid = state.payments.filter((x) => x.program === p.id && x.month === r.month && x.status === "verified" && x.date <= r.due).reduce((a, x) => a + (x.allocation ? x.allocation.saving + x.allocation.fee + x.allocation.debt : 0), 0);
          return { due: r.due, onTime: paid >= r.total };
        }),
    );
}

const average = (values: number[]) => (values.length ? values.reduce((a, n) => a + n, 0) / values.length : null);
const scoreHistory = (state: State | null): number[] =>
  (state?.scores || [])
    .map((s: any) => (typeof s.score === "number" ? s.score : s.coverage ? (Number(s.partial ?? (s.details || []).reduce((a: number, d: any) => a + (d.contribution ?? 0), 0)) / s.coverage) * 100 : null))
    .filter((v: number | null): v is number => v !== null);

function programCard(scoped: Scoped, kind: "saving" | "debt", today: string) {
  const members = scoped.filter((r) => r.state.programs.some((p) => p.kind === kind && p.status === "active"));
  // programView memilih program aktif dari state yang sudah disaring.
  const views = members.map((m) => ({ m, v: programView(m.state, kind, today)! }));
  const dues = kind === "saving" ? scoped.flatMap((r) => depositDues(r.state, today)) : [];
  const gains = kind === "debt" ? members.map((m) => scoreHistory(m.lead.state)).filter((h) => h.length > 1).map((h) => h.at(-1)! - h[0]) : [];
  const progress = average(views.map(({ v }) => (kind === "saving" ? v.collectedPct : v.tasksTotal ? (v.tasksDone / v.tasksTotal) * 100 : 0)));
  const gain = average(gains);
  const saved = average(views.map(({ v }) => v.collected));
  return {
    kind,
    customers: members.length,
    progress: progress === null ? null : Math.round(progress),
    onTime: dues.length ? Math.round((dues.filter((d) => d.onTime).length / dues.length) * 100) : null,
    averageSaved: kind === "saving" && saved !== null ? Math.round(saved) : null,
    settled: kind === "debt" ? views.reduce((a, { v }) => a + v.settled, 0) : null,
    facilities: kind === "debt" ? views.reduce((a, { v }) => a + v.facilities, 0) : null,
    scoreGain: gain === null ? null : Math.round(gain * 10) / 10,
    ready: scoped.filter((r) => r.lead.program.status === "ready" && r.lead.program.kind === kind).length,
  };
}

export function buildReport(leads: ReportLead[], query: ReportQuery, today: string, options: { proofReceived?: Record<string, string>; now?: Date } = {}) {
  const range = reportRange(query, today);
  const scoped = scopeReport(leads, query);
  const rows = reportRows(scoped, range, today);
  const entries = scoped.flatMap((r) => verifiedEntries(r.lead.id, r.state));
  const programs = scoped.flatMap((r) => r.state.programs.filter((p) => p.status === "active"));
  const pendings = scoped.flatMap((r) => r.state.payments.filter((p) => p.status === "pending"));
  const bins = buckets(range.from, range.to);

  const money = (key: Fund | "unapplied") => {
    const value = total(entries, key, range.from, range.to);
    return { value, change: percentChange(value, total(entries, key, range.prevFrom, range.prevTo)), spark: bins.map((b) => total(entries, key, b.from, b.to)) };
  };
  // Program tidak menyimpan tanggal selesai, jadi riwayat "aktif" dihitung dari program yang kini aktif menurut tanggal aktivasinya.
  const activeAt = (date: string) => programs.filter((p) => !p.activated_at || wibDay(p.activated_at) <= date).length;
  const added = programs.length - activeAt(range.prevTo);

  const waiting = pendings.filter((p) => inRange(p.date, range.from, range.to));
  const waitingBefore = pendings.filter((p) => inRange(p.date, range.prevFrom, range.prevTo)).length;
  const now = options.now ?? new Date(today + "T12:00:00+07:00");
  // Pembayaran tidak menyimpan jam pengajuan: pakai jam bukti WhatsApp bila ada, selain itu tanggal bayarnya.
  const late = waiting.filter((p) => {
    const received = options.proofReceived?.[p.id];
    return received ? now.getTime() - Date.parse(received) > DAY : p.date < shiftDay(today, -1);
  }).length;

  const projects = [...new Map(scoped.map((r) => [r.lead.project.id, r.lead.project])).values()].map((project) => {
    const ids = new Set(scoped.filter((r) => r.lead.project.id === project.id).map((r) => r.lead.id));
    const mine = rows.filter((r) => ids.has(r.id));
    const sum = (key: "active" | "saving" | "fee" | "debt" | "unapplied" | "pending") => mine.reduce((a, r) => a + r[key], 0);
    return { id: project.id, name: project.name, customers: mine.length, active: sum("active"), saving: sum("saving"), fee: sum("fee"), debt: sum("debt"), unapplied: sum("unapplied"), pending: sum("pending") };
  }).sort((a, b) => b.saving - a.saving || b.active - a.active || a.name.localeCompare(b.name, "id"));
  const projectTotal = projects.reduce(
    (a, p) => ({ active: a.active + p.active, saving: a.saving + p.saving, fee: a.fee + p.fee, debt: a.debt + p.debt, unapplied: a.unapplied + p.unapplied, pending: a.pending + p.pending }),
    { active: 0, saving: 0, fee: 0, debt: 0, unapplied: 0, pending: 0 },
  );

  const weeks = Array.from({ length: 6 }, (_, i) => {
    const to = shiftDay(range.to, -7 * (5 - i)),
      from = shiftDay(to, -6);
    return { from, to, saving: total(entries, "saving", from, to), debt: total(entries, "debt", from, to), fee: total(entries, "fee", from, to) };
  });
  const weekTotal = (w: (typeof weeks)[number]) => w.saving + w.debt + w.fee;
  const weekChange = percentChange(weekTotal(weeks[5]), weekTotal(weeks[4]));

  const kpi = {
    active: { value: programs.length, change: added ? ({ kind: "selisih", value: added } as Change) : ({ kind: "sama" } as Change), spark: bins.map((b) => activeAt(b.to)) },
    saving: money("saving"),
    fee: money("fee"),
    debt: money("debt"),
    unapplied: { ...money("unapplied"), customers: rows.filter((r) => r.unapplied > 0).length },
    waiting: { value: waiting.length, change: waiting.length === waitingBefore ? ({ kind: "sama" } as Change) : ({ kind: "selisih", value: waiting.length - waitingBefore } as Change), spark: bins.map((b) => pendings.filter((p) => inRange(p.date, b.from, b.to)).length), late },
  };
  const sumFunds = funds.reduce((a, f) => a + kpi[f].value, 0);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(query.page, pages);

  return {
    today,
    range,
    kpi,
    weeks,
    weekSummary:
      weekTotal(weeks[5]) === 0 && weekTotal(weeks[4]) === 0
        ? "Belum ada dana terverifikasi dalam dua minggu terakhir."
        : weekChange.kind === "baru"
          ? "Minggu terakhir ada dana terverifikasi, minggu sebelumnya belum ada."
          : weekChange.kind === "persen"
            ? `Minggu terakhir ${weekChange.value > 0 ? "lebih tinggi" : "lebih rendah"} ${Math.abs(weekChange.value)}% dari minggu sebelumnya.`
            : "Minggu terakhir sama dengan minggu sebelumnya.",
    composition: { total: sumFunds, parts: funds.map((f) => ({ key: f, label: fundLabels[f], value: kpi[f].value, percent: sumFunds ? Math.round((kpi[f].value / sumFunds) * 1000) / 10 : 0 })) },
    projects,
    projectTotal,
    programs: [programCard(scoped, "saving", today), programCard(scoped, "debt", today)],
    table: { rows: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pages },
  };
}
export type Report = ReturnType<typeof buildReport>;
export type ReportTableRow = Report["table"]["rows"][number];

/** Isi ekspor: seluruh hasil saringan, angka mentah, tanggal ISO, nama proyek (tanpa UUID). */
export function exportTable(leads: ReportLead[], query: ReportQuery, today: string) {
  const range = reportRange(query, today);
  const rows = reportRows(scopeReport(leads, query), range, today);
  const header = ["Nasabah", "ID nasabah", "Proyek", "Program", "RAC", "Milestone berikutnya", "Setoran DP", "Fee", "Pembayaran utang", "Belum dialokasikan", "Terkumpul", "Menunggu verifikasi", "Periode dari", "Periode sampai"];
  return [
    header,
    ...rows.map((r) => [r.name, r.reference, r.project, r.programs.map((p) => p.label).join("; ") || "Belum ada program", r.score ?? "", r.milestone, r.saving, r.fee, r.debt, r.unapplied, r.collected, r.pending, range.from, range.to]),
  ] as (string | number)[][];
}

/** Sel teks yang bisa dibaca spreadsheet sebagai rumus diberi apostrof. */
export const toCsv = (table: (string | number)[][]) =>
  "﻿" + table.map((row) => row.map((v) => (typeof v === "number" ? String(v) : '"' + v.replace(/^[=+@\t\r-]/, "'$&").replaceAll('"', '""') + '"')).join(",")).join("\r\n");
