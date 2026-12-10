import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition } from "../lib/v4/engine";
import { hasValue, smartEnrichment, relevantDocumentKinds, statementProgress } from "../lib/v4/smart-onboarding";
import { expectedMonths } from "../lib/v4/financial-documents";
let seq = 0;
const run = (s:ReturnType<typeof emptyState>,action:string,data:any) => transition(s,{action,data},"Penguji Sintetis","organization_admin","2026-11-17T05:00:00Z","smart-" + ++seq);

test("smart form preserves saved corrections and zero; prefills only recognized source labels", () => {
  const source = {id_card_extract:{marital_status:"KAWIN"}, project_name:"Proyek Sintetis"};
  const initial = smartEnrichment(emptyState(),source);
  assert.equal(initial.borrower.marital,"married");
  assert.equal(initial.property.project,"Proyek Sintetis");
  assert.equal(smartEnrichment(emptyState(),{id_card_extract:{marital_status:"UNKNOWN"}}).borrower.marital,undefined);
  initial.borrower.marital = "single";
  initial.borrower.salary = 0;
  const state = run(emptyState(),"enrichment-save",{data:initial});
  const restored = smartEnrichment(JSON.parse(JSON.stringify(state)),source);
  assert.equal(restored.borrower.marital,"single");
  assert.equal(restored.borrower.salary,0);
  assert.equal(hasValue(0),true);
  for(const value of [null,undefined,"", "  "]) assert.equal(hasValue(value),false);
});

test("smart document requirements distinguish employment and count unique months without verifying uploads", () => {
  assert.deepEqual(relevantDocumentKinds("business"),["nib","income","statement"]);
  assert.deepEqual(relevantDocumentKinds("permanent"),["salary","employment","statement"]);
  let state = emptyState();
  const months = expectedMonths("2026-11-17",6);
  for(const month of [...months,months[0]]) state = run(state,"financial-document-save",{kind:"statement",owner:"borrower",month,path:"demo:synthetic",name:"rekening-sintetis.pdf",metadata:{}});
  assert.deepEqual(statementProgress(state,"borrower","2026-11-17"),{total:6,uploaded:6,verified:0});
  assert.equal(statementProgress(state,"co_borrower","2026-11-17").uploaded,0);
  assert.equal(state.financial_documents!.every(d=>d.status==="uploaded"),true);
});
