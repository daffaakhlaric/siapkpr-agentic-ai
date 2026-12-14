// Halaman Meja Analis dirender: antrian berisi kasus contoh dan nasabah nyata; kasus A menampilkan memo dengan angka bersumber.
import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MejaAnalisPage } from "../components/bank/meja-analis";

test("Meja Analis: antrian dan berkas contoh A tampil", () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["agent", { resource: "analyst-queue" }], { rows: [] });
  const html = renderToString(<QueryClientProvider client={qc}><MejaAnalisPage /></QueryClientProvider>);
  for (const t of ["Meja Analis KPR", "Andi Pratama", "Sari Wulandari", "Rudi Hartono", "Dewi Lestari", "Memo &amp; rekomendasi kredit", "Rp 30,25 jt", "Verifikasi dokumen", "Tanya berkas", "Setujui dengan syarat", "Contoh demo"]) assert.ok(html.includes(t), t);
});
