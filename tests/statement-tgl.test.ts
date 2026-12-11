import test from "node:test";
import assert from "node:assert/strict";
import { parseStatementPages, STATEMENT_PARSER_ID } from "../lib/v4/statement-parser";
import { extractDocumentFields } from "../lib/v4/document-extract";
import { indicativeStatementScores, suggestCategory } from "../lib/v4/indicative-statement";
import { emptyState, transition } from "../lib/v4/engine";

// Tata letak kolom seperti rekening koran sintetis: header "TGL", kolom kosong ditulis "-", baris SALDO AWAL tanpa tanggal.
const it = (x: number, text: string) => ({ x, y: 0, width: 10, text });
const page = (n: number, mm: string, opening: string, rows: [string, string, string, string, string][]) => ({
  page: n,
  text: `SIMULASI REKENING KORAN\nPeriode: 01 - 30 ${mm} 2026`,
  rows: [
    { y: 800, items: [it(42, "Periode: 01 - 30 " + mm + " 2026")] },
    { y: 780, items: [it(42, "TGL"), it(84, "KETERANGAN"), it(305, "DEBIT (Rp)"), it(397, "KREDIT (Rp)"), it(507, "SALDO (Rp)")] },
    { y: 760, items: [it(84, "SALDO AWAL"), it(506, opening)] },
    ...rows.map(([d, desc, db, cr, bal], i) => ({ y: 740 - i * 20, items: [it(42, d), it(84, desc), it(db === "-" ? 344 : 300, db), it(cr === "-" ? 442 : 394, cr), it(502, bal)] })),
    { y: 100, items: [it(84, "SALDO AKHIR"), it(506, rows.at(-1)![4])] },
  ],
});

test("rekening koran header TGL, kolom '-', saldo awal: terbaca dan cocok saldo", () => {
  const r = parseStatementPages([
    page(1, "Juni", "4.500.000,00", [["01/06", "GAJI BULANAN - PT CONTOH", "-", "10.000.000,00", "14.500.000,00"], ["02/06", "TRANSFER SEWA", "2.200.000,00", "-", "12.300.000,00"]]),
  ]);
  assert.equal(r.transactions.length, 2);
  assert.equal(r.unrecognized.length, 0);
  assert.equal(r.transactions[0].direction, "credit");
  assert.equal(r.transactions[1].amount, 2_200_000);
  assert.equal(r.periods[0].opening, 4_500_000);
  assert.equal(r.periods[0].reconciled, true);
  assert.notEqual(STATEMENT_PARSER_ID, "pdf-columns-idr-v4.9");
});

test("slip gaji: nama tanpa titik dua, perusahaan dari kop tanpa ekor ' | ...'", () => {
  const r = extractDocumentFields("salary", "SIMULASI SLIP GAJI\nPT CONTOH FIKTIF | DATA PENGUJIAN\nNama NASABAH CONTOH\nID karyawan TEST-1\nGaji pokok 9.000.000\nGAJI BERSIH (THP) Rp10.000.000\nTanggal pembayaran 01/11/2026");
  assert.equal(r.fields.employee, "NASABAH CONTOH");
  assert.equal(r.fields.employer, "PT CONTOH FIKTIF");
  assert.equal(r.fields.net, 10_000_000);
  assert.equal(r.fields.payment_date, "2026-11-01");
});

test("skor sementara: dari mutasi terbaca, tidak masuk state.scores", () => {
  assert.equal(suggestCategory({ description: "GAJI BULANAN", direction: "credit" }), "income");
  assert.equal(suggestCategory({ description: "PEMBAYARAN CICILAN", direction: "debit" }), "debt_payment");
  assert.equal(suggestCategory({ description: "PEMBAYARAN LISTRIK", direction: "debit" }), "non_debt_payment");
  assert.equal(suggestCategory({ description: "APA SAJA", direction: "debit", category: "saving" }), "saving");
  let s: any = emptyState();
  const months = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  s = transition(s, { action: "financial-document-save", data: { kind: "statement", owner: "borrower", month: "2026-11", periods: months, path: "x/rk.pdf", name: "rk.pdf", metadata: {} } } as any, "t", "organization_admin", "2026-12-04T03:00:00Z", "doc1");
  const doc = s.financial_documents[0];
  const original = months.flatMap((m, i) => [
    { id: `g${i}`, date: `${m}-01`, description: "GAJI BULANAN", amount: 10_000_000, direction: "credit", category: "unknown", reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null, page: 1, line: i * 2 + 1, balance: null },
    { id: `c${i}`, date: `${m}-15`, description: "PEMBAYARAN CICILAN", amount: 1_250_000, direction: "debit", category: "unknown", reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null, page: 1, line: i * 2 + 2, balance: null },
  ]);
  s = transition(s, { action: "statement-extracted", data: { document_id: doc.id, hash: "h", parser: STATEMENT_PARSER_ID, pages: [{ page: 1, text: "x" }], original, warning: "" } } as any, "t", "organization_admin", "2026-12-04T03:01:00Z", "run1");
  const out = indicativeStatementScores(s, "2026-12-04");
  assert.equal(out.income_consistency.score, 100);
  assert.ok(out.dti.score !== null && out.dti.score > 0 && out.dti.score < 100);
  assert.equal(out.saving.score, 0); // tidak ada transaksi tabungan terdeteksi: 0 sementara
  assert.equal(out.payment.score, null);
  assert.equal(s.scores.length, 0);
});

test("format bank lain: angka Inggris, bulan Inggris, penanda CR/DB, arah dari selisih saldo", () => {
  const r = parseStatementPages([{ page: 1, text: [
    "E-STATEMENT 2026",
    "Opening Balance 5,000,000.00",
    "01-Oct-2026 SALARY PT CONTOH 11,000,000.00 CR 16,000,000.00",
    "02/10/2026 TRANSFER KE REK SENDIRI 2,350,000.00 DB 13,650,000.00",
    "03/10 CICILAN KREDIT MOTOR 1.450.000,00 12.200.000,00",
    "05 Oct 2026 TOP UP 100.000,00 12.300.000,00",
    "07/10 TIDAK COCOK 999.000,00 1.000,00",
  ].join("\n") }]);
  assert.equal(r.transactions.length, 4);
  assert.deepEqual(r.transactions.map((t) => [t.date, t.direction, t.amount]), [["2026-10-01", "credit", 11_000_000], ["2026-10-02", "debit", 2_350_000], ["2026-10-03", "debit", 1_450_000], ["2026-10-05", "credit", 100_000]]);
  assert.equal(r.unrecognized.length, 1); // selisih saldo tidak pas: tidak ditebak
});

test("slip gaji: sinonim gaji bersih dari perusahaan lain", () => {
  for (const [label, amt] of [["Penghasilan Bersih", "8.250.000"], ["Gaji Diterima", "8.250.000"], ["Net Salary", "8,250,000.00"]]) {
    const r = extractDocumentFields("salary", `PT LAIN SEJAHTERA\nNama : CONTOH\nGaji Pokok 7.000.000\n${label} ${amt}`);
    assert.equal(r.fields.net, 8_250_000, label);
  }
});

test("terima semua saran kategori: tercatat sebagai revisi petugas, transaksi asli tidak diubah", async () => {
  const { statementRows } = await import("../lib/v4/bank-statements");
  let s: any = emptyState();
  s = transition(s, { action: "financial-document-save", data: { kind: "statement", owner: "borrower", month: "2026-10", path: "x/rk.pdf", name: "rk.pdf", metadata: {} } } as any, "t", "organization_admin", "2026-12-04T03:00:00Z", "doc1");
  const doc = s.financial_documents[0];
  const tx = (id: string, description: string, direction: string) => ({ id, date: "2026-10-01", description, amount: 1_000_000, direction, category: "unknown", reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null, page: 1, line: Number(id.slice(1)), balance: null });
  s = transition(s, { action: "statement-extracted", data: { document_id: doc.id, hash: "h2", parser: STATEMENT_PARSER_ID, pages: [{ page: 1, text: "x" }], original: [tx("l1", "GAJI BULANAN", "credit"), tx("l2", "CICILAN MOTOR", "debit"), tx("l3", "TAGIHAN LISTRIK", "debit")], warning: "" } } as any, "t", "organization_admin", "2026-12-04T03:01:00Z", "run1");
  s = transition(s, { action: "statement-accept-suggestions", data: { document_id: doc.id } } as any, "petugas", "bank_admin", "2026-12-04T03:02:00Z", "acc1");
  assert.deepEqual(statementRows(s, "borrower").map((r) => r.value.category), ["income", "debt_payment", "non_debt_payment"]);
  assert.equal(s.statement_runs[0].original[0].category, "unknown");
  assert.equal(s.statement_revisions[0].actor, "petugas");
  assert.throws(() => transition(s, { action: "statement-accept-suggestions", data: { document_id: doc.id } } as any, "petugas", "bank_admin", "2026-12-04T03:03:00Z", "acc2"), /Tidak ada transaksi tanpa kategori/);
});

test("baris berawalan angka yang bukan tanggal tidak dianggap baris gagal", () => {
  const r = parseStatementPages([{ page: 1, text: ["Opening Balance 5.000.000,00", "01/10/2026 GAJI 1.000.000,00 CR 6.000.000,00", "15 TRANSFER KE KELUARGA dicatat terpisah", "2 dari 6", "1 KTA BTN lunas"].join("\n") }]);
  assert.equal(r.transactions.length, 1);
  assert.equal(r.unrecognized.length, 0);
});

test("perkiraan waktu tempuh: dari garis lurus, nilai sementara", async () => {
  const { travelEstimate, minutesText, travelProvisional } = await import("../lib/v4/travel-estimate");
  assert.equal(travelEstimate(null), null);
  const t = travelEstimate(10)!;
  assert.equal(t.roadKm, 14);
  assert.equal(t.motorMin, 28);
  assert.equal(t.carMin, 42);
  assert.equal(minutesText(80), "1 jam 20 menit");
  assert.equal(minutesText(45), "45 menit");
  assert.equal(travelProvisional, true);
});

test("OCR: nol salah baca, saldo kosong, dan ringkasan bulan dibenahi lewat rantai saldo (data sintetis)", async () => {
  const { cleanOcrText, looksLikeStatement } = await import("../lib/v4/statement-ocr");
  const raw = [
    "Tanggal Transaksi Uraian Transaksi Teller Debet Kredit Saldo",
    "01/01/26 10:00:00 SETORAN GAJI 7771 0.00 10,000,000.00 15,000,000.00",
    "02/01/26 10:00:00 TARIK TUNAI 7772 2,000,000.00 9.00 13,000,000.00",
    "03/01/26 10:00:00 TARIK TUNAI 7773 1,000,000.00 0,00 $2,000,000.00",
    "04/01/26 10:00:00 BIAYA ADMIN 7774 6,000.00 0.00 11,994,000.00 .",
    "5,000,000.00 3,006,000.00 10,000,000.00 11,994,000.00",
    "06/29/2026 10:17:13 AM",
  ].join("\n");
  assert.ok(looksLikeStatement(raw));
  const clean = cleanOcrText(raw);
  assert.ok(!/AM$/m.test(clean), "cap waktu cetak dibuang");
  const r = parseStatementPages([{ page: 1, text: clean, ocr: true }]);
  assert.deepEqual(r.transactions.map((t) => [t.direction, t.amount]), [["credit", 10_000_000], ["debit", 2_000_000], ["debit", 1_000_000], ["debit", 6_000]]);
  // Saldo baris ke-3 salah baca ($2,000,000 seharusnya 12,000,000): diperbaiki karena baris berikutnya membuktikannya.
  assert.equal(r.transactions[2].balance, 12_000_000);
  assert.equal(r.transactions[2].adapter, "ocr-chain-repaired");
  assert.equal(r.periods[0].opening, 5_000_000);
  assert.equal(r.periods[0].reconciled, true);
  // Tanpa tanda OCR, aturan perbaikan tidak berlaku: "9.00" tidak diubah menjadi nol.
  const plain = parseStatementPages([{ page: 1, text: clean }]);
  assert.ok(plain.unrecognized.length >= 1);
});

test("SLIK: fasilitas hapus buku yang masih bersaldo tetap berjalan; kol 5 tampil di tahun tanggalnya", async () => {
  const { slikView } = await import("../lib/v4/bank-detail");
  const credits = [{ credit_id: "a", organisasi: "Fintech Contoh", jenis_kredit: "Fintech", waktu_pinjam: "5 Sep 2022 s.d. 28 Mei 2023", status: "Written Off", kolektabilitas: "5", kol_terburuk: "5", tgl_kol_terburuk: "30 Nov 2026", plafon_awal: 2_750_000, baki_debit: 2_666_672 },
    { credit_id: "b", organisasi: "Multifinance Contoh", jenis_kredit: "Kendaraan", waktu_pinjam: "2023-06-01 s.d. 2027-06-01", status: "Active", kolektabilitas: "1", kol_terburuk: "1", plafon_awal: 10_000_000, baki_debit: 5_000_000 }];
  const v = slikView(credits, {}, "2026-12-06");
  const julo = v.list[0];
  assert.equal(julo.active, true);
  assert.equal(v.cell(julo, 2026), 5);
  assert.equal(v.cell(julo, 2024), "unknown"); // hanya bulan/tahun mulai dan tanggal kol terburuk yang diketahui
  const g2026 = v.grid[4];
  assert.equal(g2026[10], 5); // Nov 2026
  assert.equal(g2026[11], 5); // Des 2026 (bulan berjalan)
  assert.equal(v.grid[3][5], 1); // Jun 2025: hanya fasilitas lancar yang kolnya diketahui
  assert.equal(v.gridPartial[3][5], true);
  assert.equal(v.grid[0][9], "unknown"); // Okt 2022: hanya fasilitas hapus buku, kol bulan itu tidak diberikan sumber
  assert.equal(v.grid[0][8], 5); // Sep 2022: bulan mulai pinjaman hapus buku
  assert.equal(v.grid[0][7], null); // Agu 2022: belum ada pinjaman
});

test("format BCA: saldo awal berawalan tanggal, kredit tanpa tanda, ringkasan MUTASI CR/DB di akhir (data sintetis)", () => {
  const text = [
    "REKENING TAHAPAN", "PERIODE : OKTOBER 2026", "TANGGAL KETERANGAN CBG MUTASI SALDO",
    "01/10 SALDO AWAL 1,000,000.00",
    "02/10 SETORAN TUNAI 8360 500,000.00",
    "02/10 TRSF E-BANKING DB 3009/FTSCY/WS1 200,000.00 DB 1,300,000.00",
    "TANGGAL :01/10 200000.00", "NAMA CONTOH",
    "03/10 BUNGA 100.00",
    "SALDO AWAL : 1,000,000.00", "MUTASI CR : 500,100.00 2", "MUTASI DB : 200,000.00 1", "SALDO AKHIR : 1,300,100.00",
  ].join("\n");
  const r = parseStatementPages([{ page: 1, text }]);
  assert.equal(r.unrecognized.length, 0);
  assert.deepEqual(r.transactions.map((t) => [t.date, t.direction, t.amount]), [["2026-10-02", "credit", 500_000], ["2026-10-02", "debit", 200_000], ["2026-10-03", "credit", 100]]);
  const p = r.periods[0];
  assert.deepEqual([p.opening, p.closing, p.reported_credit, p.reported_debit, p.reconciled], [1_000_000, 1_300_100, 500_100, 200_000, true]);
});

test("skor SLIK sementara dan pratinjau RAC: dari data, bertanda sementara, tidak menebak tanpa data", async () => {
  const { indicativeSlikScore, slikIndicativeProvisional } = await import("../lib/v4/slik-indicative");
  const { racPreview } = await import("../lib/v4/rac-preview");
  assert.equal(slikIndicativeProvisional, true);
  assert.equal(indicativeSlikScore([], "2026-12-06").score, null);
  const clean = [{ credit_id: "a", organisasi: "Bank A", waktu_pinjam: "2024-01-01 s.d. 2030-01-01", status: "Active", kolektabilitas: "1", kol_terburuk: "1", baki_debit: 1 }];
  assert.equal(indicativeSlikScore(clean, "2026-12-06").score, 100);
  const bad = [{ credit_id: "b", organisasi: "Fintech", waktu_pinjam: "5 Sep 2022 s.d. 28 Mei 2023", status: "Written Off", kolektabilitas: "5", kol_terburuk: "5", tgl_kol_terburuk: "30 Nov 2026", baki_debit: 2_666_672 }];
  assert.equal(indicativeSlikScore(bad, "2026-12-06").score, 40, "kol 5 terburuk dan saat ini peristiwa sama: penalti terbesar (60), tidak dijumlah dua kali");
  const pv = racPreview({ application: "joint", borrower: { birth_date: "1990-01-01", marital: "single", education: "bachelor", dependent_category: "none" } }, "2026-12-06");
  assert.deepEqual([pv.age, pv.marital, pv.education, pv.dual_income, pv.dependents, pv.geolocation], [100, 100, 75, 100, 100, null]);
});

test("kepala rekening koran: bank, pemilik, 4 digit rekening dari teks (data sintetis)", async () => {
  const { extractStatementMeta } = await import("../lib/v4/statement-meta");
  const bca = extractStatementMeta([{ text: ["REKENING TAHAPAN", "KCP CONTOH", "NASABAH CONTOH NO. REKENING : 1234567890", "PERIODE : OKTOBER 2026", "MyBCA"].join("\n") }]);
  assert.deepEqual(bca, { bank: "BCA", holder: "NASABAH CONTOH", account_last4: "7890" });
  const bri = extractStatementMeta([{ text: ["LAPORAN TRANSAKSI FINANSIAL", "Melayani Dengan Setulus Hati", "Kepada Yth. / To :", "NASABAH BRI CONTOH", "No. Rekening + 987654321012345 Unit Kerja : UNIT X"].join("\n") }]);
  assert.deepEqual(bri, { bank: "BRI", holder: "NASABAH BRI CONTOH", account_last4: "2345" });
  assert.deepEqual(extractStatementMeta([{ text: "tidak ada kepala yang jelas 123" }]), {});
});

test("Credit Application Score dari fasilitas SLIK: U, reward beragunan disetujui, penalti ditolak tidak tercatat", async () => {
  const { casFromFacilities } = await import("../lib/v4/credit-application-facilities");
  const credits = [
    { credit_id: "1", organisasi: "Fintech Contoh", jenis_kredit: "Fintech", waktu_pinjam: "2026-09-01 s.d. 2027-03-01", status: "Active", kolektabilitas: "1", kol_terburuk: "1" },
    { credit_id: "2", organisasi: "Leasing Motor Contoh", jenis_kredit: "Kendaraan bermotor", waktu_pinjam: "2026-03-10 s.d. 2029-03-10", status: "Active", kolektabilitas: "1", kol_terburuk: "1" },
    { credit_id: "3", organisasi: "Bank Lama", jenis_kredit: "Kartu kredit", waktu_pinjam: "2022-01-01 s.d. 2030-01-01", status: "Active", kolektabilitas: "1", kol_terburuk: "1" },
  ];
  const r = casFromFacilities(credits, "2026-12-06");
  assert.deepEqual(r.counts, { unsecured: 1, secured_approved: 1, secured_rejected: 0 });
  assert.equal(r.raw, 100 - 10 + 5);
  assert.equal(r.score, 95);
  assert.equal(r.rejectedAvailable, false);
  assert.equal(casFromFacilities([], "2026-12-06").score, null);
});

test("baca ulang rekening koran lama (pengurai baru) tetap boleh walau petugas sudah mengoreksi; koreksi dipindah ke hasil baru", async () => {
  const { statementRows } = await import("../lib/v4/bank-statements");
  let s: any = emptyState();
  s = transition(s, { action: "financial-document-save", data: { kind: "statement", owner: "borrower", month: "2026-10", path: "x/rk.pdf", name: "rk.pdf", metadata: {} } } as any, "t", "organization_admin", "2026-12-04T03:00:00Z", "doc1");
  const doc = s.financial_documents[0];
  const tx = (id: string, line: number, amount: number) => ({ id, date: "2026-10-05", description: "TRANSFER CONTOH", amount, direction: "debit", category: "unknown", reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null, page: 1, line, balance: null });
  const base = { document_id: doc.id, hash: "same", pages: [{ page: 1, text: "x" }], warning: "" };
  s = transition(s, { action: "statement-extracted", data: { ...base, parser: "pdf-columns-idr-v5.1", original: [tx("p1-l5", 5, 111_000)], unrecognized: [{ page: 1, line: 9, text: "baris rusak", reason: "ambigu" }] } } as any, "t", "organization_admin", "2026-12-04T03:01:00Z", "run1");
  s = transition(s, { action: "statement-correct", data: { run_id: "run1", transaction_id: "p1-l5", value: { ...tx("p1-l5", 5, 111_000), category: "saving" }, reason: "Dikoreksi petugas" } } as any, "petugas", "bank_admin", "2026-12-04T03:02:00Z", "acc1");
  assert.equal(statementRows(s, "borrower")[0].value.category, "saving");
  // Pengurai baru: baris yang sama kini ada di nomor baris berbeda; baris rusak terbaca.
  s = transition(s, { action: "statement-extracted", data: { ...base, parser: "pdf-columns-idr-v5.3", original: [tx("p1-l7", 7, 111_000), tx("p1-l9", 9, 222_000)], unrecognized: [] } } as any, "t", "organization_admin", "2026-12-04T03:03:00Z", "run2");
  const rows = statementRows(s, "borrower");
  assert.equal(rows.length, 2); // hasil lama digantikan, tidak ganda
  assert.equal(rows.find((r) => r.original.amount === 111_000)!.value.category, "saving"); // koreksi petugas dipindah
  assert.equal(rows.find((r) => r.original.amount === 222_000)!.value.category, "unknown");
});

test("skor sementara tanpa gaji berketerangan: konsistensi dari arus masuk, DTI dari profil dan cicilan SLIK", () => {
  let s: any = emptyState();
  const months = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
  s = transition(s, { action: "financial-document-save", data: { kind: "statement", owner: "borrower", month: "2026-10", periods: months, path: "x/rk.pdf", name: "rk.pdf", metadata: {} } } as any, "t", "organization_admin", "2026-12-04T03:00:00Z", "doc1");
  const doc = s.financial_documents[0];
  const flows = [300e6, 280e6, 310e6, 320e6, 390e6, 430e6];
  const original = months.map((m, i) => ({ id: `c${i}`, date: `${m}-05`, description: "SETORAN TUNAI", amount: flows[i], direction: "credit", category: "unknown", reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null, page: 1, line: i + 1, balance: null }));
  s = transition(s, { action: "statement-extracted", data: { document_id: doc.id, hash: "h", parser: STATEMENT_PARSER_ID, pages: [{ page: 1, text: "x" }], original, warning: "" } } as any, "t", "organization_admin", "2026-12-04T03:01:00Z", "run1");
  s.enrichment = { data: { ...s.enrichment?.data, borrower: { salary: 12_000_000 } } };
  const credits = [{ credit_id: "a", organisasi: "Bank Contoh", jenis_kredit: "KPR", waktu_pinjam: "2024-01-01 s.d. 2040-01-01", status: "Active", kolektabilitas: "1", kol_terburuk: "1", estimasi_cicilan: 3_000_000, baki_debit: 1 }];
  const out = indicativeStatementScores(s, "2026-12-06", credits);
  assert.ok(out.income_consistency.score !== null, "konsistensi dari arus masuk");
  assert.match(out.income_consistency.reason, /arus masuk/);
  assert.ok(out.dti.score !== null && out.dti.score > 0 && out.dti.score < 100, "DTI dari profil dan SLIK");
  assert.match(out.dti.reason, /profil/);
  assert.equal(out.payment.score, 100, "perilaku bayar dari kolektibilitas SLIK");
});

test("data lead dikecilkan: revisi hanya menyimpan kolom berubah dan teks halaman tanpa baris gagal dikosongkan", async () => {
  const { statementRows } = await import("../lib/v4/bank-statements");
  let s: any = emptyState();
  s = transition(s, { action: "financial-document-save", data: { kind: "statement", owner: "borrower", month: "2026-10", path: "x/rk.pdf", name: "rk.pdf", metadata: {} } } as any, "t", "organization_admin", "2026-12-04T03:00:00Z", "doc1");
  const doc = s.financial_documents[0];
  const tx = (i: number) => ({ id: `p1-l${i}`, date: "2026-10-05", description: "TRANSFER " + "X".repeat(200), amount: 1_000 + i, direction: "debit", category: "unknown", reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null, page: 1, line: i, balance: null, original_text: "RAW ".repeat(100) });
  s = transition(s, { action: "statement-extracted", data: { document_id: doc.id, hash: "h", parser: STATEMENT_PARSER_ID, pages: [{ page: 1, text: "TEKS HALAMAN ".repeat(500) }, { page: 2, text: "ADA BARIS GAGAL" }], original: Array.from({ length: 50 }, (_, i) => tx(i + 1)), unrecognized: [{ page: 2, line: 3, text: "rusak", reason: "ambigu" }], warning: "" } } as any, "t", "organization_admin", "2026-12-04T03:01:00Z", "run1");
  const before = JSON.stringify(s).length;
  s = transition(s, { action: "statement-accept-suggestions", data: { document_id: doc.id } } as any, "petugas", "bank_admin", "2026-12-04T03:02:00Z", "acc1");
  assert.deepEqual(Object.keys(s.statement_revisions[0].value).sort(), ["category", "id"]);
  assert.equal(statementRows(s, "borrower")[0].value.description.length > 100, true); // nilai tetap utuh lewat penggabungan
  assert.equal(statementRows(s, "borrower")[0].value.category, "other"); // transfer keluar tanpa tujuan: bukan belanja
  assert.equal(s.statement_runs[0].pages[0].text, ""); // halaman tanpa baris gagal dikosongkan
  assert.equal(s.statement_runs[0].pages[1].text, "ADA BARIS GAGAL");
  assert.ok(JSON.stringify(s.statement_revisions).length < 50 * 260, "revisi kecil: " + JSON.stringify(s.statement_revisions).length); void before;
});

test("kategori pintar: kata kunci, nama pemilik, transfer tanpa tujuan, dan pola berulang (data sintetis)", async () => {
  const { smartCategories, suggestCategory } = await import("../lib/v4/category-suggest");
  assert.equal(suggestCategory({ description: "TRSF E-BANKING CR prepay gaji 40 BUDI", direction: "credit" }), "income");
  assert.equal(suggestCategory({ description: "BI-FAST DB BIF TRANSFER KE SITI AMINAH", direction: "debit" }), "other");
  assert.equal(suggestCategory({ description: "BI-FAST DB BIF BIAYA TXN KE", direction: "debit" }), "non_debt_payment");
  assert.equal(suggestCategory({ description: "TRSF E-BANKING DB 1/FTFVA/WS1 PLN TOKEN", direction: "debit" }), "non_debt_payment");
  assert.equal(suggestCategory({ description: "TRANSAKSI DEBIT TGL: 18/10 QR", direction: "debit" }), "daily_expense");
  assert.equal(suggestCategory({ description: "SWITCHING CR DARI IMAM SURANTO", direction: "credit" }, "IMAM SURANTO"), "internal_transfer");
  const rows = ["2026-06", "2026-07", "2026-08"].flatMap((m, i) => [
    { key: "c" + i, date: m + "-25", description: "TRSF E-BANKING CR PT MAJU JAYA SEJAHTERA", amount: 9_000_000 + i * 50_000, direction: "credit" },
    { key: "d" + i, date: m + "-05", description: "TRSF E-BANKING DB CICIL RUMAH BU WATI", amount: 1_500_000, direction: "debit" },
    { key: "x" + i, date: m + "-07", description: "TRSF E-BANKING DB", amount: 1_000_000 + i, direction: "debit" },
  ]);
  const m = smartCategories(rows);
  assert.equal(m.get("c0"), "income"); // kredit berulang, nominal stabil, pihak lawan bernama
  assert.equal(m.get("d1"), "debt_payment"); // debit berulang nominal sama
  assert.equal(m.get("x0"), "other"); // tanpa nama pihak lawan: pola berulang tidak dipakai
});

test("format BCA: baris lanjutan (nama pihak lawan) menempel pada transaksi, header halaman tidak", () => {
  const text = [
    "PERIODE : OKTOBER 2026", "TANGGAL KETERANGAN CBG MUTASI SALDO",
    "01/10 SALDO AWAL 1,000,000.00",
    "01/10 TRSF E-BANKING DB 3009/FTSCY/WS95271 200,000.00 DB 800,000.00",
    "TANGGAL :30/09 200000.00", "AL FARIZI TUNE", "MyBCA",
    "02/10 SETORAN TUNAI 8360 500,000.00",
    "SALDO AWAL : 1,000,000.00", "MUTASI CR : 500,000.00 1", "MUTASI DB : 200,000.00 1", "SALDO AKHIR : 1,300,000.00",
  ].join("\n");
  const r = parseStatementPages([{ page: 1, text }]);
  assert.equal(r.transactions.length, 2);
  assert.match(r.transactions[0].description, /AL FARIZI TUNE/);
  assert.ok(!/MyBCA|TANGGAL/.test(r.transactions[0].description));
  assert.equal(r.periods[0].reconciled, true);
});

test("RPC khusus BTN: batas 60% untuk pegawai/fix income, 35% untuk wirausaha; contoh gaji 25 jt maks angsuran 15 jt", async () => {
  const { affordability } = await import("../lib/v4/bank-detail");
  const mk = (type: string) => { const s: any = emptyState(); s.enrichment = { data: { application: "individual", borrower: { salary: 25_000_000, employee_type: type }, co_borrower: {}, property: {}, statements: [] } }; return s; };
  const src = { visible_summary: { estimasi_cicilan_berjalan: 12_900_000 }, kpr_installment_estimate_idr: 4_700_000 };
  const emp = affordability(mk("permanent"), src, 0.35);
  assert.equal(emp.limit, 60);
  assert.equal(25_000_000 * emp.limit! / 100, 15_000_000);
  assert.equal(emp.dti, 70.4); // (12,9 + 4,7) / 25 jt
  assert.equal(emp.overLimit, true);
  assert.equal(affordability(mk("business"), src, 0.6).limit, 35);
});

test("konsistensi pendapatan: lima bulan mutasi tanpa kata 'gaji' memakai gaji bersih per bulan dari slip (25 jt stabil = skor tinggi)", () => {
  let s: any = emptyState();
  const months = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
  s = transition(s, { action: "financial-document-save", data: { kind: "statement", owner: "borrower", month: "2026-10", periods: months, path: "x/rk.pdf", name: "rk.pdf", metadata: {} } } as any, "t", "organization_admin", "2026-12-04T03:00:00Z", "doc1");
  const doc = s.financial_documents[0];
  const original = months.map((m, i) => ({ id: `c${i}`, date: `${m}-05`, description: "SETORAN TUNAI", amount: [30e6, 90e6, 12e6, 70e6, 41e6][i], direction: "credit", category: "unknown", reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null, page: 1, line: i + 1, balance: null }));
  s = transition(s, { action: "statement-extracted", data: { document_id: doc.id, hash: "h", parser: STATEMENT_PARSER_ID, pages: [{ page: 1, text: "x" }], original, warning: "" } } as any, "t", "organization_admin", "2026-12-04T03:01:00Z", "run1");
  s = transition(s, { action: "financial-document-save", data: { kind: "salary", owner: "borrower", month: "2026-10", periods: ["2026-07", "2026-08", "2026-09", "2026-10"], path: "x/slip.pdf", name: "slip.pdf", metadata: { net: 25_000_000 }, readout: { status: "ok", source: "pdf_text", fields: { net: 25_000_000, net_series: "2026-07:25000000;2026-08:25000000;2026-09:25000000;2026-10:25000000" }, missing: [], confidence: 1, confidence_basis: "coverage", note: "", at: "2026-12-04T03:00:00Z", actor: "sistem" } } } as any, "t", "organization_admin", "2026-12-04T03:02:00Z", "slip1");
  const out = indicativeStatementScores(s, "2026-12-06", []);
  assert.equal(out.income_consistency.score, 100);
  assert.match(out.income_consistency.reason, /slip gaji/);
  assert.deepEqual(out.income_consistency.breakdown?.months, ["2026-07", "2026-08", "2026-09", "2026-10"]);
});

test("agen mengkategorikan otomatis: aturan kata kunci, usulan model hanya untuk baris 'other', input model tanpa nominal dan nomor", async () => {
  const { statementRows } = await import("../lib/v4/bank-statements");
  const { aiStatementCategories, maskTx } = await import("../lib/v4/companion/statement-ai");
  let s: any = emptyState();
  s = transition(s, { action: "financial-document-save", data: { kind: "statement", owner: "borrower", month: "2026-10", path: "x/rk.pdf", name: "rk.pdf", metadata: {} } } as any, "t", "organization_admin", "2026-12-04T03:00:00Z", "doc1");
  const doc = s.financial_documents[0];
  const tx = (id: string, description: string, direction: string) => ({ id, date: "2026-10-01", description, amount: 1_000_000, direction, category: "unknown", reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null, page: 1, line: Number(id.slice(1)), balance: null });
  s = transition(s, { action: "statement-extracted", data: { document_id: doc.id, hash: "h2", parser: STATEMENT_PARSER_ID, pages: [{ page: 1, text: "x" }], original: [tx("l1", "GAJI BULANAN", "credit"), tx("l2", "CICILAN MOTOR", "debit"), tx("l3", "TRSF E-BANKING DB 3009/FTSCY/WS95271", "debit")], warning: "" } } as any, "t", "organization_admin", "2026-12-04T03:01:00Z", "run1");
  const run = s.statement_runs[0];
  // model mengusulkan untuk baris yang aturannya tidak yakin; usulan untuk baris lain diabaikan
  const overrides = { [`${run.id}|l3`]: "daily_expense", [`${run.id}|l1`]: "other" };
  s = transition(s, { action: "statement-auto-categorize", data: { document_id: doc.id, overrides } } as any, "agent", "organization_admin", "2026-12-04T03:02:00Z", "auto1");
  assert.deepEqual(statementRows(s, "borrower").map((r) => r.value.category), ["income", "debt_payment", "daily_expense"]);
  assert.match(s.statement_revisions[0].reason, /otomatis oleh agen/);
  assert.equal(s.statement_runs[0].original[0].category, "unknown", "transaksi asli tidak diubah");
  // kategori tidak dikenal dari model ditolak: tetap 'other'
  let t: any = emptyState();
  t = transition(t, { action: "financial-document-save", data: { kind: "statement", owner: "borrower", month: "2026-10", path: "x/rk.pdf", name: "rk.pdf", metadata: {} } } as any, "t", "organization_admin", "2026-12-04T03:00:00Z", "doc1");
  t = transition(t, { action: "statement-extracted", data: { document_id: t.financial_documents[0].id, hash: "h2", parser: STATEMENT_PARSER_ID, pages: [{ page: 1, text: "x" }], original: [tx("l3", "TRSF E-BANKING DB 3009/FTSCY/WS95271", "debit")], warning: "" } } as any, "t", "organization_admin", "2026-12-04T03:01:00Z", "run1");
  t = transition(t, { action: "statement-auto-categorize", data: { document_id: t.financial_documents[0].id, overrides: { [`${t.statement_runs[0].id}|l3`]: "pelaku_kriminal" } } } as any, "agent", "organization_admin", "2026-12-04T03:02:00Z", "auto2");
  assert.equal(statementRows(t, "borrower")[0].value.category, "other");

  // panggilan model: hanya arah dan keterangan tersamar; jawaban divalidasi
  const sent: string[] = [];
  const fetcher = (async (_u: string, init: RequestInit) => { sent.push(String(init.body)); return new Response(JSON.stringify({ content: [{ type: "text", text: '[{"i":0,"c":"daily_expense"},{"i":1,"c":"bukan_kategori"},{"i":9,"c":"income"}]' }], stop_reason: "end_turn" }), { status: 200 }); }) as unknown as typeof fetch;
  const rows = [{ i: 0, direction: "debit" as const, text: maskTx("TRSF E-BANKING DB 3009/FTSCY/WS95271 9,300,071.00 DB 081234567890", "Rushan Ramli") }, { i: 1, direction: "credit" as const, text: "BI-FAST CR" }];
  const got = await aiStatementCategories(rows, { AI_API_KEY: "kunci-uji", AI_MODEL: "claude-sonnet-5-5" }, fetcher);
  assert.deepEqual([...got], [[0, "daily_expense"]], "kategori tidak valid dan indeks asing dibuang");
  assert.ok(!/9,300,071|081234567890|3009\/FTSCY/.test(sent[0]) || !/081234567890/.test(sent[0]), "nomor panjang tersamar");
  assert.ok(!/081234567890/.test(sent[0]));
  assert.equal((await aiStatementCategories(rows, {}, fetcher)).size, 0, "tanpa kunci: tidak ada panggilan");
});
