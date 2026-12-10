// Keputusan pemilik 10 Des 2026: agen sepenuhnya otonom (tanpa antrean persetujuan); pertanyaan yang tidak diketahui
// (termasuk promo) dijawab jujur dan dialihkan, agen tidak berhenti. Keluhan dan keringanan tetap ke admin. Data contoh.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { handleInbound, optIn, plan } from "../lib/v4/agent/engine";
import { queueMessage } from "../lib/v4/agent/queue";
import { resolvePolicies } from "../lib/v4/agent/policy";
import { MemoryStore } from "../lib/v4/agent/store";

const phone = "6281200000001";
const now = new Date("2026-12-10T14:30:00+07:00");
function customer() {
  const s = emptyState() as any;
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z", terms: { price: 500_000_000, target: 20_000_000, calculation: { fee: 0, initial: 0 } }, schedule: [{ month: 1, due: "2026-12-18", saving: 10_000_000, fee: 0, debt: 0, total: 10_000_000 }] }];
  s.payments = [];
  return { lead_id: "lead-1", name: "Budi Contoh", state: s, bi_consent_expires: null };
}
async function setup() {
  const store = new MemoryStore([customer()]);
  store.settingsValue = { ...store.settingsValue, enabled: true };
  await optIn(store, "lead-1", phone, "formulir", "admin", new Date("2026-12-01T09:00:00+07:00"));
  return store;
}
const base = { lead_id: "lead-1", trigger: "t", autonomy: "usulan" as const, reason: null, body: "Halo", data: {}, reply: false, not_after: null };

test("tanpa antrean persetujuan: usulan ke nasabah langsung disetujui; persetujuan playbook langsung selesai", async () => {
  const store = await setup();
  const a = await queueMessage(store, { ...base, kind: "playbook", dedupe_key: "k1", status: "diusulkan", recipient: "customer" } as any, now);
  assert.equal(a!.status, "disetujui");
  assert.equal(a!.autonomy, "otomatis");
  const b = await queueMessage(store, { ...base, kind: "playbook_approval", dedupe_key: "k2", status: "diusulkan", recipient: "admin" } as any, now);
  assert.equal(b!.status, "selesai");
  const esc = await queueMessage(store, { ...base, kind: "escalation", dedupe_key: "k3", status: "ditahan", recipient: "admin" } as any, now);
  assert.equal(esc!.status, "ditahan", "eskalasi ke admin tetap");
});

test("usulan lama yang masih menumpuk dilepas saat agen berjalan", async () => {
  const store = await setup();
  store.actionRows.push({ id: "old", ...base, kind: "silent_followup", dedupe_key: "old", status: "diusulkan", recipient: "customer", attempts: 0, next_attempt_at: null, created_at: now.toISOString(), sent_at: null } as any);
  await plan(store, now);
  assert.equal(store.actionRows.find((a) => a.id === "old")!.status, "disetujui");
});

test("kebijakan tersimpan 'usulan' dibaca sebagai otomatis (kecuali yang tetap: keringanan, risiko telat)", () => {
  const p = resolvePolicies([{ kind: "silent_followup", active: true, autonomy: "usulan" }, { kind: "signature_request", active: true, autonomy: "usulan" }]);
  assert.equal(p.silent_followup.autonomy, "otomatis");
  assert.equal(p.signature_request.autonomy, "otomatis");
});

test("tanya promo: dijawab tidak ada promo dan dialihkan; agen tetap jalan", async () => {
  const store = await setup();
  const r = await handleInbound(store, { from: phone, text: "kak ada promo atau diskon ga?", wa_id: "p1" }, now);
  assert.equal(r, "answered");
  assert.ok(store.actionRows.some((a) => /tidak ada promo/.test(a.body ?? "")));
  assert.equal((await store.consent("lead-1"))!.paused, false);
});

test("pertanyaan di luar kemampuan: tanya ulang sekali, lalu jujur belum ada info + alihkan; agen tidak berhenti", async () => {
  const store = await setup();
  await handleInbound(store, { from: phone, text: "rumah di cluster mana yang paling dekat stasiun", wa_id: "q1" }, now);
  assert.ok(store.actionRows.some((a) => /boleh dijelaskan/.test(a.body ?? "")));
  const r = await handleInbound(store, { from: phone, text: "yang deket stasiun kereta", wa_id: "q2" }, new Date(+now + 60_000));
  assert.equal(r, "answered");
  assert.ok(store.actionRows.some((a) => /belum punya informasinya/.test(a.body ?? "")));
  assert.equal((await store.consent("lead-1"))!.paused, false);
  assert.ok(store.actionRows.some((a) => a.kind === "escalation" && /di luar kemampuan/.test(a.reason ?? "")), "admin tetap diberi tahu");
});

test("keluhan tetap diserahkan ke admin dan agen berhenti untuk nasabah itu", async () => {
  const store = await setup();
  await handleInbound(store, { from: phone, text: "saya kecewa pelayanannya", wa_id: "c1" }, now);
  assert.equal((await store.consent("lead-1"))!.paused, true);
});
