import { applyBankStatements, compactStatementState, bankStatementAssessment, statementIndicators, type StatementRun, type StatementRevision, type StatementReview, type StatementSnapshot } from "./bank-statements";
import {ageOn} from "./simple-rac";
import {applyFinancialDocument,FinancialDocument,DocumentPolicy,documentGaps,coverageMonths} from './financial-documents';
import {
  statementCoverage,
  completeness,
  initialEnrichment,
} from "./enrichment";
import { applyEnrichment, Enrichment, profileRacInputs } from "./enrichment";
import {
  applyDeclaration,
  Declaration,
  Template,
  declarationGaps,
} from "./declarations";
import { z } from "zod";
import {
  idr,
  text,
  savingInput,
  savingCalculation,
  obligationSchema,
  Obligation,
  dbr,
  allocate,
} from "./finance";
import { monthDate } from "../v2/calculations";
import { applySto } from "./sto-engine";
import { racWeights, draftRules, Rule, scoreModel, validateModel, upgradeRules } from "./rac";
export type Schedule = {
  month: number;
  installment_month?: number;
  due: string;
  saving: number;
  fee: number;
  debt: number;
  total: number;
  facility?: string;
};
export type Program = {
  id: string;
  kind: "saving" | "debt" | "sto";
  status: "draft" | "active" | "completed";
  terms: any;
  schedule: Schedule[];
  created_at: string;
  activated_at?: string;
  /** keringanan geser tanggal setor yang sudah dijalankan (schedule-shift) */
  reliefs?: { month: number; from: string; to: string; days: number; by: string; at: string; reason: string }[];
  version: string;
};
export type Payment = {
  id: string;
  program: string;
  month: number;
  date: string;
  amount: number;
  method: string;
  bank: string;
  sender: string;
  reference: string;
  proof: string;
  notes: string;
  status: "draft" | "pending" | "verified" | "rejected" | "reversed";
  allocation?: { saving: number; fee: number; debt: number; unapplied: number };
  reconciliation?: string;
  verifier?: string;
  verified_at?: string;
  reason?: string;
};
export type Profile = {
  document_review_required?:boolean;
  bonus_pattern?: "regular" | "irregular" | "none";
  payment_inputs?: Record<string, number | null>;
  statement_months?: {
    owner: "borrower" | "co_borrower";
    month: string;
    path: string;
  }[];
  owner: "borrower" | "co_borrower";
  salary: number;
  additional: number;
  expenses: number;
  dependents: number;
  employer: string;
  industry: string;
  address: string;
  tenure: string;
  employment: string;
  education: string;
  marital: string;
  history: number[];
  savings: number[];
  bonuses: number[];
  card_expenses: number;
  card_minimum: number;
  statements: string[];
  verified: boolean;
  verified_by?: string;
};
export type State = {
  statement_runs?: StatementRun[];
  statement_revisions?: StatementRevision[];
  statement_reviews?: StatementReview[];
  statement_snapshots?: StatementSnapshot[];
  financial_documents?:FinancialDocument[];
  document_policy?:DocumentPolicy;
  notes?:{id:string;text:string;actor:string;at:string}[];
  project_label?:{name:string;reference:string;actor:string;at:string};
  enrichment?: Enrichment;
  declarations?: Declaration[];
  templates?: Template[];
  declaration_policy?: { required_on_activation: boolean };
  credit_coverage?: Record<
    string,
    { at: string; reviewed_by: string; evidence: string }
  >;
  version: number;
  profiles: Profile[];
  obligations: Obligation[];
  programs: Program[];
  payments: Payment[];
  dbr_history: any[];
  /** Simulasi RPC/KPR terakhir yang disimpan petugas (tidak mempengaruhi skor resmi). */
  simulation?: any;
  /** Riwayat Mortgage Readiness Score (1–1.000) tiap kali skor gabungan berubah. */
  readiness?: any[];
  scores: any[];
  rules: Rule[];
  model_status: "draft" | "published";
  model_history: any[];
  tasks: {
    id: string;
    title: string;
    status: string;
    assignee: string;
    due: string;
    source: string;
  }[];
  events: { id: string; action: string; at: string; actor: string }[];
};
export const emptyState = (): State => ({
  version: 0,
  profiles: [],
  obligations: [],
  programs: [],
  payments: [],
  dbr_history: [],
  scores: [],
  rules: draftRules(),
  model_status: "draft",
  model_history: [],
  tasks: [],
  events: [],
});
const profileSchema = z.object({
  owner: z.enum(["borrower", "co_borrower"]),
  salary: idr,
  additional: idr,
  expenses: idr,
  dependents: z.number().int().min(0).max(30),
  employer: text,
  industry: text,
  address: text,
  tenure: text,
  employment: text,
  education: text,
  marital: text,
  history: z.array(idr).max(6),
  savings: z.array(idr).max(6),
  bonuses: z.array(idr).max(6),
  card_expenses: idr,
  card_minimum: idr,
  statements: z.array(text).max(6),
});
const paymentSchema = z.object({
  program: text,
  month: z.number().int().positive(),
  date: z.iso.date(),
  amount: idr.refine((n) => n > 0),
  method: text,
  bank: text,
  sender: text,
  reference: text,
  proof: z.string().max(1000),
  notes: z.string().max(2000).default(""),
});
const ruleSchema = z.object({
  key: text,
  weight: z.number().min(0).max(100),
  enabled: z.boolean(),
  mandatory: z.boolean(),
  source: text,
  formula: text,
  version: text,
  reviewed: z.boolean(),
  fairness_reviewed: z.boolean(),
  effective: z.string(),
  ranges: z
    .array(
      z.object({
        min: z.number(),
        max: z.number(),
        score: z.number().min(0).max(100),
      }),
    )
    .max(100),
  config: z.record(z.string(), z.union([z.number(), z.string()])),
});
export const privileged = new Set([
  "coverage-confirm",
  "profile-verify",
  "obligation-verify",
  "quote-verify",
  "activate",
  "payment-verify",
  "payment-reject",
  "payment-reverse",
  "schedule-shift",
  "creditor-confirm",
  "rules-save",
  "rules-publish",
]);
const adminRoles = ["organization_admin", "super_admin", "finance", "bank_admin"];
export function totals(s: State, pid: string, month?: number) {
  return s.payments
    .filter(
      (p) =>
        p.program === pid &&
        p.status === "verified" &&
        (month === undefined || p.month === month),
    )
    .reduce(
      (a, p) => ({
        saving: a.saving + (p.allocation?.saving || 0),
        fee: a.fee + (p.allocation?.fee || 0),
        debt: a.debt + (p.allocation?.debt || 0),
        unapplied: a.unapplied + (p.allocation?.unapplied || 0),
      }),
      { saving: 0, fee: 0, debt: 0, unapplied: 0 },
    );
}
function requireValue(v: unknown, message: string): asserts v {
  if (!v) throw new Error(message);
}
export function milestones(s: State, today: string) {
  return s.programs
    .filter((p) => p.status !== "draft")
    .flatMap((p) => {
      const rows = p.schedule.map((row) => {
        const t = totals(s, p.id, row.month),
          verified = t.saving + t.fee + t.debt,
          pending = s.payments.some(
            (x) =>
              x.program === p.id &&
              x.month === row.month &&
              x.status === "pending",
          );
        return {
          id: p.id + ":" + row.month,
          program: p.id,
          track: p.kind,
          title:
            (p.kind === "saving" ? "Tabungan" : p.kind === "sto" ? "Save to Own" : "Pelunasan") +
            " bulan " +
            row.month,
          due: row.due,
          scheduled: row.total,
          verified,
          outstanding: Math.max(0, row.total - verified),
          status:
            verified >= row.total
              ? "completed"
              : pending
                ? "pending"
                : row.due < today
                  ? "overdue"
                  : verified > 0
                    ? "partial"
                    : row.due === today
                      ? "due"
                      : "upcoming",
          payments: s.payments.filter(
            (x) => x.program === p.id && x.month === row.month,
          ),
          facility: row.facility,
          facilities: [row.facility, ...(((row as any).debts || []) as { facility: string }[]).map((d) => d.facility)].filter(Boolean) as string[],
        };
      });
      const step = (key: string, title: string, done: boolean) => ({
        id: p.id + ":" + key,
        program: p.id,
        track: p.kind,
        title,
        due:
          key === "activation" || key.startsWith("prep")
            ? p.terms.start
            : p.schedule.at(-1)?.due || p.terms.start,
        scheduled: 0,
        verified: 0,
        outstanding: 0,
        status: done ? "completed" : "blocked",
        payments: [] as Payment[],
        facility: undefined as string | undefined,
      });
      return [
        step("activation", "Program diaktifkan", true),
        ...(p.kind === "debt"
          ? [
              "Data kredit diverifikasi",
              "Fasilitas dipilih",
              "Nominal pelunasan dikonfirmasi",
              "Rencana disetujui",
            ].map((t, i) => step("prep" + i, t, true))
          : []),
        ...rows,
        ...(p.kind === "saving" || p.kind === "sto"
          ? [
              step(
                "dp",
                "Target DP terverifikasi",
                (p.kind === "sto" ? p.terms.initial : p.terms.calculation.initial) + totals(s, p.id).saving >=
                  p.terms.target,
              ),
            ]
          : []),
        ...(p.kind === "saving"
          ? []
          : p.terms.facilities.flatMap((f: any) => {
              const closed = s.obligations.some(
                (o) => o.id === f.id && o.owner === f.owner && o.closed,
              );
              return [
                step(
                  "paid" + f.id,
                  "Pembayaran " + f.lender + " terverifikasi",
                  rows.some((r) => r.facilities.includes(f.owner + ":" + f.id)) &&
                    rows
                      .filter((r) => r.facilities.includes(f.owner + ":" + f.id))
                      .every((r) => r.status === "completed"),
                ),
                step(
                  "closure" + f.id,
                  "Konfirmasi kreditur: " + f.lender,
                  closed,
                ),
                step("settled" + f.id, "Utang selesai: " + f.lender, closed),
              ];
            })),
        ...(p.kind === "debt"
          ? [
              step(
                "dbr",
                "DBR dihitung ulang setelah penutupan",
                recoveryDbrReady(s, p),
              ),
            ]
          : []),
        step("complete", "Program selesai", p.status === "completed"),
      ];
    });
}
function recoveryDbrReady(s: State, p: Program) {
  const facilities = p.terms.facilities || [];
  return (
    facilities.length > 0 &&
    facilities.every((f: any) => {
      const o = s.obligations.find((o) => o.id === f.id && o.owner === f.owner);
      return (
        o?.closed &&
        s.dbr_history.some(
          (h) =>
            h.state_version >=
              ((o as any).closure_version || Number.MAX_SAFE_INTEGER) &&
            h.before !== null,
        )
      );
    })
  );
}
export function recompute(s: State, today: string) {
  for (const p of s.programs.filter((p) => p.status !== "draft")) {
    const paid = p.schedule.every((r) => {
      const t = totals(s, p.id, r.month);
      return t.saving >= r.saving && t.fee >= r.fee && t.debt >= r.debt;
    });
    const closed =
      p.kind === "saving" ||
      p.terms.facilities.every((f: any) =>
        s.obligations.some(
          (o) => o.id === f.id && o.owner === f.owner && o.closed,
        ),
      );
    p.status =
      paid && closed && (p.kind === "saving" || recoveryDbrReady(s, p))
        ? "completed"
        : "active";
  }
  const flags = milestones(s, today)
    .filter((m) => ["overdue", "pending"].includes(m.status))
    .map((m) => ({
      id: "milestone:" + m.id,
      title:
        (m.status === "pending"
          ? "Verifikasi pembayaran: "
          : "Tindak lanjut terlambat: ") + m.title,
      source: m.id,
    }));
  const completion = completeness(initialEnrichment(s), coverageMonths(s).statement);
  if (completion.percent < 100)
    flags.push({
      id: "enrichment",
      title: "Lengkapi data SIAPKPR (" + completion.percent + "%)",
      source: "profile",
    });
  if (completion.missing.some((m) => m.includes("rekening koran")))
    flags.push({
      id: "statement-months",
      title: `Lengkapi cakupan rekening koran ${coverageMonths(s).statement} bulan berurutan`,
      source: "documents",
    });
  if (s.profiles.length === 0)
    flags.push({
      id: "profile",
      title: "Lengkapi profil finansial nasabah",
      source: "profile",
    });
  if (s.profiles.some((p) => p.statements.length < Math.min(6, coverageMonths(s).statement)))
    flags.push({
      id: "documents",
      title: `Lengkapi rekening koran ${coverageMonths(s).statement} bulan`,
      source: "documents",
    });
  if (!s.scores.length || s.scores.at(-1).score === null)
    flags.push({
      id: "rac",
      title: "Tinjau kelengkapan data dan formula RAC",
      source: "rac",
    });
  for (const p of s.programs.filter(
    (p) => p.kind === "debt" && p.status === "active",
  ))
    if (p.schedule.every((r) => totals(s, p.id, r.month).debt >= r.debt))
      flags.push({
        id: "creditor:" + p.id,
        title: "Minta bukti penutupan dari kreditur",
        source: p.id,
      });
  if ((s as any).onboarding_complete === false)
    flags.push({
      id: "onboarding",
      title: "Selesaikan OCR, BI dan finalisasi lead",
      source: "onboarding",
    });
  if (s.profiles.some((p) => !p.verified))
    flags.push({
      id: "income-review",
      title: "Verifikasi profil dan kelayakan pendapatan",
      source: "profile",
    });
  if (s.obligations.some((o) => !o.closed && !o.monthly_verified))
    flags.push({
      id: "obligation-review",
      title: "Konfirmasi kewajiban bulanan termasuk KOL 5",
      source: "dbr",
    });
  if (s.programs.some((p) => p.kind === "debt" && p.status === "draft"))
    flags.push({
      id: "settlement-review",
      title: "Tinjau quote kreditur dan aktivasi rencana recovery",
      source: "recovery",
    });
  if (
    !s.dbr_history.length ||
    s.dbr_history.at(-1).before === null ||
    s.obligations.some(
      (o) =>
        o.closed &&
        (o as any).closure_version > s.dbr_history.at(-1)?.state_version,
    )
  )
    flags.push({
      id: "dbr-review",
      title: "Lengkapi input dan hitung ulang DBR",
      source: "dbr",
    });
  for (const m of milestones(s, today).filter(
    (m) =>
      ["upcoming", "due"].includes(m.status) &&
      Date.parse(m.due) - Date.parse(today) <= 7 * 86400000,
  ))
    flags.push({
      id: "reminder:" + m.id,
      title: "Pengingat jadwal: " + m.title + " pada " + m.due,
      source: m.id,
    });
  if (s.programs.length && s.programs.every((p) => p.status === "completed"))
    flags.push({
      id: "readiness-review",
      title: "Tinjau kesiapan KPR bersama petugas; keputusan tetap pada bank",
      source: "readiness",
    });
  for (const type of declarationGaps(s, undefined, undefined, today))
    flags.push({
      id: "declaration:" + type,
      title: "Lengkapi deklarasi dan review template: " + type,
      source: "declarations",
    });
  if (s.declarations?.some((d) => d.status === "awaiting_signature"))
    flags.push({
      id: "signature-followup",
      title: "Minta dokumen bertanda tangan dari nasabah",
      source: "declarations",
    });
  if (s.enrichment?.status === "awaiting_review" && !s.programs.length)
    flags.push({
      id: "simulation-followup",
      title: "Tinjau profil dan buat simulasi program sesuai kebutuhan",
      source: "program",
    });
  const ids = new Set(flags.map((f) => f.id));
  for (const t of s.tasks.filter((t) => t.source !== "manual"))
    if (!ids.has(t.id)) t.status = "resolved";
  for (const f of flags) {
    const old = s.tasks.find((t) => t.id === f.id);
    if (old) {
      if (old.status === "resolved") old.status = "open";
    } else s.tasks.push({ ...f, status: "open", assignee: "", due: today });
  }
}
export type Command = { action: string; data: any };
export function transition(
  original: State,
  command: Command,
  actor: string,
  role: string,
  at: string,
  eventId: string,
): State {
  requireValue(role !== "auditor", "Auditor hanya dapat membaca");
  const { action, data: b } = command;
  if (privileged.has(action))
    requireValue(
      adminRoles.includes(role),
      "Tindakan ini memerlukan Finance/Admin",
    );
  if (action.startsWith("rules-"))
    requireValue(
      ["organization_admin", "super_admin", "bank_admin"].includes(role),
      "Konfigurasi model memerlukan administrator",
    );
  const s = structuredClone(original),
    today = new Date(at).toLocaleDateString("en-CA", {
      timeZone: "Asia/Jakarta",
    });
  s.rules = upgradeRules(s.rules);
  const program = () => {
    const p = s.programs.find((x) => x.id === b.program);
    requireValue(p, "Program tidak ditemukan");
    return p;
  };
  if (
    applyBankStatements(s,action,b,actor,role,at,eventId) ||
    applyFinancialDocument(s,action,b,actor,role,at,eventId) ||
    applyEnrichment(s, action, b, actor, at) ||
    applyDeclaration(s, action, b, actor, role, at, eventId) ||
    applySto(s, action, b, actor, role, at, eventId)
  ) {
  } else if(action==='project-label'){
    requireValue(['organization_admin','super_admin','bank_admin'].includes(role),'Pemetaan proyek memerlukan administrator');s.project_label={name:text.parse(b.name),reference:text.parse(b.reference),actor,at};
  } else if (action === "profile-save") {
    const p = profileSchema.parse(b);
    s.profiles = s.profiles.filter((x) => x.owner !== p.owner);
    s.profiles.push({ ...p, document_review_required:!!s.enrichment?.data.review_documents, verified: false });
  } else if (action === "profile-verify") {
    const p = s.profiles.find((p) => p.owner === b.owner);
    requireValue(
      p &&
        ((p.statements.length === 6 && new Set(p.statements).size === 6) ||
          (!!p.statement_months &&
            statementCoverage(
              { statements: p.statement_months } as any,
              p.owner,
              p.statements,
            ))) &&
        p.history.length === 6,
      "Lengkapi profil, riwayat dan enam rekening koran",
    );
    if(p.document_review_required)requireValue(documentGaps(s,p.owner,today).length===0,'Dokumen penghasilan belum lengkap/terverifikasi: '+documentGaps(s,p.owner,today).join(', '));
    p.verified = true;
    p.verified_by = actor;
  } else if (action === "coverage-confirm") {
    const owner = z.enum(["borrower", "co_borrower"]).parse(b.owner);
    s.credit_coverage = {
      ...s.credit_coverage,
      [owner]: { at, reviewed_by: actor, evidence: text.parse(b.evidence) },
    };
  } else if (action === "obligation-save") {
    const p = obligationSchema.parse({
      ...b,
      monthly_verified: false,
      closed: false,
      closure_evidence: "",
    });
    const old = s.obligations.find((x) => x.id === p.id && x.owner === p.owner);
    requireValue(
      !old?.closed,
      "Fasilitas ditutup: gunakan snapshot baru untuk koreksi",
    );
    requireValue(
      !s.programs.some(
        (x) =>
          x.status !== "draft" &&
          (x.kind === "debt" || x.kind === "sto") &&
          x.terms.facilities.some(
            (f: any) => f.id === p.id && f.owner === p.owner,
          ),
      ),
      "Fasilitas pada program aktif tidak dapat diubah tanpa amandemen",
    );
    s.obligations = s.obligations.filter(
      (x) => x.id !== p.id || x.owner !== p.owner,
    );
    s.obligations.push(p);
    if (s.credit_coverage) delete s.credit_coverage[p.owner];
  } else if (action === "obligation-verify") {
    const o = s.obligations.find((x) => x.id === b.id && x.owner === b.owner);
    requireValue(
      o && o.evidence && o.monthly !== null,
      "Bukti kewajiban bulanan diperlukan",
    );
    o.monthly_verified = true;
  } else if (action === "saving-save") {
    const v = savingInput.parse(b);
    if (v.initial_verified || v.plafond_verified)
      requireValue(
        adminRoles.includes(role),
        "Verifikasi saldo/plafond memerlukan Finance/Admin",
      );
    s.programs.push({
      id: eventId,
      kind: "saving",
      status: "draft",
      terms: { ...v, calculation: savingCalculation(v) },
      schedule: savingCalculation(v).schedule,
      created_at: at,
      version: "sto-v4.0",
    });
  } else if (action === "debt-save") {
    const v = z
      .object({
        start: z.iso.date(),
        planned_monthly: idr.optional(),
        duration: z.number().int().min(1).max(36),
        facilities: z
          .array(
            z.object({
              id: text,
              owner: z.enum(["borrower", "co_borrower"]),
              settlement: idr.refine((n) => n > 0),
              quote: text,
              target: z.iso.date(),
              quote_date: z.iso.date().optional(),
              quote_expires: z.iso.date().optional(),
              charges: idr.default(0),
            }),
          )
          .min(1)
          .max(30),
      })
      .parse(b);
    requireValue(
      new Set(v.facilities.map((f) => f.owner + ":" + f.id)).size ===
        v.facilities.length,
      "Fasilitas duplikat",
    );
    const facilities = v.facilities.map((f) => {
      const o = s.obligations.find((o) => o.id === f.id && o.owner === f.owner);
      requireValue(
        o && !o.closed && [1, 5].includes(o.kol),
        "Pilih fasilitas KOL 1/5 yang belum ditutup",
      );
      requireValue(!f.quote_date || !f.quote_expires || f.quote_expires >= f.quote_date, "Masa berlaku quote tidak valid");
      idr.parse(f.settlement + f.charges);
      return { ...f, lender: o.lender, outstanding: o.outstanding, kol: o.kol, quote_verified: false };
    });
    let month = 0;
    const schedule = facilities.flatMap((f) =>
      allocate(f.settlement+(f.charges||0), v.duration).map((n, i) => ({
        month: ++month,
        installment_month: i + 1,
        due: monthDate(v.start, i),
        saving: 0,
        fee: 0,
        debt: n,
        total: n,
        facility: f.owner + ":" + f.id,
      })),
    );
    requireValue(
      facilities.every((f) => f.target >= monthDate(v.start, v.duration - 1)),
      "Target penyelesaian mendahului jadwal pembayaran terakhir",
    );
    s.programs.push({
      id: eventId,
      kind: "debt",
      status: "draft",
      terms: { ...v, facilities },
      schedule,
      created_at: at,
      version: "debt-settlement-v4.0",
    });
  } else if (action === "quote-verify") {
    const p = program();
    requireValue(
      p.kind === "debt" && p.status === "draft",
      "Hanya draf recovery",
    );
    for (const f of p.terms.facilities) {
      requireValue(f.quote, "Bukti quote diperlukan");
      requireValue(!f.quote_expires||f.quote_expires>=today,"Quote kreditur sudah kedaluwarsa");
      f.quote_verified = true;
      f.verified_by = actor;
      f.verified_at = at;
    }
  } else if (action === "activate") {
    const p = program();
    requireValue(p.status === "draft", "Program sudah diaktifkan");
    // Save to Own terpadu: SP wajib sudah ditandatangani dan diverifikasi sebelum program jalan.
    if (p.kind === "sto")
      requireValue(
        (s.declarations || []).some((d) => d.type === ("sto" as any) && d.program === p.id && d.status === "verified"),
        "Surat pernyataan Save to Own belum ditandatangani dan diverifikasi",
      );
    if (s.declaration_policy?.required_on_activation && p.kind !== "sto")
      requireValue(
        declarationGaps(s, p.kind, p.id, today).length === 0,
        "Deklarasi wajib belum diverifikasi dengan template yang disetujui legal",
      );
    if (p.kind === "debt")
      requireValue(
        p.terms.facilities.every(
          (f: any) =>
            f.quote_verified && (!f.quote_expires||f.quote_expires>=today) &&
            s.obligations.some(
              (o) => o.id === f.id && o.owner === f.owner && o.monthly_verified,
            ),
        ),
        "Verifikasi quote dan cicilan setiap fasilitas dahulu",
      );
    requireValue(
      !s.programs.some(
        (x) =>
          x.id !== p.id &&
          x.status === "active" &&
          ((p.kind === "saving" && x.kind === "saving") ||
            (p.kind === "sto" && x.kind === "sto") ||
            (p.kind !== "saving" &&
              (x.kind === "debt" || x.kind === "sto") &&
              (x.terms.facilities || []).some((f: any) =>
                (p.terms.facilities || []).some(
                  (g: any) => g.id === f.id && g.owner === f.owner,
                ),
              ))),
      ),
      "Ada program aktif untuk target/fasilitas yang sama",
    );
    p.status = "active";
    p.activated_at = at;
  } else if (action === "payment-save") {
    const v = paymentSchema.parse(b),
      p = program();
    requireValue(p.status === "active", "Pembayaran hanya untuk program aktif");
    requireValue(
      p.schedule.some((r) => r.month === v.month),
      "Periode pembayaran tidak ditemukan",
    );
    requireValue(
      !s.payments.some(
        (p) =>
          p.reference.trim().toLowerCase() === v.reference.trim().toLowerCase(),
      ),
      "Referensi transaksi duplikat",
    );
    s.payments.push({ ...v, id: eventId, status: "draft" });
  } else if (action === "payment-submit") {
    const p = s.payments.find((p) => p.id === b.id);
    requireValue(
      p && p.status === "draft" && p.proof,
      "Draf pembayaran dan bukti transfer diperlukan",
    );
    p.status = "pending";
  } else if (action === "payment-verify" || action === "payment-reject") {
    const p = s.payments.find((p) => p.id === b.id);
    requireValue(
      p && p.status === "pending",
      "Transaksi sudah diproses / belum diajukan",
    );
    if (action === "payment-reject") {
      p.status = "rejected";
      p.reason = text.parse(b.reason);
    } else {
      const reconciliation = text.parse(b.reconciliation);
      requireValue(
        !s.payments.some(
          (x) => x.status === "verified" && x.reconciliation === reconciliation,
        ),
        "Referensi rekonsiliasi telah digunakan",
      );
      const alloc = z
        .object({ saving: idr, fee: idr, debt: idr, unapplied: idr })
        .parse(b.allocation);
      requireValue(
        Object.values(alloc).reduce((s, n) => s + BigInt(n), 0n) ===
          BigInt(p.amount),
        "Alokasi harus tepat sama dengan nominal transfer",
      );
      const plan = s.programs.find((x) => x.id === p.program)!,
        row = plan.schedule.find((r) => r.month === p.month)!,
        prior = totals(s, p.program, p.month);
      for (const key of ["saving", "fee", "debt"] as const)
        requireValue(
          alloc[key] + prior[key] <= row[key],
          "Alokasi melebihi kewajiban " +
            key +
            "; catat kelebihan sebagai kredit belum dialokasikan",
        );
      p.status = "verified";
      p.allocation = alloc;
      p.reconciliation = reconciliation;
      p.verifier = actor;
      p.verified_at = at;
    }
  } else if (action === "payment-reverse") {
    const p = s.payments.find((p) => p.id === b.id);
    requireValue(p && p.status === "verified", "Hanya pembayaran terverifikasi yang bisa dibatalkan");
    const line = s.programs.find((x) => x.id === p.program)?.schedule.find((r) => r.month === p.month) as any;
    const lineFacilities: string[] = [line?.facility, ...((line?.debts || []) as { facility: string }[]).map((d) => d.facility)].filter(Boolean);
    requireValue(
      !s.obligations.some((o) => lineFacilities.includes(o.owner + ":" + o.id) && o.closed),
      "Fasilitas sudah dikonfirmasi lunas; validasi tidak bisa dibatalkan",
    );
    p.status = "reversed";
    p.reason = text.parse(b.reason);
    Object.assign(p, { reversed_by: actor, reversed_at: at });
  } else if (action === "schedule-shift") {
    // Keringanan: hanya menggeser tanggal jatuh tempo satu bulan. Nominal, alokasi, dan aturan skor tidak berubah.
    const p = s.programs.find((x) => x.id === b.program);
    requireValue(p && p.status === "active", "Hanya program aktif yang jadwalnya bisa digeser");
    const idx = p.schedule.findIndex((r) => r.month === b.month);
    requireValue(idx >= 0, "Bulan tidak ada di jadwal");
    const days = Number(b.days);
    requireValue(Number.isInteger(days) && days >= 1 && days <= 30, "Geser jadwal 1 sampai 30 hari");
    requireValue(!s.payments.some((x) => x.program === p.id && x.month === b.month && (x.status === "pending" || x.status === "verified")), "Bulan ini sudah dibayar atau sedang diperiksa");
    const row = p.schedule[idx] as { due: string };
    const to = new Date(Date.parse(row.due + "T00:00:00Z") + days * 86_400_000).toISOString().slice(0, 10);
    const following = p.schedule[idx + 1] as { due: string } | undefined;
    requireValue(!following || to < following.due, "Tanggal baru melewati jatuh tempo bulan berikutnya");
    p.reliefs = [...(p.reliefs ?? []), { month: b.month, from: row.due, to, days, by: actor, at, reason: String(b.reason ?? "").slice(0, 200) }];
    row.due = to;
  } else if (action === "creditor-confirm") {
    const o = s.obligations.find((o) => o.id === b.id && o.owner === b.owner);
    requireValue(o && !o.closed, "Fasilitas tidak ditemukan / sudah ditutup");
    o.closure_evidence = text.parse(b.evidence);
    o.closed = true;
    Object.assign(o, {
      closure_version: s.version + 1,
      closure_reference: text.parse(b.reference),
      closure_at: at,
      closure_by: actor,
    });
    o.monthly_verified = true;
    requireValue(
      text.parse(b.reference),
      "Referensi konfirmasi kreditur diperlukan",
    );
  } else if (action === "dbr-save") {
    const v = z
      .object({
        joint: z.boolean(),
        kpr: idr,
        settle: z.array(z.string()),
        threshold: z.number().min(0).max(100).nullable(),
      })
      .parse(b);
    const primary = s.profiles.find((p) => p.owner === "borrower"),
      spouse = s.profiles.find((p) => p.owner === "co_borrower");
    s.dbr_history.push({
      ...dbr({
        ...v,
        coverage_verified:
          !!s.credit_coverage?.borrower &&
          (!v.joint || !!s.credit_coverage?.co_borrower),
        borrower: (primary?.salary || 0) + (primary?.additional || 0),
        spouse: (spouse?.salary || 0) + (spouse?.additional || 0),
        borrower_verified: !!primary?.verified&&(!primary.document_review_required||documentGaps(s,"borrower",today).length===0),
        spouse_verified: !!spouse?.verified&&(!spouse.document_review_required||documentGaps(s,"co_borrower",today).length===0),
        obligations: s.obligations,
      }),
      input: v,
      at,
      version_at: Date.parse(at),
      state_version: s.version + 1,
    });
  } else if (action === "readiness-record") {
    const v = z.object({ score: z.number().int().min(1).max(1000), score100: z.number().min(0).max(100), coverage: z.number().min(0).max(100), provisional: z.boolean(), grade: z.string().max(20).nullable(), trigger: z.string().max(120).optional() }).parse(b);
    const last = (s.readiness || []).at(-1);
    if (!last || last.score !== v.score || last.coverage !== v.coverage) s.readiness = [...(s.readiness || []), { ...v, at, actor }].slice(-60);
  } else if (action === "simulation-save") {
    const num = z.number().finite().min(0).max(1_000_000_000_000);
    const v = z.object({ plafon: z.number().min(0).max(100000), tenor: z.number().min(1).max(40), rate: z.number().min(0).max(100), main: num.nullable(), spouse: num.nullable(), extra: num.nullable(), pm: z.number().min(0).max(100), ps: z.number().min(0).max(100), pe: z.number().min(0).max(100), kpr: num.nullable(), paid: z.array(z.string().max(100)).max(50) }).parse(b);
    s.simulation = { ...v, at, actor };
  } else if (action === "rules-load") {
    s.rules = z.array(ruleSchema).length(racWeights.length).parse(b.rules);
    validateModel(s.rules);
    s.model_status = "published";
    s.model_history.push({
      rules: structuredClone(s.rules),
      source_model: b.model_id,
      at,
    });
  } else if (action === "rules-save") {
    s.rules = z.array(ruleSchema).length(racWeights.length).parse(b.rules);
    s.model_status = "draft";
  } else if (action === "rules-publish") {
    validateModel(s.rules);
    s.model_status = "published";
    s.model_history.push({
      rules: structuredClone(s.rules),
      published_by: actor,
      at,
    });
  } else if (action === "rac-from-profile") {
    const inputs = profileRacInputs(s, today);
    if(s.statement_runs?.length){const bank=bankStatementAssessment(s,'borrower',today);for(const [key] of statementIndicators)inputs[key]=bank.cards.find(c=>c.key===key)?.score===null?null:bank.inputs[key];}
    if((inputs.marital===undefined||inputs.marital===null||inputs.marital==="")&&["single","married","widowed"].includes(b.source_marital))inputs.marital=b.source_marital;
    if(Object.prototype.hasOwnProperty.call(b,"source_birth_date"))inputs.age=ageOn(typeof b.source_birth_date==="string"?b.source_birth_date:undefined,today);
    s.scores.push({
      ...scoreModel(s.rules, inputs, s.model_status === "published", at),
      inputs,
      evidence: "Profil SIAPKPR terverifikasi",
      reviewer: actor,
    });
  } else if (action === "rac-calculate") {
    const inputs = z.record(z.string(), z.unknown()).parse(b.inputs);
    requireValue(text.parse(b.evidence), "Sumber input diperlukan");
    s.scores.push({
      ...scoreModel(s.rules, inputs, s.model_status === "published", at),
      inputs,
      evidence: b.evidence,
      reviewer: actor,
    });
  } else if (action === "task-update") {
    const t = s.tasks.find((t) => t.id === b.id);
    requireValue(t, "Tugas tidak ditemukan");
    t.assignee = z.string().max(200).parse(b.assignee);
    t.status = z.enum(["open", "in_progress", "completed"]).parse(b.status);
  } else if (action === "task-create") {
    s.tasks.push({
      id: eventId,
      title: text.parse(b.title),
      assignee: z.string().max(200).parse(b.assignee),
      due: z.iso.date().parse(b.due),
      source: "manual",
      status: "open",
    });
  } else if (action !== "refresh") throw new Error("Aksi tidak didukung");
  if (
    [
      "creditor-confirm",
      "enrichment-submit",
      "profile-save",
      "profile-verify",
      "obligation-save",
      "obligation-verify",
      "coverage-confirm",
    ].includes(action) &&
    s.dbr_history.length
  ) {
    const v = s.dbr_history.at(-1).input,
      primary = s.profiles.find((p) => p.owner === "borrower"),
      spouse = s.profiles.find((p) => p.owner === "co_borrower");
    s.dbr_history.push({
      ...dbr({
        ...v,
        coverage_verified:
          !!s.credit_coverage?.borrower &&
          (!v.joint || !!s.credit_coverage?.co_borrower),
        borrower: (primary?.salary || 0) + (primary?.additional || 0),
        spouse: (spouse?.salary || 0) + (spouse?.additional || 0),
        borrower_verified: !!primary?.verified&&(!primary.document_review_required||documentGaps(s,"borrower",today).length===0),
        spouse_verified: !!spouse?.verified&&(!spouse.document_review_required||documentGaps(s,"co_borrower",today).length===0),
        obligations: s.obligations,
      }),
      input: v,
      at,
      version_at: Date.parse(at),
      state_version: s.version + 1,
      trigger: action,
    });
  }
  // Preserve history, but do not leave a current RAC result pointing at financial
  // inputs invalidated by a correction, document review or changed obligation.
  if(s.statement_runs?.length && s.scores.length){
    const bank=bankStatementAssessment(s,'borrower',today), prior=s.scores.at(-1), inputs={...prior.inputs};
    for(const [key] of statementIndicators)inputs[key]=bank.cards.find(c=>c.key===key)?.score===null?null:bank.inputs[key];
    if(statementIndicators.some(([key])=>JSON.stringify(inputs[key]??null)!==JSON.stringify(prior.inputs?.[key]??null))){
      s.scores.push({...scoreModel(s.rules,inputs,s.model_status==='published',at),inputs,evidence:'Status rekening koran diperbarui: '+action,reviewer:actor,formula_engine:'bank-formulas-v4.6'});
    }
  }
  if (s.statement_revisions?.length || s.statement_runs?.length) compactStatementState(s);
  s.version++;
  s.events.push({ id: eventId, action, at, actor });
  recompute(s, today);
  return s;
}
