import test from "node:test";
import assert from "node:assert/strict";
import { portalOf, usesBankUi, isInternal } from "../lib/v2/portal";

test("portal ditentukan dari peran", () => {
  assert.equal(portalOf("bank_admin"), "btn");
  assert.equal(portalOf("organization_admin"), "siapkpr");
  assert.equal(portalOf("auditor"), "legacy");
  assert.equal(portalOf(null), "legacy");
  assert.deepEqual(["bank_admin", "organization_admin", "auditor", "case_manager"].map(usesBankUi), [true, true, false, false]);
  assert.deepEqual(["bank_admin", "organization_admin"].map(isInternal), [false, true]);
});

import { bankTab, showsFullView } from "../lib/v2/portal";
test("alamat program diarahkan ke tab yang benar", () => {
  const at = (section: string) => bankTab("organization_admin", { tab: "program", section });
  assert.deepEqual([at("saving"), at("debt"), at("payments")], ["menabung", "cicilan", "pembayaran"]);
  assert.equal(bankTab("organization_admin", { tab: "milestones" }), "milestone");
  assert.equal(bankTab("bank_admin", { tab: "program", section: "payments" }), "simulasi");
});
test("modul lama tetap terjangkau oleh admin SiapKPR saja", () => {
  for (const s of ["rules", "rent", "mortgage", "dbr"]) assert.ok(showsFullView("organization_admin", s, null), s);
  assert.ok(showsFullView("organization_admin", "", "lama"));
  assert.ok(!showsFullView("organization_admin", "saving", null));
  assert.ok(!showsFullView("bank_admin", "rules", "lama"));
});
