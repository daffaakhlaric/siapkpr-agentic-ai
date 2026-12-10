import assert from "node:assert/strict";
import test from "node:test";
import { earlyWarnings, scoringHistory, type LeadRow } from "../lib/v4/bank-views";

const l = (id: string, extra: Partial<LeadRow> = {}): LeadRow => ({ id, name: id, rac_score: 70, readiness: 80, last_checked_at: "2026-12-01T00:00:00Z", next_action: null, updated_at: "2026-12-01T00:00:00Z", ...extra });
const now = new Date("2026-12-03T00:00:00Z");
test("history lists scored leads newest first and filters", () => {
  const rows = [l("a", { last_checked_at: "2026-11-01T00:00:00Z" }), l("b"), l("c", { rac_score: null }), l("d", { last_checked_at: null }), l("e", { rac_score: 30 })];
  assert.deepEqual(scoringHistory(rows).map((x) => x.id), ["b", "e", "a"]);
  assert.deepEqual(scoringHistory(rows, { min: 60 }).map((x) => x.id), ["b", "a"]);
  assert.deepEqual(scoringHistory(rows, { max: 40 }).map((x) => x.id), ["e"]);
  assert.deepEqual(scoringHistory(rows, { query: "B" }).map((x) => x.id), ["b"]);
});
test("early warnings follow the stated rules", () => {
  const w = earlyWarnings([
    l("ok"),
    l("none", { rac_score: null, last_checked_at: null }),
    l("old", { last_checked_at: "2026-10-01T00:00:00Z" }),
    l("low", { rac_score: 20, readiness: 30 }),
  ], now);
  assert.deepEqual(w.map((x) => `${x.id}:${x.code}`), ["none:no_score", "old:stale", "low:low_score", "low:low_readiness"]);
  assert.equal(w.find((x) => x.code === "stale")!.detail, "Terakhir dicek 63 hari lalu.");
});
test("exactly at the threshold is not a warning", () => {
  assert.deepEqual(earlyWarnings([l("x", { rac_score: 40, readiness: 50, last_checked_at: "2026-11-03T00:00:00Z" })], now), []);
});

import { portfolioInsights, customerList } from "../lib/v4/bank-views";
test("Daftar VVIP = seluruh nasabah BTN, tanpa kriteria skor", () => {
  const rows = [l("Budi", { rac_score: 20, readiness: 10 }), l("andi", { rac_score: null, last_checked_at: null }), l("Citra", { rac_score: 99, last_checked_at: "2026-11-01T00:00:00Z" })];
  assert.deepEqual(customerList(rows).map((x) => x.id), ["andi", "Budi", "Citra"]);
  assert.deepEqual(customerList(rows, { sort: "score" }).map((x) => x.id), ["Citra", "Budi", "andi"]);
  assert.deepEqual(customerList(rows, { sort: "checked" }).map((x) => x.id), ["Budi", "Citra", "andi"]);
  assert.deepEqual(customerList(rows, { query: "CIT" }).map((x) => x.id), ["Citra"]);
  assert.equal(customerList(rows).length, rows.length, "tidak ada nasabah yang tersaring oleh skor");
});
test("portfolio insights count leads, not warnings", () => {
  const rows = [l("a", { next_action: "Lengkapi dokumen" }), l("b", { rac_score: null, last_checked_at: null, next_action: "Lengkapi dokumen" }), l("c", { rac_score: 20, readiness: 30, next_action: "Review" })];
  const i = portfolioInsights(rows, now);
  assert.deepEqual([i.total, i.scored, i.noScore, i.lowScore, i.lowReadiness, i.averageScore], [3, 2, 1, 1, 1, 45]);
  assert.deepEqual(i.distribution.map((d) => d.count), [1, 0, 1, 0]);
  assert.deepEqual(i.topActions[0], { action: "Lengkapi dokumen", count: 2 });
  assert.equal(portfolioInsights([], now).sentences.length, 0);
  assert.equal("vip" in i || "vipCandidates" in i, false);
  assert.equal(i.sentences.some((x) => /VVIP/.test(x)), false);
});
