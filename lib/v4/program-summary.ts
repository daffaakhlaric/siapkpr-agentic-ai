// Ringkasan program pelunasan utang dan Save to Own untuk tampilan admin SiapKPR.
// Semua angka diturunkan dari state V4 (program, pembayaran, fasilitas, skor). Yang belum ada bernilai null.
import type { Program, State } from "./engine";

export type ProgramKind = "debt" | "saving" | "sto";
export const programLabels: Record<ProgramKind, string> = { debt: "Pelunasan utang", saving: "Save to Own", sto: "Save to Own" };
export type RowStatus = "paid" | "pending" | "rejected" | "overdue" | "next" | "upcoming";
export const rowStatusLabels: Record<RowStatus, string> = {
  paid: "Terverifikasi",
  pending: "Menunggu verifikasi",
  rejected: "Bukti ditolak",
  overdue: "Lewat jatuh tempo",
  next: "Berikutnya",
  upcoming: "Terjadwal",
};
export type ProgramStatus = "none" | "draft" | "running" | "action" | "ready";
export const programStatusLabels: Record<ProgramStatus, string> = {
  none: "Belum ada program",
  draft: "Draf program",
  running: "Berjalan",
  action: "Perlu tindakan",
  ready: "Siap diajukan",
};

/** Program yang ditampilkan untuk satu jenis: aktif, lalu selesai, lalu draf terbaru. */
export function pickProgram(state: State | null, kind: ProgramKind): Program | null {
  const mine = (state?.programs || []).filter((p) => p.kind === kind);
  const last = (status: Program["status"]) => mine.filter((p) => p.status === status).at(-1);
  return last("active") || last("completed") || last("draft") || null;
}

export function primaryKind(state: State | null): ProgramKind | null {
  const picked = (["sto", "debt", "saving"] as const).map((k) => pickProgram(state, k)).filter(Boolean) as Program[];
  const rank = (p: Program) => (p.status === "active" ? 2 : p.status === "completed" ? 1 : 0);
  const isSto = (p: Program) => (p.kind === "sto" ? 1 : 0);
  picked.sort((a, b) => rank(b) - rank(a) || isSto(b) - isSto(a) || String(b.created_at).localeCompare(String(a.created_at)));
  return picked[0]?.kind ?? null;
}

export function programView(state: State | null, kind: ProgramKind, today: string) {
  const p = pickProgram(state, kind);
  if (!state || !p) return null;
  const payments = (state.payments || []).filter((x) => x.program === p.id);
  const sto = kind === "sto";
  const facilities: any[] = kind === "debt" || sto ? p.terms?.facilities || [] : [];
  const taskStatus: Record<string, { done: boolean; note?: string }> = p.terms?.task_status || {};
  const rowFacilities = (r: any): string[] => [r.facility, ...(r.debts || []).map((d: any) => d.facility)].filter(Boolean);
  const obligation = (key: string) => (state.obligations || []).find((o) => o.owner + ":" + o.id === key);
  const lastLine = new Map<string, number>();
  for (const r of p.schedule as any[]) if (r.facility) lastLine.set(r.facility, r.month);
  let nextTaken = false;
  const rows = (p.schedule as any[]).map((r) => {
    const mine = payments.filter((x) => x.month === r.month);
    const paid = mine.filter((x) => x.status === "verified").reduce((a, x) => a + (x.allocation ? x.allocation.saving + x.allocation.fee + x.allocation.debt : 0), 0);
    const done = paid >= r.total;
    let status: RowStatus = done ? "paid" : mine.some((x) => x.status === "pending") ? "pending" : mine.at(-1)?.status === "rejected" ? "rejected" : "upcoming";
    if (status === "upcoming" && p.status === "active" && r.due < today) status = "overdue";
    if (!done && !nextTaken) {
      nextTaken = true;
      if (status === "upcoming") status = "next";
    }
    const facility = r.facility ? facilities.find((f) => f.owner + ":" + f.id === r.facility) : null;
    const lender: string | null = facility?.lender ?? null;
    const verified = mine.filter((x) => x.status === "verified");
    const savedFee = verified.reduce((a, x) => a + (x.allocation ? x.allocation.saving + x.allocation.fee : 0), 0);
    // Save to Own terpadu: checklist milestone dari rencana. Setoran dan pelunasan selesai otomatis; tugas lain dicentang admin.
    const tasks: { label: string; done: boolean; note?: string; id?: string; kind?: string }[] = sto ? (r.tasks || []).map((t: any) => ({
      id: t.id,
      kind: t.kind,
      label: t.label,
      done: t.kind === "deposit" ? savedFee >= r.saving + r.fee : t.kind === "debt" ? !!obligation(t.facility)?.closed : !!taskStatus[t.id]?.done,
      ...(taskStatus[t.id]?.note ? { note: taskStatus[t.id].note } : {}),
    })) : [
      { label: lender ? `Bukti bayar ke ${lender} diunggah` : "Bukti setoran diunggah", done: done || mine.some((x) => x.status !== "rejected" && x.status !== "reversed" && !!x.proof) },
      { label: lender ? `Pembayaran ke ${lender} terverifikasi` : "Setoran terverifikasi", done },
      ...(r.facility && lastLine.get(r.facility) === r.month ? [{ label: `Konfirmasi lunas ${lender ?? "kreditur"}`, done: !!obligation(r.facility)?.closed }] : []),
    ];
    return { month: r.month as number, group: (r.installment_month ?? r.month) as number, due: r.due as string, total: r.total as number, paid, status, lender, tasks };
  });
  const months = [...new Set(rows.map((r) => r.group))].sort((a, b) => a - b).map((n) => {
    const lines = rows.filter((r) => r.group === n);
    return { n, due: lines[0].due, total: lines.reduce((a, r) => a + r.total, 0), tasks: lines.flatMap((r) => r.tasks), done: lines.every((r) => r.tasks.every((t) => t.done)) };
  });
  const tasks = rows.flatMap((r) => r.tasks);
  const initial: number = kind === "saving" ? p.terms?.calculation?.initial ?? 0 : sto ? p.terms?.initial ?? 0 : 0;
  const target: number | null = kind === "saving" || sto ? p.terms?.target ?? null : null;
  const collected = kind === "saving" || sto ? initial + payments.filter((x) => x.status === "verified").reduce((a, x) => a + (x.allocation?.saving ?? 0), 0) : 0;
  const keys = facilities.map((f) => f.owner + ":" + f.id);
  // Langkah aktif per fasilitas: 1 minta quote, 2 verifikasi quote, 3 bayar, 4 konfirmasi lunas, 5 SLIK ulang.
  const facilityList = facilities.map((f) => {
    const key = f.owner + ":" + f.id,
      o = obligation(key),
      paid = rows.length > 0 && (p.schedule as any[]).filter((r) => rowFacilities(r).includes(key)).every((r) => rows.find((x) => x.month === r.month)?.status === "paid");
    return {
      key,
      lender: (f.lender ?? o?.lender ?? "Kreditur") as string,
      kol: (o?.kol ?? f.kol ?? null) as number | null,
      outstanding: (o?.closed ? 0 : o?.outstanding ?? f.outstanding ?? null) as number | null,
      expires: (f.quote_expires ?? null) as string | null,
      closedAt: ((o as any)?.closure_at ?? null) as string | null,
      closed: !!o?.closed,
      paid,
      step: o?.closed ? 5 : paid ? 4 : sto || f.quote_verified ? 3 : f.quote ? 2 : 1,
    };
  });
  return {
    facilityList,
    program: p,
    kind,
    rows,
    months,
    next: rows.find((r) => r.status !== "paid") ?? null,
    paidRows: rows.filter((r) => r.status === "paid").length,
    tasksDone: tasks.filter((t) => t.done).length,
    tasksTotal: tasks.length,
    currentMonth: months.find((m) => !m.done)?.n ?? months.at(-1)?.n ?? 0,
    complete: tasks.length > 0 && tasks.every((t) => t.done),
    initial,
    target,
    collected,
    collectedPct: target ? Math.round((collected / target) * 100) : 0,
    fee: (kind === "saving" ? p.terms?.calculation?.fee ?? null : sto ? (p.schedule as any[]).reduce((a, r) => a + (r.fee || 0), 0) : null) as number | null,
    facilities: keys.length,
    settled: keys.filter((k) => obligation(k)?.closed).length,
    outstanding: keys.reduce((a, k) => a + (obligation(k)?.closed ? 0 : obligation(k)?.outstanding ?? 0), 0),
  };
}
export type ProgramView = NonNullable<ReturnType<typeof programView>>;

/** Nilai skor tiap perhitungan (skala 100), sama dengan riwayat scoring. */
function scoreValues(state: State | null) {
  return (state?.scores || [])
    .map((s: any) => {
      if (typeof s.score === "number") return s.score as number;
      const partial = typeof s.partial === "number" ? s.partial : (s.details || []).reduce((a: number, d: any) => a + (d.contribution ?? 0), 0);
      return s.coverage ? Math.round((partial / s.coverage) * 1000) / 10 : null;
    })
    .filter((v: number | null): v is number => v !== null);
}

export function programRow(
  state: State | null,
  row: { needsData: boolean; stage: string; kolCurrent: number | null; docs: { missing: unknown[] } },
  today: string,
) {
  const kind = primaryKind(state);
  const view = kind ? programView(state, kind, today) : null;
  const scores = scoreValues(state);
  const score = scores.at(-1) ?? null;
  const prev = scores.length > 1 ? scores.at(-2)! : null;
  const open = (state?.obligations || []).filter((o) => !o.closed).map((o) => o.kol);
  const late = view?.rows.find((r) => r.status === "overdue");
  const rejected = view?.rows.find((r) => r.status === "rejected");
  const reason = late
    ? `Angsuran ke-${late.month} lewat jatuh tempo`
    : rejected
      ? `Bukti bayar ke-${rejected.month} ditolak`
      : row.needsData
        ? "Data pengajuan belum lengkap"
        : null;
  // SEMENTARA: "siap diajukan" = program tuntas dan pengajuan sudah di tahap "Siap direview". Syarat resmi belum ditetapkan.
  const status: ProgramStatus = reason
    ? "action"
    : !view
      ? "none"
      : view.complete && row.stage === "review"
        ? "ready"
        : view.program.status === "draft"
          ? "draft"
          : "running";
  return {
    kind,
    status,
    reason,
    // Menentukan tujuan tombol "Tindak": pembayaran bermasalah atau data pengajuan.
    reasonKind: late || rejected ? ("payment" as const) : reason ? ("data" as const) : null,
    months: view?.months.length ?? 0,
    title: !view ? null : kind === "saving" ? `Setoran ${view.paidRows} dari ${view.rows.length}` : `Bulan ${view.currentMonth} dari ${view.months.length}`,
    note: !view ? null : kind === "saving" ? `DP terkumpul ${view.collectedPct}%` : kind === "sto" ? `DP terkumpul ${view.collectedPct}% · ${view.settled}/${view.facilities} utang lunas` : `${view.tasksDone} dari ${view.tasksTotal} tugas`,
    pct: !view ? 0 : kind === "saving" ? view.collectedPct : view.tasksTotal ? Math.round((view.tasksDone / view.tasksTotal) * 100) : 0,
    score,
    delta: score === null || prev === null ? null : Math.round((score - prev) * 10) / 10,
    kol: open.length ? Math.max(...open) : row.kolCurrent,
  };
}
export type ProgramRow = ReturnType<typeof programRow>;

export function activeConsent(rows: { subject_type?: string; credit_check?: boolean; revoked_at?: string | null; expires_at: string }[], now: string) {
  // Persetujuan pasangan tidak mewakili BI Checking nasabah utama.
  return rows.some((c) => c.subject_type === "borrower" && !!c.credit_check && !c.revoked_at && Date.parse(c.expires_at) > Date.parse(now));
}
