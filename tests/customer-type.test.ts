import test from "node:test";
import assert from "node:assert/strict";
import { packageForType, typeFromPackage, typeLabel } from "../lib/v2/customer-type";
test("tipe nasabah dipetakan ke paket", () => {
  assert.equal(packageForType("pengusaha"), "kyb");
  assert.equal(packageForType("pekerja"), "standard");
  assert.equal(typeFromPackage("kyb"), "pengusaha");
  assert.equal(typeFromPackage(null), null);
  assert.equal(typeLabel("standard"), "Pekerja");
  assert.equal(typeLabel(undefined), "Belum dipilih");
});
