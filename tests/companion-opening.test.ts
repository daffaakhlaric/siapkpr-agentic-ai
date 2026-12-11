// Pembukaan kontak nasabah eksisting (Fase 3C): nomor yang diisi admin tidak langsung opt-in; identitas dikonfirmasi lewat tanggal lahir.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { initialEnrichment } from "../lib/v4/enrichment";
import { dispatch, handleInbound, optIn, plan } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { HELD_OPENING, confirmIdentity, openingFollowUps, parseDob, releaseWave, startOpening } from "../lib/v4/companion/opening";
import { isPembukaan } from "../lib/v4/companion/opening";
import type { Customer } from "../lib/v4/agent/types";

const phone = "081200000001";
const wa = "6281200000001";
const now = new Date("2026-12-11T10:00:00+07:00");
const at = (s: string) => new Date(s + "+07:00");
let seq = 0;

function customer(lead: string, dob: string | null = "1998-04-08", over: Partial<Customer> = {}): Customer {
  const s: any = emptyState();
  const base: any = initialEnrichment(s);
  s.enrichment = { data: { ...base, borrower: { ...base.borrower, ...(dob ? { birth_date: dob } : {}) } }, status: "draft", updated_at: "", updated_by: "" };
  return { lead_id: lead, name: "Budi Santoso", state: s, bi_consent_expires: null, created_at: "2026-10-01T00:00:00+07:00", ...over };
}
async function setup(custs: Customer[] = [customer("l1")], settings: Record<string, unknown> = {}) {
  const store = new MemoryStore(custs);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, openingApproved: true, waveSize: 20, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, coldPerDay: 1000, perDay: 100000, ...settings } as any;
  const transport = new MockTransport();
  await transport.connect();
  return { store, transport };
}
const reply = (text: string) => ({ from: wa, text, wa_id: "in-" + ++seq });
const out = (s: MemoryStore) => s.actionRows.filter((a) => a.recipient === "customer").map((a) => `${a.kind}|${a.status}|${a.body ?? ""}`);

test("parseDob: berbagai penulisan tanggal lahir", () => {
  for (const t of ["08-04-1998", "8/4/1998", "08041998", "8 April 1998", "lahir 08 apr 1998 kak", "1998-04-08"]) assert.equal(parseDob(t), "1998-04-08", t);
  for (const t of ["halo", "31-02-1998", "99-99-9999", "tahun 1998", ""]) assert.equal(parseDob(t), null, t);
});

test("startOpening: kontak berstatus pembukaan (belum opt-in) dan pesan pembukaan tertahan menunggu gelombang", async () => {
  const { store } = await setup();
  await startOpening(store, "l1", phone, "admin-1", now);
  const consent = (await store.consent("l1"))!;
  assert.equal(isPembukaan(consent), true);
  assert.equal(consent.opted_in_at, null);
  const open = store.actionRows.find((a) => a.kind === ("opening" as any))!;
  assert.equal(open.status, "ditahan");
  assert.equal(open.reason, HELD_OPENING);
  assert.ok(!/Santoso|Budi/.test(open.body!), "pembukaan tanpa data pribadi apa pun");
  assert.match(open.body!, /Jennie/);
  assert.match(open.body!, /Balas STOP untuk berhenti/);
});

test("startOpening menolak: nomor tidak valid, nasabah sudah punya kontak, nomor dipakai nasabah lain, nomor yang pernah STOP", async () => {
  const { store } = await setup([customer("l1"), customer("l2")]);
  await assert.rejects(startOpening(store, "l1", "123", "a", now), /tidak valid/i);
  await optIn(store, "l2", "081299999999", "formulir", "a", at("2026-12-01T09:00:00"));
  await assert.rejects(startOpening(store, "l2", phone, "a", now), /sudah punya kontak/i);
  await startOpening(store, "l1", phone, "a", now);
  const { store: s2 } = await setup([customer("l1"), customer("l2")]);
  await startOpening(s2, "l1", phone, "a", now);
  await assert.rejects(startOpening(s2, "l2", phone, "a", now), /sudah dipakai/i);
  const { store: s3 } = await setup([customer("l1"), customer("l2")]);
  await optIn(s3, "l1", phone, "formulir", "a", at("2026-12-01T09:00:00"));
  await s3.saveConsent({ ...(await s3.consent("l1"))!, opted_out_at: "2026-12-02T00:00:00Z" });
  await assert.rejects(startOpening(s3, "l2", phone, "a", now), /berhenti|STOP/i);
});

test("tanpa persetujuan legal, gelombang tidak bisa dilepas dan tidak ada pesan keluar", async () => {
  const { store, transport } = await setup([customer("l1")], { openingApproved: false });
  await startOpening(store, "l1", phone, "a", now);
  await assert.rejects(releaseWave(store, now), /legal/i);
  assert.equal(await dispatch(store, transport, now), null);
  assert.equal(transport.sent.length, 0);
});

test("gelombang: dibatasi ukuran per hari, urut prioritas, lalu dikirim sebagai pesan dingin", async () => {
  const custs = [customer("l1"), customer("l2", "1998-04-08", { bi_consent_expires: "2027-06-01T00:00:00Z" }), customer("l3")];
  const { store, transport } = await setup(custs, { waveSize: 2 });
  for (const [i, l] of ["l1", "l2", "l3"].entries()) await startOpening(store, l, `0812000000${10 + i}`, "a", at("2026-12-10T09:00:00"));
  const released = await releaseWave(store, now);
  assert.equal(released, 2);
  const state = (l: string) => store.actionRows.find((a) => a.kind === ("opening" as any) && a.lead_id === l)!.status;
  assert.equal(state("l2"), "disetujui", "persetujuan BI yang masih berlaku didahulukan");
  assert.equal(state("l3"), "ditahan", "melebihi ukuran gelombang hari ini");
  assert.equal(await releaseWave(store, now), 0, "hari yang sama tidak melewati batas");
  const sent = await dispatch(store, transport, now);
  assert.equal(sent?.kind, "opening");
  assert.match(transport.sent[0].text, /Jennie/);
});

test("balasan nasabah pembukaan: STOP menghentikan semuanya", async () => {
  const { store } = await setup();
  await startOpening(store, "l1", phone, "a", now);
  const r = await handleInbound(store, reply("STOP"), now);
  assert.equal(r, "stopped");
  assert.ok((await store.consent("l1"))!.opted_out_at);
});

test("tanggal lahir cocok: kontak menjadi opt-in dan nasabah dibalas", async () => {
  const { store } = await setup();
  await startOpening(store, "l1", phone, "a", now);
  const r = await handleInbound(store, reply("tanggal lahir saya 08-04-1998"), now);
  assert.equal(r, "confirmed");
  const consent = (await store.consent("l1"))!;
  assert.ok(consent.opted_in_at);
  assert.equal(isPembukaan(consent), false);
  assert.match(consent.source, /tanggal lahir/i);
  assert.match(out(store).join("\n"), /terkonfirmasi/);
  assert.equal(store.actionRows.find((a) => a.kind === ("opening" as any))!.status === "ditahan", false);
});

test("tanggal lahir salah: diminta sekali lagi; salah dua kali: nomor ditandai salah, berhenti, admin diberi tugas", async () => {
  const { store } = await setup();
  await startOpening(store, "l1", phone, "a", now);
  assert.equal(await handleInbound(store, reply("01-01-1990"), now), "answered");
  assert.match(out(store).join("\n"), /belum cocok/);
  assert.equal(isPembukaan((await store.consent("l1"))!), true);
  assert.equal(await handleInbound(store, reply("02-02-1991"), new Date(+now + 60_000)), "rejected");
  const c = (await store.consent("l1"))!;
  assert.ok(c.opted_out_at);
  assert.equal(c.paused_reason, "Nomor salah");
  assert.ok(store.actionRows.some((a) => a.kind === "escalation" && /identitas/i.test(a.reason ?? "")));
});

test("'salah nomor' atau 'bukan saya': berhenti seketika tanpa menanyakan apa pun", async () => {
  for (const text of ["maaf ini salah nomor", "bukan saya kak", "ini bukan nomor saya"]) {
    const { store } = await setup();
    await startOpening(store, "l1", phone, "a", now);
    assert.equal(await handleInbound(store, reply(text), now), "rejected", text);
    assert.equal((await store.consent("l1"))!.paused_reason, "Nomor salah");
    assert.ok(!/tanggal lahir/i.test(out(store).join("\n")), text);
  }
});

test("balasan lain tanpa tanggal: diminta menyebut tanggal lahir, tidak ada data pribadi, tidak diulang berkali-kali", async () => {
  const { store } = await setup();
  await startOpening(store, "l1", phone, "a", now);
  assert.equal(await handleInbound(store, reply("iya ada apa ya?"), now), "answered");
  const first = out(store).join("\n");
  assert.match(first, /tanggal lahir/i);
  assert.ok(!/Budi|Santoso|Rp|SLIK/i.test(first));
  const before = out(store).length;
  await handleInbound(store, reply("hah?"), new Date(+now + 60_000));
  assert.equal(out(store).length, before, "tidak mengulang permintaan dalam 24 jam");
});

test("tanggal lahir tidak ada di data: konfirmasi manual oleh admin, nasabah diberi tahu", async () => {
  const { store } = await setup([customer("l1", null)]);
  await startOpening(store, "l1", phone, "a", now);
  assert.equal(await handleInbound(store, reply("08-04-1998"), now), "queued");
  assert.equal(isPembukaan((await store.consent("l1"))!), true, "belum opt-in sampai admin mengonfirmasi");
  assert.ok(store.actionRows.some((a) => a.kind === "escalation" && /manual/i.test(a.reason ?? "")));
  await confirmIdentity(store, "l1", "admin-1", now);
  assert.ok((await store.consent("l1"))!.opted_in_at);
});

test("kontak pembukaan tidak pernah menerima pesan otomatis lain", async () => {
  const s: any = customer("l1").state;
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z", terms: { price: 5e8, target: 2e7, calculation: { fee: 0, initial: 0 } }, schedule: [{ month: 1, due: "2026-12-14", saving: 1e7, fee: 0, debt: 0, total: 1e7 }] }];
  const { store, transport } = await setup([customer("l1", "1998-04-08", { state: s, bi_consent_expires: "2026-12-12T00:00:00Z" })]);
  await startOpening(store, "l1", phone, "a", now);
  await plan(store, at("2026-12-11T10:00:00"));
  await releaseWave(store, now);
  for (let i = 0; i < 5; i++) await dispatch(store, transport, new Date(+now + i * 60_000));
  const kinds = transport.sent.map((m) => m.text);
  assert.ok(kinds.every((t) => /Jennie/.test(t)), kinds.join(" | "));
  assert.equal(transport.sent.length, 1, "hanya pembukaan");
});

test("tindak lanjut pembukaan: H+2 dan H+5 bila tidak dibalas, lalu masuk daftar telepon admin", async () => {
  const { store } = await setup();
  await startOpening(store, "l1", phone, "a", at("2026-12-01T09:00:00"));
  const open = store.actionRows.find((a) => a.kind === ("opening" as any))!;
  open.status = "terkirim";
  open.sent_at = at("2026-12-01T10:00:00").toISOString();
  await openingFollowUps(store, at("2026-12-02T10:00:00"));
  assert.equal(store.actionRows.filter((a) => a.dedupe_key.startsWith("opening-f")).length, 0, "belum dua hari");
  await openingFollowUps(store, at("2026-12-03T10:00:00"));
  assert.equal(store.actionRows.filter((a) => a.dedupe_key === "opening-f1:l1").length, 1);
  await openingFollowUps(store, at("2026-12-06T10:00:00"));
  assert.equal(store.actionRows.filter((a) => a.dedupe_key === "opening-f2:l1").length, 1);
  await openingFollowUps(store, at("2026-12-09T10:00:00"));
  assert.ok(store.actionRows.some((a) => a.dedupe_key === "opening-none:l1" && a.recipient === "admin"), "tidak merespons: telepon");
  await openingFollowUps(store, at("2026-12-09T11:00:00"));
  assert.equal(store.actionRows.filter((a) => a.dedupe_key.startsWith("opening-")).length, 3, "tidak ganda");
});

test("tindak lanjut tidak dibuat bila nasabah sudah membalas atau sudah dikonfirmasi", async () => {
  const { store } = await setup();
  await startOpening(store, "l1", phone, "a", at("2026-12-01T09:00:00"));
  const open = store.actionRows.find((a) => a.kind === ("opening" as any))!;
  open.status = "terkirim";
  open.sent_at = at("2026-12-01T10:00:00").toISOString();
  await store.insertMessage({ lead_id: "l1", direction: "in", author: "customer", body: "halo", status: "diterima", wa_id: "x1", action_id: null, at: at("2026-12-02T08:00:00").toISOString() });
  await openingFollowUps(store, at("2026-12-04T10:00:00"));
  assert.equal(store.actionRows.filter((a) => a.dedupe_key.startsWith("opening-f")).length, 0);
});
