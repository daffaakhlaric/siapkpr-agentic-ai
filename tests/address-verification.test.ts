import assert from "node:assert/strict";
import test from "node:test";
import {
  addressMode,
  dummyGeocode,
  geoBasis,
  haversineKm,
  runAddressCheck,
  verifyAddresses,
} from "../lib/v4/address-verification";
import {
  categoryScore,
  geolocationDetail,
  geolocationKmScore,
  geolocationProvisional,
  geolocationWeight,
} from "../lib/v4/simple-rac";
import { geolocationInput } from "../lib/v4/enrichment";

const home = "Jl. Kenanga No. 12, Jakarta Timur";
const office = "Jl. Raya Pegangsaan Dua Km 2,2, Jakarta Utara";
const project = "Grand Cempaka Residence, Bekasi";

test("dummy geocoder is deterministic and rejects short text", () => {
  assert.deepEqual(dummyGeocode(home), dummyGeocode("  " + home.toUpperCase() + "  "));
  assert.equal(dummyGeocode("Jl"), null);
  assert.equal(dummyGeocode(undefined), null);
});
test("haversine gives a plausible straight-line distance", () => {
  const monas = { lat: -6.1754, lng: 106.8272 },
    bundaran = { lat: -6.1950, lng: 106.8230 };
  assert.equal(haversineKm(monas, monas), 0);
  assert.ok(Math.abs(haversineKm(monas, bundaran) - 2.2) < 0.2);
});
test("dummy check is labelled dummy and never bills or calls out", () => {
  const c = runAddressCheck({ home_address: home, office_address: office }, { mode: "dummy" });
  assert.equal(c.dummy, true);
  assert.equal(c.provider, "dummy");
  assert.equal(c.status, "verified");
  assert.ok(typeof c.distances.home_to_office_km === "number");
  assert.equal(c.distances.project_to_office_km, null);
  assert.ok(c.notes.some((n) => /dummy/.test(n)));
  assert.ok(c.notes.some((n) => /rumah proyek/.test(n)));
  assert.deepEqual(c, runAddressCheck({ home_address: home, office_address: office }, { mode: "dummy" }));
});
test("project to office distance appears once the project address is added", () => {
  const c = runAddressCheck({ home_address: home, office_address: office, project_address: project });
  assert.equal(typeof c.distances.project_to_office_km, "number");
  assert.equal(typeof c.distances.home_to_project_km, "number");
});
test("manual coordinates win over the dummy geocoder", () => {
  const c = runAddressCheck({
    home_address: home,
    office_address: office,
    points: { home: { lat: -6.2, lng: 106.85 }, office: { lat: -6.12, lng: 106.88 } },
  });
  assert.equal(c.places.home?.source, "manual");
  assert.ok(Math.abs((c.distances.home_to_office_km ?? 0) - 9.5) < 0.1);
});
test("live mode is not activated and returns no distances", () => {
  const c = runAddressCheck({ home_address: home, office_address: office }, { mode: "live" });
  assert.equal(c.status, "unverified");
  assert.equal(c.distances.home_to_office_km, null);
  assert.match(c.notes[0], /belum diaktifkan/);
  assert.equal(addressMode("live"), "live");
  assert.equal(addressMode(undefined), "dummy");
  assert.equal(geoBasis(undefined), "home_to_office");
  assert.equal(geoBasis("both"), "both");
});
test("async entry point matches the sync dummy result", async () => {
  const input = { home_address: home, office_address: office, project_address: project };
  assert.deepEqual(await verifyAddresses(input), runAddressCheck(input));
});
test("geolocation km bands follow the RAC source and leave gaps unconfigured", () => {
  const cases: [number, number | null][] = [[0, 100], [9.9, 100], [10, 75], [10.9, 75], [11, 75], [13.6, 75], [20, 75], [20.1, 50], [24.9, 50], [25, 50], [40, 50], [40.1, 25], [120, 25]];
  for (const [km, score] of cases) assert.equal(geolocationKmScore(km), score, String(km));
  assert.equal(geolocationKmScore(10.5, { km_10_11: 90 }), 90);
  assert.equal(geolocationKmScore(22, { km_20_25: 60 }), 60);
  assert.equal(geolocationKmScore(22, { km_20_25: 160 }), 50);
  assert.equal(geolocationProvisional(22), true);
  assert.equal(geolocationProvisional(13), false);
  assert.equal(geolocationKmScore(-1), null);
  assert.equal(geolocationKmScore(Number.NaN), null);
});
test("geolocation score is weighted by the 2 percent RAC weight", () => {
  const d = geolocationDetail({ basis: "home_to_office", home_office_km: 13.6 });
  assert.equal(geolocationWeight, 2);
  assert.deepEqual([d.score, d.weight, d.points, d.band], [75, 2, 1.5, "11 sampai 20 km"]);
  assert.equal(geolocationDetail({ basis: "home_to_office", home_office_km: 5 }).points, 2);
  assert.equal(geolocationDetail({ basis: "home_to_office", home_office_km: 50 }).points, 0.5);
  const gap = geolocationDetail({ basis: "home_to_office", home_office_km: 22 });
  assert.equal(gap.points, 1);
  assert.equal(gap.provisional, true);
  assert.match(gap.reason, /sementara/);
});
test("basis decides which distance is scored", () => {
  const v = { home_office_km: 5, project_office_km: 30 };
  assert.equal(categoryScore("geolocation", { basis: "home_to_office", ...v }), 100);
  assert.equal(categoryScore("geolocation", { basis: "project_to_office", ...v }), 50);
  assert.equal(categoryScore("geolocation", { basis: "both", ...v }), 75);
  assert.equal(categoryScore("geolocation", { basis: "both", home_office_km: 5, project_office_km: null }), null);
});
test("legacy minutes scoring is unchanged", () => {
  assert.equal(categoryScore("geolocation", 20), 100);
  assert.equal(categoryScore("geolocation", 45), 75);
  assert.equal(categoryScore("geolocation", 120), null);
});
test("RAC input uses km from the address check and falls back to manual minutes", () => {
  const check = runAddressCheck({ home_address: home, office_address: office });
  const input = geolocationInput({ address_check: check, distance_minutes: 45 }) as any;
  assert.equal(input.basis, "home_to_office");
  assert.equal(input.home_office_km, check.distances.home_to_office_km);
  assert.equal(geolocationInput({ distance_minutes: 45 }), 45);
  assert.equal(geolocationInput({ address_check: runAddressCheck({ home_address: home }), distance_minutes: 45 }), 45);
});
