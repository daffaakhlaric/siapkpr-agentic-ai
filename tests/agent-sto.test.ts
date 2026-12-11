// Agen WhatsApp untuk Save to Own terpadu: pengingat setoran, pelunasan utang, tugas milestone, dan langkah berikutnya.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition, type State } from "../lib/v4/engine";
import { planSto } from "../lib/v4/sto-plan";
import { getStoStatus, listDueActions, stillRelevant } from "../lib/v4/agent/tools";
import { nextSteps } from "../lib/v4/agent/next-steps";
import { checkMessage, defaultTemplates, render } from "../lib/v4/agent/text";
import type { Customer } from "../lib/v4/agent/types";

let n = 0;
const run = (s: State, a: string, d: any) => transition(s, { action: a, data: d }, "x", "organization_admin", `2026-12-10T0${(n++ % 9) + 1}:00:00Z`, "a" + n);
const debts = [
  { owner: "borrower" as const, id: "f1", lender: "Kredivo", kol: 5, outstanding: 509_500 },
  { owner: "borrower" as const, id: "f2", lender: "Bank Neo Commerce", kol: 5, outstanding: 496_736 },
];
const plan = planSto({ period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts });
function sto(active = true): State {
  let s = emptyState();
  for (const d of debts) s = run(s, "obligation-save", { ...d, monthly: null, active: true, source: "SLIK", evidence: "" });
  s = run(s, "sto-save", { period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Dev", rows: plan.rows });
  if (!active) return s;
  const id = s.programs[0].id;
  s.declarations = [{ id: "sp", type: "sto", program: id, status: "verified", fields: {}, history: [], created_at: "", template: {} } as any];
  return run(s, "activate", { program: id });
}
const customer = (s: State): Customer => ({ lead_id: "lead-1", name: "Nasabah Contoh", state: s, bi_consent_expires: null } as Customer);
const due = (s: State, today: string) => listDueActions([customer(s)], today, { lastOut: {}, lastIn: {} }, 99);

test("deposit reminder H-3 and H0", () => {
  const h3 = due(sto(), "2027-01-02").filter((d) => d.template === "sto_deposit_h3");
  assert.equal(h3.length, 1);
  assert.equal(h3[0].vars.bulan, "1");
  assert.equal(h3[0].capability, "saving_reminder");
  assert.equal(due(sto(), "2027-01-05").filter((d) => d.template === "sto_deposit_h0").length, 1);
  assert.equal(due(sto(), "2027-01-04").filter((d) => d.template?.startsWith("sto_deposit")).length, 0);
});

test("debt due asks for proof in month with final debt", () => {
  const d = due(sto(), "2026-12-29").find((x) => x.template === "sto_debt_due")!;
  assert.ok(d, "seminggu sebelum jatuh tempo bulan 1");
  assert.equal(d.vars.pinjaman, "pinjaman ke-1");
  assert.equal(d.capability, "milestone_reminder");
  const body = render(defaultTemplates.sto_debt_due, d.vars).body!;
  assert.match(body, /bukti lunas/);
  assert.ok(!/509|496/.test(body), "nominal utang tidak dikirim");
});

test("tagihan utang per milestone: H-7, H-3, hari H, tanpa nama kreditur atau nominal utang", () => {
  for (const [today, code] of [["2026-12-29", "sto_debt_due"], ["2027-01-02", "sto_debt_h3"], ["2027-01-05", "sto_debt_h0"]] as const) {
    const d = due(sto(), today).find((x) => x.template === code)!;
    assert.ok(d, code);
    assert.equal(d.capability, "milestone_reminder");
    const body = render(defaultTemplates[code], d.vars).body!;
    assert.match(body, /pinjaman ke-1/);
    assert.match(body, /bukti lunas/);
    assert.ok(!/Kredivo|Neo Commerce|509|496/.test(body), body);
  }
  assert.equal(due(sto(), "2027-01-01").filter((x) => x.template?.startsWith("sto_debt")).length, 0, "hari lain tidak diingatkan");
});

test("pending tasks message lists only undone admin tasks", () => {
  let s = sto();
  const d = () => due(s, "2026-12-31").find((x) => x.template === "sto_tasks_pending");
  assert.match(d()!.vars.tugas, /Membuka rekening NOBU/);
  assert.ok(!/Tidak menambah utang/.test(d()!.vars.tugas), "janji berkelanjutan tidak ditagih");
  s = run(s, "sto-task", { program: s.programs[0].id, task: "m1-account", done: true });
  assert.equal(d(), undefined);
});

test("late reminder for overdue sto deposit", () => {
  const late = due(sto(), "2027-01-06").find((x) => x.template === "sto_late");
  assert.ok(late);
  assert.equal(late!.vars.bulan, "1");
});

test("no reminders for draft sto", () => {
  assert.equal(due(sto(false), "2027-01-02").filter((d) => d.template?.startsWith("sto_")).length, 0);
});

test("reminder becomes irrelevant once the month is paid", () => {
  let s = sto();
  const r = due(s, "2027-01-02").find((x) => x.template === "sto_deposit_h3")!;
  const row = plan.rows[0];
  s = run(s, "payment-save", { program: s.programs[0].id, month: 1, date: "2027-01-02", amount: row.total, method: "transfer", bank: "NOBU", sender: "N", reference: "X1", proof: "p.png" });
  s = run(s, "payment-submit", { id: s.payments[0].id });
  assert.equal(stillRelevant({ kind: r.capability, data: r.data }, customer(s), "2027-01-02"), false);
});

test("next steps mention current month sto tasks", () => {
  const steps = nextSteps(customer(sto()), "2026-12-31");
  assert.ok(steps.some((x) => /membuka rekening NOBU/i.test(x)), steps.join(" | "));
  assert.ok(steps.some((x) => /lunasi Bank Neo Commerce/i.test(x)), steps.join(" | "));
});

test("sto status summary", () => {
  const v = getStoStatus(customer(sto()), "2026-12-31")!;
  assert.equal(v.target, 3_000_000);
  assert.equal(v.current?.n, 1);
});

test("new sto templates pass the number checker and end with STOP", () => {
  for (const code of ["sto_deposit_h3", "sto_deposit_h0", "sto_debt_due", "sto_debt_h3", "sto_debt_h0", "sto_tasks_pending", "sto_late", "monthly_sto"] as const) {
    const body = defaultTemplates[code];
    assert.match(body, /Balas STOP untuk berhenti\.$/, code);
    const vars = { nama: "Contoh", bulan: "1", nominal: "Rp 1.496.736", tanggal: "5 Jan 2027", pinjaman: "pinjaman ke-1", tugas: "(1) Membuka rekening NOBU.", total: "Rp 1.000.000", persen: "33%", target: "Rp 3.000.000", lunas: "1", utang: "2", berikutnya: "Rp 1.509.500, 5 Feb 2027" };
    const m = render(body, vars);
    assert.equal(m.ok, true, code);
    assert.equal(checkMessage(m.body!, body, vars), null, code);
  }
});

test("welcome message names Save to Own for sto", async () => {
  const { journeyDue } = await import("../lib/v4/agent/journey");
  const w = journeyDue([customer(sto())], "2026-12-20", []).find((d) => d.template === "program_welcome");
  assert.equal(w?.vars.program, "Save to Own");
});

test("debt reminder names the loan by its SP number, not the creditor", () => {
  const d = due(sto(), "2026-12-29").find((x) => x.template === "sto_debt_due")!;
  const body = render(defaultTemplates.sto_debt_due, d.vars).body!;
  assert.ok(!/Kredivo|Neo Commerce/.test(body), body);
  assert.match(body, /pinjaman ke-1 sesuai surat pernyataan/);
});

test("resume bulanan: PDF satu halaman, tanpa nama kreditur, nominal utang, atau nomor panjang; ikut pesan resume", async () => {
  const { resumePdf, resumeSections } = await import("../lib/v4/agent/resume-pdf");
  const c = customer(sto());
  const text = resumeSections(c, "2027-01-02").flatMap(([t, l]) => [t, ...l]).join("\n");
  assert.match(text, /Progres tabungan DP/);
  assert.match(text, /Pembayaran bulan ini/);
  assert.match(text, /Langkah bulan depan/);
  assert.ok(!/Kredivo|Neo Commerce|kol\b/i.test(text), text);
  assert.ok(!/\d{9,}/.test(text), "nomor panjang tidak muncul");
  const bytes = await resumePdf(c, "2027-01-02");
  assert.equal(Buffer.from(bytes.slice(0, 4)).toString(), "%PDF");
  const { PDFDocument } = await import("pdf-lib");
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
  const monthly = listDueActions([c], "2027-01-01", { lastOut: {}, lastIn: {} }, 1).find((d) => d.capability === "monthly_summary");
  assert.equal(monthly?.data.resume, true);
});

test("bukti lunas: disimpan, admin diminta konfirmasi kreditur, pinjaman tidak otomatis lunas", async () => {
  const { handleInbound, optIn, dispatch } = await import("../lib/v4/agent/engine");
  const { MemoryStore } = await import("../lib/v4/agent/store");
  const { MockTransport } = await import("../lib/v4/agent/transport");
  const store = new MemoryStore([customer(sto())]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", quietStart: "20:00", quietEnd: "07:00", perMinute: 1000, coldPerDay: 1000, perDay: 100000 } as any;
  await optIn(store, "lead-1", "081200000001", "formulir", "a", new Date("2026-12-01T09:00:00+07:00"));
  const t = new MockTransport();
  await t.connect();
  const now = new Date("2026-12-30T10:00:00+07:00");
  const before = JSON.stringify((await store.customers())[0].state!.obligations);
  const out = await handleInbound(store, { from: "6281200000001", text: "ini bukti lunas Kredivo", wa_id: "p1", image: { bytes: new Uint8Array([1, 2, 3]), mime: "image/jpeg" } }, now);
  assert.equal(out, "escalated");
  assert.ok(store.files.some((f) => f.category === "payoff-proof"));
  assert.ok(store.actionRows.some((a) => a.kind === "escalation" && /Konfirmasi kreditur/.test(a.trigger)));
  assert.equal(JSON.stringify((await store.customers())[0].state!.obligations), before, "status utang tidak berubah");
  await dispatch(store, t, new Date(now.getTime() + 30_000));
  assert.match(t.sent[0]?.text ?? "", /bukti lunasnya sudah kami terima/i);
  assert.ok(!/Kredivo/.test(t.sent[0].text));
});

test("nada pengingat setoran mengikuti kebiasaan bayar: tepat waktu, biasa, sering telat", () => {
  const withPayments = (dates: [number, string][]) => {
    const s = sto();
    const rows = getStoStatus(customer(s), "2027-01-01")!.rows;
    s.payments = dates.map(([month, date], i) => ({ id: "p" + i, program: s.programs[0].id, month, date, amount: rows[month - 1].total, status: "verified", allocation: { saving: rows[month - 1].total, fee: 0, debt: 0, unapplied: 0 } })) as any;
    return customer(s);
  };
  const tpl = (c: Customer, today: string) => listDueActions([c], today, { lastOut: {}, lastIn: {} }, 99).find((d) => d.template?.startsWith("sto_deposit"))?.template;
  assert.equal(tpl(withPayments([[1, "2027-01-05"], [2, "2027-02-04"]]), "2027-03-02"), "sto_deposit_h3_tepat");
  assert.equal(tpl(withPayments([[1, "2027-01-09"], [2, "2027-02-10"]]), "2027-03-02"), "sto_deposit_h3_bantu");
  assert.equal(tpl(withPayments([[1, "2027-01-05"]]), "2027-02-02"), "sto_deposit_h3");
  assert.equal(tpl(withPayments([[1, "2027-01-09"], [2, "2027-02-10"]]), "2027-03-05"), "sto_deposit_h0_bantu");
});
