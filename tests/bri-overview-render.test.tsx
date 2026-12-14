// Ringkasan nasabah BRI dirender dari data ringkasan portal: angka dan sumber tampil, tanpa angka karangan saat data belum ada.
import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { emptyState } from "../lib/v4/engine";
import { BriOverview } from "../components/bank/bri-overview";

const id = "11111111-2222-4333-8444-555555555555";
const sim = { price: 886_500_000, dp_pct: 10, dp: 88_650_000, loan: 797_850_000, tenor: 20, promo_rate: 0.0475, promo_installment: 5_100_000, float_rate: 0.11, float_installment: 8_235_000, saved_at: "2026-12-14T03:00:00Z" };
const docs = (n: number) => [["kk", "Kartu Keluarga"], ["pasangan", "KTP pasangan & buku nikah"], ["npwp", "NPWP"], ["slip", "Slip gaji 3 bulan terakhir"], ["rekening", "Rekening koran 6 bulan"], ["skk", "Surat keterangan kerja"], ["hrd", "Kontak HRD (nama, email, telepon)"]].map(([i, l], k) => ({ id: i, label: l, status: k < n ? "ada" : null, count: k < n ? 1 : 0 }));
const render = (summary: unknown, initialTab: string = "memo") => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["agent", { resource: "portal-summary", lead_id: id }], { summary });
  return renderToString(<QueryClientProvider client={qc}><BriOverview id={id} state={emptyState() as any} onTab={() => {}} initialTab={initialTab as any} fallback={<div>ringkasan-bawaan</div>} /></QueryClientProvider>);
};

test("ringkasan BRI lengkap: strip angka, memo, RAC, dokumen", () => {
  const summary = {
    app_no: "KPR-2612-0187", stage: "persetujuan", product: "KPR Non Subsidi", house: { name: "Kirana Residence", cluster: "Cluster A", price: 886_500_000, developer: "PT Contoh" }, sim,
    income: 30_000_000, income_source: "Jawaban nasabah di WhatsApp", has_slik: true, kol: 1,
    obligations: [{ type: "Credit Card", kol: 1, cicilan: 1_500_000, baki: 15_000_000 }], obligations_total: 1_500_000,
    dbr: 0.22, dbr_stress: 0.3245, dbr_max: 0.33, dbr_stress_max: 0.4, ltv: 0.9,
    rac: { passed: false, checks: [{ label: "DBR maksimal 33% (bunga promo)", value: "22,0%", ok: true }, { label: "Masa kerja minimal 2 tahun", value: "belum diisi", ok: false }] }, score: 700,
    docs: docs(7), approval: { status: "menunggu" }, times: { started_at: "2026-12-14T03:00:00Z", applied_at: null, docs_done_at: "2026-12-14T03:30:00Z", sp3k_at: null },
  };
  const html = render(summary);
  for (const t of ["KPR-2612-0187", "Memo &amp; rekomendasi kredit", "DBR stress", "Perlu cek", "Setujui dengan syarat", "Kembalikan", "Tolak", "22,0%", "32,5%", "Rp 5.100.000", "Rp 30.000.000", "Kol 1", "7 / 7"]) assert.ok(html.includes(t), t);
  const ver = render(summary, "ver");
  for (const t of ["VERIFIKASI SILANG", "PEMERIKSAAN RAC", "belum diisi"]) assert.ok(ver.includes(t), t);
});

test("ringkasan BRI tahap awal: penghasilan dan DBR belum ada ditulis 'belum ada', bukan 0%", () => {
  const html = render({
    app_no: "KPR-2612-0188", stage: "penghasilan", product: "KPR Non Subsidi", house: { name: "Kirana Residence", cluster: "Cluster A", price: 886_500_000, developer: "PT Contoh" }, sim,
    income: null, income_source: null, has_slik: true, kol: 1, obligations: [], obligations_total: 0,
    dbr: null, dbr_stress: null, dbr_max: 0.33, dbr_stress_max: 0.4, ltv: 0.9, rac: null, score: null, docs: docs(0), approval: null, times: { started_at: "2026-12-14T03:00:00Z", applied_at: null, docs_done_at: null, sp3k_at: null },
  });
  assert.ok(html.includes("belum ada"));
  assert.ok(!html.includes("NaN") && !html.includes("0,0%"));
  assert.ok(html.includes("DBR belum bisa dihitung"));
});

test("nasabah BRI yang bukan dari portal memakai ringkasan bawaan", () => {
  assert.ok(render(null).includes("ringkasan-bawaan"));
});

test("tab Memo memuat rekomendasi struktur kredit dan teruskan ke pemutus, dan panel Tanya berkas", () => {
  const html = render({
    app_no: "KPR-2612-0190", stage: "persetujuan", product: "KPR Non Subsidi", house: { name: "Kirana Residence", cluster: "A", price: 886_500_000, developer: "PT Contoh" }, sim,
    income: 30_000_000, income_source: "Jawaban nasabah di WhatsApp", has_slik: true, kol: 1, obligations: [], obligations_total: 0,
    dbr: 0.17, dbr_stress: 0.27, dbr_max: 0.33, dbr_stress_max: 0.4, ltv: 0.9, rac: { passed: true, checks: [] }, score: 700,
    docs: docs(7), approval: { status: "menunggu" }, times: { started_at: "2026-12-14T03:00:00Z", applied_at: null, docs_done_at: null, sp3k_at: null },
  }, "memo");
  assert.ok(html.includes("REKOMENDASI STRUKTUR KREDIT"));
  assert.ok(html.includes("Teruskan ke pemutus"));
  assert.ok(html.includes("Tanya berkas") && html.includes("Sumber"));
});
