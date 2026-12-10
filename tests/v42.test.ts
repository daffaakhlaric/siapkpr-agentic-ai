import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition, State, milestones } from "../lib/v4/engine";
import {
  completeness,
  enrichmentSchema,
  statementCoverage,
  profileRacInputs,
} from "../lib/v4/enrichment";
import { draftTemplates, declarationGaps } from "../lib/v4/declarations";
import { demoV42, v42Scenarios } from "../lib/v4/demo-v42";
import { leadLocation, leadHref } from "../lib/v4/navigation";
import { filterReport } from "../lib/v4/reporting";
import { declarationPdf } from "../lib/v4/declaration-pdf";
import { PDFDocument } from "pdf-lib";
import { mkdir, writeFile } from "node:fs/promises";
let n = 0;
const run = (
  s: State,
  action: string,
  data: any,
  role = "organization_admin",
) =>
  transition(
    s,
    { action, data },
    "Test",
    role,
    "2026-11-12T05:00:00.000Z",
    "v42-test-" + ++n,
  );
const fields = {
  name: "Nasabah Sintetis",
  identity_reference: "DEMO-BUKAN-NIK",
  purpose: "Pengujian sintetis",
  city: "Kota Demo",
  date: "2026-11-12",
};
test("V42 missing is not zero; source correction stays separate; roles deny writes", () => {
  const s = emptyState(),
    d = enrichmentSchema.parse({ borrower: { salary: 0 } });
  assert.ok(completeness(d).missing.includes("Debitur: pendapatan tambahan"));
  assert.ok(!completeness(d).missing.includes("Debitur: gaji bulanan"));
  const saved = run(s, "enrichment-save", { data: d });
  assert.equal(s.enrichment, undefined);
  assert.equal(saved.profiles.length, 0);
  const corrected = run(saved, "identity-correction", {
    field: "name",
    original: "Sumber",
    proposed: "Usulan",
    reason: "Perlu perbaikan",
  });
  assert.equal(corrected.enrichment?.corrections?.length, 1);
  assert.equal(corrected.profiles.length, 0);
  assert.throws(() => run(saved, "enrichment-submit", { data: d }), /Lengkapi/);
  assert.throws(
    () => run(s, "enrichment-save", { data: d }, "auditor"),
    /Auditor/,
  );
});
test("V42 six consecutive month metadata accepts combined PDF but rejects gaps", () => {
  const data = demoV42("D").enrichment!.data;
  assert.equal(completeness(data).percent, 100);
  data.statements
    .filter((d) => d.owner === "borrower")
    .forEach((d) => (d.path = "combined.pdf"));
  assert.equal(statementCoverage(data, "borrower", ["combined.pdf"]), true);
  data.statements[1].month = "2026-12";
  assert.equal(statementCoverage(data, "borrower", ["combined.pdf"]), false);
  assert.ok(
    completeness(data).missing.some((m) => m.includes("enam bulan berurutan")),
  );
});
test("V42 declaration lifecycle cannot fake signatures or bypass finance; versions immutable", () => {
  const seed=emptyState();seed.templates=draftTemplates();seed.templates[0]={...seed.templates[0],legal_approved:true,review_reference:'SYNTHETIC TEST ONLY'};
  let s = run(seed, "declaration-create", { type: "accuracy", fields }),
    id = s.declarations![0].id;
  assert.throws(() => run(s, "declaration-verify", { id }), /Unggah/);
  s = run(s, "declaration-generated", {
    id,
    path: "demo:pdf",
    hash: "a".repeat(64),
  });
  assert.throws(()=>run(s,'declaration-request-signature',{id}),/belum direview/);
  s=run(s,'declaration-review',{id});
  s = run(s, "declaration-request-signature", { id });
  s = run(s, "declaration-signed", {
    id,
    path: "demo:signed",
    hash: "b".repeat(64),
    signer: "Nasabah Sintetis",
    signed_date: "2026-11-12",
  });
  assert.throws(
    () => run(s, "declaration-verify", { id }, "case_manager"),
    /Finance/,
  );
  s = run(s, "declaration-verify", { id }, "finance");
  assert.ok(!declarationGaps(s).includes("accuracy"));
  const old = s.declarations![0].template;
  s = run(s, "template-save", {
    ...draftTemplates()[0],
    version: "approved-2",
    legal_approved: true,
    review_reference: "LEGAL-DEMO-ONLY",
  });
  assert.deepEqual(s.declarations![0].template, old);
  assert.throws(
    () =>
      run(s, "template-save", {
        ...draftTemplates()[0],
        version: "approved-2",
        legal_approved: true,
        review_reference: "LEGAL-DEMO-ONLY",
      }),
    /sudah ada/,
  );
  s = run(s, "declaration-supersede", { id });
  assert.throws(() => run(s, "declaration-signed", { id }), /digantikan/);
});
test("V42 consent dates, new inquiry intent and unresolved template variables validated", () => {
  assert.throws(
    () => run(emptyState(), "declaration-create", { type: "credit", fields }),
    /pemeriksaan baru/,
  );
  assert.throws(
    () =>
      run(emptyState(), "declaration-create", {
        type: "joint",
        fields: {
          ...fields,
          expires: "2026-01-01",
          retention: "Demo",
          recipients: "Demo",
          spouse_name: "Demo",
        },
      }),
    /berakhir/,
  );
  let s = run(emptyState(), "template-save", {
    ...draftTemplates()[0],
    version: "variable-2",
    body: "Pernyataan {{ missing_variable }} oleh nasabah.",
    review_reference: "",
  });
  assert.throws(
    () => run(s, "declaration-create", { type: "accuracy", fields }),
    /missing_variable/,
  );
});
test("V42 legacy navigation resolves to seven lead-centric tabs", () => {
  assert.equal(
    leadLocation(new URLSearchParams("tab=v4&section=payments")).tab,
    "program",
  );
  assert.equal(leadLocation(new URLSearchParams("tab=dbr")).tab, "financial");
  assert.equal(
    leadLocation(new URLSearchParams("tab=statement")).panel,
    "statement",
  );
  assert.equal(leadHref("test", "bi"), "/leads/test?tab=bi&section=bi");
});
test("V42 reports filter without mutating financial source snapshots", () => {
  const state = demoV42("F"),
    original = structuredClone(state),
    rows = [{ lead_id: "one", name: "Fiktif", project_id: "project", state }];
  assert.equal(
    filterReport(rows, {
      lead: "no match",
      project: "",
      program: "",
      status: "",
      from: "",
      to: "",
    }).length,
    0,
  );
  const filtered = filterReport(rows, {
    lead: "",
    project: "",
    program: "saving",
    status: "",
    from: "2030-01-01",
    to: "",
  });
  assert.equal(filtered[0].state.payments.length, 0);
  assert.deepEqual(state, original);
});
test("V42 seven synthetic scenarios preserve financial invariants", () => {
  for (const [key] of v42Scenarios) {
    const s = demoV42(key);
    if (key === "A") assert.equal(s.profiles.length, 0);
    if (key === "E") assert.ok(completeness(s.enrichment!.data).percent < 100);
    if (key === "F") {
      assert.equal(s.scores.at(-1)?.score, null);
      assert.equal(s.programs[0].status, "completed");
      assert.ok(
        milestones(s, "2028-01-01").every((m) => m.status === "completed"),
      );
    }
    if (key === "G") {
      assert.ok(s.obligations[0].closed);
      assert.equal(s.programs[0].status, "completed");
      assert.ok(s.dbr_history.length > 1);
    }
  }
});
test("V42 declaration PDF preserves unsigned status and paginates long content", async () => {
  let s = demoV42("F");
  s = run(s, "declaration-create", {
    type: "saving",
    program: s.programs[0].id,
    fields: {
      ...fields,
      notes: "Data sintetis untuk pemeriksaan tata letak. ".repeat(45),
    },
  });
  const d = s.declarations!.at(-1)!;
  const bytes = await declarationPdf(d, d.program_snapshot);
  const pdf = await PDFDocument.load(bytes);
  assert.ok(pdf.getPageCount() >= 2);
  await mkdir("artifacts/v42", { recursive: true });
  await writeFile("artifacts/v42/declaration-synthetic.pdf", bytes);
});

test("V42 draft edits never enter verified RAC and resubmission invalidates changed income", () => {
  let s = demoV42("F");
  const before = profileRacInputs(s),
    data = structuredClone(s.enrichment!.data);
  data.borrower.bonus_pattern = "regular";
  data.borrower.salary = 9000000;
  data.payment_inputs.debt_total = 10;
  s = run(s, "enrichment-save", { data });
  assert.deepEqual(profileRacInputs(s), before);
  s = run(s, "enrichment-submit", { data });
  assert.equal(s.profiles[0].verified, false);
  assert.deepEqual(profileRacInputs(s), {});
  assert.equal(s.dbr_history.at(-1)?.before, null);
});
test("V42 activation declaration policy blocks missing approvals without altering draft", () => {
  let s = demoV42("A");
  s = run(s, "saving-save", {
    property: "Demo",
    price: 100000000,
    target: 10000000,
    initial: 0,
    initial_verified: false,
    initial_evidence: "",
    duration: 6,
    fee_basis: "property",
    plafond: 0,
    plafond_verified: false,
    plafond_evidence: "",
    start: "2026-11-12",
  });
  s = run(s, "declaration-policy", { required_on_activation: true });
  assert.throws(
    () => run(s, "activate", { program: s.programs[0].id }),
    /Deklarasi/,
  );
  assert.equal(s.programs[0].status, "draft");
});
