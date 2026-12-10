// Kontak otomatis, validasi bukti bayar, dan wawasan admin. Semua data contoh; tidak ada pesan nyata.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, totals } from "../lib/v4/engine";
import { enrichmentSchema } from "../lib/v4/enrichment";
import { dispatch, handleInbound, plan } from "../lib/v4/agent/engine";
import { syncContacts } from "../lib/v4/agent/contacts";
import { flagProof, retryProof, reverseProof, validateProof } from "../lib/v4/agent/validation";
import { editSigns, parseProof } from "../lib/v4/agent/proof";
import { earlyWarnings, priorities, readiness, scoreChange } from "../lib/v4/agent/insights";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { findProject, projectSchema } from "../lib/v4/projects";
import type { Customer } from "../lib/v4/agent/types";

const phone = "6281200000001";
const at = (s: string) => new Date(s + "+07:00");
const now = at("2026-12-18T10:00:00");
const admin = { id: "admin-1", role: "organization_admin" };

function saver(lead_id = "lead-1", number = "081200000001"): Customer {
  const s = emptyState() as any;
  s.enrichment = { data: enrichmentSchema.parse({ borrower: { phone: number } }), status: "draft", corrections: [] };
  s.programs = [{
    id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z",
    terms: { start: "2026-10-01", price: 500_000_000, target: 50_000_000, calculation: { fee: 0, initial: 0 } },
    schedule: [["2026-10-18", 1], ["2026-11-18", 2], ["2026-12-18", 3], ["2027-01-18", 4]].map(([due, month]) => ({ month, due, saving: 8_333_333, fee: 0, debt: 0, total: 8_333_333 })),
  }];
  s.payments = [1, 2].map((month) => ({ id: "pay" + month, program: "p1", month, status: "verified", proof: "x", reference: "r" + month, amount: 8_333_333, allocation: { saving: 8_333_333, fee: 0, debt: 0, unapplied: 0 } }));
  return { lead_id, name: "Contoh Nasabah", state: s, bi_consent_expires: null, accounts: ["1234567890"] };
}
const good = { amount: 8_333_333, date: "2026-12-18", account: "1234567890", sender: "Contoh Nasabah", reference: "TRX1", confidence: 96, path: "org/lead/file" };

async function setup(customers = [saver()]) {
  const store = new MemoryStore(customers);
  store.settingsValue = { ...store.settingsValue, enabled: true };
  store.agentActor = { id: "agent-user", role: "finance" };
  await syncContacts(store, at("2026-12-01T09:00:00"));
  const wa = new MockTransport();
  await wa.connect();
  return { store, wa };
}
let n = 0;
const send = (store: MemoryStore, read: Partial<typeof good> = {}, bytes = [++n], from = phone) =>
  handleInbound(store, { from, text: "", wa_id: "img" + ++n, image: { bytes: new Uint8Array(bytes), mime: "image/jpeg" } }, now, { readProof: async () => ({ ...good, ...read }) });
const paid = (store: MemoryStore) => totals(store.customerRows[0].state as any, "p1").saving;

test("nomor dari data nasabah otomatis jadi kontak; STOP tetap menang dan nomor baru ikut diperbarui", async () => {
  const { store } = await setup();
  const first = (await store.consent("lead-1"))!;
  assert.equal(first.phone, phone);
  assert.ok(first.opted_in_at && /otomatis/i.test(first.source));
  await handleInbound(store, { from: phone, text: "STOP", wa_id: "s1" }, now);
  await syncContacts(store, now);
  assert.ok((await store.consent("lead-1"))!.opted_out_at);
  (store.customerRows[0].state as any).enrichment.data.borrower.phone = "081299999999";
  await syncContacts(store, now);
  const changed = (await store.consent("lead-1"))!;
  assert.equal(changed.phone, "6281299999999");
  assert.ok(changed.opted_out_at);
});

test("kontak: nomor kosong dilewati, nomor yang pernah STOP tetap berhenti untuk nasabah baru", async () => {
  const { store } = await setup([saver("lead-1"), saver("lead-2", "")]);
  assert.equal(await store.consent("lead-2"), null);
  await handleInbound(store, { from: phone, text: "BERHENTI", wa_id: "s2" }, now);
  store.customerRows.push(saver("lead-3"));
  await syncContacts(store, now);
  assert.ok((await store.consent("lead-3"))!.opted_out_at);
});

test("bukti lolos semua pemeriksaan: setoran lunas otomatis dan konfirmasi terkirim", async () => {
  const { store, wa } = await setup();
  assert.equal(await send(store), "proof");
  assert.equal(paid(store), 3 * 8_333_333);
  assert.equal(store.proofRows[0].status, "otomatis");
  await dispatch(store, wa, now);
  assert.match(wa.sent[0].text!, /Rp ?24\.999\.999.*50%/);
  assert.ok(store.auditRows.some((a) => a.kind === "validasi_bukti"));
});

test("bukti ganda tidak divalidasi", async () => {
  const { store } = await setup();
  await send(store, {}, [7]);
  await send(store, {}, [7]);
  assert.equal(store.proofRows[1].status, "perlu_cek");
  assert.match(store.proofRows[1].reason!, /ganda/i);
  assert.equal(paid(store), 3 * 8_333_333);
});

test("nominal beda, rekening beda, keyakinan rendah, suntingan, atau tanpa petugas agen masuk antrean", async () => {
  for (const [read, bytes, why] of [
    [{ amount: 8_000_000 }, [11], /nominal/i],
    [{ account: "9999999999" }, [12], /rekening/i],
    [{ date: null }, [13], /tanggal/i],
    [{ confidence: 62 }, [14], /keyakinan/i],
    [{}, [...Buffer.from("Adobe Photoshop")], /suntingan/i],
  ] as const) {
    const { store, wa } = await setup();
    await send(store, read as any, [...bytes]);
    assert.equal(store.proofRows[0].status, "perlu_cek", String(why));
    assert.match(store.proofRows[0].reason!, why);
    assert.equal(paid(store), 2 * 8_333_333);
    await dispatch(store, wa, now);
    assert.doesNotMatch(wa.sent[0]?.text || "", /tercatat/);
  }
  const { store } = await setup();
  store.agentActor = null;
  await send(store);
  assert.equal(store.proofRows[0].status, "perlu_cek");
  assert.equal(paid(store), 2 * 8_333_333);
});

test("rekening tersamar dicocokkan empat digit akhir; terlambat tetap sah dan diberi tanda", async () => {
  const { store } = await setup();
  (store.customerRows[0].state as any).programs[0].schedule[2].due = "2026-12-17";
  await send(store, { account: "7890" });
  assert.equal(store.proofRows[0].status, "otomatis");
  assert.equal(store.proofRows[0].late_days, 1);
});

test("nomor tidak terdaftar atau sudah berhenti diabaikan", async () => {
  const { store } = await setup();
  assert.equal(await send(store, {}, [21], "628555000111"), "ignored");
  await handleInbound(store, { from: phone, text: "STOP", wa_id: "s3" }, now);
  await send(store, {}, [22]);
  assert.equal(store.proofRows.length, 0);
  assert.equal(paid(store), 2 * 8_333_333);
});

test("batalkan validasi mengembalikan status dan mengirim koreksi", async () => {
  const { store, wa } = await setup();
  await send(store);
  await reverseProof(store, store.proofRows[0].id, admin, now);
  assert.equal(store.proofRows[0].status, "dibatalkan");
  assert.equal(paid(store), 2 * 8_333_333);
  await dispatch(store, wa, now);
  assert.match(wa.sent.map((m) => m.text).join(" "), /batalkan/);
  assert.ok(!wa.sent.some((m) => /sudah tercatat/.test(m.text!)), "konfirmasi lama tidak ikut terkirim");
  await assert.rejects(reverseProof(store, store.proofRows[0].id, admin, now));
});

test("validasi manual, minta bukti ulang, dan tandai janggal", async () => {
  const { store } = await setup();
  await send(store, { amount: 8_000_000 }, [31]);
  await validateProof(store, store.proofRows[0].id, { amount: 8_000_000, date: "2026-12-18" }, admin, now);
  assert.equal(store.proofRows[0].status, "manual");
  assert.equal(paid(store), 2 * 8_333_333 + 8_000_000);
  await send(store, { confidence: 10 }, [32]);
  await retryProof(store, store.proofRows[1].id, admin, now);
  assert.equal(store.proofRows[1].status, "ulang");
  assert.ok(store.actionRows.some((a) => a.status === "disetujui" && /kirim ulang/.test(a.body || "")));
  await send(store, { confidence: 10 }, [33]);
  await flagProof(store, store.proofRows[2].id, admin, now);
  assert.equal(store.proofRows[2].status, "janggal");
});

test("pembaca bukti: rekening, pengirim, referensi; tanda suntingan dari metadata", () => {
  const r = parseProof("Transfer Berhasil\n18 Des 2026\nRekening Tujuan 123-456-7890\nDari: BUDI SANTOSO\nNo. Ref TRX99812\nNominal Rp 4.166.667");
  assert.deepEqual([r.amount, r.date, r.account, r.sender, r.reference], [4_166_667, "2026-12-18", "1234567890", "BUDI SANTOSO", "TRX99812"]);
  assert.equal(parseProof("Ke rekening ****7890 Rp 10.000").account, "7890");
  assert.equal(editSigns(Buffer.from("xxxx Canva xxxx")), true);
  assert.equal(editSigns(new Uint8Array([255, 216, 255])), false);
});

test("prioritas, peringatan dini, perubahan skor, dan kesiapan hanya untuk admin", async () => {
  const late = saver("lead-9");
  (late.state as any).payments = [];
  (late.state as any).scores = [
    { score: 50, details: [{ key: "dbr", label: "DBR", contribution: 10 }, { key: "slik", label: "SLIK", contribution: 20 }], calculated_at: "2026-11-01" },
    { score: 58, details: [{ key: "dbr", label: "DBR", contribution: 17 }, { key: "slik", label: "SLIK", contribution: 21 }], calculated_at: "2026-12-01" },
  ];
  const top = priorities([saver("lead-1"), late], "2026-12-15", { pending: {} });
  assert.equal(top[0].lead_id, "lead-9");
  assert.match(top[0].reason, /lewat jatuh tempo/);
  const warn = earlyWarnings([late], "2026-12-15", { lastOut: {}, lastIn: {} });
  assert.equal(warn[0].level, "Tinggi");
  assert.ok(warn[0].reasons.length >= 1);
  const change = scoreChange(late.state)!;
  assert.deepEqual([change.delta, change.factors[0].label, change.factors[0].delta], [8, "DBR", 7]);
  const pack = readiness(late.state, "2026-12-15")!;
  assert.equal(pack.ready, false);
  assert.ok(pack.blockers.length);
  const { store } = await setup([late]);
  await plan(store, at("2026-12-15T09:00:00"));
  assert.ok(store.actionRows.filter((a) => a.kind === "late_risk").every((a) => a.recipient === "admin" && a.body === null));
});

test("satu nomor dipakai dua nasabah: pertanyaan tidak dijawab otomatis, diserahkan ke admin", async () => {
  const { store } = await setup([saver("lead-1"), saver("lead-2")]);
  await handleInbound(store, { from: phone, text: "kapan jatuh tempo", wa_id: "q1" }, now);
  assert.equal(store.actionRows.filter((a) => a.kind === "answer_question").length, 0);
  assert.ok(store.actionRows.some((a) => a.kind === "escalation"));
  await send(store, {}, [41]);
  assert.equal(store.proofRows[0].status, "perlu_cek");
  assert.ok(!store.actionRows.some((a) => a.kind === "payment_proof"), "tidak menyapa dengan nama salah satu nasabah");
});

test("pencatatan terputus di tengah: validasi manual melanjutkan pembayaran yang sama, tidak dobel", async () => {
  const { store } = await setup();
  const real = store.transact.bind(store);
  store.transact = async (lead, actor, action, data) => {
    if (action === "payment-verify") throw new Error("koneksi putus");
    return real(lead, actor, action, data);
  };
  await send(store, {}, [42]);
  assert.equal(store.proofRows[0].status, "perlu_cek");
  assert.ok(store.proofRows[0].payment_id);
  store.transact = real;
  await validateProof(store, store.proofRows[0].id, { amount: 8_333_333, date: "2026-12-18" }, admin, now);
  assert.equal((store.customerRows[0].state as any).payments.length, 3);
  assert.equal(paid(store), 3 * 8_333_333);
});

test("ringkasan harian admin memuat nama prioritas", async () => {
  const late = saver("lead-9");
  (late.state as any).payments = [];
  const { store } = await setup([late]);
  await plan(store, at("2026-12-15T08:30:00"));
  assert.match(store.actionRows.find((a) => a.kind === "admin_digest")!.body!, /Prioritas: Contoh Nasabah/);
});

test("master proyek: dicocokkan lewat id atau nama; rekening mengikuti proyek nasabah", async () => {
  const list = [
    { id: "pr-a", name: "Griya Contoh", account_number: "1111111111" },
    { id: "pr-b", name: "Taman Contoh", account_number: "2222222222" },
  ];
  const withProperty = (property: any) => ({ ...(saver().state as any), enrichment: { data: enrichmentSchema.parse({ property }), status: "draft", corrections: [] } });
  assert.equal(findProject(withProperty({ master_id: "pr-b", project: "Griya Contoh" }), list)!.id, "pr-b");
  assert.equal(findProject(withProperty({ project: "  griya contoh " }), list)!.id, "pr-a");
  assert.equal(findProject(withProperty({ project: "Lain" }), list), null);
  const { store } = await setup();
  store.customerRows[0].accounts = ["2222222222"];
  await send(store, {}, [51]);
  assert.match(store.proofRows[0].reason!, /rekening/i);
  store.customerRows[0].accounts = [];
  await send(store, { date: "2026-12-17" }, [52]);
  assert.match(store.proofRows[1].reason!, /proyek nasabah/);
});

test("isian master proyek: rekening hanya angka, tipe unit berharga", () => {
  const ok = projectSchema.parse({ name: "Griya Contoh", bank_name: "BTN", account_number: "123-456-7890", account_holder: "PT Contoh", units: [{ type: "36/72", price: 500_000_000, land: 72, building: 36, bedrooms: 2, bathrooms: 1, spec: "Bata ringan" }] });
  assert.equal(ok.account_number, "1234567890");
  assert.throws(() => projectSchema.parse({ name: "X", account_number: "12", units: [] }));
});
