// Jalur KTP otomatis dan pagar BI Checking berbayar. Pelaksana SkorPintar ditiru: tidak ada panggilan nyata.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { dispatch, handleInbound, optIn, plan } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { biGate, type BiRunner } from "../lib/v4/companion/bi-flow";
import type { Customer } from "../lib/v4/agent/types";

const wa = "6281200000001";
let seq = 0;
const at = (s: string) => new Date(s + "+07:00");
const cust = (): Customer => ({ lead_id: "l1", name: "Budi Santoso", state: emptyState() as any, bi_consent_expires: null, created_at: "2026-10-01T00:00:00+07:00" });
const img = (text = "") => ({ from: wa, text, wa_id: "m" + ++seq, image: { bytes: new Uint8Array([1, 2, 3]), mime: "image/jpeg" } });
const txt = (text: string) => ({ from: wa, text, wa_id: "m" + ++seq });

function fakeRunner(outcome: "ok" | "failed" | "uncertain" = "ok", runs: { lead_id: string; status: string; created_at: string }[] = []) {
  const calls: string[] = [];
  const r: BiRunner & { calls: string[]; consent: Record<string, unknown>[] } = {
    calls, consent: [],
    async upload() { calls.push("upload"); return { runId: "run1", name: "BUDI SANTOSO", dob: "1990-05-20", nik4: "0001" }; },
    async confirm() { calls.push("confirm"); },
    async check() { calls.push("check"); return outcome === "ok" ? { status: "ok" } : { status: outcome, message: "x" }; },
    async runs() { return runs; },
    async recordConsent(_l, ev) { calls.push("consent"); r.consent.push(ev); },
  };
  return r;
}
async function setup(settings: Record<string, unknown> = {}) {
  const store = new MemoryStore([cust()]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, quietStart: "20:00", quietEnd: "07:00", perMinute: 1000, coldPerDay: 1000, perDay: 100000, slikNoticeApproved: true, ...settings } as any;
  await optIn(store, "l1", "081200000001", "formulir", "a", at("2026-12-01T09:00:00"));
  const t = new MockTransport();
  await t.connect();
  return { store, t };
}
const sent = (t: MockTransport) => t.sent.map((m) => m.text);
const job = (store: MemoryStore) => store.actionRows.find((a) => a.dedupe_key === "ktp-job:l1");

test("tanpa persetujuan legal teks pemberitahuan, jalur KTP tidak berjalan sama sekali", async () => {
  const { store, t } = await setup({ slikNoticeApproved: false });
  const bi = fakeRunner();
  await plan(store, at("2026-12-11T10:00:00"), { bi });
  await handleInbound(store, img(), at("2026-12-11T10:05:00"));
  assert.equal(store.actionRows.some((a) => a.kind === ("ktp_notice" as never) || a.kind === ("ktp_job" as never)), false);
  assert.deepEqual(bi.calls, []);
  assert.equal(t.sent.length, 0);
});

test("KTP sebelum pemberitahuan tidak diproses; setelah pemberitahuan dianggap persetujuan dan dicatat dengan bukti", async () => {
  const { store, t } = await setup();
  const bi = fakeRunner();
  // KTP lebih dulu: disimpan, pemberitahuan dikirim, belum diproses.
  await handleInbound(store, img(), at("2026-12-11T09:00:00"));
  assert.equal(job(store), undefined);
  await dispatch(store, t, at("2026-12-11T09:00:30"));
  await dispatch(store, t, at("2026-12-11T09:01:30"));
  assert.ok(sent(t).some((x) => /Dengan mengirim foto KTP setelah pesan ini/.test(x)), "pemberitahuan terkirim");
  await plan(store, at("2026-12-11T09:02:00"), { bi });
  assert.deepEqual(bi.calls, [], "belum ada panggilan");
  // Nasabah membalas LANJUT setelah pemberitahuan terkirim.
  await handleInbound(store, txt("lanjut"), at("2026-12-12T10:00:00"));
  assert.ok(job(store), "pekerjaan KTP dibuat");
  await plan(store, at("2026-12-12T10:01:00"), { bi });
  assert.deepEqual(bi.calls.slice(0, 2), ["consent", "upload"]);
  const ev = bi.consent[0];
  assert.ok(ev.notice_hash && ev.ktp_msg_id && ev.notice_at && ev.ktp_at);
  assert.equal(job(store)!.data.step, "awaiting_confirm");
});

test("alur penuh: konfirmasi nasabah, lalu BI Checking hanya bila sakelar dan batas mengizinkan", async () => {
  for (const [label, autoBi, outcome, expectCalls, expectStep] of [
    ["sakelar mati", { enabled: false, perDay: 5, perMonth: 50 }, "ok", 0, "ready_check"],
    ["batas 0", { enabled: true, perDay: 0, perMonth: 0 }, "ok", 0, "ready_check"],
    ["lolos", { enabled: true, perDay: 5, perMonth: 50 }, "ok", 1, "done"],
    ["belum pasti", { enabled: true, perDay: 5, perMonth: 50 }, "uncertain", 1, "uncertain"],
    ["gagal pasti", { enabled: true, perDay: 5, perMonth: 50 }, "failed", 1, "failed"],
  ] as const) {
    const { store, t } = await setup({ autoBi });
    const bi = fakeRunner(outcome);
    await handleInbound(store, img(), at("2026-12-11T09:00:00"));
    await dispatch(store, t, at("2026-12-11T09:00:30"));
    await dispatch(store, t, at("2026-12-11T09:01:30"));
    await handleInbound(store, img(), at("2026-12-12T10:00:00")); // KTP setelah pemberitahuan
    await plan(store, at("2026-12-12T10:01:00"), { bi });
    await handleInbound(store, txt("ya benar"), at("2026-12-12T10:05:00"));
    for (let i = 0; i < 3; i++) await plan(store, at(`2026-12-12T10:1${i}:00`), { bi }); // diulang: tidak boleh memeriksa dua kali
    assert.equal(bi.calls.filter((x) => x === "check").length, expectCalls, label);
    assert.equal(job(store)!.data.step, expectStep, label);
    if (label === "lolos") assert.ok(!bi.calls.includes("check") || bi.calls.filter((x) => x === "upload").length === 1);
  }
});

test("pesan konfirmasi KTP hanya menampilkan 4 digit akhir NIK", async () => {
  const { store, t } = await setup();
  const bi = fakeRunner();
  await handleInbound(store, img(), at("2026-12-11T09:00:00"));
  await dispatch(store, t, at("2026-12-11T09:00:30"));
  await dispatch(store, t, at("2026-12-11T09:01:30"));
  await handleInbound(store, img(), at("2026-12-12T10:00:00"));
  await plan(store, at("2026-12-12T10:01:00"), { bi });
  await dispatch(store, t, at("2026-12-12T10:02:00"));
  await dispatch(store, t, at("2026-12-12T10:03:00"));
  const confirm = sent(t).find((x) => /NIK berakhiran/i.test(x))!;
  assert.ok(confirm, sent(t).join(" | "));
  assert.match(confirm, /berakhiran 0001/);
  assert.ok(!/\d{8,}/.test(confirm));
});

test("pagar biaya: 28 hari per nasabah, batas harian dan bulanan menghitung yang sedang diproses dan belum pasti", () => {
  const now = at("2026-12-12T10:00:00");
  const ok = { enabled: true, perDay: 2, perMonth: 3 };
  assert.equal(biGate(ok, [], "l1", now, { explicit: false }).ok, true);
  assert.match(biGate(ok, [{ lead_id: "l1", status: "uncertain", created_at: "2026-12-01T00:00:00Z" }], "l1", now, { explicit: true }).blockers.join(), /28 hari/);
  assert.equal(biGate(ok, [{ lead_id: "l1", status: "failed", created_at: "2026-12-01T00:00:00Z" }], "l1", now, { explicit: true }).ok, true, "yang gagal pasti tidak dihitung");
  const two = ["processing", "succeeded"].map((status, i) => ({ lead_id: "x" + i, status, created_at: "2026-12-12T01:00:00Z" }));
  assert.match(biGate(ok, two, "l1", now, { explicit: false }).blockers.join(), /harian/);
  assert.equal(biGate(ok, two, "l1", now, { explicit: true }).ok, true, "klik admin melewati kuota otomatis");
  assert.equal(biGate({ enabled: false, perDay: 9, perMonth: 9 }, [], "l1", now, { explicit: false }).ok, false);
});

test("KTP yang dikirim sebagai berkas gambar (PNG) diproses sama seperti foto, dan pemberitahuan tidak memuat STOP", async () => {
  const { store, t } = await setup();
  store.agentActor = { id: "agent-user", role: "organization_admin" } as never;
  await handleInbound(store, img(), at("2026-12-11T09:00:00"));
  await dispatch(store, t, at("2026-12-11T09:00:30"));
  await dispatch(store, t, at("2026-12-11T09:01:30"));
  assert.ok(!sent(t).some((x) => /Dengan mengirim foto KTP/.test(x) && /STOP/.test(x)));
  await handleInbound(store, { from: wa, text: "", wa_id: "doc1", document: { bytes: new Uint8Array([1, 2, 3]), mime: "image/png", name: "KTP.png" } }, at("2026-12-12T10:00:00"));
  assert.ok(job(store), "pekerjaan KTP dibuat dari berkas gambar");
  const lead = store.customerRows[0];
  assert.ok(lead.state!.financial_documents?.some((d) => d.kind === ("ktp" as never)), "KTP dipetakan otomatis sebagai dokumen KTP");
});

test("tanpa akun agen (bi kosong) KTP yang diterima tidak diam: admin diberi tahu sekali", async () => {
  const { store, t } = await setup();
  await handleInbound(store, img(), at("2026-12-11T09:00:00"));
  await dispatch(store, t, at("2026-12-11T09:00:30"));
  await dispatch(store, t, at("2026-12-11T09:01:30"));
  await handleInbound(store, img(), at("2026-12-12T10:00:00"));
  await plan(store, at("2026-12-12T10:05:00"));
  await plan(store, at("2026-12-12T10:10:00"));
  assert.equal(store.actionRows.filter((a) => a.dedupe_key === "ktp-no-agent:l1").length, 1);
  assert.match(store.actionRows.find((a) => a.dedupe_key === "ktp-no-agent:l1")!.reason!, /WA_AGENT_USER_ID/);
});

test("kunci permintaan turunan berformat UUID dan stabil (SkorPintar mewajibkan UUID)", async () => {
  const { subKey } = await import("../lib/v4/companion/ktp");
  const { z } = await import("zod");
  const key = "8ade6091-cd9b-4cc2-8423-27a0bf058982";
  for (const part of ["confirm", "check"]) assert.equal(z.uuid().safeParse(subKey(key, part)).success, true);
  assert.equal(subKey(key, "confirm"), subKey(key, "confirm"));
  assert.notEqual(subKey(key, "confirm"), subKey(key, "check"));
});
