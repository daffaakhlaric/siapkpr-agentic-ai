import test from "node:test";
import assert from "node:assert/strict";
import { formula, draftRules, scoreModel } from "../lib/v4/rac";
import { emptyState } from "../lib/v4/engine";
import { creditApplicationView } from "../lib/v4/credit-application";
test("Credit Application Score applies supplied expression; test weights are synthetic", () => {
  const c = {
    unsecured_penalty: 10,
    rejection_penalty: 15,
    approval_reward: 5,
  };
  assert.equal(
    formula(
      "recent_credit",
      { unsecured: 2, secured_rejected: 1, secured_approved: 3 },
      c,
    ).score,
    80,
  );
  assert.equal(
    formula(
      "recent_credit",
      { unsecured: 0, secured_rejected: 0, secured_approved: 2 },
      c,
    ).score,
    100,
  );
  assert.equal(
    formula(
      "recent_credit",
      { unsecured: 20, secured_rejected: 0, secured_approved: 0 },
      c,
    ).score,
    0,
  );
  for (const invalid of [undefined, null, "2", -1, 0.5])
    assert.equal(
      formula(
        "recent_credit",
        { unsecured: invalid, secured_rejected: 0, secured_approved: 0 },
        c,
      ).score,
      null,
    );
  assert.equal(
    formula(
      "recent_credit",
      { unsecured: 0, secured_rejected: 0, secured_approved: 0 },
      {},
    ).score,
    null,
  );
});
test("source contracts and inquiries never silently become application counts", () => {
  const source = {
    last_bi_result: {
      responseData: {
        creditReport: {
          contractsHistory: {
            credit: { grantedCredit: [{}], notGrantedCredit: [{}] },
          },
          footPrints: { count12Months: 3 },
        },
      },
    },
  };
  const v = creditApplicationView(emptyState(), source);
  assert.deepEqual(v.coverage, { granted: 1, notGranted: 1 });
  assert.equal(v.score, null);
  assert.equal(v.raw, null);
  assert.ok(v.rows.every((r) => r.count === null));
});
test("BI score card uses saved reviewed RAC snapshot and preserves numeric zero", () => {
  const s = emptyState();
  const rules = draftRules();
  const rule = rules.find((r) => r.key === "recent_credit")!;
  rule.reviewed = true;
  rule.effective = "2026-01-01";
  rule.config = {
    unsecured_penalty: 10,
    rejection_penalty: 15,
    approval_reward: 5,
  };
  const inputs = {
    recent_credit: { unsecured: 2, secured_rejected: 1, secured_approved: 3 },
  };
  s.scores.push({
    ...scoreModel(rules, inputs, false, "2026-11-16T00:00:00Z"),
    inputs,
    evidence: "Synthetic complete 12-month applications",
    reviewer: "tester",
  });
  const v = creditApplicationView(s, {});
  assert.equal(v.raw, 80);
  assert.equal(v.score, 80);
  assert.equal(v.contribution, 4);
  assert.equal(v.date, "2026-11-16T00:00:00Z");
});
