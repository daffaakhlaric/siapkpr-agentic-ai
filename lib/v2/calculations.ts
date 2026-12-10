import { Criterion, financialSchema, mortgageSchema } from "./contracts";
import type { z } from "zod";
export function scoreRac(
  criteria: Criterion[],
  inputs: Record<string, unknown>,
) {
  const breakdown = criteria.map((c) => {
    const input = inputs[c.key];
    if (!c.enabled)
      return {
        key: c.key,
        weight: c.weight,
        score: null,
        contribution: null,
        reason: "Aturan belum aktif",
      };
    if (c.requires_review && !c.review_approved)
      return {
        key: c.key,
        weight: c.weight,
        score: null,
        contribution: null,
        reason: "Menunggu review kepatuhan",
      };
    if (input === undefined || input === null || input === "")
      return {
        key: c.key,
        weight: c.weight,
        score: null,
        contribution: null,
        reason: "Data belum tersedia",
      };
    const rule = c.rules.find((r) => {
      if (r.operator === "eq") return input === r.value;
      if (typeof input !== "number" || typeof r.value !== "number")
        return false;
      switch (r.operator) {
        case "lt":
          return input < r.value;
        case "lte":
          return input <= r.value;
        case "gt":
          return input > r.value;
        case "gte":
          return input >= r.value;
        case "between":
          return r.max !== undefined && input >= r.value && input <= r.max;
      }
    });
    return {
      key: c.key,
      weight: c.weight,
      score: rule?.score ?? null,
      contribution: rule ? rule.score * c.weight : null,
      reason: rule ? "Aturan cocok" : "Tidak cocok dengan batas aturan",
    };
  });
  const coverage = breakdown
    .filter((b) => b.score !== null)
    .reduce((a, b) => a + b.weight, 0);
  const partial = breakdown.reduce((a, b) => a + (b.contribution ?? 0), 0);
  return {
    score: Math.abs(coverage - 1) < 1e-8 ? Number(partial.toFixed(2)) : null,
    partial_score: Number(partial.toFixed(2)),
    coverage: Number((coverage * 100).toFixed(2)),
    breakdown,
    internal_only: true,
  };
}
export function validatePublish(criteria: Criterion[]) {
  if (Math.abs(criteria.reduce((a, c) => a + c.weight, 0) - 1) > 1e-8)
    throw new Error("Total bobot harus 100%.");
  if (new Set(criteria.map((c) => c.key)).size !== criteria.length)
    throw new Error("Kunci kriteria harus unik.");
  if (!criteria.some((c) => c.enabled))
    throw new Error("Aktifkan sedikitnya satu aturan yang telah dikonfirmasi.");
  for (const c of criteria.filter((c) => c.enabled)) {
    if (!c.rules.length) throw new Error(`${c.name}: rumus belum tersedia.`);
    if (c.requires_review && !c.review_approved)
      throw new Error(`${c.name}: review kepatuhan belum disetujui.`);
    for (const r of c.rules)
      if (
        r.operator === "between" &&
        (r.max === undefined || typeof r.value !== "number" || r.max < r.value)
      )
        throw new Error("Batas range tidak valid.");
  }
}
export function mortgage(input: z.infer<typeof mortgageSchema>) {
  const v = mortgageSchema.parse(input),
    principal = v.price - v.down_payment,
    r = v.annual_rate / 1200;
  const installment =
    r === 0
      ? principal / v.months
      : (principal * r) / (1 - Math.pow(1 + r, -v.months));
  return {
    principal,
    installment: Math.round(installment),
    dbr:
      v.income > 0
        ? ((installment + v.existing_installments) / v.income) * 100
        : null,
    total_payment: Math.round(installment * v.months),
    assumption: "Anuitas bunga tetap; biaya bank/asuransi belum termasuk",
    internal_only: true,
  };
}
export function financialIndicators(input: z.infer<typeof financialSchema>) {
  const v = financialSchema.parse(input);
  const income = v.income + v.additional_income;
  return {
    income,
    available: income - v.expenses - v.installments - v.commitments,
    dti: income > 0 ? (v.installments / income) * 100 : null,
  };
}
export function monthDate(start: string, n: number) {
  const d = new Date(start + "T00:00:00Z");
  const day = d.getUTCDate();
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return first.toISOString().slice(0, 10);
}
export function savingForecast(
  target: number,
  verified: number,
  monthly: number,
) {
  return {
    remaining: Math.max(0, target - verified),
    months:
      monthly > 0 ? Math.ceil(Math.max(0, target - verified) / monthly) : null,
    progress: target > 0 ? Math.min(100, (verified / target) * 100) : 0,
  };
}
export function rentalCredit(
  payments: { amount: number; verified: boolean }[],
  percent: number,
) {
  if (percent < 0 || percent > 100)
    throw new Error("Persentase kredit sewa harus 0–100.");
  return payments
    .filter((p) => p.verified)
    .reduce((a, p) => a + (p.amount * percent) / 100, 0);
}
