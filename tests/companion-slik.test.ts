// Fase 5: SLIK berkala, perbandingan, usulan cek ulang, dan kriteria lulus. Tidak ada panggilan berbayar.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition, type State } from "../lib/v4/engine";
import { planSto } from "../lib/v4/sto-plan";
import { MemoryStore } from "../lib/v4/agent/store";
import { dispatch, optIn, plan } from "../lib/v4/agent/engine";
import { MockTransport } from "../lib/v4/agent/transport";
import { biRecheck, compareSlik, graduation, slikSummaryText, toSlikSnapshot } from "../lib/v4/companion/slik";
import { confirmGraduation, slikCycle } from "../lib/v4/companion/slik-cycle";
import type { Customer } from "../lib/v4/agent/types";

let n = 0;
const run = (s: State, a: string, d: any) => transition(s, { action: a, data: d }, "x", "organization_admin", `2026-12-10T0${(n++ % 9) + 1}:00:00Z`, "a" + n);
const debts = [
  { owner: "borrower" as const, id: "f1", lender: "Kredivo", kol: 5, outstanding: 509_500 },
  { owner: "borrower" as const, id: "f2", lender: "Bank Neo Commerce", kol: 5, outstanding: 496_736 },
];
const plan3 = planSto({ period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts });
function sto(): State {
  let s = emptyState();
  for (const d of debts) s = run(s, "obligation-save", { ...d, monthly: null, active: true, source: "SLIK", evidence: "" });
  s = run(s, "sto-save", { period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Dev", rows: plan3.rows });
  const id = s.programs[0].id;
  s.declarations = [{ id: "sp", type: "sto", program: id, status: "verified", fields: {}, history: [], created_at: "", template: {} } as any];
  return run(s, "activate", { program: id });
}
const cust = (consent = "2027-12-31"): Customer => ({ lead_id: "l1", name: "Nasabah Contoh", state: sto(), bi_consent_expires: consent, created_at: "2026-10-01T00:00:00+07:00" } as Customer);
const credit = (id: string, status: string) => ({ credit_id: id, organisasi: id === "f1" ? "Kredivo" : "Bank Neo Commerce", status, baki_debit: status === "Closed" ? 0 : 500_000, kolektabilitas: "Kol 5", waktu_pinjam: "2025-01-01 s.d. 2027-12-01" });
const snap = (at: string, list: [string, string][]) => toSlikSnapshot({ credits: list.map(([i, s]) => credit(i, s)) }, at);

test("perbandingan SLIK: lunas dihitung dari fasilitas target, fasilitas baru terdeteksi, ringkasan tanpa kreditur atau Kol", () => {
  const prev = snap("2026-12-01T00:00:00Z", [["f1", "Active"], ["f2", "Active"]]);
  const latest = snap("2027-01-20T00:00:00Z", [["f1", "Closed"], ["f2", "Active"], ["x9", "Active"]]);
  const cmp = compareSlik(prev, latest, cust());
  assert.deepEqual([cmp.targets, cmp.settled, cmp.pending, cmp.newFacilities], [2, 1, ["f2"], ["x9"]]);
  const text = slikSummaryText(cmp);
  assert.match(text, /^1 dari 2 pinjaman yang perlu diselesaikan sudah tercatat lunas di SLIK per 20 Jan 2027/);
  assert.ok(!/Kredivo|Neo|kol/i.test(text));
});

test("jadwal BI Checking: sekali per bulan program sejak pemeriksaan pertama, sebanyak lama program", () => {
  const c = cust(); // program 3 bulan
  const first = "2026-12-20T03:00:00Z";
  const at = (today: string, times: string[], claim: string | null = null) => biRecheck(c, { today, checkTimes: times, payoffClaimAt: claim });
  assert.equal(at("2027-01-19", [first]).due, false, "belum sebulan");
  const m1 = at("2027-01-20", [first]);
  assert.deepEqual([m1.due, m1.trigger, m1.nth, m1.total], [true, "bulanan", 1, 3]);
  assert.equal(at("2027-02-20", [first, "2027-01-20T03:00:00Z"]).nth, 2);
  assert.equal(at("2027-03-20", [first, "2027-01-20T03:00:00Z", "2027-02-20T03:00:00Z"]).nth, 3);
  assert.equal(at("2027-04-20", [first, "2027-01-20T03:00:00Z", "2027-02-20T03:00:00Z", "2027-03-20T03:00:00Z"]).due, false, "3 pemeriksaan ulang untuk program 3 bulan, tidak lebih");
  assert.equal(at("2027-01-20", []).due, false, "tanpa pemeriksaan pertama tidak ada jangkar");
  // Tertinggal: satu per satu, dengan jarak minimal 28 hari.
  const late = at("2027-03-25", [first]);
  assert.equal(late.nth, 1);
  assert.deepEqual(at("2027-03-25", [first, "2027-03-20T03:00:00Z"]).blockers.length, 1);
});

test("jadwal bulanan menjepit akhir bulan; pengakuan lunas memakai satu jatah; persetujuan wajib berlaku", async () => {
  const { addMonths } = await import("../lib/v4/companion/slik");
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2026-12-20", 3), "2027-03-20");
  const c = cust();
  const claim = biRecheck(c, { today: "2027-01-10", checkTimes: ["2026-12-20T03:00:00Z"], payoffClaimAt: "2027-01-08T00:00:00Z" });
  assert.deepEqual([claim.trigger, claim.nth, claim.blockers.length], ["milestone", 1, 1]); // baru 21 hari: kurang dari 28
  assert.match(claim.blockers.join(), /28 hari/);
  assert.match(biRecheck(cust("2027-01-01"), { today: "2027-02-10", checkTimes: ["2026-12-20T03:00:00Z"], payoffClaimAt: null }).blockers.join(), /Persetujuan BI Checking tidak berlaku/);
});

test("kriteria lulus: setiap butir punya bukti; belum siap tanpa SLIK terbaru", () => {
  const g = graduation(cust(), "2027-04-10", { cmp: null, at: null });
  assert.equal(g.ready, false);
  assert.deepEqual(g.items.map((i) => i.key), ["tugas", "dp", "slik_lunas", "tanpa_baru", "dokumen", "skor"]);
  assert.ok(g.items.every((i) => i.evidence.length > 0));
  assert.equal(g.items.find((i) => i.key === "slik_lunas")!.met, false);
});

async function setup(rows: { at: string; raw: unknown }[]) {
  const store = new MemoryStore([cust()]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, quietStart: "20:00", quietEnd: "07:00", perMinute: 1000, coldPerDay: 1000, perDay: 100000 } as any;
  await optIn(store, "l1", "081200000001", "formulir", "a", new Date("2026-12-01T09:00:00+07:00"));
  store.slikRows.set("l1", rows);
  const t = new MockTransport();
  await t.connect();
  return { store, t };
}

test("siklus SLIK: hasil baru dikabari tanpa kreditur, fasilitas baru dieskalasi, idempoten", async () => {
  const { store, t } = await setup([
    { at: "2026-12-01T00:00:00Z", raw: { credits: [credit("f1", "Active"), credit("f2", "Active")] } },
    { at: "2027-01-20T00:00:00Z", raw: { credits: [credit("f1", "Closed"), credit("f2", "Active"), credit("x9", "Active")] } },
  ]);
  const now = new Date("2027-01-21T10:00:00+07:00");
  await slikCycle(store, now);
  await slikCycle(store, now);
  const esc = store.actionRows.filter((a) => a.dedupe_key.startsWith("slik-result:") && !a.dedupe_key.endsWith(":msg"));
  assert.equal(esc.length, 1, "idempoten");
  assert.match(esc[0].reason!, /1 fasilitas baru/);
  assert.match(esc[0].reason!, /1 dari 2 pinjaman target lunas \(Kredivo\)/);
  assert.match(esc[0].reason!, /Konfirmasi lunas/);
  await dispatch(store, t, new Date(now.getTime() + 30_000));
  assert.match(t.sent[0].text, /1 dari 2 pinjaman yang perlu diselesaikan sudah tercatat lunas di SLIK/);
  assert.ok(!/Kredivo|Neo|kol/i.test(t.sent[0].text));
});

test("siklus SLIK: usulan cek ulang untuk admin, tidak ada pemeriksaan otomatis", async () => {
  const { store } = await setup([{ at: "2026-12-01T00:00:00Z", raw: { credits: [credit("f1", "Active"), credit("f2", "Active")] } }]);
  store.actionRows.push({ id: "p", lead_id: "l1", kind: "escalation", trigger: "Konfirmasi kreditur", dedupe_key: "payoff:w1", status: "ditahan", autonomy: "usulan", reason: "", body: null, data: {}, recipient: "admin", reply: false, not_after: null, created_at: "2027-01-05T00:00:00Z", sent_at: null, attempts: 0, next_attempt_at: null } as any);
  await slikCycle(store, new Date("2027-01-10T10:00:00+07:00"));
  const rec = store.actionRows.find((a) => a.dedupe_key.startsWith("slik-recheck:"))!;
  assert.match(rec.reason!, /Usulan BI Checking ulang/);
  assert.match(rec.reason!, /ditunda|berbayar/);
  assert.equal(rec.recipient, "admin");
});

test("lulus: dikonfirmasi admin hanya bila kriteria terpenuhi; yang lulus tidak dikirimi pesan otomatis", async () => {
  const { store } = await setup([]);
  await assert.rejects(() => confirmGraduation(store, "l1", "admin", new Date("2027-04-10T10:00:00+07:00")), /belum selesai|belum terpenuhi/);
  store.settingsValue = { ...store.settingsValue, graduated: ["l1"] } as any;
  const before = store.actionRows.length;
  await plan(store, new Date("2027-01-02T10:00:00+07:00"));
  assert.equal(store.actionRows.filter((a) => a.lead_id === "l1" && a.recipient === "customer").length, 0);
  assert.ok(store.actionRows.length >= before);
});

test("Kol memburuk atau membaik terdeteksi untuk admin, tidak masuk ringkasan nasabah", () => {
  const k = (id: string, kol: string) => ({ ...credit(id, "Active"), kolektabilitas: kol });
  const prev = toSlikSnapshot({ credits: [k("f1", "Kol 2"), k("f2", "Kol 4")] }, "2026-12-01T00:00:00Z");
  const latest = toSlikSnapshot({ credits: [k("f1", "Kol 3"), k("f2", "Kol 3")] }, "2027-01-20T00:00:00Z");
  const cmp = compareSlik(prev, latest, cust());
  assert.deepEqual([cmp.kolWorse, cmp.kolBetter], [["f1"], ["f2"]]);
  assert.ok(!/kol/i.test(slikSummaryText(cmp)));
});

test("cek ulang SLIK: sakelar mati = usulan satu klik; sakelar nyala dan pagar lolos = dijalankan sekali; belum pasti tidak diulang", async () => {
  const row = { at: "2026-12-01T00:00:00Z", raw: { credits: [credit("f1", "Active"), credit("f2", "Active")] } };
  const claim = { id: "p", lead_id: "l1", kind: "escalation", trigger: "Konfirmasi kreditur", dedupe_key: "payoff:w1", status: "ditahan", autonomy: "usulan", reason: "", body: null, data: {}, recipient: "admin", reply: false, not_after: null, created_at: "2027-02-05T00:00:00Z", sent_at: null, attempts: 0, next_attempt_at: null } as any;
  const mk = (outcome: "ok" | "uncertain") => {
    const calls: string[] = [];
    return { calls, bi: { upload: async () => ({ runId: "", name: null, dob: null, nik4: null }), confirm: async () => {}, check: async () => { calls.push("check"); return outcome === "ok" ? { status: "ok" as const } : { status: "uncertain" as const }; }, runs: async () => [], recordConsent: async () => {} } };
  };
  const now = new Date("2027-02-10T10:00:00+07:00");
  // sakelar mati
  let { store } = await setup([row]);
  store.actionRows.push({ ...claim });
  let m = mk("ok");
  await slikCycle(store, now, m.bi);
  assert.deepEqual(m.calls, []);
  assert.equal(store.actionRows.find((a) => a.dedupe_key.startsWith("slik-recheck:"))!.data.runnable, true);
  // sakelar nyala
  ({ store } = await setup([row]));
  store.settingsValue = { ...store.settingsValue, autoBi: { enabled: true, perDay: 3, perMonth: 10 } } as any;
  store.actionRows.push({ ...claim });
  m = mk("ok");
  await slikCycle(store, now, m.bi);
  await slikCycle(store, now, m.bi);
  assert.deepEqual(m.calls, ["check"], "sekali saja walau siklus diulang");
  // belum pasti
  ({ store } = await setup([row]));
  store.settingsValue = { ...store.settingsValue, autoBi: { enabled: true, perDay: 3, perMonth: 10 } } as any;
  store.actionRows.push({ ...claim });
  m = mk("uncertain");
  await slikCycle(store, now, m.bi);
  await slikCycle(store, now, m.bi);
  assert.deepEqual(m.calls, ["check"]);
  assert.match(store.actionRows.find((a) => a.dedupe_key.startsWith("slik-recheck:"))!.reason!, /uncertain/);
});
