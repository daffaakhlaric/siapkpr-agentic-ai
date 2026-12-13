import test from "node:test";
import assert from "node:assert/strict";
import { buildPlans, buildReport, recentCorrections, replyMedian } from "../lib/v4/companion/insight";
import { reportText } from "../components/bank/jennie-insight";
import { levelStatus } from "../components/bank/jennie-cards";

const cust = (id: string, name: string) => ({ lead_id: id, name, state: null, bi_consent_expires: null }) as never;
const base = { stages: { a: "data", b: "jalan", c: "prospek", d: "berhenti" } as never, handlers: { a: "agent", b: "escalated", c: "agent", d: "stopped" }, planned: [{ lead_id: "a", trigger: "Tanya gaji" }], actions: [], risk: {}, steps: (c: { lead_id: string }) => (c.lead_id === "a" ? ["kirim berkas yang masih kurang: slip gaji"] : []), docsByLead: {}, biWaiting: new Set<string>() };

test("rencana: yang perlu Anda dulu, nasabah berhenti tidak ikut, langkah hari ini lebih dulu dan tanpa duplikat", () => {
  const rows = buildPlans({ ...base, customers: [cust("a", "Ani"), cust("b", "Budi"), cust("c", "Cici"), cust("d", "Dedi")] });
  assert.deepEqual(rows.map((r) => r.lead_id), ["b", "a", "c"]);
  assert.equal(rows[0].status, "attention");
  const a = rows.find((r) => r.lead_id === "a")!;
  assert.equal(a.status, "ok");
  assert.equal(a.next?.text, "Tanya gaji");
  assert.equal(a.next?.when, "Hari ini");
  assert.equal(a.todo.length, 2);
  assert.match(a.target, /dokumen pendukung/);
});

test("rencana: berkas menunggu dan BI Checking menjadi 'butuh dari Anda'; risiko jadi Lambat", () => {
  const rows = buildPlans({ ...base, handlers: { a: "agent", b: "agent", c: "agent" }, docsByLead: { a: 2 }, biWaiting: new Set(["c"]), risk: { b: { level: "Tinggi", reasons: ["tanpa respons 15 hari"] } }, customers: [cust("a", "Ani"), cust("b", "Budi"), cust("c", "Cici")] });
  const by = Object.fromEntries(rows.map((r) => [r.lead_id, r]));
  assert.equal(by.a.status, "attention");
  assert.deepEqual(by.a.needs, ["Periksa 2 berkas di Dokumen masuk"]);
  assert.match(by.c.needs[0], /BI Checking/);
  assert.equal(by.b.status, "slow");
  assert.match(by.b.why, /tanpa respons 15 hari/);
});

test("laporan: hanya menghitung 24 jam terakhir dan kalimatnya tidak menyebut angka nol", () => {
  const now = new Date("2026-12-13T10:00:00Z");
  const msg = (at: string, direction: "in" | "out") => ({ lead_id: "a", at, direction, author: direction === "out" ? "agent" : "customer", body: "x" }) as never;
  const plans = buildPlans({ ...base, customers: [cust("a", "Ani"), cust("b", "Budi")] });
  const r = buildReport({ messages: [msg("2026-12-13T08:00:00Z", "out"), msg("2026-12-11T08:00:00Z", "out"), msg("2026-12-13T08:30:00Z", "in")], actions: [], plans, silentProspects: 0, now });
  assert.equal(r.replied, 1);
  assert.equal(r.docsMapped, 0);
  const t = reportText(r);
  assert.match(t, /membalas 1 pesan/);
  assert.ok(!/memetakan/.test(t) && !/prospek belum membalas/.test(t));
  assert.match(t, /1 nasabah menunggu Anda/);
});

test("median waktu balas: pesan masuk beruntun dihitung sekali, balasan lewat 24 jam diabaikan", () => {
  const m = (at: string, direction: "in" | "out", lead = "a") => ({ lead_id: lead, at, direction, author: direction === "out" ? "agent" : "customer", body: "x" }) as never;
  const now = new Date("2026-12-13T12:00:00Z");
  const r = replyMedian([m("2026-12-12T10:00:00Z", "in"), m("2026-12-12T10:01:00Z", "in"), m("2026-12-12T10:04:00Z", "out"), m("2026-12-12T12:00:00Z", "in", "b"), m("2026-12-12T12:10:00Z", "out", "b"), m("2026-12-01T12:00:00Z", "in", "c"), m("2026-12-03T12:00:00Z", "out", "c")], now);
  assert.equal(r.n, 2);
  assert.equal(r.minutes, 4);
  assert.deepEqual(replyMedian([], now), { minutes: null, n: 0 });
});

test("koreksi admin: jawaban diubah, audit tidak tepat, dan saran dokumen ditolak; yang lain diabaikan", () => {
  const a = (o: Record<string, unknown>) => ({ id: "x", lead_id: "a", kind: "conversation", trigger: "t", body: "isi pesan", data: {}, sent_at: null, created_at: "2026-12-10T00:00:00Z", ...o }) as never;
  const rows = recentCorrections([
    a({ data: { correction: "Gaji Rp 5.250.000" }, created_at: "2026-12-12T00:00:00Z" }),
    a({ kind: "saving_reminder", data: { audit_result: "kurang_tepat" }, created_at: "2026-12-11T00:00:00Z" }),
    a({ kind: "doc_route", data: { admin: true, admin_accepted: false }, created_at: "2026-12-09T00:00:00Z" }),
    a({ data: { audit_result: "ok" } }),
  ]);
  assert.deepEqual(rows.map((r) => r.tag), ["Percakapan", "Pesan", "Dokumen"]);
  assert.match(rows[0].text, /Gaji Rp 5\.250\.000/);
});

test("status level: batas maksimum, akurasi rendah, butuh kejadian, siap naik", () => {
  assert.deepEqual(levelStatus({ level: 3, cap: 3, events: 214, accuracy: 99.1, violations: 0 }), ["Stabil", "green"]);
  assert.equal(levelStatus({ level: 2, cap: 2, events: 24, accuracy: 100, violations: 0 })[0], "Sudah di batas maksimum");
  assert.equal(levelStatus({ level: 1, cap: 3, events: 25, accuracy: 92, violations: 0 })[0], "Akurasi di bawah 95%");
  assert.equal(levelStatus({ level: 1, cap: 2, events: 6, accuracy: 100, violations: 0 })[0], "Butuh 44 kejadian lagi");
  assert.equal(levelStatus({ level: 1, cap: 2, events: 60, accuracy: 97, violations: 0 })[1], "blue");
});
