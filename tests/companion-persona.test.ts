// Fase 3D: kejujuran Jennie dan jam layanan 24 jam untuk balasan.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { dispatch, handleInbound, optIn, plan } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { asksForHuman, asksIfBot, FORBIDDEN_PERSONAL } from "../lib/v4/companion/persona";
import type { Customer } from "../lib/v4/agent/types";

const wa = "6281200000001";
let seq = 0;
const at = (s: string) => new Date(s + "+07:00");
const cust = (): Customer => ({ lead_id: "l1", name: "Budi Santoso", state: emptyState() as any, bi_consent_expires: null, created_at: "2026-10-01T00:00:00+07:00" });
async function setup(settings: Record<string, unknown> = {}) {
  const store = new MemoryStore([cust()]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, quietStart: "20:00", quietEnd: "07:00", perMinute: 1000, coldPerDay: 1000, perDay: 100000, ...settings } as any;
  await optIn(store, "l1", "081200000001", "formulir", "a", at("2026-12-01T09:00:00"));
  const transport = new MockTransport();
  await transport.connect();
  return { store, transport };
}
const msg = (text: string) => ({ from: wa, text, wa_id: "in-" + ++seq });

test("pertanyaan bot atau manusia dijawab jujur sebagai asisten digital, tanpa takeover", async () => {
  for (const t of ["ini bot ya?", "kamu manusia bukan?", "ini orang beneran?", "kak ini robot?"]) {
    assert.equal(asksIfBot(t), true, t);
    const { store, transport } = await setup();
    assert.equal(await handleInbound(store, msg(t), at("2026-12-11T10:00:00")), "answered", t);
    await dispatch(store, transport, at("2026-12-11T10:00:30"));
    assert.match(transport.sent[0].text, /asisten digital/);
    assert.match(transport.sent[0].text, /bukan manusia/);
    assert.equal((await store.consent("l1"))!.paused, false);
  }
});

test("minta bicara dengan orang: takeover, admin diberi tugas, nasabah diberi tahu walau malam", async () => {
  for (const t of ["minta orang dong", "mau bicara dengan admin", "tolong hubungkan ke petugas"]) {
    assert.equal(asksForHuman(t), true, t);
    const { store, transport } = await setup();
    assert.equal(await handleInbound(store, msg(t), at("2026-12-11T23:00:00")), "answered", t);
    assert.equal((await store.consent("l1"))!.paused, true);
    assert.ok(store.actionRows.some((a) => a.kind === "escalation"));
    await dispatch(store, transport, at("2026-12-11T23:00:30"));
    assert.match(transport.sent[0]?.text ?? "", /tim SiapKPR/, "balasan malam tetap terkirim");
  }
});

test("kalimat biasa tidak salah dikira bot atau permintaan orang", () => {
  for (const t of ["kapan jatuh tempo?", "sudah transfer tadi", "terima kasih kak"]) {
    assert.equal(asksIfBot(t), false, t);
    assert.equal(asksForHuman(t), false, t);
  }
});

test("jam tenang: balasan jam 23.00 terkirim, pengingat proaktif tertahan, simulasi mengabaikan jam tenang", async () => {
  const { store, transport } = await setup();
  await handleInbound(store, msg("halo"), at("2026-12-11T23:00:00"));
  assert.ok(await dispatch(store, transport, at("2026-12-11T23:00:10")), "balasan keluar");
  const { store: s2, transport: t2 } = await setup();
  await s2.insertAction({ lead_id: "l1", kind: "silent_followup" as any, trigger: "x", dedupe_key: "k1", status: "disetujui", autonomy: "otomatis", reason: null, body: "Halo Budi, apa kabar?", data: {}, recipient: "customer", reply: false, not_after: "2026-12-12" } as any, at("2026-12-11T22:00:00"));
  assert.equal(await dispatch(s2, t2, at("2026-12-11T23:00:00")), null, "proaktif menunggu pagi");
  assert.ok(await dispatch(s2, t2, at("2026-12-12T07:30:00")), "pagi terkirim");
  const { store: s3, transport: t3 } = await setup({ mode: "simulasi" });
  await s3.insertAction({ lead_id: "l1", kind: "silent_followup" as any, trigger: "x", dedupe_key: "k2", status: "disetujui", autonomy: "otomatis", reason: null, body: "Halo Budi", data: {}, recipient: "customer", reply: false, not_after: "2026-12-12" } as any, at("2026-12-11T22:00:00"));
  assert.ok(await dispatch(s3, t3, at("2026-12-11T23:00:00")), "simulasi jam berapa pun");
});

test("validator menolak klaim pengalaman pribadi", () => {
  for (const t of ["Maaf kak, saya lagi makan", "anak saya sakit jadi telat", "saya manusia kok"]) assert.match(t, FORBIDDEN_PERSONAL);
  assert.doesNotMatch("Saya Jennie, asisten digital SiapKPR.", FORBIDDEN_PERSONAL);
});

import { approvePersona, personaView, savePersonaDraft } from "../lib/v4/companion/persona-admin";
import { examplesForPrompt, examplesProblem } from "../lib/v4/companion/persona";
import { runConversation } from "../lib/v4/companion/conversation";

test("contoh percakapan: validasi menolak nominal, tautan, dan klaim pribadi", () => {
  assert.equal(examplesProblem([{ customer: "kak telat ya", jennie: "Tidak apa-apa kak, kita cek jadwalnya bareng ya." }]), null);
  assert.match(examplesProblem([{ customer: "berapa?", jennie: "Rp 1.500.000 kak" }])!, /nominal/);
  assert.match(examplesProblem([{ customer: "hai", jennie: "cek https://x.id" }])!, /tautan/);
  assert.match(examplesProblem([{ customer: "hai", jennie: "Maaf kak, saya lagi makan" }])!, /pengalaman pribadi/);
  assert.match(examplesProblem([{ customer: "", jennie: "halo" }])!, /diisi/);
  assert.match(examplesProblem(Array.from({ length: 6 }, () => ({ customer: "a", jennie: "b" })))!, /maksimal/);
});

test("contoh berversi bersama persona: draf belum berlaku, setelah disetujui masuk ke prompt model", async () => {
  const store = new MemoryStore([cust()]);
  const ex = [{ customer: "kak minggu depan ya", jennie: "Baik kak, saya catat. Kabari kalau sudah transfer ya." }];
  await savePersonaDraft(store, "Hangat dan ringkas, bahasa sehari-hari.", "admin", ex);
  let v = await personaView(store);
  assert.deepEqual(v.examples, []);
  assert.equal(v.examplesDraft?.length, 1);
  await approvePersona(store, "admin");
  v = await personaView(store);
  assert.equal(v.examples.length, 1);
  assert.equal(v.examplesDraft, null);
  let system = "";
  await runConversation({ customer: cust(), today: "2026-12-11", text: "halo", history: [], examples: examplesForPrompt(v.examples), model: async (r) => { system = r.system; return { text: "Halo kak." } as never; } });
  assert.match(system, /Contoh gaya/);
  assert.match(system, /kak minggu depan ya/);
});
