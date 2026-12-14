// Perangkat baca untuk agen. Semua nominal, tanggal, dan status diturunkan dari state V4 lewat program-summary,
// sehingga pesan WhatsApp dan layar admin selalu sama. Nama kreditur, Kol, dan skor tidak pernah keluar dari sini.
import { primaryKind, programView, type ProgramKind } from "../program-summary";
import { stoDebtNumbers } from "../sto-sp";
import type { Capability, Consent, Customer } from "./types";
import { rupiah, tanggal, type TemplateCode, type Vars } from "./text";

const days = (to: string, from: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000);
const activeView = (c: Customer, kind: ProgramKind, today: string) => {
  const v = programView(c.state, kind, today);
  return v && v.program.status === "active" ? v : null;
};

export function getCustomerProgram(c: Customer) {
  const kind = primaryKind(c.state);
  if (!kind) return null;
  return { kind, status: programView(c.state, kind, "9999-12-31")!.program.status };
}

export function getSavingsSummary(c: Customer, today: string) {
  const v = activeView(c, "saving", today);
  if (!v || v.target === null) return null;
  return { programId: v.program.id, collected: v.collected, target: v.target, percent: v.collectedPct, remaining: Math.max(0, v.target - v.collected), next: v.next, late: v.rows.filter((r) => r.status === "overdue").length, rows: v.rows };
}

export function getMilestoneStatus(c: Customer, today: string) {
  const v = activeView(c, "debt", today);
  if (!v) return null;
  return {
    programId: v.program.id, done: v.tasksDone, total: v.tasksTotal, remaining: v.tasksTotal - v.tasksDone, next: v.next, rows: v.rows,
    quotes: v.facilityList.filter((f) => !f.closed && !f.paid && f.expires).map((f) => ({ facility: f.key, expires: f.expires! })),
  };
}

/** Save to Own terpadu yang aktif: jadwal, bulan berjalan, dan progres DP. */
export function getStoStatus(c: Customer, today: string) {
  const v = activeView(c, "sto", today);
  if (!v) return null;
  return { programId: v.program.id, program: v.program, rows: v.rows, months: v.months, current: v.months.find((m) => !m.done) ?? null, collected: v.collected, target: v.target, percent: v.collectedPct, settled: v.settled, facilities: v.facilities, schedule: v.program.schedule as any[], next: v.next };
}
/** Tugas milestone yang dicentang admin dan masih terbuka (janji "tidak menambah utang" tidak ditagih). */
export const openAdminTasks = (row: { tasks: { kind?: string; done: boolean; label: string }[] }) =>
  row.tasks.filter((t) => !t.done && (t.kind === "account" || t.kind === "custom"));

/** Hanya arah perubahan skor, tanpa angkanya. */
export function getRescoreResult(c: Customer): { at: string; direction: "membaik" | "tetap" | "menurun" } | null {
  const values = (c.state?.scores || []).map((s: any) => {
    const partial = typeof s.partial === "number" ? s.partial : (s.details || []).reduce((a: number, d: any) => a + (d.contribution ?? 0), 0);
    return { at: String(s.calculated_at || ""), value: typeof s.score === "number" ? (s.score as number) : s.coverage ? (partial / s.coverage) * 100 : null };
  }).filter((s) => s.value !== null && s.at);
  if (values.length < 2) return null;
  const last = values.at(-1)!, diff = Math.round((last.value! - values.at(-2)!.value!) * 10) / 10;
  return { at: last.at, direction: diff > 0 ? "membaik" : diff < 0 ? "menurun" : "tetap" };
}

export const optedIn = (c: Consent | null | undefined) => !!c && !!c.opted_in_at && !c.opted_out_at;
export function getConsentStatus(c: Customer, consent: Consent | null) {
  return { whatsapp: !consent?.opted_in_at ? "none" : consent.opted_out_at ? "opt_out" : "opt_in", paused: !!consent?.paused, biExpires: c.bi_consent_expires };
}

/** Data pembayaran berikutnya untuk menjawab pertanyaan; null bila tidak ada program aktif. */
export function nextPayment(c: Customer, today: string) {
  const kind = primaryKind(c.state);
  const v = kind ? activeView(c, kind, today) : null;
  if (!v) return null;
  const done = kind === "debt" ? v.tasksDone : v.paidRows,
    total = kind === "debt" ? v.tasksTotal : v.rows.length;
  return { kind: kind!, next: v.next, done, total };
}

export const firstName = (name: string) => {
  const n = name.trim().split(/\s+/).slice(0, 2).join(" ");
  // Nama dari KTP biasanya HURUF BESAR semua; disapa dengan huruf kapital di awal kata saja.
  return n && n === n.toUpperCase() && /[A-Z]/.test(n) ? n.toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase()) : n;
};
const nextText = (next: { total: number; due: string } | null) => (next ? `${rupiah(next.total)} pada ${tanggal(next.due)}` : "tidak ada, semua sudah terpenuhi");

export type Due = { capability: Capability; lead_id: string; key: string; template: TemplateCode | null; vars: Vars; trigger: string; not_after: string | null; data: Record<string, unknown>; /** menggantikan otonomi kebijakan */ autonomy?: "otomatis"; /** catatan untuk admin bila tanpa pesan */ reason?: string };
/** Setelah jatuh tempo: H+1, H+3, lalu tiap tujuh hari sampai lunas. */
/**
 * Kebiasaan bayar dari catatan terverifikasi: "tepat" bila minimal dua setoran semuanya tepat waktu, "sering telat" bila
 * minimal dua setoran dibayar setelah jatuh tempo (atau ada yang telat dan satu lagi masih menunggak). Selain itu biasa.
 */
export function payerTone(c: Customer, programId: string, rows: { month: number; due: string; status: string }[]): "tepat" | "biasa" | "sering_telat" {
  const paid = (c.state?.payments ?? []).filter((p) => p.program === programId && p.status === "verified");
  const dueOf = new Map(rows.map((r) => [r.month, r.due]));
  const late = paid.filter((p) => dueOf.has(p.month) && p.date > dueOf.get(p.month)!).length;
  const overdue = rows.filter((r) => r.status === "overdue").length;
  if (late >= 2 || (late >= 1 && overdue >= 1)) return "sering_telat";
  if (paid.length >= 2 && late === 0 && overdue === 0) return "tepat";
  return "biasa";
}
const toneSuffix = { tepat: "_tepat", biasa: "", sering_telat: "_bantu" } as const;

const lateStep = (diff: number) => (diff === -1 ? 1 : diff === -3 ? 2 : diff < 0 && diff % 7 === 0 ? 3 : 0);
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

/** Apa yang jatuh tempo hari ini. Kunci `key` membuat penjadwal aman dijalankan berulang. */
export function listDueActions(customers: Customer[], today: string, log: { lastOut: Record<string, string>; lastIn: Record<string, string> }, summaryDay = 1): Due[] {
  const out: Due[] = [];
  for (const c of customers) {
    const base = { nama: firstName(c.name) };
    const add = (capability: Capability, key: string, template: TemplateCode | null, vars: Vars, trigger: string, data: Record<string, unknown> = {}, valid = 0) =>
      out.push({ capability, lead_id: c.lead_id, key, template, vars: { ...base, ...vars }, trigger, not_after: addDays(today, valid), data });

    const saving = getSavingsSummary(c, today);
    if (saving) {
      const oldest = saving.rows.find((r) => r.status === "overdue");
      for (const r of saving.rows) {
        if (r.status === "paid" || r.status === "pending") continue;
        const diff = days(r.due, today);
        // Hanya tunggakan tertua yang ditagih, supaya tidak beruntun.
        const late = r === oldest ? lateStep(diff) : 0;
        const tone = toneSuffix[payerTone(c, saving.programId, saving.rows)];
        const template = diff === 3 ? (`saving_h3${tone}` as TemplateCode) : diff === 1 ? "saving_h1" : diff === 0 ? (`saving_h0${tone}` as TemplateCode) : late ? (["saving_late", "saving_late_2", "saving_late_3"] as const)[late - 1] : null;
        if (template)
          add("saving_reminder", `saving:${saving.programId}:${r.month}:${diff}`, template, { ke: String(r.month), nominal: rupiah(r.total), tanggal: tanggal(r.due), total: rupiah(saving.collected), persen: `${saving.percent}%` }, diff >= 0 ? `H-${diff} setoran ${r.month}` : `H+${-diff} setoran ${r.month}`, { programId: saving.programId, month: r.month });
      }
    }
    const debt = getMilestoneStatus(c, today);
    if (debt) {
      const oldest = debt.rows.find((r) => r.status === "overdue");
      for (const r of debt.rows) {
        if (r.status === "paid" || r.status === "pending") continue;
        const diff = days(r.due, today);
        if (r === oldest && lateStep(diff))
          add("milestone_reminder", `task:${debt.programId}:${r.month}:${diff}`, "task_late", { bulan: String(r.group), nominal: rupiah(r.total), tanggal: tanggal(r.due) }, `Terlambat tugas bulan ${r.group}`, { programId: debt.programId, month: r.month });
        if (diff === 3 || diff === 0)
          add("milestone_reminder", `task:${debt.programId}:${r.month}:${diff}`, "task_reminder", { bulan: String(r.group), nominal: rupiah(r.total), tanggal: tanggal(r.due) }, `Tenggat tugas bulan ${r.group}`, { programId: debt.programId, month: r.month });
      }
      for (const q of debt.quotes) {
        const diff = days(q.expires, today);
        if (diff === 7 || diff === 2) add("milestone_reminder", `quote:${debt.programId}:${q.facility}:${diff}`, "quote_expiry", { tanggal: tanggal(q.expires) }, `Quote kedaluwarsa H-${diff}`, { programId: debt.programId, facility: q.facility });
      }
    }
    const sto = getStoStatus(c, today);
    if (sto) {
      const oldest = sto.rows.find((r) => r.status === "overdue");
      for (const r of sto.rows) {
        const diff = days(r.due, today);
        const data = { programId: sto.programId, month: r.month };
        if (r.status !== "paid" && r.status !== "pending") {
          const vars = { bulan: String(r.month), nominal: rupiah(r.total), tanggal: tanggal(r.due) };
          const tone = toneSuffix[payerTone(c, sto.programId, sto.rows)];
          const template = diff === 3 ? (`sto_deposit_h3${tone}` as TemplateCode) : diff === 0 ? (`sto_deposit_h0${tone}` as TemplateCode) : r === oldest && lateStep(diff) ? "sto_late" : null;
          if (template) add("saving_reminder", `sto:${sto.programId}:${r.month}:deposit:${diff}`, template, vars, template === "sto_late" ? `Setoran bulan ${r.month} terlambat` : `Setoran bulan ${r.month}`, data);
        }
        // Pinjaman yang dijadwalkan lunas bulan ini: diingatkan H-7, H-3, dan hari H, sekaligus minta bukti lunas.
        const line = sto.schedule.find((x) => x.month === r.month);
        const lenders = ((line?.debts ?? []) as { facility: string; lender: string; final: boolean }[]).filter((d) => d.final && !c.state?.obligations.some((o) => `${o.owner}:${o.id}` === d.facility && o.closed));
        if ((diff === 7 || diff === 3 || diff === 0) && lenders.length)
          add("milestone_reminder", `sto:${sto.programId}:${r.month}:debt:${diff}`, diff === 7 ? "sto_debt_due" : diff === 3 ? "sto_debt_h3" : "sto_debt_h0", { bulan: String(r.month), pinjaman: "pinjaman " + lenders.map((d) => `ke-${stoDebtNumbers(sto.program).get(d.facility) ?? "?"}`).join(" dan "), tanggal: tanggal(r.due) }, `Pelunasan utang bulan ${r.month}`, { ...data, kind: "debt" });
        const open = openAdminTasks(r);
        if (diff === 5 && open.length)
          add("milestone_reminder", `sto:${sto.programId}:${r.month}:tasks:${diff}`, "sto_tasks_pending", { bulan: String(r.month), tugas: open.map((t, i) => `(${i + 1}) ${t.label}.`).join(" "), tanggal: tanggal(r.due) }, `Tugas bulan ${r.month}`, { ...data, kind: "tasks" });
      }
    }
    if (Number(today.slice(8)) === summaryDay) {
      if (sto)
        add("monthly_summary", `monthly:${c.lead_id}:${today.slice(0, 7)}`, "monthly_sto", { total: rupiah(sto.collected), persen: `${sto.percent}%`, target: rupiah(sto.target ?? 0), lunas: String(sto.settled), utang: String(sto.facilities), berikutnya: nextText(sto.next) }, "Rangkuman bulanan Save to Own", { resume: true });
      else if (saving)
        add("monthly_summary", `monthly:${c.lead_id}:${today.slice(0, 7)}`, "monthly_saving", { total: rupiah(saving.collected), persen: `${saving.percent}%`, target: rupiah(saving.target), sisa: rupiah(saving.remaining), berikutnya: nextText(saving.next) }, "Resume bulanan", { resume: true }, 2);
      else if (debt)
        add("monthly_summary", `monthly:${c.lead_id}:${today.slice(0, 7)}`, "monthly_debt", { selesai: String(debt.done), jumlah: String(debt.total), tersisa: String(debt.remaining), berikutnya: nextText(debt.next) }, "Resume bulanan", { resume: true }, 2);
    }
    if (c.bi_consent_expires && days(c.bi_consent_expires, today) < 30) {
      const ended = days(c.bi_consent_expires, today) < 0;
      add("consent_renewal", `consent:${c.lead_id}:${c.bi_consent_expires.slice(0, 10)}`, ended ? "consent_expired" : "consent_renewal", { tanggal: tanggal(c.bi_consent_expires) }, ended ? "Persetujuan BI Checking sudah berakhir" : "Persetujuan BI Checking hampir berakhir", { expires: c.bi_consent_expires }, 7);
    }
    const rescore = getRescoreResult(c);
    if (rescore && days(today, rescore.at) >= 0 && days(today, rescore.at) <= 2)
      add("rescore_news", `rescore:${c.lead_id}:${rescore.at}`, "rescore_news", { arah: rescore.direction }, "Skor dihitung ulang", {}, 5);
    const lastOut = log.lastOut[c.lead_id],
      lastIn = log.lastIn[c.lead_id];
    if (lastOut && days(today, lastOut) >= 14 && (!lastIn || lastIn < lastOut) && getCustomerProgram(c))
      add("silent_followup", `silent:${c.lead_id}:${lastOut.slice(0, 10)}`, "silent_followup", {}, "Tanpa respons 14 hari", {}, 3);
    const late = (saving?.late ?? 0) + (debt?.rows.filter((r) => r.status === "overdue").length ?? 0) + (sto?.rows.filter((r) => r.status === "overdue").length ?? 0);
    if (late >= 2) add("late_risk", `risk:${c.lead_id}:${late}`, null, {}, `${late} pembayaran lewat jatuh tempo`);
  }
  return out;
}

/** Diperiksa ulang tepat sebelum kirim: pengingat tidak dikirim bila sudah dibayar atau diperpanjang. */
export function stillRelevant(a: { kind: string; data: Record<string, unknown> }, c: Customer, today: string) {
  const sto = (a.kind === "saving_reminder" || a.kind === "milestone_reminder") ? getStoStatus(c, today) : null;
  if (sto && sto.programId === a.data.programId) {
    const row = sto.rows.find((r) => r.month === a.data.month);
    if (!row) return false;
    if (a.data.kind === "tasks") return openAdminTasks(row).length > 0;
    if (a.data.kind === "debt") return row.tasks.some((t) => t.kind === "debt" && !t.done);
    return row.status !== "paid" && row.status !== "pending";
  }
  if (a.kind === "saving_reminder" || a.kind === "milestone_reminder") {
    const v =a.kind === "saving_reminder" ? getSavingsSummary(c, today) : getMilestoneStatus(c, today);
    if (!v || v.programId !== a.data.programId) return false;
    if (a.data.facility) return (v as NonNullable<ReturnType<typeof getMilestoneStatus>>).quotes.some((q) => q.facility === a.data.facility);
    const row = v.rows.find((r) => r.month === a.data.month);
    return !!row && row.status !== "paid" && row.status !== "pending";
  }
  if (a.kind === "signature_request") return !!c.state?.declarations?.some((d) => d.id === a.data.declarationId && (d.status === "awaiting_signature" || d.status === "rejected"));
  if (a.kind === "consent_renewal") return c.bi_consent_expires === a.data.expires;
  return true;
}
