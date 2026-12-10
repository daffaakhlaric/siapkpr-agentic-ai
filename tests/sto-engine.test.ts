import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, milestones, transition, type State } from "../lib/v4/engine";
import { planSto } from "../lib/v4/sto-plan";

const ADMIN = "organization_admin";
let n = 0;
const run = (s: State, action: string, data: any, role = ADMIN) => transition(s, { action, data }, "admin", role, `2026-12-10T0${(n++ % 9) + 1}:00:00Z`, `e${n}`);

function withDebts(): State {
  let s = emptyState();
  for (const [id, lender, outstanding] of [["f1", "Kredivo", 509_500], ["f2", "Bank Neo Commerce", 496_736]] as const)
    s = run(s, "obligation-save", { id, owner: "borrower", lender, kol: 5, outstanding, monthly: null, active: true, source: "SLIK", evidence: "" });
  return s;
}
const debts = [
  { owner: "borrower" as const, id: "f1", lender: "Kredivo", kol: 5, outstanding: 509_500 },
  { owner: "borrower" as const, id: "f2", lender: "Bank Neo Commerce", kol: 5, outstanding: 496_736 },
];
const input = { period: 3 as const, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts };
const save = (over: Record<string, unknown> = {}) => ({ period: 3, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Pesona Kahuripan", rows: planSto(input).rows, ...over });
const sto = (s: State) => s.programs.find((p) => p.kind === "sto")!;
const verifiedSp = (s: State) => {
  const next = structuredClone(s);
  next.declarations = [{ id: "sp1", type: "sto", program: sto(s).id, status: "verified", fields: {}, history: [], created_at: "", template: { legal_approved: false } } as any];
  return next;
};

test("sto-save requires SiapKPR admin", () => {
  assert.throws(() => run(withDebts(), "sto-save", save(), "bank_admin"), /Program Save to Own hanya untuk admin SiapKPR/);
  assert.throws(() => run(withDebts(), "sto-save", save(), "finance"), /hanya untuk admin SiapKPR/);
});

test("sto-save validates server-side", () => {
  const s = withDebts();
  assert.throws(() => run(s, "sto-save", save({ period: 4 })));
  const rows = planSto(input).rows;
  rows[0].debts[0] = { ...rows[0].debts[0], facility: "borrower:zz" };
  assert.throws(() => run(s, "sto-save", save({ rows })), /Fasilitas tidak ditemukan atau sudah ditutup/);
  const short = planSto(input).rows;
  short[0].saving -= 1;
  short[0].total -= 1;
  assert.throws(() => run(s, "sto-save", save({ rows: short })), /Rencana tidak sesuai target DP/);
  const bad = planSto(input).rows;
  bad[1].total += 1;
  assert.throws(() => run(s, "sto-save", save({ rows: bad })));
});

test("sto-save stores draft with facilities from obligations", () => {
  const rows = planSto({ ...input, debts: debts.map((d) => ({ ...d, lender: "Palsu", outstanding: 1 })) }).rows;
  // Nilai utang di baris harus tetap sama dengan outstanding SLIK.
  assert.throws(() => run(withDebts(), "sto-save", save({ rows })), /Nilai pelunasan/);
  const s = run(withDebts(), "sto-save", save());
  const p = sto(s);
  assert.equal(p.status, "draft");
  assert.equal(p.version, "sto-terpadu-v1");
  assert.deepEqual(p.terms.facilities.map((f: any) => [f.id, f.lender, f.outstanding]).sort(), [["f1", "Kredivo", 509_500], ["f2", "Bank Neo Commerce", 496_736]]);
  assert.equal(p.schedule.length, 3);
  // Simpan ulang mengganti draf lama.
  const again = run(s, "sto-save", save());
  assert.equal(again.programs.filter((x) => x.kind === "sto").length, 1);
});

test("activate requires verified sto SP", () => {
  const s = run(withDebts(), "sto-save", save());
  assert.throws(() => run(s, "activate", { program: sto(s).id }), /Surat pernyataan Save to Own belum ditandatangani dan diverifikasi/);
  const on = run(verifiedSp(s), "activate", { program: sto(s).id });
  assert.equal(sto(on).status, "active");
});

const active = () => {
  const s = run(withDebts(), "sto-save", save());
  return run(verifiedSp(s), "activate", { program: sto(s).id });
};

test("only one active sto", () => {
  let s = active();
  s = run(s, "sto-save", save());
  const draft = s.programs.find((p) => p.kind === "sto" && p.status === "draft")!;
  assert.equal(s.programs.filter((p) => p.kind === "sto").length, 2, "program aktif tidak ikut terganti");
  s.declarations!.push({ ...s.declarations![0], id: "sp2", program: draft.id });
  assert.throws(() => run(s, "activate", { program: draft.id }), /Ada program aktif untuk target\/fasilitas yang sama/);
});

test("payment-verify caps per key on sto row", () => {
  let s = active();
  const p = sto(s);
  const row = p.schedule[0];
  s = run(s, "payment-save", { program: p.id, month: 1, date: "2026-12-05", amount: row.total + 1, method: "transfer", bank: "NOBU", sender: "Nasabah", reference: "R1", proof: "x.png" });
  s = run(s, "payment-submit", { id: s.payments[0].id });
  assert.throws(() => run(s, "payment-verify", { id: s.payments[0].id, reconciliation: "REK1", allocation: { saving: row.saving, fee: 0, debt: row.debt + 1, unapplied: 0 } }), /Alokasi melebihi kewajiban debt/);
  const ok = run(s, "payment-verify", { id: s.payments[0].id, reconciliation: "REK1", allocation: { saving: row.saving, fee: 0, debt: row.debt, unapplied: 1 } });
  assert.equal(ok.payments[0].status, "verified");
});

test("obligation-save locks facilities of active sto", () => {
  assert.throws(
    () => run(active(), "obligation-save", { id: "f1", owner: "borrower", lender: "Kredivo", kol: 5, outstanding: 1, monthly: null, active: true, source: "SLIK", evidence: "" }),
    /Fasilitas pada program aktif tidak dapat diubah tanpa amandemen/,
  );
});

test("engine milestones understand sto rows", () => {
  const ms = milestones(active(), "2026-12-01");
  assert.ok(ms.some((m) => m.title === "Save to Own bulan 1"));
  assert.equal(ms.find((m) => m.title === "Pembayaran Kredivo terverifikasi")?.status, "blocked");
  assert.ok(ms.some((m) => m.title === "Target DP terverifikasi" && m.status === "blocked"));
});

test("sto-task toggles custom task; rejects deposit task id", () => {
  const s = active();
  const p = sto(s);
  const t = run(s, "sto-task", { program: p.id, task: "m1-account", done: true, note: "Rekening dibuka" });
  assert.equal(sto(t).terms.task_status["m1-account"].done, true);
  assert.equal(sto(t).terms.task_status["m1-account"].note, "Rekening dibuka");
  assert.throws(() => run(s, "sto-task", { program: p.id, task: "m1-deposit", done: true }), /otomatis/);
  assert.throws(() => run(s, "sto-task", { program: p.id, task: "m9-unknown", done: true }), /Tugas tidak ditemukan/);
});

test("re-saving the plan supersedes the SP of the replaced draft", async () => {
  const { journeyDue } = await import("../lib/v4/agent/journey");
  let s = run(withDebts(), "sto-save", save());
  const old = sto(s).id;
  s.declarations = [{ id: "sp-old", type: "sto", program: old, status: "awaiting_signature", fields: {}, history: [], created_at: "", template: { title: "SP" } } as any];
  s = run(s, "sto-save", save());
  assert.equal(s.declarations!.find((d) => d.id === "sp-old")!.status, "superseded");
  const msgs = journeyDue([{ lead_id: "l", name: "N", state: s, bi_consent_expires: null } as any], "2026-12-10", []);
  assert.ok(!msgs.some((m) => m.template?.startsWith("sign_")), msgs.map((m) => m.template).join(","));
});

test("sto-save requires bank and developer", () => {
  assert.throws(() => run(withDebts(), "sto-save", save({ bank: "" })));
  assert.throws(() => run(withDebts(), "sto-save", save({ developer: " " })));
});
