import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_KPR_RATE, annuity, kprInstallment, withAutoInstallment } from "../lib/v4/bank-detail";
import { enrichmentSchema } from "../lib/v4/enrichment";

test("estimasi cicilan memakai bunga bawaan bila bunga bank kosong", () => {
  assert.equal(DEFAULT_KPR_RATE, 7);
  assert.equal(kprInstallment({ kpr: 300_000_000, tenor_years: 15 }), Math.round(annuity(300_000_000, 15, 7)));
  assert.equal(kprInstallment({ kpr: 300_000_000, tenor_years: 15, rate_pct: 9.5 }), Math.round(annuity(300_000_000, 15, 9.5)));
  assert.equal(kprInstallment({ kpr: 300_000_000 }), null);
  assert.equal(kprInstallment({ tenor_years: 15 }), null);
});

test("plafon, tenor, atau bunga berubah: cicilan dihitung ulang otomatis", () => {
  let p: any = { kpr: null, tenor_years: null, installment: 1_000_000 };
  p = withAutoInstallment(p, { kpr: 300_000_000 });
  assert.equal(p.installment, 1_000_000, "tenor belum ada, isian manual tidak ditimpa");
  p = withAutoInstallment(p, { tenor_years: 15 });
  assert.equal(p.installment, Math.round(annuity(300_000_000, 15, 7)));
  p = withAutoInstallment(p, { rate_pct: 10 });
  assert.equal(p.installment, Math.round(annuity(300_000_000, 15, 10)));
  // Mengubah kolom lain tidak menimpa isian manual.
  p = withAutoInstallment({ ...p, installment: 5_000_000 }, { target: 50_000_000 } as any);
  assert.equal(p.installment, 5_000_000);
});

test("bunga bank tersimpan di data properti", () => {
  const d = enrichmentSchema.parse({ property: { kpr: 300_000_000, tenor_years: 15, rate_pct: 8.25 } });
  assert.equal((d.property as any).rate_pct, 8.25);
  assert.throws(() => enrichmentSchema.parse({ property: { rate_pct: 45 } }));
});
