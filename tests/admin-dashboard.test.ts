import test from "node:test";
import assert from "node:assert/strict";
import { dashboard, periodRange, type DashboardLead } from "../lib/v4/admin-dashboard";
import { emptyState } from "../lib/v4/engine";
import { programRow } from "../lib/v4/program-summary";

const now = new Date("2026-12-09T05:00:00Z");
const pay = (id: string, date: string, saving: number, extra: Record<string, unknown> = {}) => ({ id, program: "p1", month: 1, date, amount: saving, status: "verified", verified_at: date + "T03:00:00Z", allocation: { saving, fee: 10, debt: 0, unapplied: 0 }, ...extra });
function lead(id: string, payments: any[], project = "Griya Contoh"): DashboardLead {
  const state = emptyState() as any;
  state.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-12-01", activated_at: "2026-12-02T00:00:00Z", terms: { target: 1000, calculation: { initial: 999, fee: 0 } }, schedule: [], version: "1" }];
  state.payments = payments;
  return { id, name: "Nasabah " + id, project, state, program: programRow(state, { needsData: false, stage: "profiling", kolCurrent: id === "a" ? 5 : 1, docs: { missing: [] } }, "2026-12-09"), consents: [] };
}

test("periode: pembanding sama panjang", () => {
  assert.deepEqual(periodRange("7d", "2026-12-09"), { from: "2026-12-03", to: "2026-12-09", prevFrom: "2026-11-26", prevTo: "2026-12-02" });
  assert.equal(periodRange("month", "2026-12-09").from, "2026-12-01");
  assert.equal(periodRange("all", "2026-12-09").prevFrom, null);
});

test("nominal hanya dari pembayaran terverifikasi dalam periode; tabungan awal tidak ikut", () => {
  const a = lead("a", [pay("1", "2026-12-05", 300), pay("2", "2026-11-28", 200), pay("3", "2026-12-06", 500, { status: "pending", date: "2026-12-06" })]);
  const d = dashboard([a], [], { period: "7d" }, now);
  assert.equal(d.kpi.saving.value, 300);
  assert.equal(d.kpi.saving.change, 50);
  assert.equal(d.kpi.saving.trend.reduce((x, n) => x + n, 0), 300);
  assert.equal(d.kpi.active.value, 1);
  assert.deepEqual(d.kpi.waiting, { value: 1, late: 1 });
  assert.equal(d.kol.counts[4], 1);
  assert.deepEqual(d.consent, { total: 1, active: 0 });
});

test("periode lalu kosong tidak menghasilkan persentase; filter berlaku ke semua angka", () => {
  const leads = [lead("a", [pay("1", "2026-12-05", 300)]), lead("b", [pay("1", "2026-12-05", 700)], "Taman Contoh")];
  assert.equal(dashboard(leads, [], { period: "30d" }, now).kpi.saving.change, null);
  const d = dashboard(leads, [{ lead_id: "a", status: "perlu_cek", received_at: "2026-12-09T01:00:00Z", payment_id: null }], { period: "30d", project: "Taman Contoh" }, now);
  assert.equal(d.kpi.saving.value, 700);
  assert.equal(d.kpi.waiting.value, 0);
  assert.equal(d.funnel.leads, 1);
  assert.deepEqual(d.table.map((r) => r.id), ["b"]);
  assert.equal(dashboard(leads, [], { period: "all", q: "nasabah a" }, now).funnel.leads, 1);
});

test("bukti WhatsApp yang sudah jadi pembayaran tidak dihitung dua kali", () => {
  const a = lead("a", [pay("p9", "2026-12-08", 100, { status: "pending" })]);
  const d = dashboard([a], [{ lead_id: "a", status: "perlu_cek", received_at: "2026-12-08T01:00:00Z", payment_id: "p9" }], { period: "30d" }, now);
  assert.equal(d.kpi.waiting.value, 1);
});
