// Wawasan untuk admin saja (tidak pernah dikirim ke nasabah). Semua aturan deterministik dan bisa dijelaskan.
import type { State } from "../engine";
import { documentGaps } from "../financial-documents";
import { primaryKind, programView } from "../program-summary";
import { racWeights } from "../rac";
import type { Customer } from "./types";

const days = (a: string, b: string) => Math.round((Date.parse(a.slice(0, 10)) - Date.parse(b.slice(0, 10))) / 86_400_000);
const viewOf = (state: State | null, today: string) => {
  const kind = primaryKind(state);
  return kind ? programView(state, kind, today) : null;
};

export function readiness(state: State | null, today: string) {
  const view = viewOf(state, today);
  if (!state || !view) return null;
  const max = (values: unknown[]) => {
    const n = values.filter((v): v is number => typeof v === "number");
    return n.length ? Math.max(...n) : null;
  };
  const facilities: any[] = view.program.terms?.facilities || [];
  const open = (state.obligations || []).filter((o) => !o.closed);
  const documents = documentGaps(state, "borrower", today).map((g: any) => (typeof g === "string" ? g : String(g.label ?? g.title ?? g.kind ?? "dokumen")));
  const late = view.rows.filter((r) => r.status === "overdue").length;
  const blockers = [
    !view.complete && `${view.tasksTotal - view.tasksDone} dari ${view.tasksTotal} tugas belum selesai`,
    late > 0 && `${late} pembayaran lewat jatuh tempo`,
    documents.length > 0 && `Dokumen belum lengkap (${documents.length})`,
  ].filter(Boolean) as string[];
  return {
    ready: blockers.length === 0,
    blockers,
    tasks: { done: view.tasksDone, total: view.tasksTotal },
    kolBefore: max(facilities.map((f) => f.kol)) ?? max((state.obligations || []).map((o) => o.kol)),
    kolAfter: max(open.map((o) => o.kol)),
    documents,
    payments: { verified: view.paidRows, total: view.rows.length },
  };
}

export function priorities(customers: Customer[], today: string, log: { pending: Record<string, number> }) {
  return customers
    .map((c) => {
      const view = viewOf(c.state, today);
      const items: [number, string][] = [];
      const late = view?.rows.filter((r) => r.status === "overdue").length ?? 0;
      if (late) items.push([40 + late * 10, `${late} pembayaran lewat jatuh tempo`]);
      const pending = (log.pending[c.lead_id] ?? 0) + (view?.rows.filter((r) => r.status === "pending").length ?? 0);
      if (pending) items.push([30, `${pending} bukti menunggu dicek`]);
      const quote = view?.facilityList
        .filter((f) => !f.closed && !f.paid && f.expires)
        .map((f) => days(f.expires!, today))
        .filter((d) => d >= 0 && d <= 7)
        .sort((a, b) => a - b)[0];
      if (quote !== undefined) items.push([25, `quote pelunasan berakhir H-${quote}`]);
      if (c.bi_consent_expires && days(c.bi_consent_expires, today) < 30)
        items.push([15, days(c.bi_consent_expires, today) < 0 ? "persetujuan BI Checking sudah berakhir" : "persetujuan BI Checking hampir berakhir"]);
      if (view && readiness(c.state, today)?.ready) items.push([20, "siap diajukan"]);
      return { lead_id: c.lead_id, name: c.name, score: items.reduce((a, [s]) => a + s, 0), reason: items.sort((a, b) => b[0] - a[0]).map(([, r]) => r).join("; ") };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

export const riskThresholds = { medium: 2, high: 4 };
export function earlyWarnings(customers: Customer[], today: string, log: { lastOut: Record<string, string>; lastIn: Record<string, string> }, limit = riskThresholds) {
  const out: { lead_id: string; name: string; level: "Rendah" | "Sedang" | "Tinggi"; points: number; reasons: string[] }[] = [];
  for (const c of customers) {
    const view = viewOf(c.state, today);
    if (!view || view.program.status !== "active") continue;
    const reasons: string[] = [];
    let points = 0;
    const add = (n: number, why: string) => {
      points += n;
      reasons.push(why);
    };
    const late = view.rows.filter((r) => r.status === "overdue").length;
    if (late) add(late * 2, `${late} pembayaran lewat jatuh tempo`);
    const due = view.rows.filter((r) => r.due < today);
    if (due.length && due.filter((r) => r.status === "paid").length * 2 < due.length) add(1, "kurang dari separuh setoran yang jatuh tempo sudah terverifikasi");
    const sent = log.lastOut[c.lead_id],
      got = log.lastIn[c.lead_id];
    if (sent && sent > (got || "") && days(today, got || sent) >= 14) add(2, `tanpa respons ${days(today, got || sent)} hari`);
    const lagging = view.kind === "debt" ? view.months.filter((m) => !m.done && m.due < today).length : 0;
    if (lagging) add(1, `${lagging} bulan tugas milestone tertinggal`);
    out.push({ lead_id: c.lead_id, name: c.name, level: points >= limit.high ? "Tinggi" : points >= limit.medium ? "Sedang" : "Rendah", points, reasons });
  }
  return out.sort((a, b) => b.points - a.points);
}

/** Selisih skor dua perhitungan terakhir per faktor, dari mesin scoring. */
export function scoreChange(state: State | null) {
  const [before, after] = (state?.scores || []).slice(-2) as any[];
  if (!before || !after) return null;
  const value = (s: any): number => (typeof s.score === "number" ? s.score : s.coverage ? Math.round((s.partial / s.coverage) * 1000) / 10 : (s.partial ?? 0));
  const round = (n: number) => Math.round(n * 10) / 10;
  const part = (s: any, key: string) => (s.details || []).find((d: any) => d.key === key);
  const keys = new Set<string>([...(before.details || []), ...(after.details || [])].map((d: any) => d.key));
  const factors = [...keys]
    .map((key) => {
      const d = part(after, key) ?? part(before, key);
      return { key, label: String(d.label ?? racWeights.find((r) => r[0] === key)?.[1] ?? key), delta: round((part(after, key)?.contribution ?? 0) - (part(before, key)?.contribution ?? 0)) };
    })
    .filter((f) => f.delta !== 0)
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return { before: value(before), after: value(after), delta: round(value(after) - value(before)), factors };
}
