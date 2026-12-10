// Tes tabel per indikator. Tambah baris di sini setiap ada aturan baru dari dokumen INDICATOR.
import test from "node:test";
import assert from "node:assert/strict";
import { indicatorRegistry, pendingIndicatorSections, scoreIndicator } from "../lib/v4/indicators";
import { categoryScore } from "../lib/v4/simple-rac";

const table: Record<string, [unknown, number | null][]> = {
  age: [[18, 50], [20, 50], [21, 100], [40, 100], [41, 75], [45, 75], [46, 25], [60, 25], [-1, null], ["30", null]],
  dependents: [["none", 100], ["spouse1", 75], ["spouse2", 50], ["spouse3", 25], ["other", null]],
  geolocation_km: [[0, 100], [9, 100], [9.9, 100], [41, 25], [10, 75], [10.5, 75], [11, 75], [20, 75], [20.5, 50], [24.9, 50], [25, 50], [40, 50], [40.1, 25], [-3, null]],
  dual_income: [["joint", 100], ["individual", 75], ["x", null]],
  tenure: [[2.9, 25], [3, 50], [5, 50], [5.1, 100]],
  employee: [["permanent", 100], ["contract", 50]],
  business: [["gov_edu_bluechip", 100], ["manufacture_tech", 50], ["high_risk", 25], ["1", 100], ["4", 25]],
  marital: [["single", 100], ["widowed", 75], ["married", 50]],
  education: [["postgraduate", 100], ["bachelor", 75], ["highschool", 50], ["basic", 25]],
  digital: [[{ paylater_uses: 0 }, 100], [{ paylater_uses: 3 }, 50], [{ paylater_uses: 6 }, 25], [{ ewallet_uses: 6 }, 75], [{ ewallet_uses: 11 }, 50], [{ ewallet_uses: 21 }, 25], [{ paylater_uses: 1, ewallet_uses: 21 }, 25], [{}, null], ["yes", 100], ["no", 0]],
};

for (const [key, rows] of Object.entries(table))
  test(`tabel indikator ${key}`, () => {
    for (const [input, expected] of rows) assert.equal(scoreIndicator(key, input).score, expected, `${key}(${JSON.stringify(input)})`);
  });

test("setiap indikator terdaftar punya tes tabel", () => {
  for (const key of Object.keys(indicatorRegistry)) if (key !== "geolocation") assert.ok(table[key], `tambahkan tabel untuk ${key}`);
});
test("registri sama dengan mesin skor yang dipakai (tidak ada aturan ganda)", () => {
  for (const key of ["dependents", "dual_income", "tenure", "employee", "business", "marital", "education"])
    for (const [input] of table[key]) assert.equal(scoreIndicator(key, input).score, categoryScore(key, input));
  for (const [input] of table.age) if (typeof input === "number" && input >= 0) assert.equal(scoreIndicator("age", input).score, categoryScore("age", input));
});
test("celah geolokasi tetap sementara", () => {
  assert.equal(scoreIndicator("geolocation_km", 10.5).provisional, true);
  assert.equal(scoreIndicator("geolocation_km", 22).provisional, true);
  assert.equal(scoreIndicator("geolocation_km", 15).provisional, false);
  assert.equal(scoreIndicator("geolocation", { basis: "home_to_office", home_office_km: 21 }).provisional, true);
  assert.equal(scoreIndicator("geolocation_km", 10.5, { km_10_11: 90 }).score, 90);
});
test("aturan setelah 3.B belum ditebak", () => {
  assert.ok(pendingIndicatorSections.length > 0);
  assert.deepEqual(scoreIndicator("tidak_dikenal", 1), { score: null, provisional: false, known: false });
});

test("kategori bidang usaha baru bisa disimpan di profil", async () => {
  const { enrichmentSchema } = await import("../lib/v4/enrichment");
  for (const v of ["gov_edu_bluechip", "manufacture_tech", "high_risk", "2"]) assert.equal(enrichmentSchema.parse({ borrower: { business_category: v } }).borrower.business_category, v);
  assert.throws(() => enrichmentSchema.parse({ borrower: { business_category: "x" } }));
});

test("verifikasi alamat jalan saat profil disimpan dan memberi skor geolokasi", async () => {
  const { applyEnrichment } = await import("../lib/v4/enrichment");
  const { emptyState } = await import("../lib/v4/engine");
  const { geolocationDetail } = await import("../lib/v4/simple-rac");
  const s: any = emptyState();
  applyEnrichment(s, "enrichment-save", { data: { borrower: { home_address: "Jl. Contoh Sintetis No. 12 Bekasi", address: "Kawasan Industri Contoh Cikarang" } } }, "p", "2026-12-03T00:00:00Z");
  const c = s.enrichment.data.borrower.address_check;
  assert.equal(c.dummy, true);
  assert.ok(c.places.home && c.places.office);
  assert.equal(typeof c.distances.home_to_office_km, "number");
  const g = geolocationDetail({ basis: "home_to_office", home_office_km: c.distances.home_to_office_km });
  assert.equal(typeof g.score, "number");
  applyEnrichment(s, "enrichment-save", { data: { borrower: {} } }, "p", "2026-12-03T00:00:00Z");
  assert.equal(s.enrichment.data.borrower.address_check, undefined);
});
