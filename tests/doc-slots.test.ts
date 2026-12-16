// Tahap C: jenis baru (NPWP, buku nikah), PDF campuran dipecah per halaman, daftar slot, skema klasifikasi.
import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { emptyState } from "../lib/v4/engine";
import { handleInbound, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { buildSlots, missingSlotGaps, slotSummary } from "../lib/v4/companion/doc-slots";
import { classifyWithRetry, parseClassification } from "../lib/v4/companion/doc-classification";

const phone = "6281200000001";
const now = new Date("2026-12-10T13:19:00+07:00");
let n = 0;
async function pdf(pages: string[][]) {
  const d = await PDFDocument.create();
  const font = await d.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const p = d.addPage([595, 842]);
    lines.forEach((l, i) => p.drawText(l, { x: 50, y: 780 - i * 18, size: 11, font }));
  }
  return new Uint8Array(await d.save());
}
const NPWP = ["SIMULASI - DUMMY", "KARTU NPWP", "Nomor Pokok Wajib Pajak", "09.254.294.3-407.000", "BUDI SANTOSO", "Direktorat Jenderal Pajak"];
const KK = ["SIMULASI - DUMMY", "KARTU KELUARGA", "Nama Kepala Keluarga : BUDI SANTOSO", "No. KK 3201000000000001"];
const NIKAH = ["SIMULASI - DUMMY", "BUKU NIKAH", "Kutipan Akta Nikah", "Kantor Urusan Agama Kecamatan Contoh"];

async function setup(over: Record<string, unknown> = {}) {
  const store = new MemoryStore([{ lead_id: "lead-1", name: "Budi Santoso", state: emptyState() as any, bi_consent_expires: null, created_at: "2026-12-01T09:00:00+07:00" }]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", ...over } as any;
  store.agentActor = { id: "agent-user", role: "finance" };
  await optIn(store, "lead-1", phone, "formulir", "admin-1", new Date("2026-12-01T09:00:00+07:00"));
  return store;
}
const file = (bytes: Uint8Array) => ({ from: phone, text: "", wa_id: `c-${++n}`, document: { bytes, mime: "application/pdf", name: "x.pdf" } });
const docs = (s: MemoryStore) => (s.customerRows[0].state as any).financial_documents as any[];

test("kartu NPWP dikenali dari isi dan disimpan sebagai 'other' dengan jenisnya di metadata", async () => {
  const store = await setup();
  assert.equal(await handleInbound(store, file(await pdf([NPWP])), now), "mapped");
  assert.equal(docs(store).at(-1).kind, "other");
  assert.equal(docs(store).at(-1).metadata.doc_type, "npwp");
});

test("slip gaji yang mencantumkan baris NPWP tetap slip gaji, bukan kartu NPWP", async () => {
  const store = await setup();
  const slip = await pdf([["PT CONTOH SEJAHTERA", "SLIP GAJI", "Nama Karyawan : BUDI SANTOSO", "Periode September 2026", "NPWP 09.254.294.3-407.000", "Gaji Pokok Rp 10.000.000", "Tunjangan 3.000.000", "Gaji Bersih Rp 12.500.000", "Tanggal Pembayaran 25/09/2026"]]);
  const r = await handleInbound(store, file(slip), now);
  assert.equal(r, "mapped", JSON.stringify(store.actionRows.filter((a) => (a.kind as string) === "doc_route").map((a) => a.reason)));
  assert.equal(docs(store).at(-1)?.kind, "salary");
});

test("PDF campuran KK + buku nikah + NPWP dipecah menjadi tiga dokumen dan dijawab dengan satu ringkasan", async () => {
  const store = await setup();
  const r = await handleInbound(store, file(await pdf([KK, NIKAH, NPWP])), now);
  assert.equal(r, "mapped");
  assert.deepEqual(docs(store).map((d) => d.metadata?.doc_type ?? d.kind).sort(), ["buku_nikah", "kk", "npwp"]);
  const waves = store.actionRows.filter((a) => a.data.wave);
  assert.equal(waves.length, 1);
  assert.match(waves[0].body!, /Sudah saya terima 3 file/);
  assert.match(waves[0].body!, /Kartu Keluarga sudah masuk/);
  assert.match(waves[0].body!, /Buku nikah sudah masuk/);
  assert.match(waves[0].body!, /NPWP sudah masuk/);
});

test("PDF satu jenis berhalaman banyak tidak dipecah", async () => {
  const store = await setup();
  await handleInbound(store, file(await pdf([KK, ["lanjutan daftar anggota keluarga"]])), now);
  assert.equal(docs(store).length, 1);
});

test("daftar slot: perluasan hanya memengaruhi 'masih kurang' bila docSlotsExtended menyala", async () => {
  const off = await setup();
  await handleInbound(off, file(await pdf([KK])), now);
  assert.doesNotMatch(off.actionRows.find((a) => a.data.wave)!.body!, /npwp/i);
  const on = await setup({ docSlotsExtended: true });
  await handleInbound(on, file(await pdf([KK])), now);
  assert.match(on.actionRows.find((a) => a.data.wave)!.body!, /npwp/i);
});

test("buildSlots: slot bulanan dari tanggal hari ini, terisi dari dokumen tersimpan, aturan V4 documentGaps tidak berubah", async () => {
  const store = await setup();
  await handleInbound(store, file(await pdf([NPWP])), now);
  const c = (await store.customers())[0];
  const slots = buildSlots(c, "2026-12-10");
  assert.equal(slots.filter((s) => s.kind === "statement").length, 6);
  assert.equal(slots.find((s) => s.kind === "npwp")!.status, "terisi_otomatis");
  assert.ok(missingSlotGaps(slots).includes("Rekening koran 2026-11"));
  assert.ok(slotSummary(slots).kosong >= 6);
});

test("skema klasifikasi: keluaran valid diterima, tidak valid ditolak dan diulang sekali", async () => {
  const ok = { jenis: "rekening_koran", pemilik: { nama: "BUDI" }, periode: { mulai: "2026-10-20", akhir: "2026-11-19" }, penerbit: "BCA", halaman: 3, halaman_terbaca: 3, kualitas: { buram: false, terpotong: false, miring: false, screenshot_aplikasi: false }, keyakinan: 0.93, alasan_singkat: "tabel transaksi terbaca" };
  assert.ok(parseClassification(JSON.stringify(ok)));
  assert.equal(parseClassification({ ...ok, keyakinan: 2 }), null);
  assert.equal(parseClassification("bukan json"), null);
  assert.equal(parseClassification({ ...ok, halaman_terbaca: 9 }), null);
  let calls = 0;
  const r = await classifyWithRetry(async () => (++calls === 1 ? "rusak" : ok));
  assert.equal(calls, 2);
  assert.ok(r);
  calls = 0;
  assert.equal(await classifyWithRetry(async () => (++calls, "rusak")), null);
  assert.equal(calls, 2, "hanya satu kali ulang");
});
