// Angka Dashboard admin SiapKPR. Fungsi murni: dihitung di server dari data yang sudah dibuka, hanya hasilnya yang dikirim.
import type { State } from "./engine";
import { activeConsent, programLabels, programStatusLabels, programView, primaryKind, type ProgramKind, type ProgramRow } from "./program-summary";

export const periods = ["7d", "30d", "month", "all"] as const;
export type Period = (typeof periods)[number];
export type DashboardLead = { id: string; name: string; project: string | null; state: State | null; program: ProgramRow; consents: Parameters<typeof activeConsent>[0] };
export type DashboardProof = { lead_id: string; status: string; received_at: string; payment_id: string | null };
export type DashboardFilter = { period: Period; project?: string; program?: string; q?: string };

const DAY = 86_400_000;
const wib = (iso: string) => (iso.length === 10 ? iso : new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }));
const shift = (date: string, days: number) => new Date(Date.parse(date + "T00:00:00Z") + days * DAY).toISOString().slice(0, 10);
const between = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);

/** Rentang periode terpilih dan periode pembanding yang sama panjang. "all" tidak punya pembanding. */
export function periodRange(period: Period, today: string) {
  if (period === "all") return { from: null as string | null, to: today, prevFrom: null as string | null, prevTo: null as string | null };
  const length = period === "7d" ? 7 : period === "30d" ? 30 : Number(today.slice(8, 10));
  const from = shift(today, 1 - length);
  return { from, to: today, prevFrom: shift(from, -length), prevTo: shift(from, -1) };
}

type Money = { date: string; saving: number; fee: number; debt: number };
/** Pembayaran terverifikasi saja; tabungan awal program tidak dihitung sebagai setoran. */
const verified = (state: State | null): Money[] =>
  (state?.payments || [])
    .filter((p) => p.status === "verified" && p.allocation)
    .map((p) => ({ date: wib(p.verified_at || p.date), saving: p.allocation!.saving, fee: p.allocation!.fee, debt: p.allocation!.debt }));

function sum(rows: Money[], key: "saving" | "fee" | "debt", from: string | null, to: string) {
  return rows.reduce((a, r) => (r.date <= to && (!from || r.date >= from) ? a + r[key] : a), 0);
}
/** Tren dalam potongan yang sama lebar, dari awal periode (atau enam minggu terakhir untuk "all"). */
function trend(rows: Money[], key: "saving" | "fee" | "debt", from: string | null, to: string) {
  const start = from ?? shift(to, -41);
  const length = between(start, to) + 1;
  const count = Math.min(7, length);
  return Array.from({ length: count }, (_, i) => {
    const a = shift(start, Math.floor((i * length) / count));
    const b = shift(start, Math.floor(((i + 1) * length) / count) - 1);
    return sum(rows, key, a, b);
  });
}

export function dashboard(leads: DashboardLead[], proofs: DashboardProof[], filter: DashboardFilter, now: Date) {
  const today = wib(now.toISOString());
  const range = periodRange(filter.period, today);
  const term = (filter.q || "").trim().toLowerCase();
  const rows = leads.filter(
    (l) =>
      (!filter.project || l.project === filter.project) &&
      (!filter.program || (filter.program === "none" ? !l.program.kind : l.program.kind === filter.program)) &&
      (!term || l.name.toLowerCase().includes(term)),
  );
  const ids = new Set(rows.map((r) => r.id));
  const money = rows.flatMap((r) => verified(r.state));
  const metric = (key: "saving" | "fee" | "debt") => {
    const value = sum(money, key, range.from, range.to);
    const previous = range.prevFrom ? sum(money, key, range.prevFrom, range.prevTo!) : null;
    // Tanpa pembanding (periode lalu kosong) tidak ada persentase.
    return { value, change: previous ? Math.round(((value - previous) / previous) * 100) : null, trend: trend(money, key, range.from, range.to) };
  };

  const programs = rows.flatMap((r) => (r.state?.programs || []).map((p) => ({ lead: r.id, p })));
  const active = programs.filter((x) => x.p.status === "active");
  const activated = range.from ? active.filter((x) => x.p.activated_at && wib(x.p.activated_at) >= range.from!).length : null;

  const unapplied = rows.map((r) => (r.state?.payments || []).filter((p) => p.status === "verified").reduce((a, p) => a + (p.allocation?.unapplied ?? 0), 0)).filter((n) => n > 0);

  const waitingProofs = proofs.filter((p) => ids.has(p.lead_id) && p.status === "perlu_cek");
  const linked = new Set(waitingProofs.map((p) => p.payment_id).filter(Boolean));
  const waiting = [
    ...waitingProofs.map((p) => wib(p.received_at)),
    ...rows.flatMap((r) => (r.state?.payments || []).filter((p) => p.status === "pending" && !linked.has(p.id)).map((p) => wib(p.date))),
  ];

  const complete = rows.filter((r) => {
    const kind = primaryKind(r.state);
    return !!kind && !!programView(r.state, kind, today)?.complete;
  });
  const withActive = new Set(active.map((x) => x.lead));
  const funnel = { leads: rows.length, active: withActive.size, complete: complete.length, ready: rows.filter((r) => r.program.status === "ready").length };

  const weeks = Array.from({ length: 6 }, (_, i) => {
    const to = shift(today, -7 * (5 - i));
    return { from: shift(to, -6), value: sum(money, "saving", shift(to, -6), to) };
  });

  const kols = rows.map((r) => r.program.kol).filter((k): k is number => typeof k === "number");
  const scores = rows.map((r) => r.program.score);
  const rac = {
    incomplete: scores.filter((s) => s === null).length,
    low: scores.filter((s) => s !== null && s < 50).length,
    mid: scores.filter((s) => s !== null && s >= 50 && s < 65).length,
    high: scores.filter((s) => s !== null && s >= 65).length,
  };

  const consented = rows.filter((r) => withActive.has(r.id) && activeConsent(r.consents, now.toISOString())).length;

  // Nasabah yang perlu tindakan didahulukan, lalu yang sudah punya program.
  const order = (r: DashboardLead) => (r.program.status === "action" ? 0 : r.program.kind ? 1 : 2);
  const table = [...rows]
    .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name))
    .map((r) => ({
      id: r.id,
      name: r.name,
      project: r.project,
      program: r.program.kind ? `${programLabels[r.program.kind as ProgramKind]}, ${programStatusLabels[r.program.status].toLowerCase()}` : programStatusLabels.none,
      kind: r.program.kind,
      action: r.program.status === "action",
      score: r.program.score,
      kol: r.program.kol,
      progress: r.program.reason ?? r.program.title ?? "Belum aktif",
      pct: r.program.pct,
    }));

  return {
    today,
    leadIds: [...ids],
    kpi: {
      active: { value: active.length, activated },
      saving: metric("saving"),
      fee: metric("fee"),
      debt: metric("debt"),
      unapplied: { value: unapplied.reduce((a, n) => a + n, 0), customers: unapplied.length },
      waiting: { value: waiting.length, late: waiting.filter((d) => between(d, today) > 1).length },
    },
    funnel,
    weeks,
    kol: { total: kols.length, counts: [1, 2, 3, 4, 5].map((k) => kols.filter((v) => v === k).length) },
    rac,
    consent: { total: withActive.size, active: consented },
    table,
  };
}
export type Dashboard = ReturnType<typeof dashboard>;
