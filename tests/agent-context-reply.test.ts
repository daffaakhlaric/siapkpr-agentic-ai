// Balasan "ok" sesuai konteks, langkah berikutnya, dan pelepasan pesan tertahan saat opt-in. Data contoh, transport tidak dipakai.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { handleInbound, optIn } from "../lib/v4/agent/engine";
import { syncContacts } from "../lib/v4/agent/contacts";
import { MemoryStore } from "../lib/v4/agent/store";
import { nextSteps } from "../lib/v4/agent/next-steps";
import type { Customer } from "../lib/v4/agent/types";

const phone = "6281200000001";
const at = (s: string) => new Date(s + "+07:00");
const now = at("2026-12-10T13:19:00");

function customer(over: any = {}, opts: { done?: boolean; program?: boolean } = {}): Customer {
  const s = emptyState() as any;
  s.profiles = [{ owner: "borrower", employment: "karyawan tetap", phone }];
  if (opts.program !== false) {
    s.programs = [{
      id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z",
      terms: { price: 500_000_000, target: 20_000_000, calculation: { fee: 0, initial: 0 } },
      schedule: [["2026-11-18", 1], ["2026-12-18", 2]].map(([due, month]) => ({ month, due, saving: 10_000_000, fee: 0, debt: 0, total: 10_000_000 })),
    }];
    s.payments = (opts.done ? [1, 2] : [1]).map((month) => ({ id: "pay" + month, program: "p1", month, status: "verified", proof: "x", amount: 10_000_000, allocation: { saving: 10_000_000, fee: 0, debt: 0, unapplied: 0 } }));
  }
  Object.assign(s, over);
  return { lead_id: "lead-1", name: "Achmad Contoh", state: s, bi_consent_expires: "2026-12-11T00:00:00Z" };
}

async function setup(c = customer()) {
  const store = new MemoryStore([c]);
  store.settingsValue = { ...store.settingsValue, enabled: true };
  await optIn(store, c.lead_id, phone, "formulir", "admin-1", at("2026-12-01T09:00:00"));
  return store;
}
async function sentAgent(store: MemoryStore, kind: string, sentAt: Date, data: Record<string, unknown> = {}) {
  const row = await store.insertAction({ lead_id: "lead-1", kind: kind as any, trigger: kind, dedupe_key: `${kind}:${+sentAt}`, status: "terkirim", autonomy: "otomatis", reason: null, body: "pesan agen", data, recipient: "customer", reply: false, not_after: null } as any, sentAt);
  row!.sent_at = sentAt.toISOString();
  return row!;
}
const bodies = (store: MemoryStore) => store.actionRows.map((a) => `${a.recipient}|${a.kind}|${a.body ?? ""}|${a.reason ?? ""}`);

test("nextSteps: dokumen kurang, pembayaran berikutnya; tanpa program menyebut pilihan program", () => {
  assert.ok(nextSteps(customer({}, { program: false }), "2026-12-10").some((s) => /rekening koran/i.test(s)));
  const steps = nextSteps(customer(), "2026-12-10");
  assert.ok(steps.some((s) => /Rp10\.000\.000|Rp 10\.000\.000/.test(s) && /18 Des/.test(s)), steps.join(" | "));
  const none = nextSteps(customer({}, { program: false }), "2026-12-10");
  assert.ok(none.some((s) => /Save to Own/.test(s) && /melunasi pinjaman/.test(s)), none.join(" | "));
});

test("ok setelah pesan perpanjangan persetujuan: dibaca 'ya', diteruskan ke admin, lalu langkah berikutnya", async () => {
  const store = await setup();
  await sentAgent(store, "consent_renewal", new Date(+now - 3_600_000));
  const r = await handleInbound(store, { from: phone, text: "Ok", wa_id: "in-1" }, now);
  assert.equal(r, "answered");
  const all = bodies(store).join("\n");
  assert.match(all, /customer\|answer_question\|.*perpanjangan persetujuan/);
  assert.match(all, /admin\|escalation\|.*setuju perpanjang/is);
  assert.match(all, /langkah berikutnya untuk Anda: \(1\)/);
});

test("ok 4 hari setelah pesan perpanjangan tidak dianggap 'ya'", async () => {
  const store = await setup();
  await sentAgent(store, "consent_renewal", new Date(+now - 4 * 86_400_000));
  await handleInbound(store, { from: phone, text: "ok", wa_id: "in-1" }, now);
  assert.ok(!bodies(store).some((b) => /perpanjangan persetujuan/.test(b)));
});

test("ok setelah tawaran jadwal baru (playbook pemulihan): dicatat setuju dan diteruskan ke admin", async () => {
  const store = await setup();
  await sentAgent(store, "playbook", new Date(+now - 3_600_000), { playbook: "pemulihan", template: "recovery_offer" });
  await handleInbound(store, { from: phone, text: "iya", wa_id: "in-1" }, now);
  const all = bodies(store).join("\n");
  assert.match(all, /customer\|answer_question\|.*jadwal baru kami catat/);
  assert.match(all, /admin\|escalation\|.*menerima jadwal baru/is);
});

test("ok biasa tanpa pertanyaan: kirim langkah berikutnya sekali per 24 jam", async () => {
  const store = await setup();
  await handleInbound(store, { from: phone, text: "oke", wa_id: "in-1" }, now);
  assert.equal(bodies(store).filter((b) => /langkah berikutnya/.test(b)).length, 1);
  await handleInbound(store, { from: phone, text: "siap", wa_id: "in-2" }, new Date(+now + 3_600_000));
  assert.equal(bodies(store).filter((b) => /langkah berikutnya/.test(b)).length, 1);
});

test("ok tanpa pertanyaan dan tanpa langkah tersisa: tetap tidak dibalas", async () => {
  const store = await setup(customer({ document_policy: { statement_months: 0, salary_months: 0 } }, { done: true }));
  const before = store.actionRows.length;
  const r = await handleInbound(store, { from: phone, text: "terima kasih", wa_id: "in-1" }, now);
  assert.equal(r, "recorded");
  assert.equal(store.actionRows.length, before);
});

test("syncContacts melepas pesan yang tertahan karena belum opt-in; yang lewat waktunya tetap tertahan", async () => {
  const c = customer();
  const store = new MemoryStore([c]);
  store.settingsValue = { ...store.settingsValue, enabled: true };
  const held = await store.insertAction({ lead_id: "lead-1", kind: "consent_renewal", trigger: "Persetujuan BI Checking hampir berakhir", dedupe_key: "consent:1", status: "ditahan", autonomy: "otomatis", reason: "Nomor belum opt-in atau sudah berhenti.", body: "Halo", data: {}, recipient: "customer", reply: false, not_after: "2026-12-11" } as any, now);
  const old = await store.insertAction({ lead_id: "lead-1", kind: "saving_reminder", trigger: "H-3", dedupe_key: "rem:1", status: "ditahan", autonomy: "otomatis", reason: "Nomor belum opt-in atau sudah berhenti.", body: "Halo", data: {}, recipient: "customer", reply: false, not_after: "2026-12-01" } as any, now);
  await syncContacts(store, now);
  assert.equal(store.actionRows.find((a) => a.id === held!.id)!.status, "disetujui");
  assert.equal(store.actionRows.find((a) => a.id === old!.id)!.status, "ditahan");
});

test("pesan tertahan (termasuk tawaran jadwal baru) langsung masuk antrean kirim saat opt-in: tanpa antrean persetujuan", async () => {
  const c = customer();
  const store = new MemoryStore([c]);
  store.settingsValue = { ...store.settingsValue, enabled: true };
  const offer = await store.insertAction({ lead_id: "lead-1", kind: "playbook", trigger: "Pemulihan", dedupe_key: "rec:1", status: "ditahan", autonomy: "usulan", reason: "Nomor belum opt-in atau sudah berhenti.", body: "Halo", data: { template: "recovery_offer" }, recipient: "customer", reply: false, not_after: "2026-12-20" } as any, now);
  await syncContacts(store, now);
  assert.equal(store.actionRows.find((a) => a.id === offer!.id)!.status, "disetujui");
});

test("[review] next_steps: program aktif tidak diminta berkas; program selesai tidak ditawari pilihan program", () => {
  const active = nextSteps(customer(), "2026-12-10");
  assert.ok(!active.some((s) => /berkas/.test(s)), active.join(" | "));
  const done = customer({}, { done: true });
  (done.state as any).programs[0].status = "completed";
  assert.ok(!nextSteps(done, "2026-12-10").some((s) => /program Save to Own/.test(s)));
  const fresh = nextSteps(customer({}, { program: false }), "2026-12-10");
  assert.ok(fresh.some((s) => /rekening koran/.test(s)) && fresh.some((s) => /program Save to Own/.test(s)), fresh.join(" | "));
});

test("[review] 'terima kasih' bukan persetujuan; 'mau' dan 'setuju' adalah persetujuan", async () => {
  const thanks = await setup();
  await sentAgent(thanks, "consent_renewal", new Date(+now - 3_600_000));
  await handleInbound(thanks, { from: phone, text: "terima kasih", wa_id: "in-1" }, now);
  assert.ok(!bodies(thanks).some((b) => /perpanjangan persetujuan/.test(b)));
  for (const word of ["mau", "setuju kak"]) {
    const s = await setup();
    await sentAgent(s, "consent_renewal", new Date(+now - 3_600_000));
    await handleInbound(s, { from: phone, text: word, wa_id: "in-" + word }, now);
    assert.ok(bodies(s).some((b) => /perpanjangan persetujuan/.test(b)), word);
  }
});
