// Hitungan program DP: persis contoh Excel pemilik (harga 700.000.000, 12 bulan).
import test from "node:test";
import assert from "node:assert/strict";
import { dpProgram, periodAllowed, periodsFor } from "../lib/v4/dp-program";

test("contoh Excel: DP 5%, PPN, PPh final, net DP, fee 2%, PPh 23, net fee", () => {
  const r = dpProgram({ price: 700_000_000, period: 12 });
  assert.deepEqual([r.dp, r.ppn, r.pphFinal, r.netDp], [35_000_000, 3_468_468, 875_000, 30_656_532]);
  assert.deepEqual([r.fee, r.pph23, r.netFee], [14_000_000, 280_000, 13_720_000]);
  assert.equal(r.customerTotal, 49_000_000, "7% dari harga");
});

test("per bulan: jumlah tiap kolom tepat sama dengan totalnya; nilai per bulan mendekati contoh Excel", () => {
  const r = dpProgram({ price: 700_000_000, period: 12 });
  const sum = (k: keyof (typeof r.rows)[number]) => r.rows.reduce((a, x) => a + (x[k] as number), 0);
  assert.equal(r.rows.length, 12);
  for (const [k, total] of [["dp", r.dp], ["ppn", r.ppn], ["pphFinal", r.pphFinal], ["netDp", r.netDp], ["fee", r.fee], ["pph23", r.pph23], ["netFee", r.netFee], ["customer", r.customerTotal]] as const) assert.equal(sum(k), total, k);
  const first = r.rows[0];
  assert.ok(Math.abs(first.dp - 2_916_667) <= 1 && Math.abs(first.ppn - 289_039) <= 1 && Math.abs(first.pphFinal - 72_917) <= 1 && Math.abs(first.netDp - 2_554_711) <= 1);
  assert.ok(Math.abs(first.fee - 1_166_667) <= 1 && Math.abs(first.pph23 - 23_333) <= 1 && Math.abs(first.netFee - 1_143_333) <= 1);
  assert.ok(Math.abs(first.customer - 4_083_333) <= 1, "yang dibayar nasabah per bulan");
});

test("net DP + PPN + PPh final = DP dan net fee + PPh 23 = fee, untuk berbagai harga dan periode", () => {
  for (const price of [166_000_000, 350_000_001, 700_000_000, 1_234_567_891])
    for (const period of [3, 6, 12]) {
      const r = dpProgram({ price, period });
      assert.equal(r.netDp + r.ppn + r.pphFinal, r.dp);
      assert.equal(r.netFee + r.pph23, r.fee);
      assert.equal(r.rows.reduce((a, x) => a + x.customer, 0), r.dp + r.fee);
      assert.ok(r.rows.every((x) => x.customer > 0 && Number.isInteger(x.customer)));
    }
});

test("periode per jenis proyek: komersil 6/12, subsidi 3/6; harga tidak valid ditolak", () => {
  assert.deepEqual([...periodsFor("commercial")], [6, 12]);
  assert.deepEqual([...periodsFor("subsidy")], [3, 6]);
  assert.deepEqual([...periodsFor(undefined)], [6, 12], "tanpa tag dianggap komersil");
  assert.ok(periodAllowed("subsidy", 3) && !periodAllowed("subsidy", 12) && !periodAllowed("commercial", 3));
  assert.throws(() => dpProgram({ price: 0, period: 12 }));
  assert.throws(() => dpProgram({ price: 1.5, period: 12 }));
});
