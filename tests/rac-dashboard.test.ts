import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { emptyState } from "../lib/v4/engine";
import { racDashboard } from "../lib/v4/rac-dashboard";
import { RacDashboard } from "../components/v4/rac-dashboard";
import { fixture, run, review, today } from "./fixtures/bank-statements";
(globalThis as any).React = React;
test("V47 missing profile preserves independent provider score and age without invented overall score", () => {
  const m = racDashboard(
    emptyState(),
    { score: 680, id_card_extract: { date_of_birth: "1990-05-20" } },
    today,
  );
  assert.equal(m.providerScore, 680);
  assert.equal(m.snapshot, undefined);
  assert.equal(m.age, 36);
  assert.equal(m.rows.length, 14);
  assert.equal(m.totalWeight, 100);
  assert.deepEqual(m.weights, { bank: 57.5, slik: 20, other: 22.5 });
  assert.equal(m.rows.find((r) => r.key === "slik")!.score, null);
  assert.equal(racDashboard(emptyState(), {}, today).age, null);
});
test("V47 verified statement results reuse engine contributions and historical snapshots", () => {
  let s = run(fixture(), "statement-score", review);
  const original = JSON.stringify(s);
  const m = racDashboard(s, {}, today);
  assert.equal(m.rows.find((r) => r.key === "payment")!.contribution, 14.4);
  assert.equal(m.rows.find((r) => r.key === "saving")!.score, 56);
  s.scores.push({ ...s.scores[0], score: null, details: [], inputs: {} });
  assert.equal(
    racDashboard(s, {}, today, 0).rows.find((r) => r.key === "saving")!.score,
    56,
  );
  assert.equal(
    racDashboard(s, {}, today).rows.find((r) => r.key === "saving")!.score,
    null,
  );
  assert.equal(
    JSON.stringify(s.scores[0]),
    JSON.stringify(JSON.parse(original).scores[0]),
  );
});
test("V47 dashboard renders unavailable data and read-only permissions without mutations", () => {
  const state = emptyState(),
    html = renderToStaticMarkup(
      React.createElement(RacDashboard, {
        state,
        source: {},
        act: async () => {},
        go: () => {},
        role: "auditor",
      }),
    );
  assert.match(html, /Scoring belum tersedia/);
  assert.match(html, /Tanggal|Belum dapat dihitung/);
  assert.match(html, /disabled=""[^>]*>.*?Hitung Ulang/s);
  assert.equal(state.scores.length, 0);
});
test("V47 explanation metadata preserves the approved numerical results", () => {
  const s = run(fixture(), "statement-score", review),
    m = racDashboard(s, {}, today);
  assert.equal(
    m.rows.find((r) => r.key === "dti")!.breakdown.weighted_ratio,
    0.06,
  );
  assert.equal(
    m.rows.find((r) => r.key === "income_consistency")!.breakdown.average,
    10000000,
  );
  assert.equal(m.rows.find((r) => r.key === "dti")!.score, 86);
});
