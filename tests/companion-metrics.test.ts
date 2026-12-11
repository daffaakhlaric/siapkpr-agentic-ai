// Fase 6: metrik kinerja, gerbang mode, dan catatan per nasabah dihitung dari data, tanpa mengarang.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition, type State } from "../lib/v4/engine";
import { planSto } from "../lib/v4/sto-plan";
import { computeMetrics } from "../lib/v4/companion/metrics";
import { customerNote } from "../lib/v4/companion/notes";
import type { AgentAction, Customer, Message } from "../lib/v4/agent/types";

let n = 0;
const run = (s: State, a: string, d: any) => transition(s, { action: a, data: d }, "x", "organization_admin", `2026-12-10T0${(n++ % 9) + 1}:00:00Z`, "a" + n);
const debts = [{ owner: "borrower" as const, id: "f1", lender: "Kredivo", kol: 5, outstanding: 509_500 }];
const plan = planSto({ period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts });
function sto(): State {
  let s = emptyState();
  for (const d of debts) s = run(s, "obligation-save", { ...d, monthly: null, active: true, source: "SLIK", evidence: "" });
  s = run(s, "sto-save", { period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Dev", rows: plan.rows });
  const id = s.programs[0].id;
  s.declarations = [{ id: "sp", type: "sto", program: id, status: "verified", fields: {}, history: [], created_at: "", template: {} } as any];
  return run(s, "activate", { program: id });
}
const cust: Customer = { lead_id: "l1", name: "Nasabah Contoh", state: sto(), bi_consent_expires: "2027-12-31" };
const act = (data: Record<string, unknown>, kind = "doc_route", created = "2026-12-01T00:00:00Z"): AgentAction => ({ id: "x" + ++n, lead_id: "l1", kind, trigger: "", dedupe_key: "k" + n, status: "selesai", autonomy: "otomatis", reason: null, body: null, data, recipient: "admin", reply: false, not_after: null, created_at: created, sent_at: null, attempts: 0, next_attempt_at: null }) as any;
const base = { messages: [] as Message[], customers: [cust], consents: [], graduated: [], now: new Date("2027-01-20T00:00:00Z"), isPembukaan: () => false };

test("metrik pemetaan: tanpa admin, kesesuaian saran, dan kosong bernilai null", () => {
  const empty = computeMetrics({ ...base, actions: [] });
  assert.equal(empty.docs.withoutAdmin.value, null);
  assert.equal(empty.docs.suggestionAccuracy.value, null);
  const m = computeMetrics({ ...base, actions: [
    act({ state: "dipetakan" }), act({ state: "dipetakan" }), act({ state: "dipetakan", admin: {}, admin_accepted: true }), act({ state: "dipetakan", admin: {}, admin_accepted: false }),
  ] });
  assert.equal(m.docs.withoutAdmin.value, 50);
  assert.equal(m.docs.suggestionAccuracy.value, 50);
  assert.equal(m.docs.total.value, 4);
});

test("metrik percakapan: hanya jawaban yang mencatat lolos validator pertama", () => {
  const m = computeMetrics({ ...base, actions: [act({ first_pass: true }, "conversation"), act({ first_pass: true }, "conversation"), act({ first_pass: false }, "conversation"), act({}, "conversation")] });
  assert.deepEqual([m.conversation.answers.value, m.conversation.firstPass.value], [3, 66.7]);
});

test("setoran tepat waktu sebelum vs sesudah agen aktif", () => {
  const s = sto();
  const id = s.programs[0].id;
  s.payments = [
    { id: "p1", program: id, month: 1, date: "2027-01-09", status: "verified", amount: 1 },
    { id: "p2", program: id, month: 2, date: "2027-02-05", status: "verified", amount: 1 },
    { id: "p3", program: id, month: 3, date: "2027-03-04", status: "verified", amount: 1 },
  ] as any;
  const messages = [{ id: "m", lead_id: "l1", direction: "out", author: "agent", body: "", status: "terkirim", wa_id: null, action_id: null, at: "2027-01-20T00:00:00Z" }] as Message[];
  const m = computeMetrics({ ...base, customers: [{ ...cust, state: s }], actions: [], messages });
  assert.deepEqual([m.onTime.before.value, m.onTime.before.n, m.onTime.after.value, m.onTime.after.n], [0, 1, 100, 2]);
});

test("gerbang pemetaan: butuh 14 hari bayangan, sampel 20, dan kesesuaian 95%", () => {
  const shadow = act({ state: "bayangan" }, "doc_route", "2026-12-01T00:00:00Z");
  const decisions = (ok: number, bad: number) => [...Array(ok)].map(() => act({ state: "dipetakan", admin: {}, admin_accepted: true })).concat([...Array(bad)].map(() => act({ state: "dipetakan", admin: {}, admin_accepted: false })));
  assert.equal(computeMetrics({ ...base, actions: [] }).gate.pemetaan.status, "belum");
  assert.match(computeMetrics({ ...base, now: new Date("2026-12-05T00:00:00Z"), actions: [shadow, ...decisions(30, 0)] }).gate.pemetaan.reason, /Baru 4 hari/);
  assert.match(computeMetrics({ ...base, actions: [shadow, ...decisions(10, 0)] }).gate.pemetaan.reason, /Sampel/);
  assert.match(computeMetrics({ ...base, actions: [shadow, ...decisions(20, 5)] }).gate.pemetaan.reason, /di bawah ambang/);
  assert.equal(computeMetrics({ ...base, actions: [shadow, ...decisions(40, 1)] }).gate.pemetaan.status, "lolos");
  assert.equal(computeMetrics({ ...base, actions: [] }).gate.jawaban.status, "belum", "jawaban belum bisa diukur");
});

test("catatan nasabah: satu tindakan berprioritas, narasi dari angka, tanpa kreditur atau nominal", () => {
  const ctx = { messages: [] as Message[], actions: [] as AgentAction[], lastOut: {}, lastIn: {}, limit: { medium: 2, high: 4 } };
  const quiet = customerNote(cust, "2027-01-02", { ...ctx, cmp: null })!;
  assert.match(quiet.action, /Bantu nasabah melengkapi dokumen|Tidak ada tindakan/);
  const late = customerNote(cust, "2027-01-20", { ...ctx, cmp: null })!;
  assert.match(late.action, /pembayaran yang terlambat/);
  const withNew = customerNote(cust, "2027-01-20", { ...ctx, cmp: { checkedAt: "2027-01-19", targets: 1, settled: 0, settledIds: [], pending: ["f1"], newFacilities: ["z"], kolWorse: [], kolBetter: [] } })!;
  assert.match(withNew.action, /fasilitas baru/, "fasilitas baru lebih penting dari keterlambatan");
  assert.ok(!/Kredivo|509/.test(withNew.narrative));
  const escalated = customerNote(cust, "2027-01-02", { ...ctx, actions: [act({}, "escalation")].map((a) => ({ ...a, status: "ditahan" as const })), cmp: null })!;
  assert.match(escalated.action, /eskalasi/);
});
