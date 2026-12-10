import { test } from "node:test";
import assert from "node:assert/strict";
import { planSto, prioritizeDebts, slikDebtsToImport, stoBudget, type StoDebtInput, type StoPlanInput } from "../lib/v4/sto-plan";

const debt = (id: string, lender: string, kol: number, outstanding: number): StoDebtInput => ({ owner: "borrower", id, lender, kol, outstanding });
const kredivo = debt("f1", "Kredivo", 5, 509_500);
const neo = debt("f2", "Bank Neo Commerce", 5, 496_736);
const base: StoPlanInput = { period: 3, deposit_day: 5, start: "2026-10-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts: [kredivo, neo] };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test("prioritizes KOL 5 then smallest outstanding", () => {
  const order = prioritizeDebts([debt("a", "A", 1, 500_000), debt("b", "B", 5, 900_000), debt("c", "C", 5, 400_000)]).map((d) => d.id);
  assert.deepEqual(order, ["c", "b", "a"]);
});

test("aziz example", () => {
  const p = planSto(base);
  assert.equal(p.rows.length, 3);
  for (const r of p.rows) assert.equal(r.saving, 1_000_000);
  assert.deepEqual(p.rows[0].debts.map((d) => d.lender), ["Bank Neo Commerce"]);
  assert.deepEqual(p.rows[1].debts.map((d) => d.lender), ["Kredivo"]);
  assert.equal(p.rows[1].debts[0].amount, 509_500);
  assert.equal(p.rows[0].due, "2026-10-05");
  assert.equal(p.rows[2].due, "2026-12-05");
  assert.deepEqual(p.order, ["borrower:f2", "borrower:f1"]);
  const m1 = p.rows[0].tasks;
  assert.deepEqual(m1.map((t) => t.kind), ["deposit", "no_new_debt", "account", "debt"]);
  assert.equal(m1[0].label, "Melakukan setoran tabungan program menabung NOBU tepat waktu setiap tanggal 5");
  assert.equal(m1[2].label, "Membuka rekening NOBU untuk pendebetan setoran");
  assert.equal(m1[3].label, "Melunasi Bank Neo Commerce dan melampirkan bukti bayar atau bukti lunas");
  assert.deepEqual(p.rows[2].tasks.map((t) => t.kind), ["deposit", "no_new_debt"]);
  assert.equal(p.warnings.length, 0);
});

test("splits a large debt across months", () => {
  const p = planSto({ ...base, budget: 1_500_000, debts: [debt("x", "X", 5, 1_200_000)] });
  assert.deepEqual(p.rows.map((r) => r.debts[0]?.amount ?? 0), [500_000, 500_000, 200_000]);
  assert.deepEqual(p.rows.map((r) => r.debts[0]?.final ?? null), [false, false, true]);
  assert.equal(sum(p.rows.map((r) => r.debt)), 1_200_000);
  assert.equal(p.rows[0].tasks.some((t) => t.kind === "debt"), false);
  assert.equal(p.rows[2].tasks.some((t) => t.kind === "debt"), true);
});

test("warns and suggests longer period", () => {
  const big = { ...base, budget: 1_200_000, debts: [debt("x", "X", 5, 2_000_000)] };
  const p3 = planSto(big);
  assert.ok(p3.warnings.length > 0);
  assert.equal(p3.suggestedPeriod, 6);
  const p12 = planSto({ ...big, period: 12, budget: 300_000, debts: [debt("x", "X", 5, 50_000_000)] });
  assert.ok(p12.warnings.length > 0);
  assert.equal(p12.suggestedPeriod, null);
  // Tidak ada utang yang dibuang diam-diam: sisa yang tidak muat tetap di bulan terakhir.
  assert.equal(sum(p3.rows.map((r) => r.debt)), 2_000_000);
});

test("places debts without income", () => {
  const p = planSto({ ...base, budget: null });
  assert.deepEqual(p.rows.map((r) => r.debts.map((d) => d.lender)), [["Bank Neo Commerce"], ["Kredivo"], []]);
  assert.ok(p.warnings.includes("Penghasilan belum diketahui"));
});

test("row totals", () => {
  const p = planSto({ ...base, target: 3_000_001, initial: 1, fee_basis_amount: 300_000_000, budget: 9_000_000 });
  for (const r of p.rows) {
    assert.equal(r.total, r.saving + r.fee + r.debt);
    assert.equal(r.debt, sum(r.debts.map((d) => d.amount)));
  }
  assert.equal(sum(p.rows.map((r) => r.saving)), 3_000_000);
  assert.equal(sum(p.rows.map((r) => r.fee)), 6_000_000);
});

test("keepOrder uses the admin's order instead of auto priority", () => {
  const p = planSto({ ...base, debts: [kredivo, neo], keepOrder: true });
  assert.deepEqual(p.order, ["borrower:f1", "borrower:f2"]);
  assert.deepEqual(p.rows[0].debts.map((d) => d.lender), ["Kredivo"]);
});

test("SLIK debts to import: active with baki debet, not yet saved", () => {
  const credits = [
    { credit_id: "c1", organisasi: "Kredivo", kolektabilitas: "Kol 5", baki_debit: 509500, estimasi_cicilan: null, status: "Aktif" },
    { credit_id: "c2", organisasi: "Bank Lunas", kolektabilitas: "1", baki_debit: 0, status: "Lunas" },
    { credit_id: "c3", organisasi: "Sudah Ada", kolektabilitas: "1", baki_debit: 100, status: "Aktif" },
  ];
  const out = slikDebtsToImport(credits, [{ id: "c3", owner: "borrower" }], "borrower", "2026-12-10");
  assert.deepEqual(out, [{ id: "c1", owner: "borrower", lender: "Kredivo", kol: 5, outstanding: 509500, monthly: null, active: true, source: "SLIK SkorPintar", evidence: "" }]);
});

test("budget from profile", () => {
  assert.equal(stoBudget({ salary: 3_200_000, additional: 0, expenses: 1_000_000 }, 200_000), 2_000_000);
  assert.equal(stoBudget(null, 0), null);
  assert.equal(stoBudget({ salary: 0, additional: 0, expenses: 0 }, 0), null);
});
