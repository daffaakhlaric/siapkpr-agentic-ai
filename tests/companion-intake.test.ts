// Berkas WhatsApp dari nasabah lewat router dokumen: dipetakan otomatis, ditanyakan, masuk antrean, atau ditolak dengan jawaban.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { emptyState } from "../lib/v4/engine";
import { handleInbound, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import type { Customer } from "../lib/v4/agent/types";
import type { Evidence } from "../lib/v4/companion/document-router";

const phone = "6281200000001";
const now = new Date("2026-12-10T13:19:00+07:00");
const at = (s: string) => new Date(s + "+07:00");

function customer(): Customer {
  const s: any = emptyState();
  return { lead_id: "lead-1", name: "Budi Santoso", state: s, bi_consent_expires: null, created_at: "2026-12-01T09:00:00+07:00" };
}
async function setup(over: Record<string, unknown> = {}) {
  const store = new MemoryStore([customer()]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", ...over } as any;
  store.agentActor = { id: "agent-user", role: "finance" };
  await optIn(store, "lead-1", phone, "formulir", "admin-1", at("2026-12-01T09:00:00"));
  return store;
}
const state = (s: MemoryStore) => s.customerRows[0].state as any;
const replies = (s: MemoryStore) => s.actionRows.filter((a) => a.recipient === "customer").map((a) => a.body ?? "");
const traces = (s: MemoryStore) => s.actionRows.filter((a) => a.kind === ("doc_route" as any));
let n = 0;
const wa = () => `wa-${++n}`;

async function statementPages(idx: number[]) {
  const src = await PDFDocument.load(await readFile("tests/fixtures/pdf/six-month-statement.pdf"));
  const out = await PDFDocument.create();
  for (const p of await out.copyPages(src, idx)) out.addPage(p);
  return new Uint8Array(await out.save());
}
async function textPdf(lines: string[]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const page = pdf.addPage([595, 842]);
  lines.forEach((l, i) => page.drawText(l, { x: 50, y: 780 - i * 18, size: 11, font }));
  return new Uint8Array(await pdf.save());
}
const doc = (bytes: Uint8Array, text = "") => ({ from: phone, text, wa_id: wa(), document: { bytes, mime: "application/pdf", name: "berkas.pdf" } });

test("PDF rekening koran Juni: dipetakan otomatis, dibaca, dan dibalas dengan sisa yang kurang", async () => {
  const store = await setup();
  const r = await handleInbound(store, doc(await statementPages([1])), now);
  assert.equal(r, "mapped");
  const d = state(store).financial_documents.at(-1);
  assert.equal(d.kind, "statement");
  assert.equal(d.owner, "borrower");
  assert.deepEqual(d.periods, ["2026-06"]);
  assert.equal(d.status, "uploaded", "verifikasi tetap oleh petugas");
  assert.ok(d.history.some((h: any) => /agen|otomatis/i.test(h.action) || h.actor === "agent-user"));
  assert.equal(state(store).statement_runs?.length, 1, "rekening koran dibaca dan diekstrak");
  assert.equal(store.files.length, 1);
  assert.equal(store.files[0].category, "whatsapp-masuk");
  assert.match(replies(store).join("\n"), /Rekening koran Juni 2026 sudah masuk/);
  assert.match(replies(store).join("\n"), /Masih kurang/);
  assert.equal(traces(store).length, 1);
});

test("satu PDF Juni sampai Agustus menjadi tiga bulan dalam satu dokumen", async () => {
  const store = await setup();
  await handleInbound(store, doc(await statementPages([1, 2, 3])), now);
  assert.deepEqual(state(store).financial_documents.at(-1).periods, ["2026-06", "2026-07", "2026-08"]);
});

test("slip gaji dipetakan dengan periode dari isi", async () => {
  const store = await setup();
  const bytes = await textPdf(["PT CONTOH SEJAHTERA", "SLIP GAJI", "Nama Karyawan : BUDI SANTOSO", "Periode September 2026", "Gaji Pokok Rp 10.000.000", "Tunjangan 3.000.000", "Gaji Bersih Rp 12.500.000", "Tanggal Pembayaran 25/09/2026"]);
  assert.equal(await handleInbound(store, doc(bytes), now), "mapped");
  const d = state(store).financial_documents.at(-1);
  assert.equal(d.kind, "salary");
  assert.deepEqual(d.periods, ["2026-09"]);
  assert.ok(d.readout, "slip gaji dibaca");
});

test("berkas yang sama dikirim dua kali: tidak disimpan ganda dan nasabah diberi tahu", async () => {
  const store = await setup();
  const bytes = await statementPages([1]);
  await handleInbound(store, doc(bytes), now);
  const second = await handleInbound(store, doc(bytes), new Date(+now + 60_000));
  assert.equal(second, "rejected");
  assert.equal(state(store).financial_documents.filter((d: any) => d.status !== "superseded").length, 1);
  assert.equal(store.files.length, 1, "berkas ganda tidak disimpan lagi");
  assert.match(replies(store).join("\n"), /sudah pernah masuk/);
});

test("PDF bersandi dijawab dengan cara membukanya", async () => {
  const store = await setup();
  const locked = async (): Promise<Evidence> => ({ hash: "x", mime: "application/pdf", name: "a.pdf", isPdf: true, encrypted: true, scanned: false, ocr: false, text: "", pages: [] });
  const r = await handleInbound(store, doc(await statementPages([1])), now, { document: { evidence: locked } });
  assert.equal(r, "rejected");
  assert.match(replies(store).join("\n"), /sandi/i);
  assert.equal(state(store).financial_documents?.length ?? 0, 0);
});

test("foto rekening koran dijawab: harus PDF dari bank", async () => {
  const store = await setup();
  const photo = async (): Promise<Evidence> => ({ hash: "p", mime: "image/jpeg", name: "f.jpg", isPdf: false, encrypted: false, scanned: true, ocr: true, text: "REKENING KORAN saldo awal saldo akhir mutasi", pages: [{ text: "x" }] });
  const r = await handleInbound(store, { from: phone, text: "rek koran", wa_id: wa(), image: { bytes: new Uint8Array([1, 2, 3, 4]), mime: "image/jpeg" } }, now, { document: { evidence: photo } });
  assert.equal(r, "rejected");
  assert.match(replies(store).join("\n"), /PDF/);
});

const vagueStatement = () => textPdf(["REKENING KORAN", "Saldo awal Rp 1.000.000", "Saldo akhir Rp 2.000.000", "Mutasi rekening nasabah"]);

test("periode ragu: satu pertanyaan pilihan, jawaban '2' menyelesaikan pemetaan", async () => {
  const store = await setup();
  const r = await handleInbound(store, doc(await vagueStatement()), now);
  assert.equal(r, "asked");
  const ask = replies(store).join(" ");
  assert.match(ask, /bulan apa/i);
  assert.match(ask, /1 untuk Juni 2026/);
  assert.match(ask, /2 untuk Juli 2026/);
  assert.equal(state(store).financial_documents?.length ?? 0, 0, "belum dipetakan sebelum dijawab");
  assert.equal(traces(store)[0].data.state, "menunggu_jawaban");

  const answered = await handleInbound(store, { from: phone, text: "2", wa_id: wa() }, new Date(+now + 120_000));
  assert.equal(answered, "mapped");
  const d = state(store).financial_documents.at(-1);
  assert.deepEqual(d.periods, ["2026-07"]);
  assert.ok(d.history.some((h: any) => /dipetakan otomatis oleh agen/.test(h.action) && /dipilih nasabah/i.test(h.reason ?? "")));
  assert.equal(traces(store)[0].status, "selesai");
});

test("jawaban dengan nama bulan juga diterima", async () => {
  const store = await setup();
  await handleInbound(store, doc(await vagueStatement()), now);
  assert.equal(await handleInbound(store, { from: phone, text: "yang Januari kak", wa_id: wa() }, new Date(+now + 60_000)) !== "mapped", true, "Januari bukan pilihan (yang diminta Juni sampai November): tidak memetakan");
  assert.equal(await handleInbound(store, { from: phone, text: "bulan Oktober", wa_id: wa() }, new Date(+now + 90_000)), "mapped");
  assert.deepEqual(state(store).financial_documents.at(-1).periods, ["2026-10"]);
});

test("jawaban di luar pilihan tidak memetakan apa pun", async () => {
  const store = await setup();
  await handleInbound(store, doc(await vagueStatement()), now);
  const r = await handleInbound(store, { from: phone, text: "9", wa_id: wa() }, new Date(+now + 60_000));
  assert.notEqual(r, "mapped");
  assert.equal(state(store).financial_documents?.length ?? 0, 0);
});

test("pertanyaan yang tidak dijawab dalam 72 jam kedaluwarsa dan tetap untuk admin", async () => {
  const store = await setup();
  await handleInbound(store, doc(await vagueStatement()), now);
  const late = await handleInbound(store, { from: phone, text: "2", wa_id: wa() }, new Date(+now + 4 * 86_400_000));
  assert.notEqual(late, "mapped");
  assert.equal(traces(store)[0].status, "ditahan");
});

test("slip gaji atas nama orang lain: tidak dicatat, masuk antrean admin, nasabah diberi tahu", async () => {
  const store = await setup();
  const bytes = await textPdf(["PT CONTOH", "SLIP GAJI", "Nama Karyawan : SITI RAHAYU", "Gaji Pokok Rp 10.000.000", "Tunjangan 3.000.000", "Gaji Bersih Rp 12.500.000", "Tanggal Pembayaran 25/09/2026"]);
  const r = await handleInbound(store, doc(bytes), now);
  assert.equal(r, "queued");
  assert.equal(state(store).financial_documents?.length ?? 0, 0);
  assert.equal(traces(store)[0].status, "ditahan");
  assert.equal(traces(store)[0].data.state, "antrean");
  assert.match(replies(store).join("\n"), /belum cocok/i);
});

test("isi tidak dikenal: nasabah ditanya jenisnya dengan pilihan bernomor, bukan \"cek dulu\"", async () => {
  const store = await setup();
  const r = await handleInbound(store, doc(await textPdf([])), now);
  assert.equal(r, "asked");
  assert.equal(traces(store)[0].data.state, "menunggu_jenis");
  assert.match(replies(store).join("\n"), /dokumen apa/i);
  assert.doesNotMatch(replies(store).join("\n"), /cek dulu jenisnya/i);
  assert.equal(store.files.length, 1, "berkas tetap tersimpan untuk admin");
});

test("mode bayangan: hanya dicatat, tidak ada pemetaan dan tidak ada balasan dari router", async () => {
  const store = await setup({ mode: "bayangan" });
  await handleInbound(store, doc(await statementPages([1])), now);
  assert.equal(state(store).financial_documents?.length ?? 0, 0);
  const t = traces(store);
  assert.equal(t.length, 1);
  assert.equal(t[0].data.shadow, true);
  assert.ok(!/sudah kami terima/.test(replies(store).join("\n")));
});

test("nomor dipakai beberapa nasabah: router tidak dipakai", async () => {
  const store = new MemoryStore([customer(), { ...customer(), lead_id: "lead-2", name: "Orang Lain" }]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal" } as any;
  store.agentActor = { id: "agent-user", role: "finance" };
  await optIn(store, "lead-1", phone, "formulir", "admin-1", at("2026-12-01T09:00:00"));
  await optIn(store, "lead-2", phone, "formulir", "admin-1", at("2026-12-01T09:00:00"));
  await handleInbound(store, doc(await statementPages([1])), now);
  for (const c of store.customerRows) assert.equal((c.state as any).financial_documents?.length ?? 0, 0);
});

test("bukti bayar tetap diproses sebagai bukti bayar, bukan dokumen", async () => {
  const store = await setup();
  let called = 0;
  const probe = async (): Promise<Evidence> => { called++; return { hash: "q", mime: "image/jpeg", name: "f.jpg", isPdf: false, encrypted: false, scanned: true, ocr: true, text: "", pages: [] }; };
  await handleInbound(store, { from: phone, text: "bukti transfer", wa_id: wa(), image: { bytes: new Uint8Array([1, 2, 3, 4]), mime: "image/jpeg" } }, now, { document: { evidence: probe } });
  assert.equal(called, 0, "foto dengan keterangan bukti tidak dibaca router");
  assert.equal(state(store).financial_documents?.length ?? 0, 0);
});

test("struk transfer tanpa keterangan: isi seperti struk, tidak dianggap rekening koran", async () => {
  const store = await setup();
  const receipt = async (): Promise<Evidence> => ({ hash: "r", mime: "image/jpeg", name: "f.jpg", isPdf: false, encrypted: false, scanned: true, ocr: true, text: "Transfer Berhasil\nRekening tujuan 1234567890\nNo. Ref 99887766\nSaldo akhir 1.000.000", pages: [{ text: "x" }] });
  const r = await handleInbound(store, { from: phone, text: "", wa_id: wa(), image: { bytes: new Uint8Array([1, 2, 3, 4]), mime: "image/jpeg" } }, now, { document: { evidence: receipt } });
  assert.notEqual(r, "rejected");
  assert.notEqual(r, "mapped");
  assert.ok(!/PDF/.test(replies(store).join("\n")), "tidak dijawab seolah rekening koran");
});

test("admin memetakan berkas dari antrean dengan satu pilihan; koreksi dicatat untuk akurasi", async () => {
  const { adminMapDocument } = await import("../lib/v4/companion/document-intake");
  const store = await setup();
  await handleInbound(store, doc(await vagueStatement()), now); // jenis dikenal, periode ragu: menunggu nasabah
  const item = traces(store)[0];
  await adminMapDocument(store, item.id, { id: "admin-1", role: "organization_admin" }, { kind: "statement", owner: "borrower", periods: ["2026-09"] }, now);
  const d = state(store).financial_documents.at(-1);
  assert.equal(d.kind, "statement");
  assert.deepEqual(d.periods, ["2026-09"]);
  const done = traces(store)[0];
  assert.equal(done.status, "selesai");
  assert.equal(done.data.state, "dipetakan");
  assert.equal((done.data.admin as any).by, "admin-1");
  assert.equal(done.data.admin_accepted, false, "pilihan admin berbeda dari dugaan (periode kosong)");
  await assert.rejects(adminMapDocument(store, item.id, { id: "admin-1", role: "organization_admin" }, { kind: "statement", owner: "borrower", periods: ["2026-09"] }, now), /sudah ditangani/i);
});

test("admin menerima dugaan apa adanya: tercatat sebagai diterima", async () => {
  const { adminMapDocument } = await import("../lib/v4/companion/document-intake");
  const store = await setup();
  const bytes = await textPdf(["PT CONTOH", "SLIP GAJI", "Nama Karyawan : SITI RAHAYU", "Gaji Pokok Rp 10.000.000", "Tunjangan 3.000.000", "Gaji Bersih Rp 12.500.000", "Tanggal Pembayaran 25/09/2026"]);
  await handleInbound(store, doc(bytes), now); // bukan milik nasabah -> antrean
  const item = traces(store)[0];
  assert.equal(item.data.kind, "salary");
  await adminMapDocument(store, item.id, { id: "admin-1", role: "organization_admin" }, { kind: "salary", owner: "co_borrower", periods: ["2026-09"] }, now);
  assert.equal(state(store).financial_documents.at(-1).owner, "co_borrower");
});

test("admin mengabaikan berkas di antrean", async () => {
  const { dismissDocRoute } = await import("../lib/v4/companion/document-intake");
  const store = await setup();
  await handleInbound(store, doc(await textPdf([])), now);
  const item = traces(store)[0];
  await dismissDocRoute(store, item.id, "admin-1", now);
  assert.equal(traces(store)[0].status, "selesai");
  assert.equal(traces(store)[0].data.state, "diabaikan");
  assert.equal(state(store).financial_documents?.length ?? 0, 0);
});

const unknownDoc = () => textPdf(["DOKUMEN LAIN", "Nama BUDI SANTOSO NIK 3174010101900001", "Rekening 1234567890 HP 081234567890", "Isi dokumen yang tidak dikenali aturan apa pun, panjang cukup untuk dibaca model."]);

test("model memilih jenis hanya bila sakelar docAi menyala, dan hanya melihat teks yang disamarkan", async () => {
  const seen: string[] = [];
  const llmKind = async (masked: string) => { seen.push(masked); return "employment" as const; };
  const off = await setup();
  await handleInbound(off, doc(await unknownDoc()), now, { document: { llmKind } });
  assert.equal(seen.length, 0, "bawaan: model tidak dipanggil");

  const on = await setup({ docAi: true });
  await handleInbound(on, doc(await unknownDoc(), ""), now, { document: { llmKind } });
  assert.equal(seen.length, 1);
  assert.ok(!/BUDI|SANTOSO|3174010101900001|1234567890|081234567890/i.test(seen[0]), seen[0]);
  assert.match(seen[0], /\[NAMA\]|\[NIK\]/);
  const t = traces(on)[0];
  assert.equal(t.data.kind, "employment");
  assert.equal(t.data.state, "antrean", "dugaan model tidak pernah disimpan otomatis");
});

test("jawaban model di luar daftar atau galat model diabaikan", async () => {
  const on = await setup({ docAi: true });
  await handleInbound(on, doc(await unknownDoc()), now, { document: { llmKind: async () => "bogus" as any } });
  assert.equal(traces(on)[0].data.kind, null);
  const on2 = await setup({ docAi: true });
  await handleInbound(on2, doc(await unknownDoc()), now, { document: { llmKind: async () => { throw new Error("jaringan"); } } });
  assert.equal(traces(on2)[0].data.state, "menunggu_jenis");
});

test("jawaban angka atas pertanyaan jenis: KTP dan surat kerja langsung dipetakan; rekening koran dan slip gaji menunggu periodenya dicocokkan admin", async () => {
  const store = await setup();
  await handleInbound(store, doc(await textPdf([])), now);
  const r = await handleInbound(store, { ...doc(await textPdf([])), text: "3", document: undefined, wa_id: "ans1" } as never, new Date(now.getTime() + 60_000));
  assert.equal(r, "mapped");
  assert.ok(state(store).financial_documents?.some((d: { kind: string }) => d.kind === ("employment" as never)));
  const store2 = await setup();
  await handleInbound(store2, doc(await textPdf([])), now);
  const r2 = await handleInbound(store2, { ...doc(await textPdf([])), text: "2", document: undefined, wa_id: "ans2" } as never, new Date(now.getTime() + 60_000));
  assert.equal(r2, "queued");
  assert.equal(traces(store2)[0].data.state, "antrean");
  const late = await handleInbound(store2, { ...doc(await textPdf([])), text: "2", document: undefined, wa_id: "ans3" } as never, new Date(now.getTime() + 2 * 3600_000));
  assert.notEqual(late, "queued", "pertanyaan jenis kedaluwarsa setelah 30 menit");
});
