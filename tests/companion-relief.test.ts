// Keringanan dalam batas kebijakan: ditawarkan Jennie, diajukan ke admin, dijalankan lewat mesin V4 (schedule-shift).
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition } from "../lib/v4/engine";
import { dispatch, handleInbound, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { approveRelief, defaultReliefPolicy, rejectRelief, reliefOffer } from "../lib/v4/companion/relief";

const at = (s: string) => new Date(s + "+07:00");
const wa = "6281200000001";
let seq = 0;
const msg = (text: string) => ({ from: wa, text, wa_id: "r" + ++seq });
const flush = async (store: MemoryStore, t: MockTransport, d: Date) => { for (let i = 0; i < 6; i++) await dispatch(store, t, new Date(+d + i * 1000)); };
const actor = { id: "admin-1", role: "organization_admin" };
function saver(): any {
  const s = emptyState() as any;
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z", version: "v1", terms: { price: 5e8, target: 5e7, calculation: { fee: 0, initial: 0 } },
    schedule: [{ month: 1, due: "2026-12-18", saving: 8_333_333, fee: 0, debt: 0, total: 8_333_333 }, { month: 2, due: "2027-01-18", saving: 8_333_333, fee: 0, debt: 0, total: 8_333_333 }] }];
  return { lead_id: "l1", name: "Budi Santoso", state: s, bi_consent_expires: null, created_at: "2026-10-01T00:00:00+07:00" };
}
async function setup(policy: any = { enabled: true, maxDays: 7, oncePerProgram: true }) {
  const store = new MemoryStore([saver()]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, coldPerDay: 1000, perDay: 100000, reliefPolicy: policy } as any;
  await optIn(store, "l1", "081200000001", "formulir", "a", at("2026-12-01T09:00:00"));
  const t = new MockTransport();
  await t.connect();
  return { store, t };
}

test("reliefOffer: hanya bila kebijakan menyala, dalam batas, dan belum pernah dipakai di program itu", () => {
  const c = saver();
  assert.equal(reliefOffer(c, "2026-12-15", defaultReliefPolicy), null, "kebijakan mati bawaan");
  const o = reliefOffer(c, "2026-12-15", { enabled: true, maxDays: 7, oncePerProgram: true })!;
  assert.deepEqual([o.month, o.from, o.to, o.days], [1, "2026-12-18", "2026-12-25", 7]);
  assert.equal(reliefOffer(c, "2026-12-15", { enabled: true, maxDays: 40, oncePerProgram: true }), null, "melewati jatuh tempo berikutnya");
  c.state.programs[0].reliefs = [{ month: 1 }];
  assert.equal(reliefOffer(c, "2026-12-15", { enabled: true, maxDays: 7, oncePerProgram: true }), null, "sekali per program");
  assert.ok(reliefOffer(c, "2026-12-15", { enabled: true, maxDays: 7, oncePerProgram: false }));
});

test("mesin V4: schedule-shift hanya menggeser tanggal, ditolak bila sudah dibayar atau melewati bulan berikutnya, auditor tidak boleh", () => {
  const s = saver().state;
  const next = transition(s, { action: "schedule-shift", data: { program: "p1", month: 1, days: 7 } }, "a", "organization_admin", "2026-12-15T02:00:00Z", "e1");
  assert.equal(next.programs[0].schedule[0].due, "2026-12-25");
  assert.equal(next.programs[0].schedule[0].total, 8_333_333, "nominal tidak berubah");
  assert.equal(next.programs[0].reliefs![0].from, "2026-12-18");
  assert.throws(() => transition(s, { action: "schedule-shift", data: { program: "p1", month: 1, days: 31 } }, "a", "organization_admin", "2026-12-15T02:00:00Z", "e2"), /1 sampai 30/);
  const tight = structuredClone(s);
  tight.programs[0].schedule[1].due = "2026-12-28";
  assert.throws(() => transition(tight, { action: "schedule-shift", data: { program: "p1", month: 1, days: 10 } }, "a", "organization_admin", "2026-12-15T02:00:00Z", "e3"), /berikutnya/);
  assert.throws(() => transition(s, { action: "schedule-shift", data: { program: "p1", month: 1, days: 3 } }, "a", "bank_staff", "2026-12-15T02:00:00Z", "e4"));
  const paid = structuredClone(s);
  paid.payments.push({ id: "x", program: "p1", month: 1, status: "verified" });
  assert.throws(() => transition(paid, { action: "schedule-shift", data: { program: "p1", month: 1, days: 3 } }, "a", "organization_admin", "2026-12-15T02:00:00Z", "e5"), /sudah dibayar/);
});

test("alur penuh: minta keringanan, tawaran, ya, diajukan ke admin, disetujui, jadwal bergeser, nasabah diberi tahu", async () => {
  const { store, t } = await setup();
  assert.equal(await handleInbound(store, msg("kak belum ada uang bulan ini, bisa diundur?"), at("2026-12-15T10:00:00")), "answered");
  assert.equal((await store.consent("l1"))!.paused, false, "tidak diserahkan: dalam kebijakan");
  await dispatch(store, t, at("2026-12-15T10:01:00"));
  assert.match(t.sent.at(-1)!.text, /digeser dari 18 Des 2026 ke 25 Des 2026/);
  assert.equal(await handleInbound(store, msg("ya mau"), at("2026-12-15T10:05:00")), "answered");
  const proposal = store.actionRows.find((a) => a.kind === "relief_request")!;
  assert.equal(proposal.status, "diusulkan");
  assert.equal((await store.customers())[0].state!.programs[0].schedule[0].due, "2026-12-18", "belum berubah sebelum admin menyetujui");
  await approveRelief(store, proposal.id, actor, at("2026-12-15T11:00:00"));
  assert.equal((await store.customers())[0].state!.programs[0].schedule[0].due, "2026-12-25");
  await flush(store, t, at("2026-12-15T11:01:00"));
  assert.match(t.sent.map((m) => m.text).join("|"), /disetujui.*25 Des 2026/);
  await assert.rejects(approveRelief(store, proposal.id, actor, at("2026-12-15T11:05:00")), /sudah diproses/);
  assert.equal(await handleInbound(store, msg("kak minta keringanan lagi dong"), at("2026-12-16T10:00:00")), "escalated", "sekali per program: berikutnya diserahkan ke admin");
});

test("ditolak admin: jadwal tetap, nasabah diberi tahu; kebijakan mati: langsung diserahkan ke admin seperti dulu", async () => {
  const { store, t } = await setup();
  await handleInbound(store, msg("tolong undur jadwal ya"), at("2026-12-15T10:00:00"));
  await flush(store, t, at("2026-12-15T10:01:00"));
  await handleInbound(store, msg("iya"), at("2026-12-15T10:05:00"));
  const proposal = store.actionRows.find((a) => a.kind === "relief_request")!;
  await rejectRelief(store, proposal.id, actor, at("2026-12-15T11:00:00"));
  assert.equal((await store.customers())[0].state!.programs[0].schedule[0].due, "2026-12-18");
  await flush(store, t, at("2026-12-15T12:00:00"));
  assert.match(t.sent.map((m) => m.text).join("|"), /belum bisa disetujui/);

  const off = await setup({ enabled: false, maxDays: 7, oncePerProgram: true });
  assert.equal(await handleInbound(off.store, msg("minta keringanan"), at("2026-12-15T10:00:00")), "escalated");
});
