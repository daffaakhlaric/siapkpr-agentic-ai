import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition, type State } from "../lib/v4/engine";
import { planSto } from "../lib/v4/sto-plan";
import { primaryKind, programRow, programView } from "../lib/v4/program-summary";

let n = 0;
const run = (s: State, action: string, data: any) => transition(s, { action, data }, "admin", "organization_admin", `2026-12-10T0${(n++ % 9) + 1}:00:00Z`, `v${n}`);
const debts = [
  { owner: "borrower" as const, id: "f1", lender: "Kredivo", kol: 5, outstanding: 509_500 },
  { owner: "borrower" as const, id: "f2", lender: "Bank Neo Commerce", kol: 5, outstanding: 496_736 },
];
const plan = planSto({ period: 3, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts });

function active(): State {
  let s = emptyState();
  for (const d of debts) s = run(s, "obligation-save", { ...d, monthly: null, active: true, source: "SLIK", evidence: "" });
  s = run(s, "sto-save", { period: 3, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Dev", rows: plan.rows });
  const id = s.programs.find((p) => p.kind === "sto")!.id;
  s.declarations = [{ id: "sp", type: "sto", program: id, status: "verified", fields: {}, history: [], created_at: "", template: {} } as any];
  return run(s, "activate", { program: id });
}
const pid = (s: State) => s.programs.find((p) => p.kind === "sto")!.id;
function pay(s: State, month: number, alloc: { saving: number; fee: number; debt: number }, ref: string) {
  const amount = alloc.saving + alloc.fee + alloc.debt;
  s = run(s, "payment-save", { program: pid(s), month, date: "2026-12-05", amount, method: "transfer", bank: "NOBU", sender: "N", reference: ref, proof: "p.png" });
  const id = s.payments.at(-1)!.id;
  s = run(s, "payment-submit", { id });
  return run(s, "payment-verify", { id, reconciliation: "R" + ref, allocation: { ...alloc, unapplied: 0 } });
}

test("sto row status from payments and closure", () => {
  let s = active();
  const r1 = plan.rows[0];
  s = pay(s, 1, { saving: r1.saving, fee: 0, debt: 0 }, "a");
  let v = programView(s, "sto", "2026-12-01")!;
  assert.equal(v.rows[0].status, "next", "debt part still unpaid");
  assert.equal(v.rows[0].tasks.find((t) => t.label.startsWith("Melakukan setoran"))!.done, true);
  s = pay(s, 1, { saving: 0, fee: 0, debt: r1.debt }, "b");
  v = programView(s, "sto", "2026-12-01")!;
  assert.equal(v.rows[0].status, "paid");
  const debtTask = () => programView(s, "sto", "2026-12-01")!.rows[0].tasks.find((t) => t.label.startsWith("Melunasi Bank Neo"))!;
  assert.equal(debtTask().done, false, "lunas baru setelah konfirmasi kreditur");
  s = run(s, "creditor-confirm", { id: "f2", owner: "borrower", evidence: "lunas.pdf", reference: "SURAT-1" });
  assert.equal(debtTask().done, true);
  v = programView(s, "sto", "2026-12-01")!;
  assert.equal(v.settled, 1);
  assert.equal(v.facilities, 2);
});

test("sto collected excludes debt allocation", () => {
  const s = pay(active(), 1, { saving: 1_000_000, fee: 0, debt: plan.rows[0].debt }, "c");
  const v = programView(s, "sto", "2026-12-01")!;
  assert.equal(v.collected, 1_000_000);
  assert.equal(v.target, 3_000_000);
  assert.equal(v.collectedPct, 33);
});

test("primaryKind picks sto", () => {
  assert.equal(primaryKind(active()), "sto");
});

test("custom task done from task_status", () => {
  let s = active();
  const label = (st: State) => programView(st, "sto", "2026-12-01")!.rows[0].tasks.find((t) => t.label.startsWith("Membuka rekening"))!;
  assert.equal(label(s).done, false);
  s = run(s, "sto-task", { program: pid(s), task: "m1-account", done: true });
  assert.equal(label(s).done, true);
});

test("program row text for sto", () => {
  const row = programRow(active(), { needsData: false, stage: "x", kolCurrent: 5, docs: { missing: [] } }, "2026-12-01");
  assert.equal(row.title, "Bulan 1 dari 3");
  assert.equal(row.note, "DP terkumpul 0% · 0/2 utang lunas");
});
