import test from "node:test";
import assert from "node:assert/strict";
import { annuity, cashMonths, cashSummary, creditScore, maxPlafon, parseDates, profileScore, recurring, slikView } from "../lib/v4/bank-detail";

const today = "2026-12-03";

test("parseDates: ISO, DD/MM/YYYY, nama bulan, rentang", () => {
  assert.deepEqual(parseDates("2022-02-10 s.d. 2024-12-10"), ["2022-02-10", "2024-12-10"]);
  assert.deepEqual(parseDates("10/02/2022 - 10/12/2024"), ["2022-02-10", "2024-12-10"]);
  assert.deepEqual(parseDates("10 Feb 2022"), ["2022-02-10"]);
  assert.deepEqual(parseDates("Agustus 2025"), ["2025-08-01"]);
  assert.deepEqual(parseDates(null), []);
});

const credits = [
  { credit_id: "a", organisasi: "Bank A", jenis_kredit: "KTA", waktu_pinjam: "2022-02-10 - 2024-12-10", status: "Paid Off", kolektabilitas: "1", kol_terburuk: "1", plafon_awal: 30e6, baki_debit: 0 },
  { credit_id: "b", organisasi: "Leasing B", jenis_kredit: "Kendaraan", waktu_pinjam: "2023-03-20 - 2029-03-20", status: "Active", kolektabilitas: "1", kol_terburuk: "1", plafon_awal: 175e6, baki_debit: 100e6, estimasi_cicilan: 3e6 },
  { credit_id: "c", organisasi: "Bank C", jenis_kredit: "Kartu kredit", waktu_pinjam: "2024-06-10", status: "Active", kolektabilitas: "1", kol_terburuk: "5", tgl_kol_terburuk: "2025-08-01", plafon_awal: 20e6, baki_debit: 4e6 },
];

test("slikView: per tahun, kol per pinjaman hanya dari titik yang diketahui", () => {
  const v = slikView(credits, { kolektabilitas: "1", historical_worst_kol: "5", total_pinjaman_aktif: 104e6, estimasi_cicilan_berjalan: 4e6 }, today);
  assert.deepEqual(v.years, [2022, 2023, 2024, 2025, 2026]);
  assert.deepEqual(v.perYear.map((p) => p.active), [1, 2, 3, 2, 2]);
  assert.deepEqual(v.perYear.map((p) => p.newJt), [30, 175, 20, 0, 0]);
  const c = v.list.find((f) => f.id === "c")!;
  assert.equal(v.cell(c, 2023), null); // belum berjalan
  assert.equal(v.cell(c, 2024), "unknown"); // berjalan, kol tahun itu tidak diberikan sumber
  assert.equal(v.cell(c, 2025), 5);
  assert.equal(v.cell(c, 2026), 1);
  assert.equal(v.cell(v.list[0], 2023), 1); // kol terburuk 1 berarti selalu lancar
  assert.equal(v.worstFacility?.id, "c");
  assert.equal(v.activeCount, 2);
  assert.equal(v.npl, 0);
  assert.equal(v.grid[3][7], 5); // Agustus 2025
  assert.equal(v.grid[4][11], 1); // bulan berjalan: kol saat ini
  assert.equal(v.grid[4][5], 1); // fasilitas lain lancar diketahui
  assert.equal(v.gridPartial[4][5], true); // tetapi ada fasilitas berjalan tanpa kol bulan itu: bertanda sebagian
});

test("slikView tanpa fasilitas: NPL null, bukan nol", () => {
  const v = slikView([], {}, today);
  assert.equal(v.npl, null);
  assert.equal(v.activeTotal, null);
});

const tx = (date: string, amount: number, direction: "credit" | "debit", category = "other", balance: number | null = null, description = "trx") => ({ date, amount, direction, category, balance, description });

test("cashMonths: pindah buku sendiri dikeluarkan dari dana keluar; saldo terendah/rata-rata dari saldo harian", () => {
  const rows = [
    tx("2026-05-27", 12_500_000, "credit", "income", 20_000_000, "GAJI PT CONTOH 05"),
    tx("2026-05-28", 2_000_000, "debit", "saving", 18_000_000, "PINDAH BUKU"),
    tx("2026-05-30", 3_000_000, "debit", "daily_expense", 15_000_000),
    tx("2026-06-27", 12_500_000, "credit", "income", 27_500_000, "GAJI PT CONTOH 06"),
    tx("2026-06-28", 1_000_000, "debit", "unknown", 26_500_000),
  ];
  const m = cashMonths(rows, [{ month: "2026-04", incoming: 10e6, outgoing: 8e6, closing: 5e6 }]);
  assert.deepEqual(m.map((x) => x.month), ["2026-04", "2026-05", "2026-06"]);
  assert.equal(m[0].source, "dokumen");
  assert.equal(m[1].out, 3_000_000);
  assert.equal(m[1].own, 2_000_000);
  assert.equal(m[1].low, 15_000_000);
  assert.equal(m[2].check, 1);
  const s = cashSummary(m)!;
  assert.equal(s.months, 3);
  assert.equal(s.neverZero, true);
});

test("recurring: keterangan sama tanpa angka di minimal 3 bulan", () => {
  const rows = ["03", "04", "05"].map((mm) => tx(`2026-${mm}-27`, 12_500_000, "credit", "income", null, `GAJI PT CONTOH ${mm}/2026`));
  const r = recurring([...rows, tx("2026-05-02", 50_000, "debit", "other", null, "SEKALI")]);
  assert.equal(r.length, 1);
  assert.equal(r[0].monthly, 12_500_000);
  assert.equal(r[0].months, 3);
  assert.equal(r[0].direction, "Masuk");
});

test("creditScore: rata-rata berbobot hanya dari komponen terhitung", () => {
  const rows = [
    { key: "slik", weight: 20, score: null, contribution: null, reason: "draf" },
    { key: "dti", weight: 20, score: 50, contribution: 10, reason: "" },
    { key: "income_consistency", weight: 10, score: 100, contribution: 10, reason: "" },
  ];
  const c = creditScore(rows);
  assert.equal(c.score, 66.7);
  assert.equal(c.coverage, 60); // 30 dari 50 bobot yang ada
});

test("profileScore: cek belum tersambung tidak masuk penyebut", () => {
  const none = profileScore({});
  assert.equal(none.score, null);
  const p = profileScore({ address: { status: "done", summary: { home: { verdict: "match", band: "A" } } } });
  assert.equal(p.available, 10);
  assert.equal(p.earned, 10);
  assert.equal(p.score, 100);
});

test("annuity dan plafon maksimum", () => {
  assert.equal(Math.round(annuity(120_000_000, 10, 0)), 1_000_000);
  const inst = annuity(482_000_000, 14, 7);
  assert.ok(Math.abs(inst - 4_508_783) < 500); // sama dengan contoh mockup (Rp 482 jt, 14 th, 7%)
  const max = maxPlafon(21_000_000, 4_000_000, 40, 14, 7);
  assert.ok(Math.abs(annuity(max, 14, 7) + 4_000_000 - 8_400_000) < 10);
  assert.equal(maxPlafon(10_000_000, 5_000_000, 40, 14, 7), 0);
});

test("status perkawinan KTP dipakai skor bila profil kosong; isian profil tetap menang", async () => {
  const { maritalFromKtp } = await import("../lib/v4/simple-rac");
  const { emptyState, transition } = await import("../lib/v4/engine");
  assert.equal(maritalFromKtp("KAWIN"), "married");
  assert.equal(maritalFromKtp("BELUM KAWIN"), "single");
  assert.equal(maritalFromKtp("CERAI MATI"), "widowed");
  assert.equal(maritalFromKtp(""), null);
  const s = emptyState();
  const a = transition(s, { action: "rac-from-profile", data: { source_marital: "married" } } as any, "t", "organization_admin", "2026-12-04T05:00:00Z", "m1");
  assert.equal(a.scores.at(-1)?.inputs.marital, "married");
  const b = transition(s, { action: "rac-from-profile", data: { source_marital: "tidak-valid" } } as any, "t", "organization_admin", "2026-12-04T05:00:00Z", "m2");
  assert.ok(!b.scores.at(-1)?.inputs.marital);
});

test("profileScore: cek nomor HP mengisi kecocokan NIK dan usia nomor; tag 2 tidak diberi poin", () => {
  const p = profileScore({ phone: { status: "done", summary: { match: "match", tenureOnNikDays: 3089, tenureDays: 3089, registeredIdCount: 1 } } });
  assert.equal(p.available, 30);
  assert.equal(p.earned, 30);
  const h = profileScore({ phone: { status: "done", summary: { match: "historical", tenureOnNikDays: null, tenureDays: 900 } } });
  assert.equal(h.available, 0);
  assert.equal(h.score, null);
  const n = profileScore({ phone: { status: "done", summary: { match: "no_match", tenureOnNikDays: null } } });
  assert.equal(n.available, 20);
  assert.equal(n.earned, 0);
});

test("karakter debitur dari SLIK: peminjam berulang dan hapus buku = Buruk, riwayat bersih = Baik", async () => {
  const { slikCharacter } = await import("../lib/v4/slik-character");
  assert.equal(slikCharacter([], "2026-12-07").level, null);
  const clean = [{ credit_id: "a", organisasi: "Bank A", jenis_kredit: "KPR", waktu_pinjam: "2020-01-01 s.d. 2040-01-01", status: "Active", kolektabilitas: "1", kol_terburuk: "1", estimasi_cicilan: 2e6, baki_debit: 1 }];
  const g = slikCharacter(clean, "2026-12-07", 15e6);
  assert.equal(g.level, "good");
  const many = Array.from({ length: 12 }, (_, i) => ({ credit_id: "n" + i, organisasi: "Fintech " + i, jenis_kredit: "Cash Loan - Non Fintech (i.e. Banks)", waktu_pinjam: `2026-${String((i % 9) + 1).padStart(2, "0")}-05 s.d. 2027-06-05`, status: "Active Facilities", kolektabilitas: "1", kol_terburuk: "1", estimasi_cicilan: 1e6, baki_debit: 1e6 }));
  const w = slikCharacter(many, "2026-12-07", 10e6);
  assert.ok(["watch", "bad"].includes(w.level!), "pinjaman konsumtif menumpuk minimal Waspada: " + w.level);
  assert.ok(w.signals.some((x) => x.key === "new12" && x.points >= 2));
  const off = [...clean, { credit_id: "w", organisasi: "Fintech X", jenis_kredit: "Others", waktu_pinjam: "2022-09-05 s.d. 2023-05-28", status: "Written Off", kolektabilitas: "5", kol_terburuk: "5", tgl_kol_terburuk: "30 Nov 2026", baki_debit: 2_666_672 }];
  const b = slikCharacter(off, "2026-12-07");
  assert.equal(b.level, "bad");
  assert.ok(b.override);
});
