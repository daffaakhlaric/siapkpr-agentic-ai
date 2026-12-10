// Mesin playbook dan aturan keras Pusat otomasi. Semua data contoh; transport mock, tidak ada pesan nyata.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { approve, dispatch, handleInbound, optIn, plan, reject } from "../lib/v4/agent/engine";
import { bankSummary, documentList, stopAll, tick, triggerKey } from "../lib/v4/agent/playbook-engine";
import { builtinPlaybooks, needsApproval, resolvePlaybooks, stepSchema, type PlaybookRow } from "../lib/v4/agent/playbooks";
import { proposeRules } from "../lib/v4/agent/corrections";
import { automationView, playbookInput } from "../lib/v4/agent/automation-view";
import { packagePdf } from "../lib/v4/agent/package-pdf";
import { recoveryPlan } from "../lib/v4/agent/recovery";
import { sendAt } from "../lib/v4/agent/send-time";
import { defaultSettings } from "../lib/v4/agent/policy";
import { getSavingsSummary } from "../lib/v4/agent/tools";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import type { Customer, Settings } from "../lib/v4/agent/types";

const phone = "6281200000001";
const at = (s: string) => new Date(s + "+07:00");
const book = (code: string) => builtinPlaybooks.find((p) => p.code === code)!;

/** Pengajuan baru tanpa program: semua dokumen masih kurang. */
const applicant = (created = "2026-12-01T09:00:00+07:00"): Customer => ({ lead_id: "lead-1", name: "Contoh Nasabah", state: emptyState(), bi_consent_expires: null, created_at: created });
/** Penabung dengan setoran bulan Oktober dan November belum dibayar. */
function lateSaver(): Customer {
  const s = emptyState() as any;
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-09-01T00:00:00Z", terms: { price: 500_000_000, target: 40_000_000, calculation: { fee: 0, initial: 0 } }, schedule: [["2026-11-01", 1], ["2026-12-01", 2], ["2027-01-01", 3], ["2027-02-01", 4]].map(([due, month]) => ({ month, due, saving: 10_000_000, fee: 0, debt: 0, total: 10_000_000 })) }];
  return { lead_id: "lead-1", name: "Contoh Nasabah", state: s, bi_consent_expires: null, created_at: "2026-09-01T00:00:00Z" };
}

async function setup(customer: Customer, only: string, over: Partial<Settings> = {}, consent = true) {
  const store = new MemoryStore([customer]);
  store.settingsValue = { ...store.settingsValue, enabled: true, smartSend: false, ...over };
  // Hanya playbook yang diuji yang aktif.
  store.playbookRows = builtinPlaybooks.filter((p) => !p.handledBy).map((p): PlaybookRow => ({ code: p.code, name: p.name, trigger: p.trigger, stop_on: p.stopOn, steps: p.steps, autonomy: p.autonomy, active: p.code === only, version: 1, rules: [] }));
  if (consent) await optIn(store, customer.lead_id, phone, "formulir", "admin-1", at("2026-12-01T09:00:00"));
  const wa = new MockTransport();
  await wa.connect();
  return { store, wa };
}
const messages = (store: MemoryStore) => store.actionRows.filter((a) => a.kind === "playbook");

test("tujuh playbook bawaan semuanya otomatis (tanpa antrean persetujuan, 10 Des 2026); tidak ada langkah yang menyentuh uang", () => {
  assert.deepEqual(builtinPlaybooks.map((p) => [p.code, p.autonomy]), [
    ["pengingat_setoran", "otomatis"], ["validasi_bukti", "otomatis"], ["tagih_dokumen", "otomatis"], ["resume_bulanan", "otomatis"], ["pemulihan", "otomatis"], ["onboarding", "otomatis"], ["paket_bank", "otomatis"],
  ]);
  for (const step of builtinPlaybooks.flatMap((p) => p.steps)) assert.ok(stepSchema.safeParse(step).success);
  for (const type of ["bayar", "verifikasi_pembayaran", "refund", "cairkan", "ubah_nominal"]) assert.equal(stepSchema.safeParse({ type }).success, false);
});

test("mesin idempoten: diulang berkali-kali tetap satu run dan satu pesan", async () => {
  const { store, wa } = await setup(applicant(), "tagih_dokumen");
  const now = at("2026-12-03T09:00:00");
  for (let i = 0; i < 3; i++) await tick(store, now);
  assert.equal(store.runRows.length, 1);
  assert.equal(messages(store).length, 1);
  assert.match(messages(store)[0].body!, /rekening koran \(/);
  await dispatch(store, wa, now);
  await dispatch(store, wa, now);
  for (let i = 0; i < 3; i++) await tick(store, now);
  assert.equal(wa.sent.length, 1);
  assert.equal(store.runRows[0].status, "menunggu");
});

test("penagihan dokumen: hari 2 dan 4 kirim, hari 7 jadi tugas admin", async () => {
  const { store, wa } = await setup(applicant(), "tagih_dokumen");
  for (const day of ["03", "04", "05", "06", "07", "08", "09", "10"]) {
    const now = at(`2026-12-${day}T09:00:00`);
    await tick(store, now);
    await dispatch(store, wa, now);
    await tick(store, now);
  }
  assert.equal(wa.sent.length, 2);
  assert.equal(store.actionRows.filter((a) => a.kind === "escalation").length, 1);
  assert.equal(store.runRows[0].status, "selesai");
});

test("berhenti saat kejadian penghenti terjadi", async () => {
  const { store, wa } = await setup(lateSaver(), "pemulihan");
  const now = at("2026-12-09T09:00:00");
  await tick(store, now);
  assert.equal(messages(store)[0].status, "disetujui");
  store.proofRows.push({ id: "b1", lead_id: "lead-1", status: "perlu_cek", received_at: at("2026-12-09T10:00:00").toISOString(), payment_id: null } as any);
  await tick(store, at("2026-12-09T11:00:00"));
  assert.equal(store.runRows[0].status, "selesai");
  assert.match(store.runRows[0].result!, /Berhenti/);
  assert.equal(messages(store)[0].status, "dibatalkan");
  await dispatch(store, wa, at("2026-12-09T12:00:00"));
  assert.equal(wa.sent.length, 0);
});

test("tawaran jadwal baru langsung masuk antrean kirim (tanpa antrean persetujuan)", async () => {
  const { store } = await setup(lateSaver(), "pemulihan");
  await tick(store, at("2026-12-09T09:00:00"));
  assert.equal(messages(store)[0].status, "disetujui");
  assert.equal(messages(store)[0].autonomy, "otomatis");
});

test("rencana pemulihan deterministik dan nominal pesan hanya dari data", async () => {
  const c = lateSaver();
  const plan = recoveryPlan(getSavingsSummary(c, "2026-12-09"), "2026-12-09")!;
  assert.deepEqual(plan, { count: 2, amount: 20_000_000, first: "2027-01-01", last: "2027-02-01", remaining: 40_000_000 });
  assert.ok(plan.amount * plan.count >= plan.remaining);
  const { store, wa } = await setup(c, "pemulihan");
  await tick(store, at("2026-12-09T09:00:00"));
  assert.match(messages(store)[0].body!, /2 kali setoran sebesar Rp 20\.000\.000 mulai 1 Jan 2027/);
  // Dikirim pada jam kirim yang dijadwalkan (sendAt), tanpa menunggu persetujuan.
  await dispatch(store, wa, at("2026-12-09T19:00:00"));
  assert.equal(wa.sent.length, 1);
});

test("templat buatan admin dengan angka ketikan ditolak", () => {
  assert.equal(stepSchema.safeParse({ type: "kirim_wa", text: "Halo {nama}, transfer Rp 500000 ya" }).success, false);
  assert.equal(stepSchema.safeParse({ type: "kirim_wa", text: "Halo {nama}, setoran {nominal} jatuh tempo {tanggal}" }).success, true);
});

test("tanpa opt-in tidak ada pesan; STOP menghentikan run", async () => {
  const without = await setup(applicant(), "tagih_dokumen", {}, false);
  await tick(without.store, at("2026-12-03T09:00:00"));
  assert.equal(messages(without.store).length, 0);
  assert.equal(without.store.actionRows.filter((a) => a.kind === "escalation").length, 1);

  const { store, wa } = await setup(applicant(), "tagih_dokumen");
  const now = at("2026-12-03T09:00:00");
  await tick(store, now);
  await handleInbound(store, { from: phone, text: "STOP", wa_id: "in-1" } as any, now);
  await tick(store, at("2026-12-04T09:00:00"));
  await dispatch(store, wa, at("2026-12-04T09:00:00"));
  assert.equal(store.runRows[0].status, "dihentikan");
  assert.equal(wa.sent.length, 0);
});

test("jam tenang dan batas harian dihormati", async () => {
  const { store, wa } = await setup(applicant(), "tagih_dokumen", { perDay: 0 });
  const now = at("2026-12-03T09:00:00");
  await tick(store, now);
  await dispatch(store, wa, now);
  await dispatch(store, wa, at("2026-12-03T22:00:00"));
  assert.equal(wa.sent.length, 0);
  store.settingsValue = { ...store.settingsValue, perDay: 300 };
  await dispatch(store, wa, at("2026-12-03T22:00:00"));
  assert.equal(wa.sent.length, 0);
  await dispatch(store, wa, at("2026-12-04T09:00:00"));
  assert.equal(wa.sent.length, 1);
});

test("mode simulasi mencatat tanpa mengirim", async () => {
  const { store, wa } = await setup(applicant(), "tagih_dokumen", { mode: "simulasi" });
  const now = at("2026-12-03T09:00:00");
  await tick(store, now);
  await dispatch(store, wa, now);
  assert.equal(wa.sent.length, 0);
  assert.equal(messages(store)[0].status, "selesai");
  assert.match(messages(store)[0].reason!, /simulasi/i);
  assert.ok(store.auditRows.some((a) => /simulasi/i.test(a.reason ?? "")));
});

test("mode bayangan: tanpa kirim, tanpa antrean persetujuan, tanpa tugas", async () => {
  const { store, wa } = await setup(lateSaver(), "pemulihan", { mode: "bayangan" });
  for (const day of ["09", "10", "12", "13", "18", "19", "20"]) {
    const now = at(`2026-12-${day}T09:00:00`);
    await tick(store, now);
    await dispatch(store, wa, now);
    await tick(store, now);
  }
  assert.equal(wa.sent.length, 0);
  assert.ok(messages(store).every((a) => a.status === "selesai" && a.data.shadow));
  assert.equal(store.actionRows.filter((a) => a.kind === "escalation").length, 0);
});

test("kill switch menahan antrean dan menghentikan run tertunda", async () => {
  const { store, wa } = await setup(applicant(), "tagih_dokumen");
  const now = at("2026-12-03T09:00:00");
  await tick(store, now);
  await stopAll(store, "admin-1");
  await dispatch(store, wa, now);
  await tick(store, at("2026-12-06T09:00:00"));
  await plan(store, at("2026-12-06T09:00:00"));
  assert.equal(wa.sent.length, 0);
  assert.equal(store.settingsValue.enabled, false);
  assert.equal(store.runRows[0].status, "dihentikan");
  assert.equal(messages(store)[0].status, "ditahan");
});

test("paket bank: DP 100% dan dokumen valid; tanpa antrean persetujuan, langsung jadi tugas admin", async () => {
  const c = lateSaver();
  const s = c.state as any;
  s.payments = [1, 2, 3, 4].map((month) => ({ id: "v" + month, program: "p1", month, status: "verified", date: "2026-12-01", allocation: { saving: 10_000_000, fee: 0, debt: 0, unapplied: 0 } }));
  const x = { today: "2026-12-09", now: at("2026-12-09T09:00:00"), risk: new Set<string>() };
  assert.equal(triggerKey(book("paket_bank"), c, x), null, "dokumen belum valid");
  s.document_policy = { statement_months: 0, salary_months: 0, institution: "x", program: "x" };
  s.financial_documents = [{ owner: "borrower", kind: "income", status: "verified" }];
  assert.ok(triggerKey(book("paket_bank"), c, x));
  const { store, wa } = await setup(c, "paket_bank");
  store.playbookRows = store.playbookRows.map((r) => ({ ...r, autonomy: "otomatis" }));
  await tick(store, x.now);
  await tick(store, x.now);
  const approval = store.actionRows.find((a) => a.kind === "playbook_approval")!;
  // Tanpa antrean persetujuan: langkah persetujuan langsung selesai, alur lanjut ke tugas admin kirim paket.
  assert.equal(approval.status, "selesai");
  assert.equal(approval.body, bankSummary(c, "2026-12-09"));
  await dispatch(store, wa, x.now);
  assert.equal(wa.sent.length, 0, "ringkasan paket tidak dikirim ke WhatsApp");
  await tick(store, x.now);
  assert.equal(store.actionRows.filter((a) => a.kind === "escalation").length, 1);
  assert.deepEqual(store.runRows[0].data.flags, ["siap_diajukan"]);
});

test("koreksi berulang jadi usulan aturan; berlaku hanya setelah diterapkan", () => {
  const now = at("2026-12-09T09:00:00");
  const rejected = (n: number) => ({ kind: "saving_reminder", created_at: now.toISOString(), data: { correction: "libur", n } });
  const books = resolvePlaybooks([]);
  assert.equal(proposeRules([rejected(1)], books, now).proposals.length, 0);
  const found = proposeRules([rejected(1), rejected(2)], books, now);
  assert.deepEqual(found.proposals.map((p) => [p.code, p.rule]), [["pengingat_setoran", "lewati_libur"]]);
  assert.ok(books.every((b) => !b.rules.length));
});

test("jam kirim cerdas: kebiasaan membalas, libur, dan tanggal gajian", () => {
  const settings = { ...defaultSettings, holidays: ["2026-12-10"], payday: 25 };
  const inbound = ["2026-12-01T19:10:00+07:00", "2026-12-02T14:00:00+07:00", "2026-12-03T14:30:00+07:00"];
  assert.equal(sendAt(settings, { now: at("2026-12-09T09:00:00"), inbound })!.toISOString(), at("2026-12-09T14:00:00").toISOString());
  assert.equal(sendAt(settings, { now: at("2026-12-09T15:00:00"), inbound }), null);
  assert.equal(sendAt(settings, { now: at("2026-12-10T09:00:00") })!.toISOString(), at("2026-12-11T09:00:00").toISOString());
  assert.equal(sendAt(settings, { now: at("2026-12-25T09:00:00"), billing: true })!.toISOString(), at("2026-12-26T09:00:00").toISOString());
  assert.equal(sendAt(settings, { now: at("2026-12-25T09:00:00") }), null);
});

test("daftar dokumen kurang dirangkum per jenis", () => {
  assert.equal(documentList(["Rekening koran 2026-10", "Rekening koran 2026-11", "Surat keterangan kerja"]), "rekening koran (Okt 2026, Nov 2026), surat keterangan kerja");
});

test("halaman Pusat otomasi: angka dari log, tanpa data tetap nol", () => {
  const now = at("2026-12-09T09:00:00");
  const books = resolvePlaybooks([]);
  const empty = automationView({ books, actions: [], runs: [], proofs: [], settings: defaultSettings, now, hoursSaved: 0 });
  assert.deepEqual([empty.cards.actions, empty.cards.success, empty.cards.waiting, empty.cards.hoursSaved, empty.cards.active], [0, null, 0, 0, 7]);
  const log = (status: string, extra: Record<string, unknown> = {}) => ({ id: status, lead_id: "l", kind: "saving_reminder" as const, trigger: "t", status: status as any, reason: null, recipient: "customer" as const, data: extra, created_at: "2026-12-07T02:00:00.000Z", sent_at: null });
  const view = automationView({ books, actions: [log("terkirim"), log("terkirim", { approved: true }), log("diusulkan")], runs: [], proofs: [{ status: "otomatis", received_at: "2026-12-07T02:00:00.000Z" }], settings: defaultSettings, now, hoursSaved: 1 });
  assert.deepEqual([view.cards.actions, view.cards.success, view.cards.waiting, view.cards.waitingOld, view.cards.hoursSaved], [3, 50, 1, 1, 1]);
});

test("editor: paket bank tanpa persetujuan admin ditolak; pesan kosong ditolak", () => {
  const base = { name: "Uji coba", trigger: { type: "dp_100" }, stopOn: null, autonomy: "otomatis" };
  const compose = { type: "susun_dokumen", document: "paket_bank" };
  assert.equal(playbookInput.safeParse({ ...base, steps: [compose, { type: "buat_tugas_admin", title: "Kirim" }] }).success, false);
  assert.equal(playbookInput.safeParse({ ...base, steps: [compose, { type: "minta_persetujuan", title: "Setujui" }] }).success, true);
  assert.equal(playbookInput.safeParse({ ...base, steps: [{ type: "kirim_wa" }] }).success, false);
});

test("resume paket bank jadi PDF, termasuk nama di luar Latin-1", async () => {
  const bytes = await packagePdf({ ...lateSaver(), name: "Contoh 名前 Nasabah" }, "KPR-ABC123", "2026-12-09");
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), "%PDF-");
});

test("playbook tersimpan 'usulan' dibaca otomatis; tidak ada langkah yang wajib disetujui", async () => {
  const { store } = await setup(lateSaver(), "pemulihan");
  store.playbookRows = store.playbookRows.map((r) => ({ ...r, autonomy: "usulan" }));
  await tick(store, at("2026-12-09T09:00:00"));
  assert.equal(messages(store)[0].status, "disetujui");
  assert.equal(needsApproval(book("pemulihan").steps), false);
  assert.equal(needsApproval(book("tagih_dokumen").steps), false);
});

test("setelah agen dihentikan lalu dinyalakan, nasabah diproses lagi", async () => {
  const { store, wa } = await setup(applicant(), "tagih_dokumen");
  await tick(store, at("2026-12-03T09:00:00"));
  await stopAll(store, "admin-1");
  await store.saveSettings({ enabled: true });
  const later = at("2026-12-04T09:00:00");
  await tick(store, later);
  await dispatch(store, wa, later);
  assert.equal(store.runRows.length, 2);
  assert.equal(wa.sent.length, 1);
});

for (const mode of ["simulasi", "bayangan"] as const)
  test(`percobaan mode ${mode} tidak menghalangi pesan asli sesudahnya`, async () => {
    const { store, wa } = await setup(applicant(), "tagih_dokumen", { mode });
    const first = at("2026-12-03T09:00:00");
    await tick(store, first);
    await dispatch(store, wa, first);
    await tick(store, first);
    assert.equal(wa.sent.length, 0);
    await store.saveSettings({ mode: "normal" });
    const later = at("2026-12-04T09:00:00");
    await tick(store, later);
    await dispatch(store, wa, later);
    assert.equal(wa.sent.length, 1);
  });

test("simulasi atas pesan yang sudah antre: run asli menyusunnya ulang", async () => {
  const { store, wa } = await setup(applicant(), "tagih_dokumen");
  const now = at("2026-12-03T09:00:00");
  await tick(store, now);
  await store.saveSettings({ mode: "simulasi" });
  await dispatch(store, wa, now);
  await store.saveSettings({ mode: "normal" });
  await tick(store, now);
  await dispatch(store, wa, at("2026-12-03T09:05:00"));
  assert.equal(wa.sent.length, 1);
});

test("risiko tinggi tanpa tunggakan tidak langsung dianggap sudah bayar", async () => {
  const { store } = await setup(lateSaver(), "pemulihan");
  (store.customerRows[0].state as any).programs[0].schedule = [{ month: 1, due: "2027-01-01", saving: 1, fee: 0, debt: 0, total: 1 }];
  const now = at("2026-12-09T09:00:00");
  await store.insertRun({ playbook: "pemulihan", lead_id: "lead-1", key: "risk:pemulihan:lead-1:2026-12", status: "berjalan", step: 0, next_at: null, result: null, data: { since: now.toISOString() }, created_at: now.toISOString() });
  await tick(store, now);
  assert.equal(store.runRows[0].status, "menunggu");
});
