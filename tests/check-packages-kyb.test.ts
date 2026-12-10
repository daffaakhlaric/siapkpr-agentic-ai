import test from "node:test";
import assert from "node:assert/strict";
import { hasKyb, packagesFor, validateAll } from "../lib/v4/check-packages";

test("akun tanpa token boleh mengisi KYB walau paket tidak memuatnya; akun bertoken tidak", () => {
  assert.equal(hasKyb(packagesFor("standard", true)), true);
  assert.equal(hasKyb(packagesFor(null, true)), true);
  assert.equal(hasKyb(packagesFor("standard", false)), false);
  assert.equal(hasKyb(packagesFor("full", false)), true);
  assert.deepEqual(packagesFor("kyb", true), ["kyb"]);
});

test("validasi gabungan tidak membuang isian paket lain", () => {
  const input = { nib: "1234567890123", akta_usaha: "12/2020", npwp_badan: "012345678901234", location_point: { lat: -6.2, lng: 106.8 }, onsite_contact: { name: "Budi", phone: "081234567890" } };
  const r = validateAll(packagesFor("ots", true), input);
  assert.ok(r.complete && r.values.nib && r.values.location_point);
  assert.deepEqual(validateAll(packagesFor("standard", true), {}, { partial: true }).missing.sort(), ["akta_usaha", "nib", "npwp_badan"]);
});
