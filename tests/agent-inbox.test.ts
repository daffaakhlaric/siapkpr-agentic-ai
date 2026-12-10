// Inbox WhatsApp: jeda agen 1 jam setelah admin, label, dan susunan daftar percakapan. Data contoh.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { autoResume, handleInbound, optIn, sendManual, takeover, release } from "../lib/v4/agent/engine";
import { buildInbox, normalizeLabels, RESUME_MS } from "../lib/v4/agent/inbox";
import { MemoryStore } from "../lib/v4/agent/store";

const phone = "6281200000001";
const t0 = new Date("2026-12-10T14:00:00+07:00");
const later = (ms: number) => new Date(+t0 + ms);
async function setup() {
  const store = new MemoryStore([{ lead_id: "lead-1", name: "Budi Contoh", state: emptyState() as any, bi_consent_expires: null }]);
  store.settingsValue = { ...store.settingsValue, enabled: true };
  await optIn(store, "lead-1", phone, "formulir", "admin", new Date("2026-12-01T09:00:00+07:00"));
  return store;
}

test("admin membalas: agen berhenti, aktif lagi otomatis 1 jam setelah pesan admin terakhir", async () => {
  const store = await setup();
  await sendManual(store, "lead-1", "Halo, saya bantu ya", "admin-1", t0);
  assert.equal((await store.consent("lead-1"))!.paused, true);
  assert.equal((await store.conversations())[0].resume_at, later(RESUME_MS).toISOString());
  // pesan admin berikutnya memperpanjang jeda
  await sendManual(store, "lead-1", "Sudah saya cek", "admin-1", later(30 * 60_000));
  await autoResume(store, later(RESUME_MS + 60_000));
  assert.equal((await store.consent("lead-1"))!.paused, true, "masih dalam 1 jam dari pesan terakhir");
  await autoResume(store, later(30 * 60_000 + RESUME_MS + 1000));
  assert.equal((await store.consent("lead-1"))!.paused, false);
  assert.equal((await store.conversations())[0].resume_at, null);
});

test("ambil alih lewat tombol juga 1 jam; kembalikan sekarang menghapus jeda", async () => {
  const store = await setup();
  await takeover(store, "lead-1", "admin-1", t0);
  assert.equal((await store.conversations())[0].resume_at, later(RESUME_MS).toISOString());
  await release(store, "lead-1", "admin-1");
  assert.equal((await store.consent("lead-1"))!.paused, false);
  assert.equal((await store.conversations())[0].resume_at, null);
});

test("pesan nasabah setelah jeda habis langsung dijawab agen", async () => {
  const store = await setup();
  await takeover(store, "lead-1", "admin-1", t0);
  await handleInbound(store, { from: phone, text: "halo kak", wa_id: "in-1" }, later(RESUME_MS + 1000));
  assert.equal((await store.consent("lead-1"))!.paused, false);
  assert.ok(store.actionRows.some((a) => a.kind === "answer_question"));
});

test("jeda karena keluhan tidak aktif lagi otomatis", async () => {
  const store = await setup();
  await handleInbound(store, { from: phone, text: "saya kecewa sekali", wa_id: "c1" }, t0);
  assert.equal((await store.consent("lead-1"))!.paused, true);
  await autoResume(store, later(5 * RESUME_MS));
  assert.equal((await store.consent("lead-1"))!.paused, true);
});

test("label dirapikan: huruf kecil, tanpa ganda, maks 10, maks 30 karakter", () => {
  assert.deepEqual(normalizeLabels(["  Prioritas ", "prioritas", "Butuh   Telepon", ""]), ["prioritas", "butuh telepon"]);
  assert.equal(normalizeLabels(Array.from({ length: 15 }, (_, i) => "l" + i)).length, 10);
  assert.equal(normalizeLabels(["x".repeat(50)])[0].length, 30);
});

test("daftar inbox: urut pesan terbaru, belum dibaca, pengirim terakhir, status penanganan", () => {
  const rows = buildInbox({
    customers: [{ lead_id: "a", name: "Ani" }, { lead_id: "b", name: "Budi" }, { lead_id: "c", name: "Cici" }],
    consents: [
      { lead_id: "a", phone: "6281200000011", paused: false, paused_reason: null, opted_in_at: "x", opted_out_at: null },
      { lead_id: "b", phone: "6281200000022", paused: true, paused_reason: "Diambil alih admin.", opted_in_at: "x", opted_out_at: null },
      { lead_id: "c", phone: "6281200000033", paused: true, paused_reason: "Keluhan nasabah.", opted_in_at: "x", opted_out_at: null },
    ],
    messages: [
      { lead_id: "a", direction: "out", author: "agent", body: "Halo Ani", at: "2026-12-10T06:00:00Z" },
      { lead_id: "b", direction: "in", author: "customer", body: "Kapan bayar?", at: "2026-12-10T07:00:00Z" },
      { lead_id: "c", direction: "in", author: "customer", body: "saya kecewa", at: "2026-12-10T05:00:00Z" },
    ],
    conversations: [{ lead_id: "b", labels: ["prioritas"], read_at: null, resume_at: "2026-12-10T08:00:00Z" }, { lead_id: "a", labels: [], read_at: "2026-12-10T06:30:00Z", resume_at: null }],
  });
  assert.deepEqual(rows.map((r) => r.lead_id), ["b", "a", "c"]);
  const b = rows[0];
  assert.equal(b.unread, true);
  assert.equal(b.last?.author, "customer");
  assert.equal(b.handler, "admin");
  assert.equal(b.resume_at, "2026-12-10T08:00:00Z");
  assert.deepEqual(b.labels, ["prioritas"]);
  assert.equal(rows[1].unread, false);
  assert.equal(rows[1].handler, "agent");
  assert.equal(rows[2].handler, "escalated");
  assert.equal(rows[2].phone, "•••• 0033");
});
