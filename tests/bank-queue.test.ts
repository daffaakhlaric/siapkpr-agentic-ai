import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { queueRow, queueSummary, sortQueue, riskClass, verificationText, inTab, leadCharged, type QueueInput } from "../lib/v4/bank-queue";
import type { LedgerRow } from "../lib/v4/check-packages";

const today = "2026-12-03";
const lead = (over: Partial<QueueInput["lead"]> = {}): QueueInput["lead"] => ({ id: "11111111-2222-4333-8444-555555555555", name: "Contoh Debitur", external_id: "ext", intake_status: "ocr_review", check_package: "standard", updated_at: "2026-12-03T04:00:00Z", ...over });
const charge = (leadId: string, pkg = "standard", amount = -1): LedgerRow => ({ id: Math.random().toString(), lead_id: leadId, package: pkg as any, from_package: null, amount, balance_after: 0, reason: "package", created_at: "2026-12-03" });

test("draf belum dipotong token: tahap draf, langkah dari data, tanpa skor dan risiko", () => {
  const r = queueRow({ lead: lead(), state: emptyState(), ledger: [], metered: true }, today);
  assert.equal(r.stage, "draft");
  assert.equal(r.stageLabel, "Draf · langkah 2 dari 8");
  assert.equal(r.risk, "dr");
  assert.equal(r.tokens, 0);
  assert.equal(r.tokenNote, "belum dipotong");
  assert.equal(r.verification, "Belum dijalankan");
  assert.equal(r.action, "Lanjutkan");
  assert.equal(r.sla, null, "SLA tidak dikarang");
  assert.equal(queueRow({ lead: lead({ external_id: null }), state: null, ledger: [], metered: true }, today).draftStep, 1);
});
test("dijalankan tapi BI belum selesai: Pengajuan masuk; refund kembali ke draf", () => {
  const l = lead();
  const r = queueRow({ lead: l, state: emptyState(), ledger: [charge(l.id)], metered: true }, today);
  assert.equal(r.stage, "masuk");
  assert.equal(r.tokens, 1);
  assert.equal(r.risk, "na");
  const refund: LedgerRow = { ...charge(l.id), amount: 1, reason: "refund" };
  assert.equal(leadCharged([charge(l.id), refund], l.id), false);
  const back = queueRow({ lead: l, state: emptyState(), ledger: [charge(l.id), refund], metered: true }, today);
  assert.equal(back.stage, "draft");
  assert.equal(back.tokens, 0);
  assert.equal(back.tokenNote, "dikembalikan, belum dijalankan");
});
test("BI selesai dan ada skor: Siap direview dengan skor parsial dan kelas risiko", () => {
  const l = lead({ intake_status: "bi_completed" });
  const s: any = emptyState();
  s.scores.push({ score: null, partial: 58.2, coverage: 80, details: [] });
  const r = queueRow({ lead: l, state: s, ledger: [charge(l.id)], credit: { kolektabilitas: "1", historical_worst_kol: "5" }, metered: true }, today);
  assert.equal(r.stage, "review");
  assert.equal(r.score, 58.2);
  assert.equal(r.scoreMax, 80);
  assert.equal(r.risk, "hi");
  assert.equal(r.dots[4], "review", "SLIK pernah kol 5 perlu telaah");
  assert.equal(r.dots[1], "none", "validasi telepon belum jalan");
});
test("kelas risiko, teks verifikasi, tab, ringkasan, urutan", () => {
  assert.deepEqual([riskClass(85), riskClass(80), riskClass(60), riskClass(59.9), riskClass(null)], ["lo", "lo", "mid", "hi", "na"]);
  assert.equal(verificationText(["ok", "ok", "ok", "ok", "review"]), "4 sesuai, 1 telaah");
  assert.equal(verificationText(["ok", "ok", "ok", "ok", "ok"]), "Semua sesuai");
  assert.equal(verificationText(["ok", "review", "none", "none", "none"]), "2 dari 5 selesai");
  const a = queueRow({ lead: lead({ id: "a", updated_at: "2026-12-01T00:00:00Z" }), state: emptyState(), ledger: [], metered: true }, today);
  const b = queueRow({ lead: lead({ id: "b", updated_at: "2026-12-02T00:00:00Z" }), state: emptyState(), ledger: [charge("b")], metered: true }, today);
  const sum = queueSummary([a, b]);
  assert.equal(sum.drafts, 1);
  assert.equal(sum.stages.find((x) => x.key === "masuk")!.count, 1);
  assert.equal(sum.tabs.find((x) => x.key === "draft")!.count, 1);
  assert.equal(inTab(b, "data"), true);
  assert.deepEqual(sortQueue([a, b]).map((r) => r.id), ["b", "a"]);
});
test("organisasi tanpa token: tidak pernah draf karena token", () => {
  const r = queueRow({ lead: lead({ check_package: null }), state: emptyState(), ledger: [], metered: false }, today);
  assert.equal(r.stage, "masuk");
  assert.equal(r.tokenNote, "tanpa paket");
});
test("lead tanpa state V4 tetap punya daftar dokumen kurang dari kebijakan bawaan", () => {
  const r = queueRow({ lead: lead(), state: null, ledger: [charge(lead().id)], metered: true }, today);
  assert.ok(r.docs.missing.some((m) => m.startsWith("Rekening koran")));
  assert.equal(r.docs.total, r.docs.missing.length);
  assert.equal(r.action, "Lengkapi dokumen");
});

test("NIK tidak pernah tampil utuh di data antrean dan riwayat skor", async () => {
  const { scoringEntries } = await import("../lib/v4/bank-queue");
  const nik = "3100000101900001";
  const s: any = emptyState();
  s.financial_documents = [{ id: "d", kind: "ktp", owner: "borrower", month: "2026-11", path: "p", name: "ktp.jpg", status: "uploaded", created_at: "2026-12-01", history: [], metadata: { employee: "Contoh", nik_masked: "31••••••••••0001" } }];
  s.scores.push({ score: null, partial: 10, coverage: 20, details: [], calculated_at: "2026-12-02" });
  const r = queueRow({ lead: lead({ name: "Contoh" }), state: s, ledger: [], metered: true, credit: { kolektabilitas: "1" } }, today);
  const all = JSON.stringify([r, scoringEntries({ id: "x", name: "Contoh" }, s)]);
  assert.equal(all.includes(nik), false);
  assert.equal(/\d{16}/.test(all), false, "tidak ada 16 digit berurutan");
});
