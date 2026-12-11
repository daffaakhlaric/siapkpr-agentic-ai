// Semua data contoh; transport mock, tidak ada pesan nyata.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { approve, dispatch, handleInbound, optIn, plan, reject, release, takeover } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { listDueActions, getRescoreResult, getSavingsSummary } from "../lib/v4/agent/tools";
import { parseProof } from "../lib/v4/agent/proof";
import type { Customer } from "../lib/v4/agent/types";

const phone = "6281200000001";
const at = (s: string) => new Date(s + "+07:00");
const morning = at("2026-12-15T09:00:00");

function saver(lead_id = "lead-1", over: any = {}): Customer {
  const s = emptyState() as any;
  s.programs = [{
    id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z",
    terms: { price: 500_000_000, target: 50_000_000, calculation: { fee: 10_000_000, initial: 0 } },
    schedule: [["2026-10-18", 1], ["2026-11-18", 2], ["2026-12-18", 3], ["2027-01-18", 4]].map(([due, month]) => ({ month, due, saving: 8_333_333, fee: 0, debt: 0, total: 8_333_333 })),
  }];
  s.payments = [1, 2].map((month) => ({ id: "pay" + month, program: "p1", month, status: "verified", proof: "x", amount: 8_333_333, allocation: { saving: 8_333_333, fee: 0, debt: 0, unapplied: 0 } }));
  Object.assign(s, over);
  return { lead_id, name: "Contoh Nasabah", state: s, bi_consent_expires: null };
}

async function setup(customer = saver(), { optedIn = true } = {}) {
  const store = new MemoryStore([customer]);
  store.settingsValue = { ...store.settingsValue, enabled: true };
  if (optedIn) await optIn(store, customer.lead_id, phone, "formulir", "admin-1", at("2026-12-01T09:00:00"));
  const wa = new MockTransport();
  await wa.connect();
  return { store, wa };
}
const run = (store: MemoryStore, wa: MockTransport, now: Date) => dispatch(store, wa, now);
const actions = (store: MemoryStore, kind?: string) => store.actionRows.filter((a) => !kind || a.kind === kind);

test("tool: ringkasan tabungan dari data, arah rescore tanpa angka", () => {
  const sum = getSavingsSummary(saver(), "2026-12-15")!;
  assert.equal(sum.collected, 16_666_666);
  assert.equal(sum.percent, 33);
  assert.equal(sum.next!.month, 3);
  const c = saver("l", { scores: [{ score: 50, calculated_at: "2026-11-01T00:00:00Z" }, { score: 55, calculated_at: "2026-12-14T00:00:00Z" }] });
  assert.deepEqual(getRescoreResult(c), { at: "2026-12-14T00:00:00Z", direction: "membaik" });
});

test("pengingat H-3 jatuh tempo; sudah dibayar tidak diingatkan", () => {
  // Dua setoran sebelumnya terverifikasi tepat waktu: nadanya "tepat".
  const due = listDueActions([saver()], "2026-12-15", { lastOut: {}, lastIn: {} });
  assert.deepEqual(due.map((d) => d.template), ["saving_h3_tepat"]);
  assert.equal(due[0].vars.persen, "33%");
  const paid = saver();
  (paid.state as any).payments.push({ id: "x", program: "p1", month: 3, status: "pending", proof: "x", amount: 1 });
  assert.equal(listDueActions([paid], "2026-12-15", { lastOut: {}, lastIn: {} }).length, 0);
});

test("agen mati: tidak ada yang direncanakan atau dikirim", async () => {
  const { store, wa } = await setup();
  store.settingsValue = { ...store.settingsValue, enabled: false };
  await plan(store, morning);
  await run(store, wa, morning);
  assert.equal(store.actionRows.length, 0);
  assert.equal(wa.sent.length, 0);
});

test("pesan tidak pernah keluar tanpa opt-in", async () => {
  const { store, wa } = await setup(saver(), { optedIn: false });
  await plan(store, morning);
  assert.equal(actions(store, "saving_reminder")[0].status, "ditahan");
  assert.match(actions(store, "saving_reminder")[0].reason!, /opt-in/);
  await approve(store, actions(store, "saving_reminder")[0].id, "admin-1");
  await run(store, wa, morning);
  assert.equal(wa.sent.length, 0);
});

test("opt-out setelah diantrekan tetap menahan pengiriman", async () => {
  const { store, wa } = await setup();
  await plan(store, morning);
  store.consentRows[0].opted_out_at = morning.toISOString();
  await run(store, wa, morning);
  assert.equal(wa.sent.length, 0);
  assert.equal(actions(store, "saving_reminder")[0].status, "ditahan");
});

test("idempoten: penjadwal dijalankan ulang tidak menggandakan pesan", async () => {
  const { store, wa } = await setup();
  await plan(store, morning);
  await plan(store, morning);
  assert.equal(actions(store, "saving_reminder").length, 1);
  await run(store, wa, morning);
  await plan(store, at("2026-12-15T11:00:00"));
  await run(store, wa, at("2026-12-15T11:00:00"));
  assert.equal(wa.sent.length, 1);
  assert.equal(wa.sent[0].to, phone);
  assert.ok(store.auditRows.some((a) => a.result === "terkirim" && a.body));
});

test("jam senyap menunda pengiriman", async () => {
  const { store, wa } = await setup();
  await plan(store, morning);
  await run(store, wa, at("2026-12-15T21:00:00"));
  assert.equal(wa.sent.length, 0);
  assert.equal(actions(store, "saving_reminder")[0].status, "disetujui");
});

test("paling banyak satu pesan otomatis per nasabah dalam 24 jam", async () => {
  const c = saver();
  c.bi_consent_expires = "2026-12-30T00:00:00Z";
  const { store, wa } = await setup(c);
  await plan(store, morning);
  await run(store, wa, morning);
  await run(store, wa, at("2026-12-15T10:00:00"));
  assert.equal(wa.sent.length, 1);
  await run(store, wa, at("2026-12-16T09:01:00"));
  assert.equal(wa.sent.length, 2);
});

test("pesan yang sudah tidak relevan dibatalkan sebelum dikirim", async () => {
  const c = saver();
  const { store, wa } = await setup(c);
  await plan(store, morning);
  (c.state as any).payments.push({ id: "x", program: "p1", month: 3, status: "verified", proof: "x", amount: 1, allocation: { saving: 8_333_333, fee: 0, debt: 0, unapplied: 0 } });
  await run(store, wa, morning);
  assert.equal(wa.sent.length, 0);
  assert.equal(actions(store, "saving_reminder")[0].status, "dibatalkan");
});

test("gagal kirim diulang tiga kali dengan jeda lalu perlu manual", async () => {
  const { store, wa } = await setup();
  wa.fail = true;
  await plan(store, morning);
  let now = morning;
  for (let i = 0; i < 6; i++) {
    await run(store, wa, now);
    now = new Date(+now + 20 * 60_000);
  }
  const a = actions(store, "saving_reminder")[0];
  assert.equal(a.status, "gagal");
  assert.equal(a.attempts, 4);
  assert.match(a.reason!, /manual/);
});

test("tanpa antrean persetujuan: kabar rescore langsung diantrekan dan terkirim; skor mentah tidak ikut", async () => {
  const c = saver("lead-1", { scores: [{ score: 50, calculated_at: "2026-11-01T00:00:00Z" }, { score: 55, calculated_at: "2026-12-14T00:00:00Z" }] });
  const { store, wa } = await setup(c);
  store.policyRows = [{ kind: "saving_reminder", active: false, autonomy: "otomatis" }];
  await plan(store, morning);
  const a = actions(store, "rescore_news")[0];
  assert.equal(a.status, "disetujui");
  assert.ok(!/\b5[05]\b/.test(a.body!), "skor mentah tidak boleh ikut");
  await run(store, wa, morning);
  assert.equal(wa.sent.length, 1);
  assert.equal(wa.sent[0].text, a.body);
  assert.equal(actions(store, "saving_reminder").length, 0, "kemampuan nonaktif tidak jalan");
});

test("templat organisasi berisi angka di luar data tetap lolos hanya bila angkanya bagian templat; NIK ditahan", async () => {
  const c = saver();
  c.name = "3175020101900001";
  const { store } = await setup(c);
  await plan(store, morning);
  assert.equal(actions(store, "saving_reminder")[0].status, "ditahan");
});

test("STOP mematikan semua pesan otomatis dan mengabari admin", async () => {
  const { store, wa } = await setup();
  await plan(store, morning);
  await handleInbound(store, { from: phone, text: "STOP", wa_id: "in-1" }, morning);
  assert.ok(store.consentRows[0].opted_out_at);
  assert.equal(actions(store, "saving_reminder")[0].status, "dibatalkan");
  assert.equal(actions(store, "escalation").length, 1);
  await run(store, wa, morning);
  assert.equal(wa.sent.length, 0);
});

test("keringanan dan keluhan: dieskalasi, agen berhenti sampai dikembalikan", async () => {
  for (const text of ["boleh minta keringanan?", "saya kecewa sekali", "anak saya sakit"]) {
    const { store, wa } = await setup();
    await handleInbound(store, { from: phone, text, wa_id: "in-" + text }, morning);
    assert.equal(actions(store, "escalation").length, 1, text);
    assert.equal(store.consentRows[0].paused, true, text);
    await run(store, wa, morning);
    assert.deepEqual(wa.sent.map((m) => /tim kami akan menghubungi/.test(m.text)), [true]);
    await plan(store, at("2026-12-15T10:00:00"));
    assert.equal(actions(store, "saving_reminder")[0].status, "ditahan");
    await release(store, "lead-1", "admin-1");
    assert.equal(store.consentRows[0].paused, false);
  }
});

test("pertanyaan umum dijawab dari data, meski belum 24 jam; pesan sama tidak diproses dua kali", async () => {
  const { store, wa } = await setup();
  await plan(store, morning);
  await run(store, wa, morning);
  const msg = { from: phone, text: "kapan jatuh tempo setoran saya?", wa_id: "in-9" };
  await handleInbound(store, msg, at("2026-12-15T09:30:00"));
  await handleInbound(store, msg, at("2026-12-15T09:31:00"));
  await run(store, wa, at("2026-12-15T09:32:00"));
  assert.equal(wa.sent.length, 2);
  assert.match(wa.sent[1].text, /18 Des 2026/);
  assert.match(wa.sent[1].text, /Rp 8\.333\.333/);
});

test("pertanyaan tanpa data program: dijawab belum ada info, admin diberi tahu, agen tetap jalan", async () => {
  const c: Customer = { lead_id: "lead-1", name: "Contoh", state: null, bi_consent_expires: null };
  const { store } = await setup(c);
  await handleInbound(store, { from: phone, text: "kapan jatuh tempo?", wa_id: "a" }, morning);
  assert.equal(actions(store, "escalation").length, 1);
  assert.match(actions(store, "answer_question")[0].body!, /belum punya informasinya/);
  assert.equal(store.consentRows[0].paused, false);
});

test("bantuan LLM hanya untuk memilih maksud; keringanan tidak bisa ditimpa", async () => {
  const { store } = await setup();
  let asked = 0;
  const llm = async () => (asked++, "ask_schedule" as const);
  await handleInbound(store, { from: phone, text: "minta keringanan dong", wa_id: "a" }, morning, { llm });
  assert.equal(asked, 0);
  await release(store, "lead-1", "admin-1");
  await handleInbound(store, { from: phone, text: "bulan depan gimana ya", wa_id: "b" }, morning, { llm });
  assert.equal(asked, 1);
  assert.equal(actions(store, "answer_question").length, 1);
});

test("nomor tak dikenal diabaikan tanpa disimpan", async () => {
  const { store } = await setup();
  await handleInbound(store, { from: "6289999999999", text: "halo", wa_id: "z" }, morning);
  assert.equal(store.messageRows.length, 0);
  assert.equal(store.actionRows.length, 0);
});

test("foto bukti bayar: kebijakan 'usulan' lama dibaca otomatis, konfirmasi langsung terkirim", async () => {
  const { store, wa } = await setup();
  store.policyRows = [{ kind: "payment_proof", active: true, autonomy: "usulan" }];
  await handleInbound(store, { from: phone, text: "", wa_id: "img", image: { bytes: new Uint8Array([1]), mime: "image/jpeg" } }, morning, { readProof: async () => ({ amount: 8_333_333, date: "2026-12-15", account: null, sender: null, reference: null, confidence: 50, path: "org/lead/file" }) });
  const a = actions(store, "payment_proof")[0];
  assert.equal(a.status, "disetujui");
  assert.equal(store.proofRows[0].status, "perlu_cek");
  assert.equal(store.proofRows[0].month, 3);
  await run(store, wa, morning);
  assert.match(wa.sent[0].text, /sedang diverifikasi/);
});

test("ambil alih menahan pesan otomatis yang sudah diantrekan", async () => {
  const { store, wa } = await setup();
  await plan(store, morning);
  await takeover(store, "lead-1", "admin-1");
  await run(store, wa, morning);
  assert.equal(wa.sent.length, 0);
});

test("admin tidak bisa menyisipkan NIK lewat edit usulan", async () => {
  const { store } = await setup();
  await plan(store, morning);
  const a = actions(store, "saving_reminder")[0];
  a.status = "diusulkan";
  await assert.rejects(approve(store, a.id, "admin-1", "NIK 3175020101900001"), /NIK|rekening/);
});

test("deteksi risiko telat hanya menandai admin; ringkasan harian ke admin tanpa opt-in", async () => {
  const c = saver();
  (c.state as any).payments = [];
  const { store, wa } = await setup(c);
  store.adminPhone = "6281200000099";
  await plan(store, at("2026-12-20T09:00:00"));
  const risk = actions(store, "late_risk")[0];
  assert.equal(risk.recipient, "admin");
  assert.equal(risk.body, null);
  const digest = actions(store, "admin_digest")[0];
  assert.equal(digest.status, "disetujui");
  for (let i = 0; i < 4; i++) await run(store, wa, at(`2026-12-20T09:0${i + 1}:00`));
  assert.ok(wa.sent.some((m) => m.to === store.adminPhone));
});

test("baca nominal dan tanggal dari teks bukti transfer", () => {
  const read = (text: string) => (({ amount, date }) => ({ amount, date }))(parseProof(text));
  assert.deepEqual(read("TRANSFER BERHASIL\n17 Des 2026\nJumlah Rp 4.166.667\nBiaya Rp 2.500"), { amount: 4_166_667, date: "2026-12-17" });
  assert.deepEqual(read("Rp1.000.000,00 tgl 05/11/2026"), { amount: 1_000_000, date: "2026-11-05" });
  assert.deepEqual(read("buram"), { amount: null, date: null });
});

test("tindakan yang ditolak admin sesaat sebelum dikirim tidak keluar", async () => {
  const { store, wa } = await setup();
  await plan(store, morning);
  const claim = store.claim.bind(store);
  store.claim = async (id, patch) => {
    store.actionRows.find((a) => a.id === id)!.status = "ditolak";
    return claim(id, patch);
  };
  await run(store, wa, morning);
  assert.equal(wa.sent.length, 0);
});
