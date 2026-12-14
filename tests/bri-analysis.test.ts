import test from "node:test";
import assert from "node:assert/strict";
import { fiveC, bankStructure, plafonOptions, interview, type Sum } from "../lib/v4/bri-analysis";

const base = { sim: { price: 886_500_000, dp_pct: 10, dp: 88_650_000, loan: 797_850_000, tenor: 20, promo_rate: 0.0475, promo_installment: 5_100_000, float_rate: 0.11, float_installment: 8_235_000 }, income: 30_000_000, obligations_total: 1_500_000, dbr: 0.22, dbr_stress: 0.3245, dbr_max: 0.33, dbr_stress_max: 0.4, ltv: 0.9, has_slik: true, kol: 1, obligations: [], rac: { passed: true, checks: [] }, docs: [] } as unknown as Sum;

test("lima C selalu lima dan tanpa data ditulis Belum ada data", () => {
  assert.equal(fiveC(base).length, 5);
  const none = fiveC({ ...base, income: null, dbr: null, dbr_stress: null } as Sum);
  assert.ok(none.some((c) => c.lv === "Belum ada data"));
});

test("opsi plafon memuat plafon awal dan alternatif DP 20%", () => {
  const o = plafonOptions(base);
  assert.equal(o[0], 797_850_000);
  assert.equal(o[1], Math.round(886_500_000 * 0.8));
});

test("struktur: tanpa penghasilan ditunda, DBR melebihi batas tidak direkomendasikan", () => {
  const ok = bankStructure(base, 797_850_000, 20);
  assert.ok(ok.inst > 0 && ok.instStress > ok.inst);
  const noInc = bankStructure({ ...base, income: null } as Sum, 797_850_000, 20);
  assert.match(JSON.stringify(noInc), /Tunda/);
  const big = bankStructure({ ...base, obligations_total: 20_000_000 } as Sum, 797_850_000, 20);
  assert.match(JSON.stringify(big), /Tidak direkomendasikan/);
});

test("wawancara menghasilkan daftar pertanyaan", () => {
  assert.ok(interview(base, []).need);
});
