// Jejak agen per nasabah: apa yang dibaca, alat apa yang dipakai, dan kenapa, supaya admin bisa menelusuri jawaban.
import test from "node:test";
import assert from "node:assert/strict";
import { traceView } from "../lib/v4/companion/traces";
import type { AgentAction } from "../lib/v4/agent/types";

const row = (over: Partial<AgentAction> & { data: Record<string, unknown> }): AgentAction => ({ id: "a" + Math.random(), lead_id: "l1", kind: "conversation" as any, trigger: "x", dedupe_key: "k" + Math.random(), status: "selesai", autonomy: "otomatis", reason: null, body: null, recipient: "admin", reply: false, attempts: 0, next_attempt_at: null, not_after: null, created_at: "2026-12-15T05:00:00Z", sent_at: null, ...over });

test("jawaban agen: alat yang dipakai, lolos pada percobaan pertama atau tidak, dan teksnya", () => {
  const t = traceView([row({ data: { outcome: "answer", tools: ["jadwal_berikutnya"], first_pass: false, rounds: 3, text: "Halo, jatuh tempo 18 Des 2026." } })], "l1");
  assert.equal(t.length, 1);
  assert.match(t[0].title, /Jawaban agen/);
  assert.match(t[0].detail, /jadwal_berikutnya/);
  assert.match(t[0].detail, /perbaikan/i);
  assert.match(t[0].detail, /18 Des 2026/);
});

test("fallback ke templat dijelaskan alasannya; bayangan ditandai", () => {
  const t = traceView([
    row({ data: { outcome: "fallback", why: "validasi gagal dua kali: angka", tools: [], rounds: 3 } }),
    row({ data: { outcome: "answer", shadow: true, tools: [], text: "Halo." }, trigger: "Jawaban agen (bayangan)" }),
  ], "l1");
  assert.match(t.map((x) => x.detail).join(" "), /templat lama/i);
  assert.match(t.map((x) => x.title).join(" "), /bayangan/i);
});

test("berkas WhatsApp: dugaan, keyakinan, dan buktinya", () => {
  const t = traceView([row({ kind: "doc_route" as any, status: "ditahan", data: { state: "antrean", kind: "statement", periods: ["2026-06"], confidence: 0.75, evidence: ["Isi berkas: tabel transaksi terbaca (14 baris)"] } })], "l1");
  assert.match(t[0].title, /Berkas/);
  assert.match(t[0].detail, /75%/);
  assert.match(t[0].detail, /tabel transaksi/);
});

test("hanya milik nasabah itu, terbaru dulu, dan paling banyak 20", () => {
  const rows = Array.from({ length: 30 }, (_, i) => row({ created_at: `2026-12-${String(i % 28 + 1).padStart(2, "0")}T05:00:00Z`, data: { outcome: "answer", tools: [], text: "t" + i } }));
  rows.push(row({ lead_id: "l2", data: { outcome: "answer", tools: [], text: "orang lain" } }));
  const t = traceView(rows, "l1");
  assert.equal(t.length, 20);
  assert.ok(!t.some((x) => /orang lain/.test(x.detail)));
  assert.ok(t[0].at >= t[19].at);
});

test("tindakan lain tidak ikut", () => {
  assert.equal(traceView([row({ kind: "saving_reminder", data: {} })], "l1").length, 0);
});
