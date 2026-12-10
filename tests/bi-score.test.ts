import test from "node:test";
import assert from "node:assert/strict";
import { biCheckingScore } from "../lib/v4/bi-score";

test("BI score preserves provider values including zero and native scale", () => {
  for (const value of [0, 75, 82.5, 650]) {
    assert.equal(biCheckingScore({ score: value }), value);
    assert.equal(biCheckingScore({ score: String(value) }), value);
  }
});

test("BI score never substitutes KOL, RAC or a default 100 for missing data", () => {
  for (const score of [null, undefined, "", "  ", false, {}, [], "N/A", NaN, Infinity]) {
    assert.equal(biCheckingScore({ score, kolektibilitas: 1, rac_score: 100 }), null);
  }
  assert.equal(biCheckingScore(null), null);
  assert.equal(biCheckingScore({}), null);
});
