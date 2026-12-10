import test from "node:test";
import assert from "node:assert/strict";
import { packageTokens, packageRequiredFields, upgradeCost, upgradeOptions, chargeForPackage } from "../lib/v4/check-packages";

test("harga paket", () => {
  assert.deepEqual(["standard", "kyb", "ots", "full"].map((p) => packageTokens(p as never)), [1, 2, 2, 4]);
});
test("isian per paket", () => {
  assert.deepEqual(packageRequiredFields("standard"), []);
  assert.equal(packageRequiredFields("kyb").length, 3);
  assert.equal(packageRequiredFields("ots").length, 2);
  assert.equal(packageRequiredFields("full").length, 5);
});
test("naik paket bayar selisih", () => {
  assert.equal(upgradeCost("standard", "kyb"), 1);
  assert.equal(upgradeCost("standard", "full"), 3);
  assert.equal(upgradeCost("kyb", "full"), 2);
  assert.equal(upgradeCost("kyb", "ots"), null);
  assert.equal(upgradeCost("full", "standard"), null);
  assert.deepEqual(upgradeOptions("full"), []);
  assert.equal(upgradeOptions("standard").length, 3);
});
test("potong token sekali", () => {
  assert.deepEqual(chargeForPackage(842, "standard"), { ok: true, cost: 1, balance: 841 });
  assert.equal(chargeForPackage(3, "full").ok, false);
});

import { validatePackageFields, planUpgrade, usageByPackage, leadTokens, tokenErrorMessage, isCheckPackage, type LedgerRow } from "../lib/v4/check-packages";

test("paket tidak dikenal ditolak", () => {
  assert.equal(isCheckPackage("standard"), true);
  assert.equal(isCheckPackage("premium"), false);
  assert.equal(isCheckPackage("toString"), false);
});
test("tidak boleh turun paket atau paket sama", () => {
  for (const [from, to] of [["full", "kyb"], ["full", "ots"], ["kyb", "standard"], ["ots", "kyb"], ["standard", "standard"]] as const)
    assert.equal(planUpgrade(100, from, to).ok, false);
  assert.deepEqual(planUpgrade(10, "ots", "full"), { ok: true, cost: 2, balance: 8 });
  assert.equal(planUpgrade(1, "standard", "full").ok, false);
});
test("isian wajib per paket diperiksa", () => {
  assert.equal(validatePackageFields("standard", {}).complete, true);
  const empty = validatePackageFields("kyb", {});
  assert.equal(empty.ok, false);
  assert.deepEqual(empty.missing, ["nib", "akta_usaha", "npwp_badan"]);
  assert.equal(validatePackageFields("kyb", {}, { partial: true }).ok, true);
  const bad = validatePackageFields("kyb", { nib: "123", akta_usaha: "12/2020", npwp_badan: "01.234.567.8-901.000" });
  assert.match(bad.errors.nib!, /13 digit/);
  assert.equal(bad.values.npwp_badan, "012345678901000");
  const ots = validatePackageFields("ots", { location_point: { lat: -6.2, lng: 106.8 }, onsite_contact: { name: "Contoh Kontak", phone: "0812-3456-7890" }, nib: "1234567890123" });
  assert.equal(ots.complete, true);
  assert.equal("nib" in ots.values, false, "isian di luar paket dibuang");
  assert.equal(validatePackageFields("ots", { location_point: { lat: 0, lng: 0 }, onsite_contact: { name: "A", phone: "1" } }).ok, false);
  const full = validatePackageFields("full", { nib: "1234567890123", akta_usaha: "7", npwp_badan: "012345678901000" });
  assert.deepEqual(full.missing, ["location_point", "onsite_contact"]);
});
test("pemakaian per paket dan total token per lead", () => {
  const rows: LedgerRow[] = [
    { id: "1", lead_id: null, package: null, from_package: null, amount: 10, balance_after: 10, reason: "topup", created_at: "2026-12-01" },
    { id: "2", lead_id: "a", package: "standard", from_package: null, amount: -1, balance_after: 9, reason: "package", created_at: "2026-12-02" },
    { id: "3", lead_id: "b", package: "kyb", from_package: null, amount: -2, balance_after: 7, reason: "package", created_at: "2026-12-02" },
    { id: "4", lead_id: "a", package: "full", from_package: "standard", amount: -3, balance_after: 4, reason: "upgrade", created_at: "2026-12-03" },
  ];
  rows.push({ id: "5", lead_id: "c", package: "ots", from_package: null, amount: -2, balance_after: 2, reason: "package", created_at: "2026-12-03" }, { id: "6", lead_id: "c", package: "ots", from_package: null, amount: 2, balance_after: 4, reason: "refund", created_at: "2026-12-03" });
  const u = usageByPackage(rows);
  assert.deepEqual(u.byPackage.ots, { tokens: 0, applications: 0 }, "refund membatalkan pemakaian");
  assert.equal(leadTokens(rows, "c"), 0);
  assert.equal(u.used, 6);
  assert.equal(u.applications, 2);
  assert.deepEqual(u.byPackage.full, { tokens: 3, applications: 0 });
  assert.equal(leadTokens(rows, "a"), 4);
});
test("pesan galat token", () => {
  assert.match(tokenErrorMessage("TOKEN_SHORT:4:1")!, /Butuh 4 token, saldo 1/);
  assert.match(tokenErrorMessage("PACKAGE_CHANGED:kyb")!, /Standar \+ KYB/);
  assert.equal(tokenErrorMessage("other"), null);
  assert.match(tokenErrorMessage("NOT_CHARGED")!, /belum dijalankan/);
});
