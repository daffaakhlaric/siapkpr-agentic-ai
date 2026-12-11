// Siklus pendamping nasabah (Fase 1): tahap per nasabah dan daftar tindakan berikutnya.
// Tes terpenting: nextActions menghasilkan daftar pesan yang identik dengan penggabungan lama di plan().
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition, type State } from "../lib/v4/engine";
import { planSto } from "../lib/v4/sto-plan";
import { journeyDue } from "../lib/v4/agent/journey";
import { listDueActions } from "../lib/v4/agent/tools";
import { nextActions, stageOf, STAGES } from "../lib/v4/companion/lifecycle";
import type { AgentAction, Customer } from "../lib/v4/agent/types";

let n = 0;
const run = (s: State, a: string, d: any) => transition(s, { action: a, data: d }, "x", "organization_admin", `2026-12-10T0${(n++ % 9) + 1}:00:00Z`, "c" + n);
const debts = [
  { owner: "borrower" as const, id: "f1", lender: "Kredivo", kol: 5, outstanding: 509_500 },
  { owner: "borrower" as const, id: "f2", lender: "Bank Neo Commerce", kol: 5, outstanding: 496_736 },
];
function stoState(active: boolean): State {
  let s = emptyState();
  for (const d of debts) s = run(s, "obligation-save", { ...d, monthly: null, active: true, source: "SLIK", evidence: "" });
  const rows = planSto({ period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts }).rows;
  s = run(s, "sto-save", { period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Dev", rows });
  if (!active) return s;
  const id = s.programs[0].id;
  s.declarations = [{ id: "sp", type: "sto", program: id, status: "verified", fields: {}, history: [], created_at: "", template: {} } as any];
  return run(s, "activate", { program: id });
}
function savingState(): any {
  const s: any = emptyState();
  s.profiles = [{ owner: "borrower", employment: "karyawan tetap", phone: "6281200000001" }];
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z", terms: { price: 500_000_000, target: 20_000_000, calculation: { fee: 0, initial: 0 } }, schedule: [["2026-12-18", 1], ["2027-01-18", 2]].map(([due, month]) => ({ month, due, saving: 10_000_000, fee: 0, debt: 0, total: 10_000_000 })) }];
  return s;
}
const customer = (lead: string, state: State | null, extra: Partial<Customer> = {}): Customer => ({ lead_id: lead, name: "Nasabah " + lead, state, bi_consent_expires: null, ...extra });
const declaration = (over: any) => ({ id: "d1", type: "sto", program: "x", status: "awaiting_signature", fields: {}, history: [], created_at: "", template: { title: "SP" }, ...over });

test("stageOf: tahap dari data program dan surat", () => {
  const today = "2026-12-10";
  assert.equal(stageOf(customer("a", emptyState()), today), "onboarding", "belum ada program");
  assert.equal(stageOf(customer("b", null), today), "onboarding");
  assert.equal(stageOf(customer("c", stoState(false)), today), "onboarding", "program draf tanpa surat");
  const withSp = stoState(false);
  withSp.declarations = [declaration({ program: withSp.programs[0].id })];
  assert.equal(stageOf(customer("d", withSp), today), "surat", "program draf, SP menunggu tanda tangan");
  const signed = stoState(false);
  signed.declarations = [declaration({ program: signed.programs[0].id, status: "signed" })];
  assert.equal(stageOf(customer("e", signed), today), "surat", "SP sudah ditandatangani tetapi belum diverifikasi");
  assert.equal(stageOf(customer("f", stoState(true)), today), "berjalan");
  assert.equal(stageOf(customer("g", savingState()), today), "berjalan");
  const letterLater: any = savingState();
  letterLater.declarations = [declaration({ type: "saving", program: "p1", status: "rejected" })];
  assert.equal(stageOf(customer("h", letterLater), today), "surat", "program aktif, surat ditolak dan harus diulang");
});

test("stageOf: selesai, lulus, berhenti", () => {
  const today = "2026-12-10";
  const done: any = savingState();
  done.programs[0].status = "completed";
  assert.equal(stageOf(customer("a", done), today), "menuju_lulus");
  assert.equal(stageOf(customer("a", done), today, { graduated: new Set(["a"]) }), "lulus");
  assert.equal(stageOf(customer("b", stoState(true)), today, { stopped: new Set(["b"]) }), "berhenti");
  assert.equal(stageOf(customer("a", done), today, { stopped: new Set(["a"]), graduated: new Set(["a"]) }), "berhenti", "STOP selalu menang");
  assert.ok(STAGES.includes("prospek"), "prospek didefinisikan untuk Fase 3B");
});

const log = { lastOut: {} as Record<string, string>, lastIn: {} as Record<string, string> };
const strip = (a: any) => { const { stage, why, ...due } = a; return due; };

function oldComposition(customers: Customer[], today: string, actions: AgentAction[], summaryDay: number) {
  const journey = journeyDue(customers, today, actions);
  return [...journey.filter((d) => d.capability === "program_update"), ...listDueActions(customers, today, log, summaryDay), ...journey.filter((d) => d.capability !== "program_update")];
}

test("nextActions identik dengan penggabungan lama (jadwal, template, dedupe key, urutan)", () => {
  const awaiting: any = savingState();
  awaiting.declarations = [declaration({ type: "saving", program: "p1", status: "awaiting_signature" })];
  const renew = customer("r", savingState(), { bi_consent_expires: "2026-12-30T00:00:00Z" });
  const fixtures: [string, Customer[]][] = [
    ["2026-12-15", [customer("a", savingState()), customer("b", awaiting), renew]], // H-3 setoran, surat belum diminta, persetujuan hampir habis
    ["2027-01-02", [customer("s", stoState(true))]], // H-3 setoran sto
    ["2026-12-29", [customer("s", stoState(true))]], // pelunasan sto H-7
    ["2027-01-06", [customer("s", stoState(true)), customer("a", savingState())]], // terlambat
    ["2026-12-01", [customer("a", savingState()), customer("e", emptyState()), customer("n", null)]], // tanggal ringkasan + tanpa program
  ];
  let total = 0;
  for (const [today, customers] of fixtures) {
    const summaryDay = Number(today.slice(8));
    const expected = oldComposition(customers, today, [], summaryDay);
    const actual = nextActions(customers, today, { ...log, summaryDay, actions: [] });
    assert.deepEqual(actual.map(strip), expected, today);
    total += expected.length;
  }
  assert.ok(total >= 6, `fixture harus menghasilkan pesan sungguhan, bukan daftar kosong (${total})`);
});

test("nextActions menambahkan tahap dan alasan tanpa mengubah isi pesan", () => {
  const customers = [customer("s", stoState(true))];
  const out = nextActions(customers, "2027-01-02", { ...log, summaryDay: 99, actions: [] });
  const h3 = out.find((a) => a.template === "sto_deposit_h3")!;
  assert.equal(h3.stage, "berjalan");
  assert.equal(h3.why, h3.trigger);
});

test("nextActions: nasabah yang berhenti tidak mendapat pesan terjadwal baru", () => {
  const customers = [customer("s", stoState(true))];
  const out = nextActions(customers, "2027-01-02", { ...log, summaryDay: 99, actions: [], stopped: new Set(["s"]) });
  assert.deepEqual(out, []);
});
