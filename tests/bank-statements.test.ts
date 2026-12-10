import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { emptyState, transition } from "../lib/v4/engine";
import { expectedMonths } from "../lib/v4/financial-documents";
import {
  bankStatementAssessment,
  transactionSchema,
  statementIndicators,
} from "../lib/v4/bank-statements";
import { extractStatementPdf } from "../lib/v4/statement-pdf";
import { parseStatementPages } from "../lib/v4/statement-parser";
import { formula } from "../lib/v4/rac";
import { obligationSchema } from "../lib/v4/finance";
import { fixture, review, run, today } from "./fixtures/bank-statements";
test("V46 six verified months create four weighted snapshots; persist without changing SLIK", () => {
  let s = fixture();
  s.scores.push({
    inputs: { slik: { provider_score: 72 } },
    score: null,
  } as any);
  s = run(s, "statement-score", review);
  const r = bankStatementAssessment(s, "borrower", today);
  assert.equal(r.ready, true);
  assert.deepEqual(
    r.cards.map((c) => c.score),
    [100, 56, 96, 86],
  );
  assert.equal(
    statementIndicators.reduce((n, c) => n + c[2], 0),
    57.5,
  );
  assert.equal(
    Math.round(r.cards.reduce((n, c) => n + (c.contribution || 0), 0) * 100) / 100,
    48.6,
  );
  assert.deepEqual(s.scores.at(-1).inputs.slik, { provider_score: 72 });
  assert.equal(JSON.parse(JSON.stringify(s)).statement_snapshots.length, 1);
});
test("V46 duplicate PDF and overlapping transactions cannot double count; corrections preserve originals and invalidate review", () => {
  let s = run(fixture(), "statement-score", review);
  const source = s.statement_runs![0];
  assert.throws(
    () => run(s, "statement-extracted", { ...source }),
    /sudah diekstrak/,
  );
  const duplicate = structuredClone(source);
  duplicate.id = "overlap";
  s.statement_runs!.push(duplicate);
  assert.ok(bankStatementAssessment(s, "borrower", today).duplicates.length);
  assert.ok(
    bankStatementAssessment(s, "borrower", today).cards.every(
      (c) => c.score === null,
    ),
  );
  s.statement_runs!.pop();
  const tx = source.original[0];
  s = run(s, "statement-correct", {
    run_id: source.id,
    transaction_id: tx.id,
    value: { ...tx, amount: 11000000 },
    reason: "Confirmed source value",
  });
  assert.equal(s.statement_runs![0].original[0].amount, 10000000);
  assert.equal(bankStatementAssessment(s, "borrower", today).ready, false);
  assert.equal(s.scores.at(-1).inputs.income_consistency, null);
  assert.equal(s.statement_snapshots![0].cards[0].score, 100);
});
test("V46 missing bonus, savings evidence, due dates or installments remains pending, not zero", () => {
  for (const kind of ["bonus", "saving", "due", "monthly"]) {
    let s = fixture();
    const v = { ...review };
    if (kind === "bonus") v.bonus = null as any;
    if (kind === "saving") v.savings_evidence = "";
    if (kind === "due")
      s.statement_runs![0].original.find(
        (t) => t.category === "debt_payment",
      )!.due_date = null;
    if (kind === "monthly") s.obligations[0].monthly = null;
    s = run(s, "statement-score", v);
    const key = (
      {
        bonus: "income_consistency",
        saving: "saving",
        due: "payment",
        monthly: "dti",
      } as any
    )[kind];
    assert.equal(
      bankStatementAssessment(s, "borrower", today).cards.find(
        (c) => c.key === key,
      )!.score,
      null,
    );
  }
  assert.throws(
    () => run(fixture(), "statement-score", review, "sales"),
    /Finance/,
  );
});
test("V46 normalization and DTI review gate; no invented zero denominators", () => {
  assert.equal(
    formula(
      "income_consistency",
      { history: [1, 1, 1, 1, 1, 1], bonus: "regular" },
      {},
    ).score,
    100,
  );
  assert.equal(
    formula(
      "saving",
      { history: [0, 0, 0, 0, 0, 6], monthly_rate: 0.1, bonus_rate: 0 },
      { msr_max: 0.5, bsr_max: 0.5 },
    ).score,
    0,
  );
  assert.equal(
    formula(
      "payment",
      {
        debt_ontime: 0,
        debt_total: 1,
        other_ontime: 0,
        other_total: 1,
        card_expenses: 1,
        expenses: 1,
        minimum_card: 1,
        card_total: 1,
      },
      {},
    ).score,
    0,
  );
  const s = run(fixture(), "statement-score", review);
  s.rules.find((r) => r.key === "dti")!.config = {};
  assert.equal(
    bankStatementAssessment(s, "borrower", today).cards[3].status,
    "Formula perlu review",
  );
});
test("V46 PDF text extraction preserves sources and refuses ambiguous/date-invalid amounts", async () => {
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf
    .addPage()
    .drawText("2026-10-10 Synthetic salary 10.000.000,00 CR", {
      font,
      size: 12,
      x: 20,
      y: 700,
    });
  const parsed = await extractStatementPdf(await pdf.save());
  assert.equal(parsed.original.length, 1);
  assert.equal(parsed.original[0].amount, 10000000);
  assert.equal(parsed.original[0].category, "unknown");
  assert.match(parsed.pages[0].text, /Synthetic salary/);
  assert.equal(
    parseStatementPages([
      {
        page: 1,
        text: "31/02/2026 Invalid 1.000 DB\n2026-10-10 Ambiguous 12.34 DB",
      },
    ]).transactions.length,
    0,
  );
});

test('V46 unverified source or mismatched statement totals cannot finalize; derived ratios ignore arbitrary review numbers',()=>{
 let s=fixture();s.financial_documents![0].status='uploaded';s=run(s,'statement-score',review);assert.ok(bankStatementAssessment(s,'borrower',today).cards.every(c=>c.score===null));
 s=fixture();s.financial_documents![0].metadata.incoming=1;s=run(s,'statement-score',review);assert.equal(bankStatementAssessment(s,'borrower',today).reconciled,false);
 s=run(fixture(),'statement-score',{...review,monthly_rate:1,bonus_rate:1});assert.equal(bankStatementAssessment(s,'borrower',today).cards[1].score,56);
});
