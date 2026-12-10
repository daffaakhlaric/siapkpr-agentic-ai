import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition, type State } from "../lib/v4/engine";
import { planSto } from "../lib/v4/sto-plan";
import { requiredDeclarations } from "../lib/v4/declarations";
import { declarationPdf, stoIdentityLines, stoMilestoneLines } from "../lib/v4/declaration-pdf";
import { smartDocument } from "../lib/v4/smart-document";
import { spNumber, stoSpFields } from "../lib/v4/sto-sp";

let n = 0;
const run = (s: State, action: string, data: any) => transition(s, { action, data }, "admin", "organization_admin", `2026-12-10T0${(n++ % 9) + 1}:00:00Z`, `d${n}`);
const debts = [
  { owner: "borrower" as const, id: "f1", lender: "Kredivo", kol: 5, outstanding: 509_500 },
  { owner: "borrower" as const, id: "f2", lender: "Bank Neo Commerce", kol: 5, outstanding: 496_736 },
];
const plan = planSto({ period: 3, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts });
function draft(): State {
  let s = emptyState();
  for (const d of debts) s = run(s, "obligation-save", { ...d, monthly: null, active: true, source: "SLIK", evidence: "" });
  return run(s, "sto-save", { period: 3, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Pesona Kahuripan", rows: plan.rows });
}
const sto = (s: State) => s.programs.find((p) => p.kind === "sto")!;

test("spNumber formats roman month", () => {
  assert.equal(spNumber(35, "2026-09-14"), "035/SPKK/SiapKPR/IX/2026");
  assert.equal(spNumber(1, "2026-12-01"), "001/SPKK/SiapKPR/XII/2026");
});

test("requiredDeclarations sto", () => {
  assert.deepEqual(requiredDeclarations(emptyState(), "sto"), ["accuracy", "processing", "sto"]);
});

test("sto SP fields from draft program", () => {
  const s = draft();
  const f = stoSpFields(sto(s), { name: "Nasabah Uji", identity_reference: "3100000000000001", income: "" }, { salary: 3_200_000 });
  assert.equal(f.bank, "NOBU");
  assert.equal(f.developer, "Pesona Kahuripan");
  assert.equal(f.program_name, "Program Menabung NOBU");
  assert.equal(f.period, "3 Bulan");
  assert.equal(f.salary, "Rp 3.200.000");
  assert.equal(f.debts, "1. Pinjaman Bank Neo Commerce, baki debet Rp 496.736\n2. Pinjaman Kredivo, baki debet Rp 509.500");
});

test("smart document sto accepts draft program and adds program fields", () => {
  const s = draft();
  const doc = smartDocument(s, { name: "Nasabah Uji" }, { nik: "3100000000000001", address: "Jl. Uji", city: "Jakarta" }, { type: "sto", program: sto(s).id, date: "2026-12-10" });
  assert.equal(doc.fields.bank, "NOBU");
  assert.equal(doc.fields.program_name, "Program Menabung NOBU");
  assert.ok(!doc.missing.includes("active_program"), doc.missing.join(","));
  assert.ok(!doc.missing.includes("bank") && !doc.missing.includes("developer"));
});

test("declaration-create sto needs sto program and works without org sto template", () => {
  const s = draft();
  const fields = { name: "Nasabah Uji", identity_reference: "3100000000000001", purpose: "x", city: "Jakarta", date: "2026-12-10", bank: "NOBU", developer: "Pesona Kahuripan" };
  assert.throws(() => run(s, "declaration-create", { type: "sto", fields }), /Pilih program terkait/);
  const t = run({ ...s, templates: [] as any }, "declaration-create", { type: "sto", program: sto(s).id, fields });
  const d = t.declarations!.at(-1)!;
  assert.equal(d.type, "sto");
  assert.equal(d.template.legal_approved, true);
  assert.match(d.template.body, /\{\{developer\}\}/);
});

test("milestone lines follow SP table", () => {
  const lines = stoMilestoneLines(sto(draft()));
  assert.equal(lines.length, 3);
  assert.equal(lines[0].target, "Bulan ke-1");
  assert.deepEqual(lines[0].items.slice(0, 2), [
    "1. Melakukan setoran tabungan program menabung NOBU tepat waktu setiap tanggal 5",
    "2. Tidak menambah utang dalam bentuk apa pun",
  ]);
  assert.ok(lines[0].items.some((t) => t.includes("Melunasi Bank Neo Commerce")));
});

test("sto PDF renders; chat copy hides baki debet", async () => {
  const s = draft();
  const d: any = { id: "sp1", type: "sto", program: sto(s).id, status: "draft", created_at: "", history: [], template: { title: "Surat Pernyataan Kesanggupan Mengikuti Program Menabung", version: "sto-1", body: "Menyatakan bersedia {{bank}} {{developer}}.\n[[MILESTONE]]\n- Klausul.", legal_approved: true }, fields: { name: "Nasabah Uji", identity_reference: "3100000000000001", bank: "NOBU", developer: "Pesona Kahuripan", number: "001/SPKK/SiapKPR/XII/2026", debts: "1. Pinjaman Kredivo, baki debet Rp 509.500", date: "2026-12-10", city: "Jakarta" } };
  const bytes = await declarationPdf(d, sto(s));
  assert.equal(Buffer.from(bytes.slice(0, 4)).toString(), "%PDF");
  const chat = await declarationPdf(d, sto(s), { chat: true });
  assert.equal(Buffer.from(chat.slice(0, 4)).toString(), "%PDF");
  const { stoIdentityLines } = await import("../lib/v4/declaration-pdf");
  assert.ok(stoIdentityLines(d, true).every(([, v]) => !/baki debet Rp/.test(v)));
  assert.ok(stoIdentityLines(d, false).some(([, v]) => /baki debet Rp 509\.500/.test(v)));
});

test("chat copy hides creditor names in debt list and milestone table", () => {
  const s = draft();
  const d: any = { id: "sp", type: "sto", fields: { debts: "1. Pinjaman Bank Neo Commerce, baki debet Rp 496.736\n2. Pinjaman Kredivo, baki debet Rp 509.500" } };
  const debtsLine = stoIdentityLines(d, true).find(([k]) => k === "Utang yang harus diselesaikan")![1];
  assert.equal(debtsLine, "1. Pinjaman ke-1\n2. Pinjaman ke-2");
  const chat = stoMilestoneLines(sto(s), { chat: true }).flatMap((m) => m.items).join(" ");
  assert.ok(!/Kredivo|Neo Commerce/.test(chat), chat);
  assert.match(chat, /Melunasi pinjaman ke-1 dan melampirkan bukti/);
  assert.match(stoMilestoneLines(sto(s)).flatMap((m) => m.items).join(" "), /Melunasi Bank Neo Commerce/);
});
