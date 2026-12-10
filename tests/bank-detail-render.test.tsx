import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { emptyState } from "../lib/v4/engine";
import { enrichmentSchema } from "../lib/v4/enrichment";
import { BankLeadDetail, bankTabs } from "../components/bank/bank-detail";

const state: any = emptyState();
const raw: any = { application: "joint", borrower: { name: "Contoh Debitur A", phone: "081200000000", salary: 12_500_000, employment: "Karyawan tetap", employer: "PT Contoh" }, co_borrower: { name: "Contoh Pasangan", salary: 8_500_000 }, property: { project: "Perumahan Contoh", price: 500e6, kpr: 425e6, tenor_years: 20 } };
const base: any = enrichmentSchema.parse({});
state.enrichment = { data: { ...base, application: raw.application, borrower: { ...base.borrower, ...raw.borrower }, co_borrower: { ...base.co_borrower, ...raw.co_borrower }, property: { ...base.property, ...raw.property } } };
state.financial_documents = [{ id: "d1", kind: "statement", owner: "borrower", month: "2026-06", periods: ["2026-05", "2026-06"], path: "x", name: "rk.pdf", status: "uploaded", created_at: "2026-12-01", history: [], metadata: { incoming: 21e6, outgoing: 14e6, closing: 18e6 } }];
const source = { visible_summary: { kolektabilitas: "1", historical_worst_kol: "5", total_pinjaman_aktif: 104e6, estimasi_cicilan_berjalan: 4e6 }, kpr_installment_estimate_idr: 4_508_783 };
for (const [tab] of bankTabs) test("render tab " + tab, () => {
  const qc = new QueryClient();
  const html = renderToString(<QueryClientProvider client={qc}><BankLeadDetail id="11111111-2222-4333-8444-555555555555" lead={{ id: "11111111-2222-4333-8444-555555555555", name: "Contoh Debitur A", last_checked_at: null, updated_at: "2026-12-01T00:00:00Z", intake_status: "ocr_review", check_package: "standard" }} state={state} source={source} canWrite role="bank_admin" act={async () => null} tab={tab} onTab={() => {}} /></QueryClientProvider>);
  assert.ok(html.length > 2000);
  if (tab === "overview") { assert.match(html, /Asisten analis/); assert.match(html, /Rekomendasi SiapKPR/); }
  if (tab === "financial") assert.match(html, /Hasil baca dokumen/);
  if (tab === "skor") { assert.match(html, /Profile Score/); assert.match(html, /Skor total RAC/); assert.match(html, /dari 1.000/); assert.match(html, /belum ada skor/); assert.ok(html.includes("Single / Dual income")); }
  if (tab === "simulasi") assert.match(html, /Sensitivitas suku bunga/);
});

test("render dengan data: SLIK, vendor, mutasi", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  const s: any = structuredClone(state);
  const txs = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"].flatMap((m, i) => [
    { id: "g" + i, date: m + "-27", description: "GAJI PT CONTOH " + m, amount: 12_500_000, direction: "credit", category: "income", balance: 20_000_000 + i, page: 1, line: i * 3 + 1, reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null },
    { id: "p" + i, date: m + "-28", description: "PINDAH BUKU TABUNGAN", amount: 2_000_000, direction: "debit", category: "saving", balance: 18_000_000, page: 1, line: i * 3 + 2, reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null },
    { id: "x" + i, date: m + "-10", description: "TRANSFER TIDAK DIKENAL", amount: 840_000, direction: "credit", category: "unknown", balance: 9_000_000, page: 1, line: i * 3 + 3, reference: "", excluded: false, due_date: null, evidence: "", minimum_only: null },
  ]);
  s.statement_runs = [{ id: "r1", document_id: "d1", hash: "h", parser: "p", pages: [], original: txs, warning: "", at: "2026-12-01", actor: "a" }];
  for (const tab of ["overview", "bi", "financial", "skor", "verifikasi"]) {
    const qc = new QueryClient();
    qc.setQueryData(["v2", "snapshot", id, "credits-borrower"], { value: { credits: [{ credit_id: "c", organisasi: "Bank Contoh", jenis_kredit: "Kartu kredit", waktu_pinjam: "2024-06-10", status: "Active", kolektabilitas: "1", kol_terburuk: "5", tgl_kol_terburuk: "2025-08-01", plafon_awal: 20e6, baki_debit: 4e6 }], visible_summary: source.visible_summary } });
    qc.setQueryData(["v2", "vendor-checks", id], { mode: "dummy", services: [{ key: "multiplatform", status: "done", sample: true, summary: { flagged: false, bySegment30d: { a: { nik: 1, phone: 0 } } } }, { key: "address", status: "done", sample: true, summary: { home: { band: "A", verdict: "match" }, office: { band: "D", verdict: "review" } } }, { key: "phone", status: "done", sample: true, detail: "", summary: { match: "match", tenureDays: 3089, tenureOnNikDays: 3089, registeredIdCount: 1, registeredOn: "2018-01-15" } }, { key: "company", status: "not_connected" }] });
    const html = renderToString(<QueryClientProvider client={qc}><BankLeadDetail id={id} lead={{ id, name: "Contoh Debitur A", last_checked_at: null, updated_at: "2026-12-01T00:00:00Z", intake_status: "ocr_review", check_package: "standard" }} state={s} source={source} canWrite role="bank_admin" act={async () => null} tab={tab} onTab={() => {}} /></QueryClientProvider>);
    if (tab === "bi") { assert.match(html, /Bank Contoh/); assert.match(html, /bk-kol k5/); }
    if (tab === "financial") { assert.match(html, /GAJI PT CONTOH/); assert.match(html, /perlu cek/); }
    if (tab === "skor") assert.match(html, /19 poin|10 poin/);
    if (tab === "overview") assert.match(html, /Pita A/);
    if (tab === "verifikasi") { assert.match(html, /Cocok/); assert.match(html, /8,4 tahun/); assert.match(html, /1 NIK/); }
    if (tab === "skor") assert.match(html, /NIK cocok dengan pemilik nomor/);
  }
});

test("resume cetak: 7 bagian, data nyata, yang belum tersambung ditandai", async () => {
  const { ResumeDocument, fromNik } = await import("../components/bank/bank-resume");
  const { affordability } = await import("../lib/v4/bank-detail");
  assert.deepEqual(fromNik("3175026104850001", "2026-12-04"), { gender: "Perempuan", dob: "1985-04-21" });
  assert.deepEqual(fromNik("3175022104850001", "2026-12-04"), { gender: "Laki-laki", dob: "1985-04-21" });
  assert.equal(fromNik("123", "2026-12-04"), null);
  const id = "11111111-2222-4333-8444-555555555555";
  const credits = { credits: [{ credit_id: "c", organisasi: "Bank Contoh", jenis_kredit: "Kartu kredit", waktu_pinjam: "2024-06-10", status: "Active", kolektabilitas: "1", kol_terburuk: "5", tgl_kol_terburuk: "2025-08-01", plafon_awal: 20e6, baki_debit: 4e6 }], visible_summary: source.visible_summary };
  const html = renderToString(<ResumeDocument id={id} lead={{ id, name: "Contoh Debitur A", last_checked_at: "2026-12-03T08:00:00Z" }} state={state} source={source} aff={affordability(state, source, 0.4)} projectName="Perumahan Contoh" nikRaw="3175022104850001" nikMasked="3175 02•• •••• 0001" maxTenor={14} maxAge={55} advice={{ headline: "Review lanjutan", summary: "Ringkas.", good: ["Kol 1"], risk: ["Pernah Kol 5"], need: [] }} credits={credits} services={[{ key: "address", status: "done", sample: true, summary: { home: { band: "A", verdict: "match" } } }]} onDone={() => {}} />);
  for (const h of ["1 · Ringkasan", "2 · Skor kredit", "3 · Arus kas", "4 · Hasil verifikasi", "5 · Lokasi", "6 · Properti", "7 · Rekomendasi"]) assert.ok(html.includes(h), h);
  assert.match(html, /Laki-laki/);
  assert.ok(html.includes("Skor total (skala 1–1.000)"));
  assert.match(html, /indikator skor 100/);
  assert.match(html, /Bank Contoh/);
  assert.match(html, /Belum tersambung/);
  assert.match(html, /pita A/);
  assert.doesNotMatch(html, /3175022104850001/); // NIK lengkap tidak dicetak
});

test("lokasi: titik proyek, jarak dan waktu tempuh, validasi lokasi nomor HP; dokumen: tabel periksa", async () => {
  const { LocationTab } = await import("../components/bank/bank-location");
  const { ComparePanel } = await import("../components/bank/bank-compare");
  const id = "11111111-2222-4333-8444-555555555555";
  const s: any = structuredClone(state);
  s.enrichment.data.borrower.address_check = { version: "address-check-v1", provider: "dummy", dummy: false, status: "verified", notes: [],
    places: { home: { point: { lat: -6.2, lng: 106.8 }, source: "manual", input: "Jl. Contoh 1" }, office: { point: { lat: -6.21, lng: 106.82 }, source: "manual" }, project: { point: { lat: -6.3, lng: 106.7 }, source: "manual" } },
    distances: { home_to_office_km: 2.5, project_to_office_km: 15.6, home_to_project_km: 15.7 } };
  const qc = new QueryClient();
  qc.setQueryData(["v2", "vendor-checks", id], { mode: "dummy", services: [{ key: "address", status: "done", sample: true, summary: { sample: true, home: { band: "A", verdict: "match" }, office: { band: "F", verdict: "mismatch" } } }] });
  const html = renderToString(<QueryClientProvider client={qc}><LocationTab state={s} leadId={id} canWrite /></QueryClientProvider>);
  for (const t of ["Rumah ke proyek", "Kantor ke proyek", "Pita A", "Pita F", "Tidak cocok", "Periode pengamatan", "± 22 km", "15,7 km"]) assert.ok(html.includes(t), t);
  const doc: any = { ...state.financial_documents[0], kind: "salary", name: "slip.pdf", metadata: {}, readout: { status: "partial", source: "pdf_text", fields: { employee: "CONTOH", net: 10_000_000 }, missing: ["employer"], confidence: null, note: "", at: "2026-12-04" } };
  const h2 = renderToString(<QueryClientProvider client={new QueryClient()}><ComparePanel leadId={id} doc={doc} state={s} act={async () => null} role="bank_admin" onClose={() => {}} /></QueryClientProvider>);
  for (const t of ["Hasil baca", "Dipakai", "Gaji bersih", "wajib", "Data sesuai, verifikasi", "Tidak sesuai"]) assert.ok(h2.includes(t), t);
});
