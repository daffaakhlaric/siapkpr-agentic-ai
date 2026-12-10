import test from "node:test";
import assert from "node:assert/strict";
import { ageOn, categoryScore, employmentYears } from "../lib/v4/simple-rac";
import { enrichmentSchema } from "../lib/v4/enrichment";
import { scoreModel, draftRules, racWeights } from "../lib/v4/rac";
import { emptyState } from "../lib/v4/engine";
import {
  documentGaps,
  financialDocumentSchema,
} from "../lib/v4/financial-documents";
test("V44 exact category mappings retain unknown boundaries", () => {
  for (const [key, values, scores] of [
    ["marital", ["single", "widowed", "married"], [100, 75, 50]],
    [
      "education",
      ["postgraduate", "bachelor", "highschool", "basic"],
      [100, 75, 50, 25],
    ],
    ["business", ["1", "2", "3", "4"], [100, 75, 50, 25]],
    ["employee", ["permanent", "contract"], [100, 50]],
    ["dual_income", ["joint", "individual"], [100, 75]],
    [
      "dependents",
      ["none", "spouse1", "spouse2", "spouse3"],
      [100, 75, 50, 25],
    ],
    ["digital", ["yes", "no"], [100, 0]],
  ] as const)
    values.forEach((v, i) => assert.equal(categoryScore(key, v), scores[i]));
  assert.equal(categoryScore("age", 46), 25);
  assert.equal(categoryScore("geolocation", 120), null);
  assert.equal(categoryScore("geolocation", 120, { distance_120: 50 }), 50);
  assert.equal(categoryScore("dependents", "other"), null);
  for (const [n, score] of [
    [20, 50],
    [21, 100],
    [40, 100],
    [41, 75],
    [45, 75],
    [47, 25],
    [625, 25],
  ])
    assert.equal(categoryScore("age", n), score);
  for (const [n, score] of [
    [29, 100],
    [30, 75],
    [60, 75],
    [61, 50],
    [119, 50],
    [121, 25],
  ])
    assert.equal(categoryScore("geolocation", n), score);
  assert.equal(categoryScore("digital", undefined), null);
  assert.equal(categoryScore("occupation", 100), null);
  assert.equal(
    racWeights.reduce((n, r) => n + r[2], 0),
    100,
  );
});
test("V44 birthday and employment anniversaries are explicit", () => {
  assert.equal(ageOn("1980-11-14", "2026-11-13"), 45);
  assert.equal(ageOn("1980-11-13", "2026-11-13"), 46);
  assert.equal(ageOn("2020-02-30", "2026-11-13"), null);
  assert.equal(
    categoryScore("tenure", employmentYears("2021-11-13", "2026-11-13")),
    50,
  );
  assert.equal(
    categoryScore("tenure", employmentYears("2021-11-12", "2026-11-13")),
    100,
  );
  assert.equal(
    categoryScore("tenure", employmentYears("2023-11-13", "2026-11-13")),
    50,
  );
  assert.equal(
    categoryScore("tenure", employmentYears("2023-11-14", "2026-11-13")),
    25,
  );
});
test("V44 simplified drafts preserve subindicators and conditional evidence", () => {
  const data = enrichmentSchema.parse({
    simple_form: true,
    borrower: {
      employee_type: "business",
      employment: "Wiraswasta",
      business_category: "2",
      employment_start: "2020-01-01",
      distance_minutes: 120,
      dependent_category: "other",
      digital_footprint: "no",
      salary: 12000000,
    },
  });
  assert.equal(data.borrower.business_category, "2");
  assert.equal(data.borrower.distance_minutes, 120);
  const s = emptyState();
  s.enrichment = {
    data,
    status: "draft",
    updated_at: "2026-11-13",
    updated_by: "test",
  };
  assert.ok(documentGaps(s, "borrower", "2026-11-13").includes("NIB usaha"));
  data.borrower.employment = "Karyawan Tetap";
  assert.ok(
    documentGaps(s, "borrower", "2026-11-13").includes(
      "Surat keterangan kerja",
    ),
  );
  for (const kind of ["employment", "nib"])
    assert.equal(
      financialDocumentSchema.parse({
        kind,
        owner: "borrower",
        month: "2026-10",
        path: "private/test",
        name: "test.pdf",
      }).kind,
      kind,
    );
});

test("V44 versioned category scoring requires review and leaves financial formulas intact", () => {
  const rules = draftRules();
  const r = rules.find((r) => r.key === "marital")!;
  r.formula = "v44-category";
  r.version = "4.4-category";
  r.effective = "2026-01-01";
  assert.equal(
    scoreModel(rules, { marital: "single" }, false, "2026-11-13").details.find(
      (d) => d.key === "marital",
    )?.score,
    null,
  );
  r.reviewed = true;
  r.fairness_reviewed = true;
  const result = scoreModel(rules, { marital: "single" }, false, "2026-11-13");
  assert.equal(result.details.find((d) => d.key === "marital")?.score, 100);
  assert.equal(
    result.details.find((d) => d.key === "marital")?.contribution,
    1,
  );
  assert.equal(result.score, null);
  assert.equal(rules.find((r) => r.key === "dti")?.formula, "dti");
});
