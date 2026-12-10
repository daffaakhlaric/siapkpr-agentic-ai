import { emptyState, transition } from "../../lib/v4/engine";
import { expectedMonths } from "../../lib/v4/financial-documents";
import { transactionSchema } from "../../lib/v4/bank-statements";
import { obligationSchema } from "../../lib/v4/finance";
export const today = "2026-11-18",
  at = today + "T05:00:00Z";
let seq = 0;
export const run = (s: any, action: string, data: any, role = "finance") =>
  transition(
    s,
    { action, data },
    "Synthetic reviewer",
    role,
    at,
    "statement-test-" + ++seq,
  );
export function fixture() {
  let s = emptyState();
  s.rules = s.rules.map((r) => ({
    ...r,
    reviewed: true,
    effective: "2026-01-01",
    config: (r.key === "saving"
      ? { msr_max: 0.5, bsr_max: 0.5 }
      : r.key === "dti"
        ? { share_denominator: "annual_debt_service" }
        : {}) as Record<string, string | number>,
  }));
  for (const month of expectedMonths(today, 6)) {
    s = run(s, "financial-document-save", {
      kind: "statement",
      owner: "borrower",
      month,
      path: "synthetic/" + month + ".pdf",
      name: "Synthetic " + month,
      metadata: {
        bank: "Synthetic bank",
        employee: "Synthetic customer",
        opening: 100,
        closing: 100,
        incoming: 10000000,
        outgoing: 5000000,
      },
    });
    const id = s.financial_documents!.at(-1)!.id;
    s = run(s, "financial-document-submit", { id });
    s = run(s, "financial-document-verify", { id });
    const transaction = (
      category: string,
      amount: number,
      direction = "debit",
    ) =>
      transactionSchema.parse({
        id: category,
        date: month + "-10",
        description: category,
        amount,
        direction,
        category,
        evidence: "Synthetic supporting evidence",
        due_date: month + "-15",
        minimum_only: false,
        page: 1,
        line: 1,
      });
    s = run(s, "statement-extracted", {
      document_id: id,
      hash: month,
      parser: "synthetic-fixture",
      pages: [{ page: 1, text: "synthetic only" }],
      warning: "",
      original: [
        transaction("income", 10000000, "credit"),
        transaction("saving", 2000000),
        transaction("debt_payment", 1000000),
        transaction("non_debt_payment", 500000),
        transaction("card_payment", 500000),
        transaction("daily_expense", 900000),
        transaction("card_expense", 100000),
      ],
    });
  }
  s.obligations = [
    obligationSchema.parse({
      id: "loan",
      owner: "borrower",
      lender: "Synthetic lender",
      kol: 1,
      outstanding: 20000000,
      monthly: 1000000,
      monthly_verified: true,
      active: true,
      source: "synthetic",
    }),
  ];
  s.credit_coverage = {
    borrower: {
      at,
      reviewed_by: "Synthetic reviewer",
      evidence: "Synthetic coverage",
    },
  };
  return s;
}
export const review = {
  owner: "borrower",
  bonus: "none",
  monthly_rate: 0.2,
  bonus_rate: 0,
  savings_evidence: "Synthetic transfer destinations checked",
  annual_base: 120000000,
  annual_bonus: 0,
  debt_terms: [{ id: "loan", owner: "borrower", term: "short" }],
  coverage_confirmed: true,
  evidence: "Synthetic six month completeness review",
};
