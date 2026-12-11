// Prospek (Fase 3B): pendaftaran, persetujuan YA, tindak lanjut, STOP, corong, jalur yang disarankan, dan pesan hasil SLIK.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { dispatch, handleInbound, plan } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { render, defaultTemplates } from "../lib/v4/agent/text";
import { FUNNEL, HELD_PROSPECT, funnelCounts, isProspek, prospectStage, registerProspects, releaseProspects, syncFunnel } from "../lib/v4/companion/prospect";
import { prospectSlikCycle } from "../lib/v4/companion/prospect-slik";
import { slikResumeSections } from "../lib/v4/companion/slik-resume-pdf";
import { recommendPath, slikFacts, slikMessageVars } from "../lib/v4/companion/recommend";

const at = (s: string) => new Date(s + "+07:00");
let seq = 0;
const wa = "6281200000009";
const reply = (text: string, from = wa) => ({ from, text, wa_id: "in-" + ++seq });

async function setup(settings: Record<string, unknown> = {}) {
  const store = new MemoryStore([]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, prospectApproved: true, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, coldPerDay: 20, perDay: 100000, ...settings } as any;
  const t = new MockTransport();
  await t.connect();
  return { store, t };
}
const row = (phone = "081200000009", over: Record<string, unknown> = {}) => ({ phone, nickname: "Sari", source: "formulir_situs", project: "Perumahan Contoh", ...over });
const now = at("2026-12-11T10:00:00");

test("pendaftaran: wajib centang pemilik nomor dan sumber; duplikat, nomor tidak sah, dan STOP ditolak dengan alasan", async () => {
  const { store } = await setup();
  await assert.rejects(registerProspects(store, [row()], { attested: false }, "a", now), /pemilik nomor/);
  const r = await registerProspects(store, [row("081200000001"), row("081200000001"), row("12"), row("081200000003", { source: "" }), row("081200000004", { source: "ngawur" })], { attested: true }, "a", now);
  assert.equal(r.accepted, 1);
  assert.deepEqual(r.rejected.map((x) => x.row), [2, 3, 4, 5]);
  assert.match(r.rejected[0].problem, /dobel/);
  assert.match(r.rejected[2].problem, /Sumber/);
  assert.ok(r.rejected.every((x) => !/\d{8,}/.test(x.phone)), "nomor yang ditolak disamarkan");
  // nomor yang sudah terdaftar, dan nomor yang pernah STOP
  const again = await registerProspects(store, [row("081200000001")], { attested: true }, "a", now);
  assert.match(again.rejected[0].problem, /sudah terdaftar/);
  const c = (await store.consents())[0];
  await store.saveConsent({ ...c, opted_out_at: now.toISOString() });
  assert.match((await registerProspects(store, [row("081200000001")], { attested: true }, "a", now)).rejected[0].problem, /STOP/);
  const dry = await registerProspects(store, [row("081200000007")], { attested: true, dry: true }, "a", now);
  assert.equal(dry.accepted, 1);
  assert.equal((await store.prospects()).length, 1, "pratinjau tidak menyimpan apa pun");
});

test("pesan pertama ditahan sampai legal menyetujui, lalu dilepas paling banyak coldPerDay per hari", async () => {
  const { store, t } = await setup({ prospectApproved: false, coldPerDay: 2 });
  await registerProspects(store, ["01", "02", "03"].map((n) => row("0812000000" + n)), { attested: true }, "a", now);
  await plan(store, now);
  await dispatch(store, t, now);
  assert.equal(t.sent.length, 0);
  const opens = store.actionRows.filter((a) => a.kind === "opening");
  assert.equal(opens.length, 3);
  assert.ok(opens.every((a) => a.status === "ditahan" && a.data.held === HELD_PROSPECT));
  assert.equal(await releaseProspects(store, now), 0, "tanpa persetujuan legal tidak ada yang dilepas");
  store.settingsValue = { ...store.settingsValue, prospectApproved: true } as any;
  assert.equal(await releaseProspects(store, now), 2);
  assert.equal(await releaseProspects(store, now), 0, "sisa jatah hari ini habis");
  assert.equal(await releaseProspects(store, at("2026-12-12T10:00:00")), 1);
  await dispatch(store, t, at("2026-12-12T10:01:00"));
  assert.match(t.sent[0].text, /Nomor Anda kami terima dari formulir yang Anda isi di situs SiapKPR/);
  assert.match(t.sent[0].text, /Balas STOP untuk berhenti\.$/);
});

test("balas YA: opt-in, tonggak setuju tercatat, langsung diminta KTP walau kotak legal SLIK belum dicentang; follow up dibatalkan", async () => {
  const { store, t } = await setup();
  await registerProspects(store, [row()], { attested: true }, "a", now);
  await plan(store, now);
  await dispatch(store, t, now);
  assert.equal(t.sent.length, 1);
  const lead = (await store.prospects())[0].lead_id;
  assert.equal(isProspek(await store.consent(lead)), true);
  // pertanyaan dulu: hanya diminta setuju, sekali per 24 jam
  assert.equal(await handleInbound(store, reply("ini apa ya?"), at("2026-12-11T10:05:00")), "answered");
  assert.equal(await handleInbound(store, reply("hello?"), at("2026-12-11T10:06:00")), "recorded");
  assert.equal(await handleInbound(store, reply("YA"), at("2026-12-11T10:10:00")), "opted_in");
  const c = await store.consent(lead);
  assert.ok(c?.opted_in_at);
  assert.equal((await store.prospects())[0].funnel.consented_at, at("2026-12-11T10:10:00").toISOString());
  await dispatch(store, t, at("2026-12-11T10:11:00"));
  assert.ok(t.sent.some((m) => /KTP/.test(m.text)));
  assert.ok(!t.sent.some((m) => /Tim kami akan menghubungi/.test(m.text)));
  assert.ok(!t.sent.some((m) => /STOP/.test(m.text) && /Terima kasih Sari/.test(m.text)), "balasan tidak ditutup STOP");
});

test("tanpa balasan: H+1 dan H+3 lalu tidak merespons; menolak atau STOP menghentikan dan tidak ada pesan lagi", async () => {
  const { store, t } = await setup();
  await registerProspects(store, [row("081200000001"), row("081200000002"), row("081200000003")], { attested: true }, "a", now);
  await plan(store, now);
  await dispatch(store, t, now);
  const [a, b, c] = (await store.prospects()).map((p) => p.lead_id);
  const phones: Record<string, string> = { [a]: "6281200000001", [b]: "6281200000002", [c]: "6281200000003" };
  assert.equal(await handleInbound(store, reply("tidak", phones[b]), at("2026-12-11T11:00:00")), "declined");
  assert.equal(await handleInbound(store, reply("STOP", phones[c]), at("2026-12-11T11:00:00")), "stopped");
  for (const [day, hour] of [["12", "11"], ["14", "11"], ["15", "11"]]) {
    await plan(store, at(`2026-12-${day}T${hour}:00:00`));
    await dispatch(store, t, at(`2026-12-${day}T${hour}:01:00`));
  }
  const texts = t.sent.map((m) => m.text);
  assert.equal(texts.filter((x) => /Pesan kami kemarin belum sempat Anda balas/.test(x)).length, 1);
  assert.equal(texts.filter((x) => /pesan terakhir dari kami/.test(x)).length, 1);
  const ps = await store.prospects();
  assert.equal(ps.find((p) => p.lead_id === a)!.status, "tidak_merespons");
  assert.equal(ps.find((p) => p.lead_id === b)!.status, "berhenti");
  assert.equal(prospectStage(ps.find((p) => p.lead_id === c)!, await store.consent(c)), "Berhenti");
});

test("setelah YA langsung diminta KTP (pemberitahuan SLIK) bila teks legal disetujui, tanpa tanya rumah", async () => {
  const { store, t } = await setup({ slikNoticeApproved: true, waveSize: 20 });
  await registerProspects(store, [row()], { attested: true }, "a", now);
  await plan(store, now);
  await dispatch(store, t, now);
  await handleInbound(store, reply("ya"), at("2026-12-11T10:10:00"));
  await dispatch(store, t, at("2026-12-11T10:11:00"));
  assert.equal(store.actionRows.filter((a) => a.kind === ("ktp_notice" as never)).length, 1);
  assert.ok(t.sent.some((m) => /foto KTP/.test(m.text)));
  assert.ok(!t.sent.some((m) => /rumah seperti apa/.test(m.text)));
  await plan(store, at("2026-12-11T10:40:00"));
  assert.equal(store.actionRows.filter((a) => a.kind === ("ktp_notice" as never)).length, 1, "tidak dobel");
});

test("tonggak corong dibaca dari data yang ada dan dihitung per tahap", async () => {
  const { store } = await setup();
  await registerProspects(store, [row("081200000001"), row("081200000002")], { attested: true }, "a", now);
  const [a] = (await store.prospects()).map((p) => p.lead_id);
  const cu = store.customerRows.find((c) => c.lead_id === a)!;
  cu.state = emptyState() as any;
  store.actionRows.push({ id: "k", lead_id: a, kind: "ktp_job", trigger: "", dedupe_key: "ktp-job:" + a, status: "ditahan", autonomy: "usulan", reason: null, body: null, data: {}, recipient: "admin", reply: false, not_after: null, created_at: "2026-12-11T03:00:00Z", sent_at: null, attempts: 0, next_attempt_at: null } as any);
  await syncFunnel(store, now);
  const counts = Object.fromEntries(funnelCounts(await store.prospects()).map((x) => [x.step, x.count]));
  assert.equal(counts.registered_at, 2);
  assert.equal(counts.ktp_at, 1);
  assert.equal(counts.program_at, 0);
  assert.deepEqual(FUNNEL.length, 7);
});

const credit = (over: Record<string, unknown>) => ({ credit_id: String(Math.random()), organisasi: "Kreditur Rahasia", jenis_kredit: "Kredit Tanpa Agunan", kolektabilitas: "1", status: "Aktif", waktu_pinjam: "2024-01-01 - 2028-01-01", baki_debit: 5_000_000, plafon_awal: 9_000_000, ...over });
const TODAY = "2026-12-11";

test("recommendPath: urutan aturan deterministik", () => {
  const facts = (raw: unknown[]) => slikFacts({ credits: raw }, TODAY);
  assert.equal(recommendPath(facts([credit({ kolektabilitas: "4", baki_debit: 3_000_000 })])), "pelunasan");
  assert.equal(recommendPath(facts([credit({ waktu_pinjam: "2026-06-01 - 2028-01-01" })])), "menabung", "lancar tetapi riwayat tipis");
  assert.equal(recommendPath(facts([])), "menabung", "tanpa riwayat");
  const lancar = facts([credit({})]);
  assert.equal(recommendPath(lancar, { wantsToMoveSoon: true, canPayMonthly: true }), "sewa");
  assert.equal(recommendPath(lancar, { wantsToMoveSoon: true, canPayMonthly: null }), "tim");
  assert.equal(recommendPath(lancar), "tim");
  assert.equal(recommendPath(lancar, {}, { thinHistoryMonths: 60 }), "menabung", "ambang bisa diubah");
});

test("pesan hasil SLIK ke prospek: tanpa nominal, nama kreditur, atau Kol; jalur tersimpan dan tonggak SLIK tercatat", async () => {
  const { store, t } = await setup();
  await registerProspects(store, [row()], { attested: true }, "a", now);
  const p = (await store.prospects())[0];
  await plan(store, now);
  await dispatch(store, t, now);
  await handleInbound(store, reply("ya"), at("2026-12-11T10:10:00"));
  store.slikRows.set(p.lead_id, [{ at: "2026-12-11T10:30:00Z", raw: { credits: [credit({ kolektabilitas: "5", organisasi: "Kredivo", jenis_kredit: "Pinjaman Online", baki_debit: 509_500 }), credit({})] } }]);
  assert.equal(await prospectSlikCycle(store, at("2026-12-11T11:00:00")), 1);
  assert.equal(await prospectSlikCycle(store, at("2026-12-11T11:05:00")), 0, "sekali per prospek");
  const msg = store.actionRows.find((a) => a.dedupe_key === `prospect-slik:${p.lead_id}`)!;
  assert.equal(msg.status, "disetujui");
  assert.equal(msg.data.slik_resume, true, "dikirim bersama PDF resume SLIK");
  const resume = slikResumeSections(store.slikRows.get(p.lead_id)![0].raw, TODAY).flatMap(([a, b]) => [a, ...b]).join(" ");
  assert.match(resume, /ada tunggakan/);
  assert.ok(!/Kredivo|509|Rp|Kol|kolektabilitas/i.test(resume), "resume tidak memuat kreditur, nominal, atau Kol");
  assert.match(msg.body!, /ada tunggakan/);
  assert.match(msg.body!, /1 pinjaman daring/);
  assert.match(msg.body!, /Pelunasan dulu/);
  assert.ok(!/Kredivo|509|Rp|Kol|kolektabilitas/i.test(msg.body!));
  const saved = (await store.prospects())[0];
  assert.equal(saved.path, "Pelunasan dulu");
  assert.equal(saved.funnel.slik_at, "2026-12-11T10:30:00Z");
  const vars = slikMessageVars(slikFacts({ credits: [credit({})] }, TODAY), "tim");
  assert.ok(!/\d{4,}/.test(render(defaultTemplates.prospect_slik_result, { nama: "Sari", ...vars }).body ?? ""));
});

test("setelah SLIK: ajakan program, YA membuka profil, TIDAK berhenti; pertanyaan dijawab dari basis pengetahuan dan tidak pernah dijawab maaf", async () => {
  const { store, t } = await setup({ slikNoticeApproved: true, waveSize: 20 });
  await registerProspects(store, [row()], { attested: true }, "a", now);
  await plan(store, now);
  await dispatch(store, t, now);
  await handleInbound(store, reply("ya"), at("2026-12-11T10:10:00"));
  await dispatch(store, t, at("2026-12-11T10:11:00"));
  const lead = (await store.prospects())[0].lead_id;
  store.knowledgeRows = [{ version: 1, status: "disetujui", items: [{ id: "k1", title: "Rumah di Bogor", text: "SiapKPR membantu kesiapan KPR untuk rumah di Bogor dan sekitarnya.", tags: ["bogor", "rumah"], source: "manual" }] } as never];
  await handleInbound(store, reply("Saya mau beli rumah harga 600 juta di Bogor"), at("2026-12-11T10:20:00"));
  await dispatch(store, t, at("2026-12-11T10:21:00"));
  const last = t.sent.at(-1)!.text;
  assert.doesNotMatch(last, /maaf|bukti transfer/i);
  assert.match(last, /foto KTP|KTP/);
  store.slikRows.set(lead, [{ at: "2026-12-11T10:30:00Z", raw: { credits: [] } }]);
  await prospectSlikCycle(store, at("2026-12-12T11:00:00"));
  await dispatch(store, t, at("2026-12-12T11:01:00"));
  assert.match(t.sent.at(-1)!.text, /setuju kami siapkan surat pernyataan/);
  assert.equal((await store.prospects())[0].agreed_at, undefined);
  assert.equal(await handleInbound(store, reply("ya"), at("2026-12-12T11:10:00")), "answered");
  assert.ok((await store.prospects())[0].agreed_at);
  await dispatch(store, t, at("2026-12-12T11:11:00"));
  assert.match(t.sent.at(-1)!.text, /surat pernyataan/);
});
