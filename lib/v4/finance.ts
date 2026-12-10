import { z } from "zod";
import { monthDate } from "../v2/calculations";
export const idr = z.number().int().min(0).max(1_000_000_000_000);
export const text = z.string().trim().min(1).max(1000);
export const savingInput = z
  .object({
    mode:z.enum(["target","monthly"]).optional(),
    requested_target:idr.optional(),
    planned_monthly: idr.optional(),
    property: text,
    price: idr.refine((v) => v > 0),
    target: idr.refine((v) => v > 0),
    initial: idr,
    initial_verified: z.boolean(),
    initial_evidence: z.string().default(""),
    duration: z.union([z.literal(6), z.literal(12)]),
    fee_basis: z.enum(["property", "plafond"]),
    plafond: idr.default(0),
    plafond_verified: z.boolean().default(false),
    plafond_evidence: z.string().default(""),
    start: z.iso.date(),
  })
  .superRefine((v, c) => {
    if (v.target > v.price)
      c.addIssue({ code: "custom", message: "DP melebihi harga properti" });
    if (v.initial > v.target)
      c.addIssue({
        code: "custom",
        message: "Tabungan awal melebihi target DP",
      });
    if (v.initial_verified && v.initial > 0 && !v.initial_evidence)
      c.addIssue({ code: "custom", message: "Bukti tabungan awal diperlukan" });
    if (
      v.fee_basis === "plafond" &&
      (!v.plafond_verified || !v.plafond || !v.plafond_evidence)
    )
      c.addIssue({
        code: "custom",
        message: "Plafond dan bukti persetujuan bank harus terverifikasi",
      });
  });
export type SavingInput = z.infer<typeof savingInput>;
export function allocate(total: number, n: number) {
  const value = BigInt(idr.parse(total)),
    base = value / BigInt(n);
  return Array.from({ length: n }, (_, i) =>
    Number(i === n - 1 ? value - base * BigInt(n - 1) : base),
  );
}
export function savingCalculation(input: SavingInput) {
  const v = savingInput.parse(input),
    initial = v.initial_verified ? v.initial : 0,
    remaining = v.target - initial,
    basis = v.fee_basis === "property" ? v.price : v.plafond;
  // Integer IDR: half-up rounding once on the 2% fee, final-month reconciliation.
  const fee = Number((BigInt(basis) * 2n + 50n) / 100n),
    dp = allocate(remaining, v.duration),
    fees = allocate(fee, v.duration);
  return {
    version: "sto-2pct-flat-v4.0",
    initial,
    remaining,
    fee,
    basis,
    schedule: dp.map((amount, i) => ({
      month: i + 1,
      due: monthDate(v.start, i),
      saving: amount,
      fee: fees[i],
      debt: 0,
      total: amount + fees[i],
    })),
  };
}
export const obligationSchema = z.object({
  id: text,
  owner: z.enum(["borrower", "co_borrower"]),
  lender: text,
  kol: z.number().int().min(1).max(5),
  outstanding: idr,
  monthly: idr.nullable(),
  monthly_verified: z.boolean(),
  active: z.boolean(),
  joint_key: z.string().max(200).default(""),
  source: text,
  evidence: z.string().default(""),
  closed: z.boolean().default(false),
  closure_evidence: z.string().default(""),
});
export type Obligation = z.infer<typeof obligationSchema>;
export function dbr(input: {
  coverage_verified?: boolean;
  joint: boolean;
  borrower: number;
  spouse: number;
  borrower_verified: boolean;
  spouse_verified: boolean;
  kpr: number;
  obligations: Obligation[];
  settle: string[];
}) {
  for (const n of [input.borrower, input.spouse, input.kpr]) idr.parse(n);
  const income =
      (input.borrower_verified ? input.borrower : 0) +
      (input.joint && input.spouse_verified ? input.spouse : 0),
    seen = new Map<string, Obligation>(),
    missing: string[] = [];
  for (const o of input.obligations.filter(
    (o) => o.active && !o.closed && (input.joint || o.owner === "borrower"),
  )) {
    const key = o.joint_key || o.owner + ":" + o.id;
    const prior = seen.get(key);
    if (
      prior &&
      (prior.monthly !== o.monthly ||
        prior.monthly_verified !== o.monthly_verified)
    )
      missing.push("Kewajiban bersama tidak konsisten: " + key);
    else if (!prior) seen.set(key, o);
  }
  const rows = [...seen.values()];
  if (input.coverage_verified === false)
    missing.push("Cakupan fasilitas BI belum dikonfirmasi lengkap");
  for (const o of rows)
    if (o.monthly === null || !o.monthly_verified)
      missing.push("Cicilan belum diverifikasi: " + o.lender);
  if (!input.borrower_verified)
    missing.push("Pendapatan debitur belum diverifikasi");
  if (input.joint && !input.spouse_verified)
    missing.push("Pendapatan pasangan belum diverifikasi");
  if (income === 0) missing.push("Pendapatan layak nol");
  const monthly = rows.reduce((s, o) => s + (o.monthly ?? 0), 0),
    projected = rows
      .filter(
        (o) =>
          !input.settle.includes(o.id) &&
          !(o.joint_key && input.settle.includes(o.joint_key)),
      )
      .reduce((s, o) => s + (o.monthly ?? 0), 0),
    valid = missing.length === 0;
  return {
    version: "dbr-monthly-v4.0",
    income,
    monthly,
    before: valid ? (monthly / income) * 100 : null,
    with_kpr: valid ? ((monthly + input.kpr) / income) * 100 : null,
    projected: valid ? ((projected + input.kpr) / income) * 100 : null,
    missing,
    obligations: rows,
    assumption:
      "Proyeksi setelah pelunasan termasuk cicilan KPR; bukan persetujuan bank.",
  };
}

export function targetDp(price:number,percent:number){idr.parse(price);if(!Number.isFinite(percent)||percent<0||percent>100||Math.abs(percent*100-Math.round(percent*100))>1e-6)throw new Error('Persentase DP harus 0–100 dengan maksimal dua desimal');return Number((BigInt(price)*BigInt(Math.round(percent*100))+5000n)/10000n)}

export function savingPreview(input: SavingInput & {mode?:'target'|'monthly';requested_target?:number}) {
 const target=input.target;const base=savingCalculation(input);
 if(input.mode!=='monthly')return {input,calculation:base,goal:target,accumulated:input.target,remainingGoal:0};
 const monthly=idr.parse(input.planned_monthly);if(monthly===0)throw new Error('Isi setoran per bulan lebih dari nol');
 const total=idr.parse(monthly*input.duration);if(total<=base.fee)throw new Error('Setoran belum mencukupi biaya platform dan tabungan DP');
 const achievable=idr.parse(base.initial+total-base.fee);
 const plan={...input,target:achievable,requested_target:target};
 const calculation=savingCalculation(plan);
 return {input:plan,calculation,goal:target,accumulated:achievable,remainingGoal:Math.max(0,target-achievable)};
}
