import assert from "node:assert/strict";
import test from "node:test";
import { filterMutations, groupMutations, monthLabel } from "../lib/v4/daily-mutations";
import type { StatementTransaction } from "../lib/v4/bank-statements";

const t = (id: string, date: string, direction: "credit" | "debit", amount: number, extra: Partial<StatementTransaction> = {}): StatementTransaction => ({
  id, date, description: id, amount, direction, reference: "", excluded: false, category: "unknown", due_date: null, evidence: "", minimum_only: null, page: 1, line: 1, ...extra,
});
const rows = [
  t("gaji", "2026-04-25", "credit", 9_000_000, { balance: 12_000_000, category: "income" }),
  t("listrik", "2026-04-26", "debit", 500_000, { balance: 11_500_000 }),
  t("kopi", "2026-04-26", "debit", 50_000, { balance: 11_450_000, line: 2 }),
  t("gaji2", "2026-05-25", "credit", 9_000_000, { balance: 20_000_000, category: "income" }),
  t("batal", "2026-05-26", "debit", 1_000, { excluded: true }),
];
test("groups by month and day with closing balance", () => {
  const m = groupMutations(filterMutations(rows));
  assert.deepEqual(m.map((x) => [x.month, x.credit, x.debit, x.net, x.count, x.closing]), [
    ["2026-04", 9_000_000, 550_000, 8_450_000, 3, 11_450_000],
    ["2026-05", 9_000_000, 0, 9_000_000, 1, 20_000_000],
  ]);
  assert.equal(m[0].days.length, 2);
  assert.equal(m[0].days[1].closing, 11_450_000);
});
test("excluded rows never appear, filters combine", () => {
  assert.equal(filterMutations(rows).some((r) => r.id === "batal"), false);
  assert.equal(filterMutations(rows, { direction: "debit" }).length, 2);
  assert.equal(filterMutations(rows, { category: "income" }).length, 2);
  assert.equal(filterMutations(rows, { query: "LISTRIK" }).length, 1);
  assert.equal(filterMutations(rows, { direction: "credit", query: "kopi" }).length, 0);
});
test("empty input and labels", () => {
  assert.deepEqual(groupMutations([]), []);
  assert.equal(monthLabel("2026-04"), "April 2026");
});
