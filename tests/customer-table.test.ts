import test from "node:test";
import assert from "node:assert/strict";
import { salaryOf, shortStep } from "../lib/v4/companion/customer-table";
import { filterCustomers } from "../components/bank/customer-table";

const row = (o: Record<string, unknown>) => ({ lead_id: "x", name: "Siti Aminah", phone: "•••• 1180", stage: "data", handler: "agent", next: null, gaps: 0, salary: null, salary_verified: false, kpr: null, kol: null, ...o }) as never;

test("shortStep: huruf awal besar, dipotong di batas kata, kosong jadi null", () => {
  assert.equal(shortStep(undefined), null);
  assert.equal(shortStep("   "), null);
  assert.equal(shortStep("menanyakan gaji"), "Menanyakan gaji");
  const long = shortStep("kirim berkas yang masih kurang: rekening koran bulan pertama, kedua, ketiga dan slip gaji terbaru", 40)!;
  assert.ok(long.endsWith("…") && long.length <= 41 && long.startsWith("Kirim"), long);
});

test("salaryOf: debitur utama, angka tidak sah jadi null, status verifikasi dibawa", () => {
  assert.deepEqual(salaryOf({ profiles: [{ owner: "co_borrower", salary: 1 }, { owner: "borrower", salary: 5_100_000, verified: true }] }), { amount: 5_100_000, verified: true });
  assert.deepEqual(salaryOf({ profiles: [{ owner: "borrower", salary: 0 }] }), { amount: null, verified: false });
  assert.deepEqual(salaryOf(null), { amount: null, verified: false });
});

test("filterCustomers: Perlu Anda, Jennie, belum ada nomor, Kol 3-5, dan pencarian", () => {
  const rows = [row({ lead_id: "a", handler: "escalated" }), row({ lead_id: "b", handler: "agent", name: "Budi" }), row({ lead_id: "c", phone: null, handler: "none", name: "Cici" }), row({ lead_id: "d", kol: 4, name: "Dedi" }), row({ lead_id: "e", kol: 2, name: "Eka" })];
  const ids = (f: never, t = "") => filterCustomers(rows, f, t).map((r) => r.lead_id).join("");
  assert.equal(ids("all" as never), "abcde");
  assert.equal(ids("attention" as never), "a");
  assert.equal(ids("agent" as never), "bde");
  assert.equal(ids("nophone" as never), "c");
  assert.equal(ids("kol" as never), "d");
  assert.equal(ids("all" as never, "budi"), "b");
  assert.equal(ids("all" as never, "1180"), "abde");
  rows.push(row({ lead_id: "f", name: "Prospek ····5033", kpr: { app_no: "KPR-2612-8218", house: "Kirana Residence" } }));
  assert.equal(ids("all" as never, "kpr-2612-8218"), "f", "nomor aplikasi KPR bisa dicari");
});
