// Pilihan wizard satu sumber: skema alat Jennie, obrolan bernomor, dan dropdown wizard tidak boleh berbeda.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { WIZARD_CHOICES, choiceKeys, employmentLabel, wizardSelectChoices } from "../lib/v4/wizard-choices";
import { wizardTools } from "../lib/v4/companion/wizard-chat";
import { BIZ_V, DEP_V, EDU_V, EMP_V, MAR_V } from "../lib/v4/companion/profile-chat";
import { enrichmentSchema } from "../lib/v4/enrichment";
import { agentById, validateRegistry } from "../lib/agents/registry";

const enumOf = (name: string): string[] => ((wizardTools.find((t) => t.name === "simpan_isian")!.input_schema as any).properties.isian.properties[name].enum);
const sameSet = (a: readonly string[], b: readonly string[]) => assert.deepEqual([...a].sort(), [...b].sort());

test("enum alat simpan_isian sama persis dengan pilihan wizard (tidak lebih, tidak kurang)", () => {
  sameSet(enumOf("employee_type"), choiceKeys("employee_type"));
  sameSet(enumOf("co_employee_type"), choiceKeys("employee_type"));
  sameSet(enumOf("business_category"), choiceKeys("business_category"));
  sameSet(enumOf("marital"), choiceKeys("marital"));
  sameSet(enumOf("application"), choiceKeys("application"));
  sameSet(enumOf("dependent_category"), choiceKeys("dependent_category"));
  sameSet(enumOf("education"), choiceKeys("education"));
});

test("obrolan bernomor memakai nilai yang sama dengan wizard", () => {
  sameSet(EMP_V, choiceKeys("employee_type"));
  sameSet(MAR_V, choiceKeys("marital"));
  sameSet(DEP_V, choiceKeys("dependent_category"));
  sameSet(EDU_V, choiceKeys("education"));
  sameSet(BIZ_V, choiceKeys("business_category"));
});

test("dropdown wizard: bidang usaha lama tetap tampil untuk data lama, tetapi tidak pernah ditawarkan ke agen", () => {
  const keys = wizardSelectChoices().business_category.map(([v]) => v);
  sameSet(keys, [...choiceKeys("business_category"), "1", "2", "3", "4"]);
  assert.ok(!choiceKeys("business_category").some((k) => /^\d$/.test(k)));
});

test("wizard tidak lagi punya daftar pilihan sendiri; semua nilai pilihan diterima skema profil", () => {
  const src = fs.readFileSync("components/v4/simple-onboarding.tsx", "utf8");
  assert.ok(src.includes("wizardSelectChoices()"), "wizard memakai modul bersama");
  assert.ok(!/\["permanent",/.test(src) && !/\["gov_edu_bluechip",/.test(src), "tidak ada salinan pilihan di wizard");
  for (const f of ["employee_type", "business_category", "marital", "education", "dependent_category"] as const)
    for (const v of choiceKeys(f)) assert.ok(enrichmentSchema.safeParse({ borrower: { [f]: v } }).success, `${f}=${v}`);
  assert.equal(employmentLabel("permanent"), "Karyawan Tetap");
  assert.equal(employmentLabel("contract"), "Karyawan Kontrak");
  assert.equal(employmentLabel("business"), "Wiraswasta");
  assert.equal(employmentLabel(undefined), "");
  assert.ok(Object.keys(WIZARD_CHOICES).length >= 6);
});

test("alat wizard terdaftar di registri agen onboarding prospek", () => {
  assert.deepEqual(validateRegistry(), []);
  const tools = agentById("onboarding_prospek")!.tools;
  for (const t of wizardTools) assert.ok(tools.includes(t.name), t.name);
});
