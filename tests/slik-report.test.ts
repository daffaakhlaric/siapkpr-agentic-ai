import test from "node:test";
import assert from "node:assert/strict";
import { buildSlikReport, dateId, rupiah } from "../lib/v4/slik-report";
import { EXAMPLE_CREDITS } from "./fixtures/slik-example";

const input = { credits: EXAMPLE_CREDITS, checkDate: "2026-12-10", printDate: "2026-12-11", checkNo: "CONTOH-20261210", name: "CONTOH NASABAH", birthDate: "1998-05-01" };

test("data contoh: angka persis seperti contoh PDF", () => {
  const r = buildSlikReport(input);
  assert.equal(r.title, "Ada 3 pinjaman yang perlu diselesaikan sebelum mengajukan KPR.");
  assert.equal(r.totals.settle, 1_506_858);
  assert.equal(r.totals.pokok, 1_081_168);
  assert.equal(r.totals.bunga, 44_398);
  assert.equal(r.totals.denda, 381_292);
  assert.equal(r.totals.bungaDenda, 425_690);
  assert.equal(r.totals.installment, 12_649);
  assert.equal(r.totals.plafon, 20_061_296);
  assert.equal(r.totals.facilities, 7);
  assert.equal(r.totals.lenders, 6);
  assert.deepEqual(r.statusCounts, { lunas: 3, hapus_buku: 2, aktif: 2, lain: 0 });
  assert.deepEqual(r.repayOrder.map((x) => x.no), [6, 4, 5]);
  assert.deepEqual(r.perLender.map((x) => [x.key, x.total]), [["fintech", 1_244_724], ["bank", 262_134], ["multifinance", 0]]);
  assert.equal(r.kol.now, 5);
  assert.equal(r.age, 28);
  assert.equal(r.path, "pelunasan");
  assert.match(r.lead, /Rp 1\.506\.858/);
  assert.match(r.lead, /Jumlahnya kecil/);
});

test("data contoh: alasan urutan pelunasan dan tiga catatan pemeriksaan data", () => {
  const r = buildSlikReport(input);
  assert.deepEqual(r.repayOrder.map((x) => x.reason), ["Hapus buku, bunga 108%, denda Rp 301.000.", "Hapus buku sejak 17 Mar 2026.", "Masih aktif, sudah lewat jatuh tempo 05 Mar 2026, tunggakan 12 kali."]);
  assert.equal(r.notes.length, 3);
  assert.match(r.notes[0], /Fasilitas 1 dan 3 berstatus lunas.*31 Des 2025 dan 31 Mei 2026/);
  assert.match(r.notes[1], /fasilitas 4, 5, dan 6.*Selisihnya sama dengan tunggakan bunga ditambah denda/);
  assert.match(r.notes[2], /^Fasilitas 5 masih aktif setelah jatuh tempo, pokoknya lebih besar dari plafon awal/);
  assert.match(r.actionable[0].reason, /Macet sejak 16 hari setelah pinjaman dimulai\. Denda sudah 43% dari pokok, jadi ini prioritas pertama\./);
  assert.match(r.actionable[1].reason, /Pinjaman bank yang macet\. Sisa kecil/);
  assert.match(r.actionable[2].reason, /Status saat ini Kol 1, tetapi sudah lewat jatuh tempo dan pernah Kol 5\. Pokok tersisa lebih besar dari plafon awal/);
});

test("urutan tampilan: perlu tindakan dulu, lalu aktif tanpa sisa, lalu lunas menurut nomor; tindakan per baris", () => {
  const r = buildSlikReport(input);
  assert.deepEqual(r.facilities.map((f) => f.no), [6, 4, 5, 7, 1, 2, 3]);
  assert.deepEqual(r.facilities.map((f) => f.action), ["Lunasi", "Lunasi", "Lunasi", "Opsional", "-", "-", "-"]);
  assert.deepEqual(r.clear.map((f) => f.no), [1, 2, 3, 7]);
  assert.equal(r.facilities.find((f) => f.no === 1)!.typeLabel, "Pembiayaan motor");
  assert.equal(r.facilities.find((f) => f.no === 6)!.typeLabel, "Pinjaman daring");
  assert.equal(r.facilities.find((f) => f.no === 4)!.typeLabel, "Pinjaman tunai bank");
});

test("tanpa fasilitas: tidak ada riwayat kredit tercatat", () => {
  const r = buildSlikReport({ ...input, credits: [] });
  assert.equal(r.empty, true);
  assert.equal(r.title, "Tidak ada riwayat kredit tercatat.");
  assert.equal(r.totals.facilities, 0);
  assert.equal(r.kol.now, null);
  assert.equal(r.path, "menabung");
  assert.equal(r.notes.length, 0);
});

test("semua lunas Kol 1: judul positif, jalur Menabung, tidak ada tindakan", () => {
  const lunas = EXAMPLE_CREDITS.filter((c) => c.status === "Paid Off").map((c) => ({ ...c, kol_terburuk: "1" }));
  const r = buildSlikReport({ ...input, credits: lunas });
  assert.equal(r.title, "Riwayat kredit lancar, tidak ada pinjaman yang perlu diselesaikan.");
  assert.equal(r.path, "menabung");
  assert.equal(r.totals.actionable, 0);
  assert.equal(r.totals.settle, 0);
  assert.equal(r.kol.now, 1);
  assert.equal(r.repayOrder.length, 0);
  assert.equal(r.notes.length, 0);
});

test("angka kosong tidak membuat NaN; fasilitas tersembunyi diabaikan; nama lembaga panjang utuh", () => {
  const long = "PT " + "Lembaga Keuangan Sangat Panjang ".repeat(6).trim();
  const r = buildSlikReport({ ...input, credits: [{ credit_id: "x", organisasi: long, status: "Active Facilities", kolektabilitas: "2" }, { ...EXAMPLE_CREDITS[3], is_visible: false }] });
  assert.equal(r.totals.facilities, 1);
  const f = r.facilities[0];
  assert.equal(f.pokok, 0);
  assert.equal(f.org, long);
  assert.equal(f.actionable, true, "Kol 2 perlu tindakan");
  assert.equal(f.plafon, null);
  assert.ok(Object.values(r.totals).every((v) => Number.isFinite(v)));
  assert.equal(rupiah(null), "-");
  assert.equal(dateId(null), "-");
});

test("40 fasilitas: semua terhitung dan urut menurut prioritas", () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ ...EXAMPLE_CREDITS[i % 7], credit_id: `m${i}` }));
  const r = buildSlikReport({ ...input, credits: many });
  assert.equal(r.totals.facilities, 40);
  assert.equal(r.facilities.length, 40);
  const firstClear = r.facilities.findIndex((f) => !f.actionable);
  assert.ok(r.facilities.slice(0, firstClear).every((f) => f.actionable) && r.facilities.slice(firstClear).every((f) => !f.actionable));
  assert.ok(r.facilities.slice(0, firstClear).every((f, i, a) => i === 0 || a[i - 1].statusKey === "hapus_buku" || f.statusKey !== "hapus_buku"));
});

test("total_outstanding yang tidak cocok dengan pokok + bunga + denda diberi catatan, bukan disembunyikan", () => {
  const odd = [{ ...EXAMPLE_CREDITS[5], total_outstanding: 999_999 }];
  const r = buildSlikReport({ ...input, credits: odd });
  assert.ok(r.notes.some((n) => /Selisihnya tidak sama dengan tunggakan bunga ditambah denda/.test(n)));
});
