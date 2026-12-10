import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SavingSimulator } from "../components/v4/saving-simulator";
import { DebtSimulator } from "../components/v4/debt-simulator";
import {SimpleOnboarding} from "../components/v4/simple-onboarding";
import { Journey } from "../components/v4/journey";
import { V2Provider } from "../lib/v2/client";
import { emptyState, transition } from "../lib/v4/engine";
import { savingPreview } from "../lib/v4/finance";
import { normalizeDob, sourceDob, jakartaDate } from "../lib/v4/birth-date";
import { ageOn, categoryScore } from "../lib/v4/simple-rac";
(globalThis as any).React = React;
const base = {
  property: "Properti sintetis",
  price: 400000000,
  target: 40000000,
  initial: 0,
  initial_verified: false,
  initial_evidence: "",
  plafond_evidence: "",
  duration: 6 as const,
  fee_basis: "property" as const,
  plafond: 0,
  plafond_verified: false,
  start: "2026-11-13",
};
test("program forms render real inputs synchronously even when no simulations or facilities exist", () => {
  const saving = renderToStaticMarkup(
    React.createElement(SavingSimulator, {
      busy: false,
      finance: true,
      onSave: async () => true,
    }),
  );
  assert.match(saving, /Harga Properti/);
  assert.match(saving, /Hasil diperbarui otomatis/);
  assert.match(saving, /<input/);
  const debt = renderToStaticMarkup(
    React.createElement(DebtSimulator, {
      s: emptyState(),
      busy: false,
      save: async () => true,
    }),
  );
  assert.match(debt, /Belum ada fasilitas KOL 1/);
  assert.match(debt, /Estimasi cicilan KPR/);
  assert.match(debt, /Hitung Simulasi/);
  for (const initial of ["saving", "debt"]) {
    const html = renderToStaticMarkup(
      React.createElement(
        V2Provider,
        null,
        React.createElement(Journey, {
          leadId: "synthetic",
          initial,
          seed: emptyState(),
          workspaceRole: "organization_admin",
          embedded: true,
        }),
      ),
    );
    assert.doesNotMatch(html, /v2-skeleton/);
    assert.match(html, initial === "saving" ? /Hasil diperbarui otomatis/ : /Hitung Simulasi/);
  }
});
test("STO target and monthly modes preserve integer totals for 6 and 12 months", () => {
  for (const duration of [6, 12] as const) {
    const r = savingPreview({ ...base, duration });
    assert.equal(r.calculation.fee, 8000000);
    assert.equal(
      r.calculation.schedule.reduce((s, r) => s + r.saving, 0),
      40000000,
    );
    assert.equal(
      r.calculation.schedule.reduce((s, r) => s + r.fee, 0),
      8000000,
    );
    const m = savingPreview({
      ...base,
      duration,
      mode: "monthly",
      planned_monthly: 5000000,
    });
    assert.equal(m.accumulated, 5000000 * duration - 8000000);
    assert.equal(
      m.calculation.schedule.reduce((s, r) => s + r.total, 0),
      5000000 * duration,
    );
    assert.equal(m.remainingGoal, Math.max(0, 40000000 - m.accumulated));
  }
  assert.throws(() => savingPreview({ ...base, price: undefined as any }));
  assert.throws(() =>
    savingPreview({ ...base, mode: "monthly", planned_monthly: 1000 }),
  );
  assert.throws(() =>
    savingPreview({ ...base, fee_basis: "plafond", plafond: 200000000 }),
  );
  const saved = transition(
    emptyState(),
    {
      action: "saving-save",
      data: savingPreview({
        ...base,
        mode: "monthly",
        planned_monthly: 5000000,
      }).input,
    },
    "tester",
    "organization_admin",
    "2026-11-13T00:00:00Z",
    "synthetic-save",
  );
  assert.equal(saved.programs.length, 1);
  assert.equal(saved.programs[0].status, "draft");
  assert.equal(
    saved.programs[0].schedule.reduce((n, r) => n + r.total, 0),
    30000000,
  );
});
test("DOB normalizes actual OCR calendar formats without NIK inference", () => {
  assert.equal(normalizeDob("13-11-1990", "2026-11-13"), "1990-11-13");
  assert.equal(normalizeDob("13/11/1990", "2026-11-13"), "1990-11-13");
  assert.equal(
    normalizeDob("1990-11-13T00:00:00Z", "2026-11-13"),
    "1990-11-13",
  );
  assert.equal(normalizeDob("31-02-2020", "2026-11-13"), null);
  assert.equal(normalizeDob("2027-01-01", "2026-11-13"), null);
  assert.equal(
    sourceDob({ id_card_extract: { nik: "1234567890123456" } }, "2026-11-13"),
    null,
  );
  assert.equal(ageOn("1990-11-14", "2026-11-13"), 35);
  assert.equal(ageOn("1990-11-13", "2026-11-13"), 36);
  assert.equal(ageOn("2000-02-29", "2025-02-28"), 24);
  assert.equal(ageOn("2000-02-29", "2025-03-01"), 25);
  assert.equal(ageOn("2000-02-29", "2024-02-29"), 24);
  assert.equal(ageOn(undefined, "2026-11-13"), null);
  assert.equal(categoryScore("age", 46), 25); // 3 Des: 46 ke atas = 25
  assert.equal(jakartaDate(new Date("2026-11-12T18:00:00Z")), "2026-11-13");
});

test('onboarding hydration starts consistently before selecting the requested step',()=>{
 const state=emptyState();const props={leadId:'test',state,role:'organization_admin',source:{id_card_extract:{date_of_birth:'13-11-1990'}},act:async()=>{},onState:()=>{},go:()=>{},embedded:(initial:string)=>React.createElement(Journey,{leadId:'test',seed:state,initial,workspaceRole:'organization_admin',embedded:true})};
 const render=(initialStep:number)=>renderToStaticMarkup(React.createElement(V2Provider,null,React.createElement(SimpleOnboarding,{...props,initialStep})));
 const html=render(3);assert.match(html,/Lengkapi Data SIAPKPR/);assert.doesNotMatch(html,/v2-skeleton/);
 assert.match(render(1),/Tahun/);assert.equal(render(1),render(2));
});
test('RAC server source age overrides stale profile values and rejects future manual drafts',()=>{
 const s=emptyState();const next=transition(s,{action:'rac-from-profile',data:{source_birth_date:'1980-11-13'}},'tester','organization_admin','2026-11-13T05:00:00Z','dob-score');assert.equal(next.scores.at(-1)?.inputs.age,46);
 assert.throws(()=>transition(s,{action:'enrichment-save',data:{data:{borrower:{manual_birth_date:'2099-01-01'}}}},'tester','organization_admin','2026-11-13T05:00:00Z','future-dob'));
});
