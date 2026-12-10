import { test } from "node:test";
import { validFileSignature } from "../lib/v4/file-validation";
import assert from "node:assert/strict";
import {
  allocate,
  savingCalculation,
  dbr,
  Obligation,
} from "../lib/v4/finance";
import {
  emptyState,
  transition,
  totals,
  milestones,
  State,
} from "../lib/v4/engine";
import { demoScenario } from "../lib/v4/demo";
import {
  racWeights,
  draftRules,
  formula,
  scoreModel,
  validateModel,
} from "../lib/v4/rac";
const saving = {
  property: "Test",
  price: 200000001,
  target: 20000001,
  initial: 1000000,
  initial_verified: false,
  initial_evidence: "",
  duration: 6 as const,
  fee_basis: "property" as const,
  plafond: 0,
  plafond_verified: false,
  plafond_evidence: "",
  start: "2026-01-31",
};
let seq = 0;
const run = (
  s: State,
  action: string,
  data: any,
  role = "organization_admin",
) =>
  transition(
    s,
    { action, data },
    "tester",
    role,
    "2026-11-11T05:00:00.000Z",
    "id-" + ++seq,
  );
test("STO 6/12 integer allocation, flat fee and unverified initial savings", () => {
  for (const duration of [6, 12] as const) {
    const c = savingCalculation({ ...saving, duration });
    assert.equal(c.fee, 4000000);
    assert.equal(c.initial, 0);
    assert.equal(
      c.schedule.reduce((s, r) => s + r.saving, 0),
      saving.target,
    );
    assert.equal(
      c.schedule.reduce((s, r) => s + r.fee, 0),
      c.fee,
    );
    assert.equal(c.schedule[1].due, "2026-02-28");
    assert.ok(c.schedule.every((r) => Number.isInteger(r.total)));
  }
  assert.deepEqual(allocate(10, 3), [3, 3, 4]);
  assert.throws(() => savingCalculation({ ...saving, fee_basis: "plafond" }));
  assert.equal(
    savingCalculation({
      ...saving,
      initial_verified: true,
      initial_evidence: "proof",
    }).remaining,
    19000001,
  );
});
test("RAC weights, undefined SLIK, formula policies, missing values and fairness", () => {
  assert.equal(racWeights.length, 14); // 3 Des: psikometri disembunyikan
  assert.equal(
    racWeights.reduce((s, r) => s + r[2], 0),
    100,
  );
  assert.equal(scoreModel(draftRules(), {}).score, null);
  assert.equal(scoreModel(draftRules(), {}).coverage, 0);
  assert.equal(formula("slik", { D: 0 }, {}).score, null);
  assert.equal(formula("slik", { D: 1 }, {}).score, null);
  assert.equal(
    formula(
      "income_consistency",
      { history: [100, 100, 100, 100, 100, 100], bonus: "none" },
      {},
    ).score,
    100,
  );
  assert.equal(
    formula(
      "income_consistency",
      { history: [0, 0, 0, 0, 0, 0], bonus: "none" },
      {},
    ).score,
    null,
  );
  assert.equal(
    formula(
      "saving",
      {
        history: [100, 100, 100, 100, 100, 100],
        monthly_rate: 0.2,
        bonus_rate: 0,
      },
      {},
    ).score,
    null,
  );
  assert.equal(
    formula(
      "saving",
      {
        history: [100, 100, 100, 100, 100, 100],
        monthly_rate: 0.2,
        bonus_rate: 0,
      },
      { msr_max: 0.2, bsr_max: 0.5 },
    ).score,
    80,
  );
  assert.equal(formula("payment", {}, {}).score, null);
  assert.equal(
    formula(
      "payment",
      {
        debt_ontime: 10,
        debt_total: 10,
        other_ontime: 10,
        other_total: 10,
        card_expenses: 0,
        expenses: 100,
        minimum_card: 0,
        card_total: 100,
      },
      {},
    ).score,
    100,
  );
  const dti = {
    monthly_short: 100,
    monthly_income: 1000,
    annual_long: 1200,
    annual_base: 12000,
    annual_bonus: 0,
  };
  assert.equal(formula("dti", dti, {}).score, null);
  assert.equal(
    Math.round(
      formula("dti", dti, { share_denominator: "annual_debt_service" }).score!,
    ),
    78,
  );
  assert.throws(() => validateModel(draftRules()));
  const rules = draftRules();
  rules.forEach((r) => {
    r.reviewed = true;
    r.effective = "2026-01-01";
  });
  assert.equal(
    scoreModel(rules, { age: 20 }, true).details.find((d) => d.key === "age")
      ?.score,
    null,
  );
});
test("DBR deduplicates joint loans and requires verified income and obligations", () => {
  const o: Obligation = {
    id: "a",
    owner: "borrower",
    lender: "Bank",
    kol: 1,
    outstanding: 1000000,
    monthly: 100,
    monthly_verified: true,
    active: true,
    joint_key: "joint-a",
    source: "test",
    evidence: "proof",
    closed: false,
    closure_evidence: "",
  };
  const input = {
    joint: true,
    borrower: 1000,
    spouse: 1000,
    borrower_verified: true,
    spouse_verified: true,
    kpr: 100,
    obligations: [o, { ...o, id: "b", owner: "co_borrower" as const }],
    settle: [],
  };
  assert.equal(dbr(input).before, 5);
  assert.equal(dbr(input).with_kpr, 10);
  assert.equal(dbr({ ...input, settle: ["joint-a"] }).projected, 5);
  assert.equal(dbr({ ...input, spouse_verified: false }).before, null);
  assert.equal(dbr({ ...input, borrower: 0, spouse: 0 }).before, null);
  assert.equal(
    dbr({ ...input, obligations: [{ ...o, kol: 5, monthly: null }] }).before,
    null,
  );
  assert.equal(
    dbr({
      ...input,
      obligations: [{ ...o, closed: true, closure_evidence: "proof" }],
    }).before,
    0,
  );
});
test("draft programs create no milestones; pending payments do not credit, duplicate verification denied", () => {
  let s = run(emptyState(), "saving-save", saving);
  assert.equal(milestones(s, "2026-11-11").length, 0);
  const program = s.programs[0].id;
  s = run(s, "activate", { program });
  assert.equal(milestones(s, "2026-11-11").length, 9);
  s = run(s, "payment-save", {
    program,
    month: 1,
    date: "2026-11-11",
    amount: 500000,
    method: "bank",
    bank: "Bank",
    sender: "Name",
    reference: "ref1",
    proof: "proof",
    notes: "",
  });
  const id = s.payments[0].id;
  s = run(s, "payment-submit", { id });
  assert.equal(totals(s, program).saving, 0);
  assert.throws(() =>
    run(
      s,
      "payment-verify",
      {
        id,
        reconciliation: "bank-ref",
        allocation: { saving: 500000, fee: 0, debt: 0, unapplied: 0 },
      },
      "case_manager",
    ),
  );
  s = run(
    s,
    "payment-verify",
    {
      id,
      reconciliation: "bank-ref",
      allocation: { saving: 500000, fee: 0, debt: 0, unapplied: 0 },
    },
    "finance",
  );
  assert.equal(totals(s, program).saving, 500000);
  assert.throws(() =>
    run(s, "payment-verify", {
      id,
      reconciliation: "again",
      allocation: { saving: 500000, fee: 0, debt: 0, unapplied: 0 },
    }),
  );
  assert.throws(() =>
    run(s, "payment-save", {
      program,
      month: 1,
      date: "2026-11-11",
      amount: 1,
      method: "bank",
      bank: "Bank",
      sender: "Name",
      reference: " REF1 ",
      proof: "proof",
      notes: "",
    }),
  );
  assert.throws(() => run(s, "refresh", {}, "auditor"));
});
test("overpayment stays unapplied and activation terms remain immutable", () => {
  let s = run(emptyState(), "saving-save", {
    ...saving,
    target: 600,
    price: 1000,
    initial: 0,
  });
  const program = s.programs[0].id;
  s = run(s, "activate", { program });
  s = run(s, "payment-save", {
    program,
    month: 1,
    date: "2026-11-11",
    amount: 200,
    method: "bank",
    bank: "Bank",
    sender: "Name",
    reference: "over",
    proof: "proof",
    notes: "",
  });
  const id = s.payments[0].id;
  s = run(s, "payment-submit", { id });
  assert.throws(() =>
    run(s, "payment-verify", {
      id,
      reconciliation: "ref",
      allocation: { saving: 200, fee: 0, debt: 0, unapplied: 0 },
    }),
  );
  s = run(s, "payment-verify", {
    id,
    reconciliation: "ref",
    allocation: { saving: 100, fee: 3, debt: 0, unapplied: 97 },
  });
  assert.equal(totals(s, program).unapplied, 97);
  assert.equal(s.programs[0].status, "active");
  assert.throws(() => run(s, "activate", { program }));
});
test("six demo scenarios are isolated and deterministic without provider calls", () => {
  for (const kind of ["A", "B", "C", "D", "E", "F"]) {
    const s = demoScenario(kind);
    assert.ok(s.version > 0);
    if (kind === "F") {
      assert.equal(s.profiles.length, 0);
      assert.equal(s.scores.length, 0);
    }
    if (kind === "D") {
      assert.equal(s.payments[0].status, "pending");
      assert.equal(totals(s, s.programs[0].id).saving, 0);
    }
    if (kind === "E")
      assert.ok(
        milestones(s, "2026-11-11").some((m) => m.status === "overdue"),
      );
    if (kind === "C") {
      assert.equal(s.programs[0].kind, "debt");
      assert.equal(s.obligations[0].closed, false);
    }
  }
});
test("recovery payments alone never close creditor facilities", () => {
  let s = demoScenario("C");
  const p = s.programs[0];
  for (const row of p.schedule) {
    s = run(s, "payment-save", {
      program: p.id,
      month: row.month,
      date: "2026-11-11",
      amount: row.total,
      method: "bank",
      bank: "Bank",
      sender: "Name",
      reference: "recovery-" + row.month,
      proof: "proof",
      notes: "",
    });
    const id = s.payments.at(-1)!.id;
    s = run(s, "payment-submit", { id });
    s = run(s, "payment-verify", {
      id,
      reconciliation: "rec-" + row.month,
      allocation: { saving: 0, fee: 0, debt: row.total, unapplied: 0 },
    });
  }
  assert.equal(s.programs[0].status, "active");
  assert.equal(s.obligations[0].closed, false);
  s = run(s, "creditor-confirm", {
    id: "demo-facility",
    owner: "borrower",
    evidence: "creditor-proof",
    reference: "closure",
  });
  assert.equal(s.obligations[0].closed, true);
  assert.equal(s.dbr_history.at(-1).before, 0);
  assert.equal(s.programs[0].status, "completed");
});

test("saving completion requires every DP and fee installment verified", () => {
  let s = run(emptyState(), "saving-save", {
    ...saving,
    price: 1000,
    target: 600,
    initial: 0,
  });
  const program = s.programs[0].id;
  s = run(s, "activate", { program });
  for (const row of s.programs[0].schedule) {
    s = run(s, "payment-save", {
      program,
      month: row.month,
      date: "2026-11-11",
      amount: row.total,
      method: "bank",
      bank: "Bank",
      sender: "Name",
      reference: "complete-" + row.month,
      proof: "proof",
      notes: "",
    });
    const id = s.payments.at(-1)!.id;
    s = run(s, "payment-submit", { id });
    s = run(s, "payment-verify", {
      id,
      reconciliation: "complete-rec-" + row.month,
      allocation: { saving: row.saving, fee: row.fee, debt: 0, unapplied: 0 },
    });
  }
  assert.equal(s.programs[0].status, "completed");
  assert.equal(totals(s, program).saving, 600);
  assert.equal(totals(s, program).fee, 20);
  assert.ok(milestones(s, "2026-11-11").every((m) => m.status === "completed"));
});
test("rejected payments cannot credit and reminders are idempotent", () => {
  let s = demoScenario("D");
  const id = s.payments[0].id;
  s = run(s, "payment-reject", { id, reason: "Rekonsiliasi belum cocok" });
  assert.equal(totals(s, s.programs[0].id).saving, 0);
  assert.throws(() =>
    run(s, "payment-verify", {
      id,
      reconciliation: "fake",
      allocation: { saving: 500000, fee: 0, debt: 0, unapplied: 0 },
    }),
  );
  s = run(s, "refresh", {});
  const tasks = s.tasks.length;
  s = run(s, "refresh", {});
  assert.equal(s.tasks.length, tasks);
});
test("model publishing rejects undefined parameters and preserves snapshots", () => {
  const rules = draftRules();
  rules.forEach((r) => {
    r.enabled = r.key === "saving";
    r.reviewed = true;
    r.effective = "2026-11-11";
  });
  assert.throws(() => validateModel(rules), /MSR/);
  rules.find((r) => r.key === "saving")!.config = {
    msr_max: 0.2,
    bsr_max: 0.5,
  };
  assert.doesNotThrow(() => validateModel(rules));
  const score = scoreModel(
    rules,
    {
      saving: {
        history: [100, 100, 100, 100, 100, 100],
        monthly_rate: 0.2,
        bonus_rate: 0.5,
      },
    },
    true,
  );
  assert.equal(score.coverage, 12.5);
  assert.equal(score.score, null);
  assert.equal(score.details.find((r) => r.key === "saving")!.contribution, 12.5);
});

test("upload signatures reject renamed fake PDFs and images", () => {
  assert.ok(
    validFileSignature(new Uint8Array([37, 80, 68, 70, 45]), "application/pdf"),
  );
  assert.ok(
    validFileSignature(
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      "image/png",
    ),
  );
  assert.equal(
    validFileSignature(new TextEncoder().encode("<script>"), "application/pdf"),
    false,
  );
  assert.equal(
    validFileSignature(new TextEncoder().encode("JPEG"), "image/jpeg"),
    false,
  );
});

test("unconfirmed empty BI scope is missing, never zero debt", () => {
  let s = demoScenario("A");
  s.credit_coverage = {};
  s = run(s, "dbr-save", {
    joint: false,
    kpr: 100,
    settle: [],
    threshold: null,
  });
  assert.equal(s.dbr_history.at(-1).before, null);
  assert.throws(() =>
    run(
      s,
      "coverage-confirm",
      { owner: "borrower", evidence: "BI reviewed" },
      "field_officer",
    ),
  );
  s = run(s, "coverage-confirm", {
    owner: "borrower",
    evidence: "BI reviewed",
  });
  assert.equal(s.dbr_history.at(-1).before, 0);
});

test("aturan lama 15 kriteria disesuaikan: psikometri dibuang, bobotnya pindah ke Pola menabung", async () => {
  const { upgradeRules, draftRules } = await import("../lib/v4/rac");
  const old = draftRules().map((r) => (r.key === "saving" ? { ...r, weight: 10, reviewed: true } : r));
  old.push({ ...old[0], key: "psychometric", weight: 2.5 });
  const up = upgradeRules(old);
  assert.equal(up.length, 14);
  assert.equal(up.find((r) => r.key === "saving")!.weight, 12.5);
  assert.equal(up.find((r) => r.key === "saving")!.reviewed, true);
  assert.equal(up.reduce((s, r) => s + r.weight, 0), 100);
  assert.equal(upgradeRules(up), up);
});
