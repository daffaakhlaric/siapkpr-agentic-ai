import { z } from "zod";
import { smartCategories, suggestCategory } from "./category-suggest";
import { jakartaDate } from "./birth-date";
import type { State } from "./engine";
import { expectedMonths, documentStatus } from "./financial-documents";
import { formula, scoreModel } from "./rac";

export const statementIndicators = [
  ["income_consistency", "Konsistensi Pendapatan", 10],
  ["saving", "Pola Menabung", 12.5],
  ["payment", "Perilaku Pembayaran", 15],
  ["dti", "Skor Rasio DTI", 20],
] as const;
export const transactionCategories = {
  unknown: "Belum diklasifikasikan",
  income: "Penghasilan",
  bonus: "Bonus",
  saving: "Tabungan dari penghasilan",
  bonus_saving: "Tabungan dari bonus",
  debt_payment: "Pembayaran utang",
  non_debt_payment: "Pembayaran non-utang",
  card_expense: "Belanja harian kartu kredit",
  daily_expense: "Belanja harian lainnya",
  card_payment: "Pembayaran kartu kredit",
  internal_transfer: "Transfer internal",
  other: "Lainnya",
};
const amount = z.number().int().nonnegative().max(1e12);
export const transactionSchema = z.object({
  original_text:z.string().max(10000).optional(),
  parsing_confidence:z.number().min(0).max(1).optional(),
  balance:amount.nullable().optional(),
  adapter:z.string().max(100).optional(),
  id: z.string().min(1).max(150),
  date: z.iso.date(),
  description: z.string().max(2000),
  amount,
  direction: z.enum(["credit", "debit"]),
  reference: z.string().max(200).default(""),
  excluded: z.boolean().default(false),
  category: z
    .enum(
      Object.keys(transactionCategories) as [
        keyof typeof transactionCategories,
        ...(keyof typeof transactionCategories)[],
      ],
    )
    .default("unknown"),
  due_date: z.iso.date().nullable().default(null),
  evidence: z.string().max(1000).default(""),
  minimum_only: z.boolean().nullable().default(null),
  page: z.number().int().positive(),
  line: z.number().int().positive(),
});
export type StatementTransaction = z.infer<typeof transactionSchema>;
export type StatementRun = {
  resolved_rows?:{transaction:StatementTransaction;reason:string;actor:string;at:string}[];
  periods?:import("./statement-parser").PeriodSummary[];
  unrecognized?:import("./statement-parser").FailedRow[];
  supersedes?:string;
  id: string;
  document_id: string;
  hash: string;
  parser: string;
  pages: { page: number; text: string }[];
  original: StatementTransaction[];
  warning: string;
  at: string;
  actor: string;
};
export type StatementRevision = {
  run_id: string;
  transaction_id: string;
  value: StatementTransaction;
  reason: string;
  at: string;
  actor: string;
};
export const statementReviewSchema = z.object({
  owner: z.enum(["borrower", "co_borrower"]),
  bonus: z.enum(["regular", "irregular", "none"]).nullable().default(null),
  monthly_rate: z.number().min(0).max(1).nullable().default(null),
  bonus_rate: z.number().min(0).max(1).nullable().default(null),
  savings_evidence: z.string().max(1000).default(""),
  annual_base: amount.nullable().default(null),
  annual_bonus: amount.nullable().default(null),
  debt_terms: z
    .array(
      z.object({
        id: z.string(),
        owner: z.enum(["borrower", "co_borrower"]),
        term: z.enum(["short", "long"]),
      }),
    )
    .default([]),
  coverage_confirmed: z.boolean().default(false),
  evidence: z.string().max(1000).default(""),
});
export type StatementReview = z.infer<typeof statementReviewSchema> & {
  id: string;
  at: string;
  actor: string;
  verified: boolean;
  run_ids: string[];
  revision_count: number;
};
export type StatementSnapshot = {
  id: string;
  owner: string;
  at: string;
  review_id?: string;
  inputs: Record<string, any>;
  cards: any[];
  runs: string[];
  revisions: StatementRevision[];
  rules: any[];
};

export function statementRows(s: State, owner: string) {
  const docs = (s.financial_documents || []).filter(
    (d) =>
      d.kind === "statement" && d.owner === owner && d.status !== "superseded",
  );
  return (s.statement_runs || [])
    .filter((r) => docs.some((d) => d.id === r.document_id) && !s.statement_runs?.some(n=>n.supersedes===r.id))
    .flatMap((run) =>
      [...run.original,...(run.resolved_rows||[]).map(r=>r.transaction)].map((original) => {
        const revisions = (s.statement_revisions || []).filter(
          (r) => r.run_id === run.id && r.transaction_id === original.id,
        );
        return {
          run,
          original,
          // Revisi menyimpan hanya kolom yang berubah; digabung dengan transaksi asli.
          value: revisions.length ? ({ ...original, ...revisions.at(-1)!.value } as typeof original) : original,
          revisions,
        };
      }),
    );
}
export function duplicateStatementRows(rows: ReturnType<typeof statementRows>) {
  const seen = new Map<string, string>();
  const duplicates: string[] = [];
  for (const row of rows) {
    const t = row.value;
    if (t.excluded) continue;
    const key = [
      t.date,
      t.direction,
      t.amount,
      t.reference.trim() ||
        t.description.trim().toLowerCase().replace(/\s+/g, " "),
    ].join("|");
    const source = row.run.id + ":" + t.id;
    if (seen.has(key)) duplicates.push(source);
    else seen.set(key, source);
  }
  return duplicates;
}
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: number[]) => Math.sqrt(mean(v.map((n) => (n - mean(v)) ** 2)));
export function bankStatementAssessment(
  s: State,
  owner: string,
  today: string,
) {
  const months = expectedMonths(today, 6),
    rows = statementRows(s, owner).filter(r=>months.includes(r.value.date.slice(0,7))),
    review = [...(s.statement_reviews || [])]
      .reverse()
      .find((r) => r.owner === owner),
    docs = (s.financial_documents || []).filter(
      (d) =>
        d.owner === owner &&
        d.kind === "statement" &&
        documentStatus(d, today) === "verified",
    ),
    relevant = rows.filter((r) => months.includes(r.value.date.slice(0, 7))),
    inputs: Record<string, any> = {},
    reasons: Record<string, string> = {},
    breakdown: Record<string, any> = {};
  const runIds = [...new Set(rows.map((r) => r.run.id))].sort(),
    revisionCount = rows.reduce((n, r) => n + r.revisions.length, 0);
  const duplicates = duplicateStatementRows(relevant);
  const reconciled = runIds.every((id) => {
    const entries = rows.filter((r) => r.run.id === id && !r.value.excluded),
      doc = docs.find((d) => d.id === entries[0]?.run.document_id);
    const run=entries[0]?.run;
    if(run?.unrecognized?.some(row=>!run.resolved_rows?.some(r=>r.transaction.page===row.page&&r.transaction.line===row.line)))return false;
    if(doc&&run?.periods?.length)return run.periods.filter(p=>months.includes(p.month)).every(p=>{
      const tx=entries.filter(r=>r.value.date.startsWith(p.month)).sort((a,b)=>a.value.page-b.value.page||a.value.line-b.value.line);const tol=Math.ceil(tx.length/100)+1;let running=p.opening;let balanceValid=true;for(const row of tx){if(running===null){balanceValid=false;break}running+=row.value.direction==='credit'?row.value.amount:-row.value.amount;if(row.value.balance!=null&&Math.abs(running-row.value.balance)>tol)balanceValid=false;}
      const incoming=tx.filter(r=>r.value.direction==='credit').reduce((n,r)=>n+r.value.amount,0),outgoing=tx.filter(r=>r.value.direction==='debit').reduce((n,r)=>n+r.value.amount,0);
      return balanceValid&&p.opening!==null&&p.closing!==null&&Math.abs(p.opening+incoming-outgoing-p.closing)<=tol&&(p.reported_credit===null||Math.abs(p.reported_credit-incoming)<=tol)&&(p.reported_debit===null||Math.abs(p.reported_debit-outgoing)<=tol);
    });
    if (!doc || doc.metadata.incoming == null || doc.metadata.outgoing == null)
      return false;
    const sum = (direction: string) =>
      entries
        .filter((r) => r.value.direction === direction)
        .reduce((n, r) => n + r.value.amount, 0);
    return (
      Math.abs(sum("credit") - doc.metadata.incoming) <= Math.ceil(entries.length / 100) + 1 &&
      Math.abs(sum("debit") - doc.metadata.outgoing) <= Math.ceil(entries.length / 100) + 1
    );
  });
  const ready =
    reconciled &&
    duplicates.length === 0 &&
    !!review?.verified &&
    review.coverage_confirmed &&
    review.revision_count === revisionCount &&
    JSON.stringify([...review.run_ids].sort()) === JSON.stringify(runIds) &&
    months.every((m) =>
      docs.some(
        (d) => rows.some((r) => r.run.document_id === d.id && r.value.date.startsWith(m)),
      ),
    ) &&
    relevant.length > 0 &&
    relevant.every((r) => r.value.excluded || r.value.category !== "unknown");
  if (ready) {
    const tx = relevant.filter((r) => !r.value.excluded).map((r) => r.value);
    const income = months.map((m) =>
      tx
        .filter(
          (t) =>
            t.date.startsWith(m) &&
            t.category === "income" &&
            t.direction === "credit",
        )
        .reduce((n, t) => n + t.amount, 0),
    );
    // A reviewed complete statement scope is required before an empty category can mean zero.
    const savings = months.map((m) =>
      tx
        .filter(
          (t) =>
            t.date.startsWith(m) &&
            ["saving", "bonus_saving"].includes(t.category) &&
            t.direction === "debit" &&
            t.evidence.trim(),
        )
        .reduce((n, t) => n + t.amount, 0),
    );
    if (review.bonus !== null && income.every((n) => n > 0)) {
      inputs.income_consistency = { history: income, bonus: review.bonus };
      const growth = income.slice(1).map((n, i) => n / income[i] - 1);
      breakdown.income_consistency = {
        months,
        income,
        CV: sd(income) / mean(income),
        G_avg: mean(growth),
        sigma_growth: sd(growth),
        B: { regular: 1, irregular: 0.5, none: 0 }[review.bonus],
      };
    } else
      reasons.income_consistency =
        "Perlu enam bulan penghasilan positif dan review keteraturan bonus.";
    const savingTx = tx.filter((t) =>
      ["saving", "bonus_saving"].includes(t.category),
    );
    const totalIncome = income.reduce((n, v) => n + v, 0),
      totalBonus = tx
        .filter((t) => t.category === "bonus" && t.direction === "credit")
        .reduce((n, t) => n + t.amount, 0);
    const salarySavings = savingTx
        .filter((t) => t.category === "saving")
        .reduce((n, t) => n + t.amount, 0),
      bonusSavings = savingTx
        .filter((t) => t.category === "bonus_saving")
        .reduce((n, t) => n + t.amount, 0);
    const monthlyRate = totalIncome > 0 ? salarySavings / totalIncome : null,
      bonusRate =
        totalBonus > 0
          ? bonusSavings / totalBonus
          : review.bonus === "none" && bonusSavings === 0
            ? 0
            : null;
    if (
      savingTx.length &&
      savingTx.every((t) => t.evidence.trim() && t.direction === "debit") &&
      review.savings_evidence.trim() &&
      monthlyRate !== null &&
      bonusRate !== null &&
      monthlyRate <= 1 &&
      bonusRate <= 1
    ) {
      inputs.saving = {
        history: savings,
        monthly_rate: monthlyRate,
        bonus_rate: bonusRate,
      };
      breakdown.saving = {
        months,
        savings,
        monthly_rate: monthlyRate,
        bonus_rate: bonusRate,
        consistency:
          mean(savings) > 0 ? 100 - (100 * sd(savings)) / mean(savings) : null,
      };
    } else
      reasons.saving =
        "Perlu bukti tujuan tabungan serta rasio MSR/BSR yang ditinjau; transfer internal tidak otomatis menjadi tabungan.";
    const debt = tx.filter((t) =>
        ["debt_payment", "card_payment"].includes(t.category),
      ),
      other = tx.filter((t) => t.category === "non_debt_payment"),
      card = tx.filter((t) => t.category === "card_payment");
    if (
      [...debt, ...other].length &&
      [...debt, ...other].every(
        (t) => t.direction === "debit" && t.due_date && t.evidence.trim(),
      ) &&
      card.every((t) => t.minimum_only !== null && t.evidence.trim()) &&
      tx
        .filter((t) => ["card_expense", "daily_expense"].includes(t.category))
        .every((t) => t.direction === "debit" && t.evidence.trim())
    ) {
      const ontime = (a: StatementTransaction[]) =>
        a.filter((t) => t.date <= t.due_date!).length;
      const sum = (c: string) =>
        tx
          .filter((t) => t.category === c && t.direction === "debit")
          .reduce((n, t) => n + t.amount, 0);
      inputs.payment = {
        debt_ontime: ontime(debt),
        debt_total: debt.length,
        other_ontime: ontime(other),
        other_total: other.length,
        card_expenses: sum("card_expense"),
        expenses: sum("daily_expense") + sum("card_expense"),
        minimum_card: card.filter((t) => t.minimum_only).length,
        card_total: card.length,
      };
      breakdown.payment = inputs.payment;
    } else
      reasons.payment =
        "Perlu Verifikasi: jatuh tempo kontraktual, bukti tagihan dan status minimum-only belum lengkap.";
    const obligations = s.obligations.filter(
        (o) => o.owner === owner && o.active && !o.closed,
      ),
      terms = review.debt_terms;
    if (
      s.credit_coverage?.[owner] &&
      review.annual_base !== null &&
      review.annual_bonus !== null &&
      income.every((n) => n > 0) &&
      obligations.every(
        (o) =>
          o.monthly !== null &&
          o.monthly_verified &&
          terms.some((t) => t.id === o.id && t.owner === o.owner),
      )
    ) {
      const short = obligations
        .filter(
          (o) =>
            terms.find((t) => t.id === o.id && t.owner === o.owner)?.term ===
            "short",
        )
        .reduce((n, o) => n + o.monthly!, 0);
      const long = obligations
        .filter(
          (o) =>
            terms.find((t) => t.id === o.id && t.owner === o.owner)?.term ===
            "long",
        )
        .reduce((n, o) => n + o.monthly! * 12, 0);
      inputs.dti = {
        monthly_short: short,
        monthly_income: mean(income),
        annual_long: long,
        annual_base: review.annual_base,
        annual_bonus: review.annual_bonus,
      };
      breakdown.dti = {
        ...inputs.dti,
        units:
          "Rasio desimal; kewajiban tahunan = cicilan bulanan terverifikasi × 12",
      };
    } else
      reasons.dti =
        "Perlu penghasilan/bonus tahunan terverifikasi, cakupan BI, klasifikasi tenor dan seluruh cicilan.";
  }
  const cards = statementIndicators.map(([key, label, weight]) => {
    const rule = s.rules.find((r) => r.key === key),
      calculated = formula(key, inputs[key], rule?.config || {});
    const approved =
      !!rule?.reviewed &&
      rule.enabled &&
      rule.weight === weight &&
      !!rule.effective &&
      rule.effective <= today;
    const status = !ready
      ? "Perlu Verifikasi"
      : key === "dti" &&
          (!approved ||
            rule?.config.share_denominator !== "annual_debt_service")
        ? "Formula perlu review"
        : !approved
          ? "Formula perlu review"
          : calculated.score === null
            ? "Perlu Verifikasi"
            : "Terverifikasi";
    const score = status === "Terverifikasi" ? calculated.score : null;
    return {
      key,
      label,
      weight,
      score,
      contribution: score === null ? null : (score * weight) / 100,
      status,
      reason: !reconciled
        ? "Total transaksi belum sesuai arus masuk/keluar pada dokumen terverifikasi. Periksa seluruh baris dan metadata sumber."
        : duplicates.length
          ? "Ada transaksi berpotensi duplikat. Tinjau referensi atau tandai baris duplikat untuk dikecualikan."
          : !ready
            ? "Lengkapi enam bulan rekening terverifikasi, klasifikasi transaksi dan review Finance."
            : reasons[key] ||
              (!approved
                ? "Versi formula/bobot belum sesuai, ditinjau, atau efektif."
                : calculated.reason),
      breakdown: breakdown[key] || null,
      version: rule ? rule.version + " / bank-formulas-v4.6" : "Belum tersedia",
    };
  });
  return {
    reconciled,
    duplicates,
    cards,
    inputs: ready ? inputs : {},
    months,
    rows: relevant,
    ready,
    runIds,
    revisionCount,
    review,
  };
}

export function applyBankStatements(
  s: State,
  action: string,
  b: any,
  actor: string,
  role: string,
  at: string,
  id: string,
) {
  if (!action.startsWith("statement-")) return false;
  s.statement_runs ??= [];
  s.statement_revisions ??= [];
  s.statement_reviews ??= [];
  s.statement_snapshots ??= [];
  if (action === "statement-extracted") {
    const run = z
      .object({
        periods:z.array(z.object({month:z.string().regex(/^\d{4}-\d{2}$/),opening:amount.nullable(),closing:amount.nullable(),debit:amount,credit:amount,reported_debit:amount.nullable(),reported_credit:amount.nullable(),count:z.number().int().nonnegative(),reconciled:z.boolean().nullable(),balance_errors:z.number().int().nonnegative()})).max(120).optional(),
        unrecognized:z.array(z.object({page:z.number().int().positive(),line:z.number().int().positive(),text:z.string().max(10000),reason:z.string().max(500)})).max(2000).optional(),
        document_id: z.string(),
        // Baca ulang atas permintaan petugas (dokumen yang sama, belum diverifikasi): hasil lama digantikan.
        reread: z.boolean().optional(),
        // Nama bank, pemilik rekening, dan 4 digit akhir rekening yang terbaca dari kepala dokumen (hanya mengisi yang kosong).
        meta: z.object({ bank: z.string().max(200).optional(), holder: z.string().max(200).optional(), account_last4: z.string().regex(/^\d{4}$/).optional() }).optional(),
        hash: z.string().min(1).max(100),
        parser: z.string().max(100),
        pages: z
          .array(
            z.object({
              page: z.number().int().positive(),
              text: z.string().max(100000),
            }),
          )
          .max(100),
        original: z.array(transactionSchema).max(2000),
        warning: z.string().max(1000),
      })
      .parse(b);
    const doc = s.financial_documents?.find(
      (d) =>
        d.id === run.document_id &&
        d.kind === "statement" &&
        d.status !== "superseded",
    );
    if (!doc) throw Error("Rekening koran tidak ditemukan");
    const prior=s.statement_runs.filter(r=>r.document_id===doc.id).at(-1);
    // Baca ulang diizinkan bila pengurai sudah diperbarui dan hasil sebelumnya kosong atau belum cocok (baris gagal atau bulan tidak cocok),
    // selama belum diverifikasi. Koreksi kategori petugas dipindahkan ke hasil baru untuk transaksi yang cocok persis (tanggal, nominal, arah, awal keterangan).
    const priorWeak=!!prior&&(!doc.metadata.bank||prior.original.length===0||(prior.unrecognized?.length??0)>0||(prior.periods??[]).some(p=>p.reconciled!==true));
    const retry=!!prior&&prior.hash===run.hash&&doc.status!=='verified'&&(!!run.reread||(prior.parser!==run.parser&&priorWeak));
    if(s.statement_runs.some(r=>(r.document_id===doc.id&&!retry)||(r.document_id!==doc.id&&r.hash===run.hash&&s.financial_documents?.find(d=>d.id===r.document_id)?.owner===doc.owner)))throw Error('Dokumen/transaksi ini sudah diekstrak. Gunakan hasil yang tersimpan.');
    if (new Set(run.original.map((t) => t.id)).size !== run.original.length)
      throw Error("Referensi transaksi duplikat");
    s.statement_runs.push({ ...run, id, actor, at, ...(retry?{supersedes:prior.id}:{}) });
    if(retry){const keyOf=(t:any)=>[t.date,t.amount,t.direction,String(t.description).slice(0,40)].join('|');const index=new Map<string,any[]>();for(const t of run.original)index.set(keyOf(t),[...(index.get(keyOf(t))||[]),t]);const latest=new Map<string,any>();for(const r of s.statement_revisions||[])if(r.run_id===prior.id&&!String((r as any).reason||'').startsWith('Saran kategori otomatis'))latest.set(r.transaction_id,r);for(const r of latest.values()){const src=prior.original.find((x:any)=>x.id===r.transaction_id)||r.value;const hit=index.get(keyOf(src));if(hit?.length===1){const t=hit[0];s.statement_revisions.push({run_id:id,transaction_id:t.id,value:{...t,category:(r.value as any).category??src.category,excluded:(r.value as any).excluded??src.excluded,due_date:(r.value as any).due_date??src.due_date,evidence:(r.value as any).evidence??src.evidence,minimum_only:(r.value as any).minimum_only??src.minimum_only},reason:'Koreksi petugas dipindahkan saat baca ulang',actor:r.actor,at:r.at} as any)}}}
    if(run.periods?.length){doc.periods=run.periods.map(p=>p.month);const first=run.periods[0],last=run.periods.at(-1)!;const keep=(v:any)=>retry?undefined:v;doc.metadata={...doc.metadata,opening:keep(doc.metadata.opening)??first.opening,closing:keep(doc.metadata.closing)??last.closing,incoming:keep(doc.metadata.incoming)??run.periods.reduce((n,p)=>n+p.credit,0),outgoing:keep(doc.metadata.outgoing)??run.periods.reduce((n,p)=>n+p.debit,0)};}
    // Nama pemilik dari profil lead (prioritas), lalu dari kepala dokumen; bank dan 4 digit rekening dari kepala dokumen. Hanya mengisi yang kosong.
    {const m=doc.metadata;const profileName=String(((s.enrichment?.data as any)?.[doc.owner]?.name)||'').trim();const pick=(old:any,neu:any)=>retry?(neu||old):(old||neu);const employee=pick(m.employee,profileName||run.meta?.holder);const bank=pick(m.bank,run.meta?.bank);const last4=pick(m.account_last4,run.meta?.account_last4);doc.metadata={...m,...(employee?{employee}:{}),...(bank?{bank}:{}),...(last4?{account_last4:last4}:{})}}

  } else if(action==='statement-resolve-row'){
    const v=z.object({run_id:z.string(),page:z.number().int().positive(),line:z.number().int().positive(),value:transactionSchema,reason:z.string().trim().min(5).max(1000)}).parse(b);
    const run=s.statement_runs.find(r=>r.id===v.run_id),source=run?.unrecognized?.find(r=>r.page===v.page&&r.line===v.line);
    if(!run||!source)throw Error('Baris sumber tidak ditemukan');
    if(run.resolved_rows?.some(r=>r.transaction.page===v.page&&r.transaction.line===v.line))throw Error('Baris sudah ditranskripsikan; gunakan koreksi transaksi');
    if(v.value.date.slice(0,7)!==run.periods?.find(p=>p.month===v.value.date.slice(0,7))?.month)throw Error('Periode baru memerlukan ekstraksi ulang dan rekonsiliasi sumber');
    if(!v.value.description.trim()||v.value.amount<=0)throw Error('Isi transaksi sesuai sumber asli');
    run.resolved_rows??=[];run.resolved_rows.push({transaction:{...v.value,id:`manual-p${v.page}-l${v.line}`,page:v.page,line:v.line,original_text:source.text,adapter:'manual-transcription',parsing_confidence:undefined},reason:v.reason,actor,at});
  } else if (action === "statement-auto-categorize") {
    // Kategori otomatis dari agen: aturan kata kunci, ditambah usulan model (overrides) hanya untuk baris yang aturannya tidak yakin ("other").
    // Hanya baris belum terklasifikasi yang diisi; tercatat sebagai revisi oleh agen. Verifikasi dokumen tetap petugas.
    const v = z.object({ document_id: z.string(), overrides: z.record(z.string(), z.string()).default({}) }).parse(b);
    const doc = s.financial_documents?.find((d) => d.id === v.document_id && d.kind === "statement" && d.status !== "superseded");
    if (!doc || doc.status === "verified") return;
    const rows = statementRows(s, doc.owner).filter((r) => r.run.document_id === doc.id && r.value.category === "unknown");
    if (!rows.length) return;
    const holder = String(doc.metadata.employee || (s.enrichment?.data as any)?.[doc.owner]?.name || "");
    const smart = smartCategories(statementRows(s, doc.owner).map((x) => ({ key: x.run.id + "|" + x.value.id, ...x.value })), holder);
    for (const r of rows) {
      const key = r.run.id + "|" + r.value.id;
      let category = smart.get(key) || suggestCategory(r.value, holder);
      const ai = v.overrides[key];
      if (category === "other" && ai && ai !== "unknown" && ai in transactionCategories) category = ai;
      s.statement_revisions.push({ run_id: r.run.id, transaction_id: r.value.id, value: { id: r.value.id, category: category as any }, reason: "Dikategorikan otomatis oleh agen; petugas memeriksa saat verifikasi", actor, at } as any);
    }
  } else if (action === "statement-accept-suggestions") {
    if (role === "auditor") throw Error("Auditor hanya membaca");
    const v = z.object({ document_id: z.string() }).parse(b);
    const doc = s.financial_documents?.find((d) => d.id === v.document_id && d.kind === "statement" && d.status !== "superseded");
    if (!doc) throw Error("Rekening koran tidak ditemukan");
    if (doc.status === "verified") throw Error("Dokumen terverifikasi tidak dapat diubah");
    const rows = statementRows(s, doc.owner).filter((r) => r.run.document_id === doc.id && r.value.category === "unknown");
    if (!rows.length) throw Error("Tidak ada transaksi tanpa kategori");
    const holder = String(doc.metadata.employee || (s.enrichment?.data as any)?.[doc.owner]?.name || "");
    const smart = smartCategories(statementRows(s, doc.owner).map((x) => ({ key: x.run.id + "|" + x.value.id, ...x.value })), holder);
    for (const r of rows) s.statement_revisions.push({ run_id: r.run.id, transaction_id: r.value.id, value: { id: r.value.id, category: (smart.get(r.run.id + "|" + r.value.id) || suggestCategory(r.value, holder)) as any }, reason: "Saran kategori otomatis diterima petugas", actor, at } as any);
  } else if (action === "statement-correct") {
    const v = z
      .object({
        run_id: z.string(),
        transaction_id: z.string(),
        value: transactionSchema,
        reason: z.string().trim().min(5).max(1000),
      })
      .parse(b);
    const run = s.statement_runs.find((r) => r.id === v.run_id),
      original = [...(run?.original||[]),...(run?.resolved_rows||[]).map(r=>r.transaction)].find((t) => t.id === v.transaction_id);
    if (
      !original ||
      v.value.id !== original.id ||
      v.value.page !== original.page ||
      v.value.line !== original.line
    )
      throw Error("Referensi sumber transaksi tidak sesuai");
    if (v.value.excluded && !v.value.evidence.trim())
      throw Error("Pengecualian transaksi memerlukan bukti duplikat");
    s.statement_revisions.push({ ...v, actor, at });
  } else if (action === "statement-score") {
    const review = statementReviewSchema.parse(b),
      finance = ["finance", "organization_admin", "super_admin", "bank_admin"].includes(role);
    if (!finance) throw Error("Tinjau hasil scoring memerlukan Finance/Admin");
    const before = bankStatementAssessment(
      s,
      review.owner,
      jakartaDate(new Date(at)),
    );
    const verified =
      review.coverage_confirmed && review.evidence.trim().length >= 5;
    s.statement_reviews.push({
      ...review,
      id,
      at,
      actor,
      verified,
      run_ids: before.runIds,
      revision_count: before.revisionCount,
    });
    const result = bankStatementAssessment(
      s,
      review.owner,
      jakartaDate(new Date(at)),
    );
    s.statement_snapshots.push({
      id,
      owner: review.owner,
      at,
      review_id: id,
      inputs: result.inputs,
      cards: result.cards,
      runs: result.runIds,
      revisions: structuredClone(s.statement_revisions),
      rules: structuredClone(
        s.rules.filter((r) =>
          statementIndicators.some(([key]) => key === r.key),
        ),
      ),
    });
    if (review.owner === "borrower") {
      const prior = s.scores.at(-1)?.inputs || {},
        inputs = { ...prior };
      for (const [key] of statementIndicators)
        inputs[key] =
          result.cards.find((c) => c.key === key)?.score === null
            ? null
            : result.inputs[key];
      s.scores.push({
        ...scoreModel(s.rules, inputs, s.model_status === "published", at),
        inputs,
        evidence: "Review rekening koran " + id,
        reviewer: actor,
        statement_snapshot: id,
      });
    }
  } else throw Error("Aksi rekening koran tidak dikenal");
  return true;
}

/** Perkecil data lead: revisi dan snapshot hanya menyimpan kolom yang berbeda dari transaksi asli, dan teks halaman sumber hanya dipertahankan
 * untuk halaman yang punya baris gagal (untuk transkripsi). Idempotent; dipanggil setelah tiap aksi agar data tidak membengkak. */
export function compactStatementState(s: State) {
  const orig = new Map<string, any>();
  for (const r of s.statement_runs || []) for (const t of r.original) orig.set(r.id + "|" + t.id, t);
  const slim = (rev: any) => {
    const o = orig.get(rev.run_id + "|" + rev.transaction_id);
    if (!o || !rev.value) return;
    const out: any = { id: o.id };
    for (const [k, v] of Object.entries(rev.value)) if (k !== "id" && JSON.stringify(v) !== JSON.stringify(o[k])) out[k] = v;
    rev.value = out;
  };
  for (const rev of s.statement_revisions || []) slim(rev);
  for (const snap of s.statement_snapshots || []) for (const rev of (snap as any).revisions || []) slim(rev);
  // Hasil baca yang sudah digantikan (baca ulang) tidak dipakai lagi: buang baris dan teks sumbernya, simpan jejaknya saja.
  const superseded = new Set((s.statement_runs || []).map((r) => (r as any).supersedes).filter(Boolean));
  for (const run of s.statement_runs || []) {
    if (superseded.has(run.id)) { run.original = []; run.pages = []; run.unrecognized = []; continue; }
    const failed = new Set((run.unrecognized || []).map((u) => u.page));
    for (const p of run.pages || []) if (p.text && !failed.has(p.page)) p.text = "";
  }
}
