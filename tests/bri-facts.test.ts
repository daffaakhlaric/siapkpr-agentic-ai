import test from "node:test";
import assert from "node:assert/strict";
import { askFile, buildFacts, cashRows, crossRows, profileCards, type FullSum } from "../lib/v4/bri-facts";

const sim = { price: 886_500_000, dp_pct: 10, dp: 88_650_000, loan: 797_850_000, tenor: 20, promo_rate: 0.0475, promo_installment: 5_100_000, float_rate: 0.11, float_installment: 8_235_000, saved_at: "2026-12-14T03:00:00Z" };
const s: FullSum = {
  stage: "persetujuan", app_no: "KPR-1", product: "KPR Non Subsidi", house: { name: "Kirana", price: 886_500_000, cluster: "A", developer: "PT X" }, sim,
  income: 30_000_000, income_source: "Jawaban nasabah di WhatsApp", has_slik: true, kol: 1, obligations: [{ type: "Credit Card", cicilan: 1_500_000 }], obligations_total: 1_500_000,
  dbr: 0.22, dbr_stress: 0.32, dbr_max: 0.33, dbr_stress_max: 0.4, ltv: 0.9, rac: { passed: true, checks: [{ label: "DBR", value: "22%", ok: true }] },
  docs: [], approval: null, times: { started_at: "2026-12-14T03:00:00Z", applied_at: null, docs_done_at: null, sp3k_at: null },
};
const doc = (kind: string, month: string, metadata: Record<string, unknown>) => ({ id: kind + month, kind, owner: "borrower", month, status: "verified", path: "p", name: "n", metadata, history: [], created_at: "x" }) as never;
const now = new Date("2026-12-14T00:00:00Z");

test("fakta tanpa dokumen: tetap ada sim, penghasilan, SLIK, DBR; angka yang belum ada ditulis belum ada", () => {
  const f = buildFacts({ ...s, income: null, dbr: null, dbr_stress: null }, [], now);
  assert.deepEqual(f.map((x) => x.key).slice(0, 7), ["sim", "income", "obl", "dbr", "stress", "slik", "ltv"]);
  assert.equal(f.find((x) => x.key === "income")!.value, "belum ada");
  assert.ok(!JSON.stringify(f).includes("NaN"));
});

test("dokumen terbaca menjadi fakta bersumber; verifikasi silang menandai selisih gaji dan rekening", () => {
  const docs = [
    doc("salary", "2026-11", { employee: "A", employer: "PT X", base: 25e6, allowances: 6e6, deductions: 1e6, net: 30e6 }),
    doc("statement", "2026-11", { employee: "A", bank: "BRI", account_last4: "1234", opening: 10e6, incoming: 30e6, outgoing: 20e6, closing: 20e6, salary_credits: 25e6, debt_payments: 1.5e6, savings_transfers: 2e6 }),
    doc("employment", "2026-11", { employee: "A", employer: "PT X", position: "Staf", employee_status: "Tetap", start_date: "2020-01-01" }),
    doc("ktp", "2026-11", { employee: "A", nik_masked: "32••••••••1234", birth_date: "1990-05-01" }),
  ];
  const f = buildFacts(s, docs, now);
  for (const k of ["slip-2026-11", "stmt-2026-11", "job", "ktp"]) assert.ok(f.some((x) => x.key === k), k);
  const rows = crossRows(docs, "A", {});
  const gaji = rows.find((r) => /Gaji bersih 2026-11/.test(r.label))!;
  assert.equal(gaji.level, "Perlu cek");
  assert.equal(gaji.ev, "stmt-2026-11");
  assert.ok(gaji.ask && /Mohon/.test(gaji.ask));
  const p = profileCards(s, docs, now);
  assert.match(p[0].v, /6 th/);
  assert.equal(p[3].v, "56 th", "usia 36 + tenor 20");
  const c = cashRows(s, docs);
  assert.match(c.find((r) => r.l === "Pengeluaran rutin")!.v, /16\.500\.000/);
});

test("Tanya berkas: jawaban berbasis aturan dengan rujukan sumber; di luar data dijawab terbatas", () => {
  const f = buildFacts(s, [], now);
  const a = askFile("Berapa DBR nasabah ini?", s, f);
  assert.match(a.a, /22,0%/);
  assert.ok(a.refs.includes("dbr") && a.refs.includes("sim"));
  assert.match(askFile("Apa warna mobilnya?", s, f).a, /Saya hanya membaca data berkas ini/);
  assert.match(askFile("slik", s, f).a, /Kol 1/);
});
