import assert from "node:assert/strict";
import test from "node:test";
import { ageScore, categoryScore, digitalActivityScore } from "../lib/v4/simple-rac";
import { digitalInput } from "../lib/v4/enrichment";

test("age follows the weight table (3 Des)", () => {
  const cases: [number, number][] = [[20, 50], [21, 100], [22, 100], [40, 100], [41, 75], [45, 75], [46, 25], [60, 25], [80, 25]];
  for (const [age, score] of cases) assert.equal(ageScore(age), score, String(age));
  assert.equal(ageScore(-1), null);
});
test("dependents, single vs joint, tenure and employee status", () => {
  assert.deepEqual(["none", "spouse1", "spouse2", "spouse3"].map((v) => categoryScore("dependents", v)), [100, 75, 50, 25]);
  assert.equal(categoryScore("dual_income", "individual"), 75);
  assert.equal(categoryScore("dual_income", "joint"), 100);
  assert.deepEqual([2.9, 3, 5, 5.1].map((n) => categoryScore("tenure", n)), [25, 50, 50, 100]);
  assert.deepEqual(["contract", "permanent"].map((v) => categoryScore("employee", v)), [50, 100]);
});
test("business field tiers and legacy values", () => {
  assert.deepEqual(["gov_edu_bluechip", "manufacture_tech", "high_risk"].map((v) => categoryScore("business", v)), [100, 50, 25]);
  assert.deepEqual(["1", "2", "3", "4"].map((v) => categoryScore("business", v)), [100, 75, 50, 25]);
});
test("digital footprint from PayLater and e-wallet frequency", () => {
  assert.equal(digitalActivityScore({ paylater_uses: 2 }), 100);
  assert.equal(digitalActivityScore({ paylater_uses: 3 }), 50);
  assert.equal(digitalActivityScore({ paylater_uses: 6 }), 25);
  assert.deepEqual([5, 6, 11, 21].map((n) => digitalActivityScore({ ewallet_uses: n })), [100, 75, 50, 25]);
  assert.equal(digitalActivityScore({ paylater_uses: 1, ewallet_uses: 12 }), 50);
  assert.equal(digitalActivityScore({}), null);
  assert.equal(categoryScore("digital", { paylater_uses: 3 }), 50);
  assert.equal(categoryScore("digital", "yes"), 100);
});
test("digital input prefers counts and falls back to the legacy flag", () => {
  assert.deepEqual(digitalInput({ paylater_uses: 3, digital_footprint: "yes" }), { paylater_uses: 3, ewallet_uses: undefined });
  assert.equal(digitalInput({ digital_footprint: "no" }), "no");
});
