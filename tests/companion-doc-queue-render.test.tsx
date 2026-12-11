// Kartu antrean Dokumen masuk: dugaan agen, bukti, dan pilihan admin tampil; tidak runtuh pada data minimal.
import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { DocQueueItem } from "../components/bank/doc-queue";

const base = { id: "a1", lead_id: "11111111-2222-4333-8444-555555555555", name: "Nasabah Contoh", created_at: "2026-12-10T05:00:00Z", file: "berkas.pdf", has_file: true, path: "x/y", flags: [], evidence: ["Isi berkas: tabel transaksi terbaca (14 baris)"], candidates: [], joint: false };
const html = (it: object) => renderToString(<DocQueueItem it={{ ...base, ...it }} onDone={() => {}} />).replace(/<!-- -->/g, "");

test("dugaan agen dan satu klik 'Terima dugaan' tampil bila jenis dan periode diketahui", () => {
  const out = html({ state: "antrean", kind: "statement", owner: "borrower", periods: ["2026-06"], confidence: 0.75 });
  assert.match(out, /Dugaan agen: <b>Rekening koran Juni 2026<\/b> \(keyakinan 75%\)/);
  assert.match(out, /Terima dugaan/);
  assert.match(out, /Perlu dipilih admin/);
  assert.match(out, /tabel transaksi terbaca/);
});

test("tanpa dugaan: tidak ada tombol Terima dugaan, admin tetap bisa memilih", () => {
  const out = html({ state: "antrean", kind: null, owner: null, periods: [], confidence: 0, evidence: [] });
  assert.match(out, /belum bisa menduga/);
  assert.ok(!/Terima dugaan/.test(out));
  assert.match(out, /Petakan sesuai pilihan/);
  assert.match(out, /Abaikan/);
});

test("rekening koran tanpa periode terbaca: dugaan tidak bisa diterima begitu saja", () => {
  const out = html({ state: "menunggu_jawaban", kind: "statement", owner: "borrower", periods: [], confidence: 0.6 });
  assert.ok(!/Terima dugaan/.test(out));
  assert.match(out, /Menunggu jawaban nasabah/);
});

test("nama tidak cocok dan keterangan bertentangan diberi penanda", () => {
  const out = html({ state: "antrean", kind: "salary", owner: null, periods: ["2026-09"], confidence: 0.9, problem: "bukan_milik_nasabah", flags: ["keterangan_bertentangan"] });
  assert.match(out, /Nama tidak cocok/);
  assert.match(out, /Keterangan bertentangan dengan isi/);
});
