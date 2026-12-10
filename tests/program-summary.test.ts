import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { leadLocation } from "../lib/v4/navigation";
import { programView, primaryKind, programRow, activeConsent } from "../lib/v4/program-summary";

const today = "2026-12-08";
const row = { needsData: false, stage: "review", kolCurrent: 1, docs: { missing: [] as string[] } };
const pay = (program: string, month: number, status: string, alloc?: Partial<{ saving: number; fee: number; debt: number }>) => ({
  id: "p" + month + status, program, month, amount: 1, status, proof: "bukti",
  allocation: alloc ? { saving: 0, fee: 0, debt: 0, unapplied: 0, ...alloc } : undefined,
});
const saving = () => {
  const s = emptyState() as any;
  s.programs = [{
    id: "s1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z",
    terms: { price: 500, target: 100, calculation: { fee: 10, initial: 10 } },
    schedule: [1, 2, 3].map((m) => ({ month: m, due: ["2026-10-01", "2026-11-01", "2027-01-01"][m - 1], saving: 30, fee: 4, debt: 0, total: 34 })),
  }];
  s.payments = [pay("s1", 1, "verified", { saving: 30, fee: 4 }), pay("s1", 2, "pending")];
  return s;
};

test("tanpa program: tidak ada angka yang dikarang", () => {
  const s = emptyState() as any;
  assert.equal(primaryKind(s), null);
  assert.equal(programView(s, "debt", today), null);
  const r = programRow(s, row, today);
  assert.equal(r.kind, null);
  assert.equal(r.status, "none");
  assert.equal(r.score, null);
  assert.equal(r.delta, null);
});

test("Save to Own: setoran terverifikasi, DP terkumpul, dan setoran berikutnya", () => {
  const v = programView(saving(), "saving", today)!;
  assert.equal(v.paidRows, 1);
  assert.equal(v.collected, 40);
  assert.equal(v.collectedPct, 40);
  assert.equal(v.fee, 10);
  assert.equal(v.next!.month, 2);
  assert.deepEqual(v.rows.map((x) => x.status), ["paid", "pending", "upcoming"]);
  const r = programRow(saving(), row, today);
  assert.equal(r.title, "Setoran 1 dari 3");
  assert.equal(r.note, "DP terkumpul 40%");
});

test("setoran lewat jatuh tempo menandai perlu tindakan", () => {
  const s = saving();
  s.payments = [];
  const r = programRow(s, row, today);
  assert.equal(r.status, "action");
  assert.match(r.reason!, /jatuh tempo/);
  assert.equal(r.reasonKind, "payment");
  const draft = saving();
  draft.programs[0].status = "draft";
  draft.payments = [];
  assert.equal(programRow(draft, { ...row, needsData: true }, today).reasonKind, "data");
});

test("pelunasan utang: dikelompokkan per bulan, fasilitas ditutup dihitung", () => {
  const s = emptyState() as any;
  const f = (id: string) => ({ id, owner: "borrower", lender: "Bank " + id, settlement: 20, kol: 5, quote: "q" });
  s.obligations = [
    { id: "a", owner: "borrower", closed: true, kol: 5, outstanding: 20 },
    { id: "b", owner: "borrower", closed: false, kol: 2, outstanding: 15 },
  ];
  const line = (month: number, n: number, facility: string) => ({ month, installment_month: n, due: n === 1 ? "2026-11-01" : "2027-01-01", saving: 0, fee: 0, debt: 10, total: 10, facility });
  s.programs = [{ id: "d1", kind: "debt", status: "active", created_at: "2026-10-01T00:00:00Z", terms: { facilities: [f("a"), f("b")] }, schedule: [line(1, 1, "borrower:a"), line(2, 2, "borrower:a"), line(3, 1, "borrower:b"), line(4, 2, "borrower:b")] }];
  s.payments = [pay("d1", 1, "verified", { debt: 10 }), pay("d1", 2, "verified", { debt: 10 }), pay("d1", 3, "verified", { debt: 10 })];
  const v = programView(s, "debt", today)!;
  assert.equal(v.months.length, 2);
  assert.equal(v.settled, 1);
  assert.equal(v.facilities, 2);
  assert.equal(v.outstanding, 15);
  assert.deepEqual(v.facilityList.map((x) => [x.lender, x.step]), [["Bank a", 5], ["Bank b", 2]]);
  assert.equal(v.currentMonth, 2);
  // 4 baris x 2 tugas + 2 konfirmasi lunas kreditur
  assert.equal(v.tasksTotal, 10);
  assert.equal(v.tasksDone, 7);
  const r = programRow(s, row, today);
  assert.equal(r.title, "Bulan 2 dari 2");
  assert.equal(r.months, 2);
  assert.equal(r.note, "7 dari 10 tugas");
  assert.equal(r.kol, 2);
  assert.equal(r.status, "running");
});

test("siap diajukan hanya bila program tuntas dan pengajuan siap direview", () => {
  const s = saving();
  s.payments = [1, 2, 3].map((m) => pay("s1", m, "verified", { saving: 30, fee: 4 }));
  assert.equal(programRow(s, row, today).status, "ready");
  assert.equal(programRow(s, { ...row, stage: "profiling" }, today).status, "running");
});

test("delta skor dari dua perhitungan terakhir", () => {
  const s = saving();
  s.scores = [{ score: 60 }, { score: 66.5 }];
  const r = programRow(s, row, today);
  assert.equal(r.score, 66.5);
  assert.equal(r.delta, 6.5);
});

test("persetujuan cek ulang: harus untuk cek kredit, belum dicabut, belum kedaluwarsa", () => {
  const now = "2026-12-08T00:00:00Z";
  const base = { subject_type: "borrower", credit_check: true, revoked_at: null, expires_at: "2027-01-01T00:00:00Z" };
  assert.equal(activeConsent([base], now), true);
  assert.equal(activeConsent([{ ...base, revoked_at: now }], now), false);
  assert.equal(activeConsent([{ ...base, expires_at: "2026-01-01T00:00:00Z" }], now), false);
  assert.equal(activeConsent([{ ...base, credit_check: false }], now), false);
  assert.equal(activeConsent([{ ...base, subject_type: "co_borrower" }], now), false);
});

test("alamat tab pembayaran dan rescore tidak jatuh ke Ringkasan", () => {
  assert.equal(leadLocation(new URLSearchParams("tab=pembayaran")).tab, "pembayaran");
  assert.equal(leadLocation(new URLSearchParams("tab=rescore")).tab, "rescore");
});
