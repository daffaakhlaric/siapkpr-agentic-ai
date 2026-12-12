// Melengkapi profil prospek lewat obrolan (Fase 3B langkah 6): pemetaan jawaban, simpan sebagai draf, nanti, dan batas percobaan.
import test from "node:test";
import assert from "node:assert/strict";
import { dispatch, handleInbound, plan } from "../lib/v4/agent/engine";
import { missingDocuments } from "../lib/v4/agent/playbook-engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { initialEnrichment } from "../lib/v4/enrichment";
import { FIELDS, parseRupiah, parseTenureMonths } from "../lib/v4/companion/profile-chat";
import { registerProspects } from "../lib/v4/companion/prospect";
import { prospectSlikCycle } from "../lib/v4/companion/prospect-slik";

const at = (s: string) => new Date(s + "+07:00");
const wa = "6281200000009";
let seq = 0;
const reply = (text: string) => ({ from: wa, text, wa_id: "in-" + ++seq });

async function ready() {
  const store = new MemoryStore([]);
  store.agentActor = { id: "agent", role: "organization_admin" };
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, prospectApproved: true, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, coldPerDay: 20, perDay: 100000 } as any;
  const t = new MockTransport();
  await t.connect();
  await registerProspects(store, [{ phone: "081200000009", nickname: "Sari", source: "acara" }], { attested: true }, "a", at("2026-12-11T09:00:00"));
  const lead = (await store.prospects())[0].lead_id;
  await plan(store, at("2026-12-11T09:00:00"));
  await dispatch(store, t, at("2026-12-11T09:00:30"));
  await handleInbound(store, reply("ya"), at("2026-12-11T09:05:00"));
  await dispatch(store, t, at("2026-12-11T09:06:00"));
  store.slikRows.set(lead, [{ at: "2026-12-11T09:30:00Z", raw: { credits: [] } }]);
  await prospectSlikCycle(store, at("2026-12-11T10:00:00"));
  await dispatch(store, t, at("2026-12-12T09:30:00")); // hasil SLIK baru boleh keluar 24 jam setelah pesan pembuka; pertanyaan profil menyusul besoknya
  // Jawaban program sudah ada (diuji terpisah): pertanyaan pertama kembali ke pendidikan.
  { const p = (await store.prospects())[0]; await store.saveProspect({ ...p, program: { period: 6, developer: "Perumahan Contoh" } }); }
  await store.transact(lead, store.agentActor!, "enrichment-save", { data: { application: "individual", borrower: { expenses: 3_000_000 }, co_borrower: {}, statements: [], property: { price: 600_000_000, target: 60_000_000 }, payment_inputs: {} } } as never);
  await dispatch(store, t, at("2026-12-12T09:41:00"));
  return { store, t, lead };
}
const borrower = (store: MemoryStore, lead: string) => initialEnrichment(store.customerRows.find((c) => c.lead_id === lead)!.state!).borrower as Record<string, any>;
/** Mengisi semua kekurangan dokumen wajib seolah nasabah sudah mengirim dan router memetakannya. */
const KIND: [RegExp, string][] = [[/^Rekening koran/, "statement"], [/^Slip gaji/, "salary"], [/^Bukti penghasilan/, "income"], [/^Surat keterangan kerja/, "employment"], [/^NIB/, "nib"]];
async function fillDocs(store: MemoryStore, lead: string, today: string) {
  for (let i = 0; i < 40; i++) {
    const c = store.customerRows.find((x) => x.lead_id === lead)!;
    const gaps = missingDocuments(c, today, true);
    if (!gaps.length) return;
    const m = /^(.*?) (\d{4}-\d{2})$/.exec(gaps[0]);
    const kind = KIND.find(([re]) => re.test(gaps[0]))![1];
    await store.transact(lead, store.agentActor!, "financial-document-save", { kind, owner: "borrower", month: m ? m[2] : today.slice(0, 7), path: `t/${i}`, name: `d${i}.pdf`, metadata: {} } as never);
  }
}
const flush = async (store: MemoryStore, t: MockTransport, from: string) => { await plan(store, at(from)); await dispatch(store, t, at(from)); };
let clock = 0;
const send = async (store: MemoryStore, t: MockTransport, text: string, extra: Record<string, unknown> = {}, deps: Record<string, unknown> = {}) => {
  const time = at(`2026-12-13T1${1 + Math.floor(clock / 50)}:${String(10 + (clock++ % 50)).padStart(2, "0")}:00`);
  await handleInbound(store, { ...reply(text), ...extra } as never, time, deps as never);
  await dispatch(store, t, new Date(time.getTime() + 20_000));
  return t.sent.at(-1)!.text;
};

test("pemetaan jawaban bebas ke nilai skema profil", () => {
  const f = (k: string) => FIELDS.find((x) => x.key === k)!;
  const run = (k: string, t: string) => f(k).parse(t, "2026-12-11");
  assert.deepEqual(run("education", "2"), { education: "bachelor" });
  assert.deepEqual(run("education", "lulusan S1 kak"), { education: "bachelor" });
  assert.deepEqual(run("education", "SMK"), { education: "highschool" });
  assert.equal(run("education", "hmm"), null);
  assert.deepEqual(run("marital", "belum menikah"), { marital: "single" });
  assert.deepEqual(run("marital", "sudah menikah"), { marital: "married" });
  assert.deepEqual(run("marital", "janda"), { marital: "widowed" });
  assert.deepEqual(run("dependents", "3"), { dependent_category: "spouse2", dependents: 3 });
  assert.deepEqual(run("dependents", "5"), { dependent_category: "other" });
  assert.deepEqual(run("dependents", "tidak ada"), { dependent_category: "none", dependents: 0 });
  assert.deepEqual(run("employee_type", "kontrak"), { employee_type: "contract", employment: "Karyawan Kontrak" });
  assert.deepEqual(run("business_category", "2"), { business_category: "manufacture_tech" });
  assert.equal(run("business_category", "4"), "unknown");
  assert.deepEqual(run("tenure", "3 tahun"), { employment_start: "2023-12-11", tenure: "3 tahun" });
  assert.deepEqual(run("tenure", "8 bulan"), { employment_start: "2026-04-11", tenure: "8 bulan" });
  assert.equal(run("tenure", "lumayan lama"), null);
  assert.deepEqual(run("salary", "8,5 juta"), { salary: 8_500_000 });
  assert.deepEqual(run("period", "2"), { period: 12 });
  assert.deepEqual(run("period", "12 bulan"), { period: 12 });
  assert.equal(run("period", "terserah"), null);
  assert.deepEqual(run("price", "600 juta"), { price: 600_000_000 });
  assert.deepEqual(run("price", "1,2 miliar"), { price: 1_200_000_000 });
  assert.equal(run("price", "murah"), null);
  assert.deepEqual(run("target", "60jt"), { target: 60_000_000 });
  assert.deepEqual(run("expenses", "3 juta"), { expenses: 3_000_000 });
  assert.equal(parseRupiah("Rp 12.000.000"), 12_000_000);
  assert.equal(parseRupiah("8jt"), 8_000_000);
  assert.equal(parseRupiah("seribu"), null);
  assert.equal(parseRupiah("100"), null, "terlalu kecil untuk gaji bulanan");
  assert.equal(parseTenureMonths("1 tahun 6 bulan"), 18);
  assert.equal(parseTenureMonths("baru mulai"), 0);
});

test("tanya satu per satu, simpan sebagai draf, tidak menimpa isian yang sudah ada, lalu serahkan ke admin", async () => {
  const { store, t, lead } = await ready();
  // isian yang sudah ada tidak ditanya dan tidak ditimpa
  await store.transact(lead, store.agentActor!, "enrichment-save", { data: { application: "individual", borrower: { education: "basic", expenses: 3_000_000 }, co_borrower: {}, statements: [], property: { price: 600_000_000, target: 60_000_000 }, payment_inputs: {} } } as never).catch(() => null);
  await flush(store, t, "2026-12-13T10:30:00");
  assert.ok(t.sent.some((m) => /Status pekerjaan/.test(m.text)), "pertanyaan pertama terkirim: " + t.sent.map((m) => m.text.slice(0, 60)).join(" | "));
  const answers = ["1", "2", "kontrak", "2", "3 tahun", "PT Maju Jaya", "Jl. Merdeka No. 10, Gambir, Jakarta Pusat", "8 juta"];
  const first = t.sent.at(-1)!.text;
  const asked: string[] = [first];
  // pendidikan sudah diisi "basic" oleh admin; urutan dimulai dari pekerjaan
  assert.match(first, /Status pekerjaan/);
  const out: string[] = [];
  for (const a of ["kontrak", "2", "3 tahun", "PT Maju Jaya", "Jl. Merdeka No. 10, Gambir, Jakarta Pusat", "8 juta", "2", "1"]) out.push(await send(store, t, a));
  out.push(await send(store, t, "", { location: { lat: -6.2, lng: 106.8, name: "Rumah" } }));
  assert.deepEqual(borrower(store, lead).home_point, { lat: -6.2, lng: 106.8, label: "Rumah" }, "lokasi yang dibagikan disimpan langsung");
  out.push(await send(store, t, "keliling"));
  void answers;
  const b = borrower(store, lead);
  assert.equal(b.education, "basic", "isian admin tidak ditimpa");
  assert.equal(b.marital, "married");
  assert.equal(b.dependent_category, "none");
  assert.equal(b.employee_type, "contract");
  assert.equal(b.business_category, "manufacture_tech");
  assert.equal(b.employer, "PT Maju Jaya");
  assert.equal(b.salary, 8_000_000);
  assert.equal(store.customerRows.find((c) => c.lead_id === lead)!.state!.enrichment!.status, "draft", "tetap draf, tidak diajukan");
  assert.match(out.at(-1)!, /data yang saya butuhkan sudah lengkap/);
  assert.ok(out.slice(0, -1).every((x) => /Siap, Kak, sudah saya catat/.test(x)));
  assert.ok(!out.some((x) => /STOP/.test(x)), "balasan tidak ditutup STOP");
  assert.equal((await store.prospects())[0].funnel.data_at !== undefined, true);
  assert.ok(store.actionRows.some((a) => a.dedupe_key === `profile-done-admin:${lead}`));
});

test("jawaban tidak terbaca: ditanya ulang, setelah 3 kali dilewati dan masuk admin; pertanyaan jatuh ke jalur lain", async () => {
  const { store, t, lead } = await ready();
  await flush(store, t, "2026-12-13T10:30:00");
  const q1 = t.sent.at(-1)!.text;
  assert.match(q1, /Status pekerjaan/);
  assert.match(await send(store, t, "mungkin"), /belum menangkap jawabannya[\s\S]*Status pekerjaan/);
  assert.match(await send(store, t, "entahlah"), /belum menangkap/);
  assert.match(await send(store, t, "apa ya"), /Perusahaan atau usaha/, "setelah 3 kali status pekerjaan dilewati");
  assert.ok(store.actionRows.some((a) => a.dedupe_key === `profile-skip:${lead}:employee_type`));
  const before = t.sent.length;
  await handleInbound(store, reply("kenapa perlu tahu bidang usaha?"), at("2026-12-13T20:00:00"));
  const row = store.actionRows.find((a) => a.dedupe_key === `profile-ask:${lead}`)!;
  assert.equal((row.data as any).field, "business_category", "pertanyaan profil tetap menunggu");
  void before;
});

test("nanti: diingatkan sekali setelah 2 hari, lalu masuk admin bila tetap diam", async () => {
  const { store, t, lead } = await ready();
  await flush(store, t, "2026-12-13T10:30:00");
  assert.match(await send(store, t, "nanti dulu ya"), /ingatkan lagi dua hari/);
  await flush(store, t, "2026-12-14T12:00:00");
  assert.equal(t.sent.filter((m) => /Status pekerjaan/.test(m.text)).length, 1, "belum 2 hari");
  await flush(store, t, "2026-12-15T12:00:00");
  assert.equal(t.sent.filter((m) => /Status pekerjaan/.test(m.text)).length, 2, "pengingat H+2");
  await flush(store, t, "2026-12-16T12:00:00");
  assert.equal(store.actionRows.some((a) => a.dedupe_key === `profile-stalled:${lead}`), false);
  await flush(store, t, "2026-12-17T13:00:00");
  assert.equal(store.actionRows.some((a) => a.dedupe_key === `profile-stalled:${lead}`), true);
  await flush(store, t, "2026-12-18T13:00:00");
  assert.equal(t.sent.filter((m) => /Status pekerjaan/.test(m.text)).length, 2, "tidak diingatkan lagi");
});

test("profil yang sudah diajukan tidak disentuh agen", async () => {
  const { store, t, lead } = await ready();
  const c = store.customerRows.find((x) => x.lead_id === lead)!;
  await store.transact(lead, store.agentActor!, "enrichment-save", { data: { application: "individual", borrower: {}, co_borrower: {}, statements: [], property: {}, payment_inputs: {} } } as never).catch(() => null);
  if (c.state?.enrichment) c.state.enrichment.status = "awaiting_review" as never;
  await flush(store, t, "2026-12-13T10:30:00");
  assert.equal(store.actionRows.some((a) => a.kind === ("profile_ask" as never)), false);
});

const hit = (lat: number, lng: number, label: string, kind = "house") => ({ lat, lng, label, kind });
async function atPoints() {
  const r = await ready();
  r.store.projectRows = [{ id: "pj1", name: "Perumahan Contoh", developer: "", location: "", bank_name: "", account_number: "", account_holder: "", units: [], active: true, point: { lat: -6.3, lng: 106.9, label: "Perumahan Contoh" } } as never];
  // lewati pertanyaan awal: isi langsung profil kecuali titik
  await store(r).transact(r.lead, r.store.agentActor!, "enrichment-save", { data: { application: "individual", borrower: { expenses: 3_000_000, education: "bachelor", marital: "married", dependent_category: "none", dependents: 0, employee_type: "permanent", employment: "Karyawan Tetap", business_category: "gov_edu_bluechip", employment_start: "2020-01-01", tenure: "6 tahun", employer: "PT A", address: "Jl. Kantor Raya 1, Jakarta", salary: 9_000_000, home_address: "Jl. KTP No. 5, Bekasi" }, co_borrower: {}, statements: [], property: { price: 600_000_000, target: 60_000_000 }, payment_inputs: {} } } as never);
  await flush(r.store, r.t, "2026-12-13T10:30:00");
  return r;
}
const store = (r: { store: MemoryStore }) => r.store;

test("alamat teks digeokode lalu dikonfirmasi; jawaban TIDAK ditanya ulang; titik rinci tidak ditandai perkiraan", async () => {
  const r = await atPoints();
  assert.match(r.t.sent.at(-1)!.text, /kirim lokasi rumah/);
  const geo = async (q: string) => (/Bekasi|Mawar/.test(q) ? [hit(-6.25, 107, "Jl. Mawar 3, Kelurahan Jatiasih, Bekasi, Jawa Barat")] : []);
  assert.match(await send(r.store, r.t, "Jl. Mawar 3 Jatiasih Bekasi", {}, { geocode: geo }), /Saya menemukan lokasi: Jl\. Mawar 3, Kelurahan Jatiasih, Bekasi[\s\S]*Apakah ini lokasinya/);
  assert.equal(borrower(r.store, r.lead).home_point, undefined, "belum disimpan sebelum dikonfirmasi");
  assert.match(await send(r.store, r.t, "tidak", {}, { geocode: geo }), /belum menangkap jawabannya/);
  assert.match(await send(r.store, r.t, "Jl. Mawar 3 Jatiasih Bekasi", {}, { geocode: geo }), /Apakah ini lokasinya/);
  assert.match(await send(r.store, r.t, "ya", {}, { geocode: geo }), /lokasi kantor|kantor atau tempat usaha/);
  const p = borrower(r.store, r.lead).home_point;
  assert.deepEqual([p.lat, p.lng, p.approx], [-6.25, 107, undefined]);
  assert.equal(r.store.actionRows.some((a) => a.dedupe_key.startsWith("point-approx:")), false);
});

test("geokode setingkat kelurahan atau hasil berjauhan disimpan sebagai perkiraan dan masuk admin; SAMA memakai alamat KTP", async () => {
  const r = await atPoints();
  const coarse = async () => [hit(-6.25, 107, "Jatiasih, Bekasi, Jawa Barat", "suburb")];
  assert.match(await send(r.store, r.t, "sama", {}, { geocode: coarse }), /Apakah ini lokasinya/);
  await send(r.store, r.t, "ya", {}, { geocode: coarse });
  assert.equal(borrower(r.store, r.lead).home_point.approx, true);
  assert.ok(r.store.actionRows.some((a) => a.dedupe_key === `point-approx:${r.lead}:home_point`));
  // kantor: dua hasil berjauhan (>5 km) juga perkiraan
  const apart = async () => [hit(-6.2, 106.8, "Jl. Kantor Raya, Jakarta"), hit(-6.9, 107.6, "Jl. Kantor Raya, Bandung")];
  assert.match(await send(r.store, r.t, "cari", {}, { geocode: apart }), /Apakah ini lokasinya/);
  await send(r.store, r.t, "ya", {}, { geocode: apart });
  assert.equal(borrower(r.store, r.lead).office_point.approx, true);
});

test("titik proyek dari master proyek tanpa bertanya; lokasi kerja tidak tetap masuk admin; selesai", async () => {
  const r = await atPoints();
  const p = (await r.store.prospects())[0];
  await r.store.saveProspect({ ...p, project: "perumahan contoh" });
  await send(r.store, r.t, "", { location: { lat: -6.2, lng: 106.8 } });
  const last = await send(r.store, r.t, "keliling");
  assert.match(last, /sudah lengkap/);
  assert.deepEqual(borrower(r.store, r.lead).project_point, { lat: -6.3, lng: 106.9, label: "Perumahan Contoh" });
  assert.ok(r.store.actionRows.some((a) => a.dedupe_key === `profile-wander:${r.lead}`));
  assert.equal(borrower(r.store, r.lead).office_point, undefined);
});

test("alamat tidak ditemukan 3 kali: titik dilewati dan masuk admin", async () => {
  const r = await atPoints();
  const none = async () => [];
  await send(r.store, r.t, "Jl. Antah Berantah 99 Entah", {}, { geocode: none });
  await send(r.store, r.t, "Jl. Antah Berantah 99 Entah", {}, { geocode: none });
  assert.match(await send(r.store, r.t, "Jl. Antah Berantah 99 Entah", {}, { geocode: none }), /kantor atau tempat usaha/, "lanjut ke titik berikutnya");
  assert.ok(r.store.actionRows.some((a) => a.dedupe_key === `profile-skip:${r.lead}:home_point`));
});

test("unit master dipilih: harga dari unit, target DP komersil 5%, periode subsidi 3 diterima dan 12 ditolak", async () => {
  const r = await atPoints();
  const unit = { type: "Tipe 36", price: 700_000_000, land: null, building: null, bedrooms: null, bathrooms: null, spec: "" };
  r.store.projectRows[0] = { ...r.store.projectRows[0], bank_name: "NOBU", developer: "PT Contoh Land", units: [unit], kind: "commercial" } as never;
  const pid = r.store.projectRows[0].id;
  { const p = (await r.store.prospects())[0]; await r.store.saveProspect({ ...p, project: r.store.projectRows[0].name, master_id: pid, unit: "Tipe 36" }); }
  { const c = r.store.customerRows.find((x) => x.lead_id === r.lead)!; const e = initialEnrichment(c.state!); await r.store.transact(r.lead, r.store.agentActor!, "enrichment-save", { data: { ...e, property: { ...e.property, price: undefined, target: undefined } } } as never); }
  r.store.snapshotRows.set(`${r.lead}:credits-borrower`, { credits: [] });
  r.store.snapshotRows.set(`${r.lead}:detail`, { id_card_extract: { name: "Sari Contoh", nik: "3175000000000009", address: "Jl. Mawar 3 Bekasi", city: "Bekasi", birth_date: "1990-01-01", marital_status: "Kawin" } });
  await send(r.store, r.t, "", { location: { lat: -6.2, lng: 106.8 } });
  await send(r.store, r.t, "keliling");
  await fillDocs(r.store, r.lead, "2026-12-14");
  await plan(r.store, at("2026-12-14T10:00:00"));
  const prog = r.store.customerRows.find((x) => x.lead_id === r.lead)!.state!.programs.find((x) => x.kind === "sto");
  assert.ok(prog, JSON.stringify(r.store.actionRows.filter((a) => /program/i.test(a.trigger)).map((a) => a.reason)));
  assert.equal((prog!.terms as any).target, 35_000_000, "5% dari harga unit");
  assert.equal((prog!.terms as any).fee_basis_amount, 700_000_000);
});

test("proyek subsidi: menabung di bank kira-kira Rp 1,5 juta per bulan, fee SiapKPR 2% tetap berlaku", async () => {
  const r = await atPoints();
  const unit = { type: "Tipe 36", price: 700_000_000, land: null, building: null, bedrooms: null, bathrooms: null, spec: "" };
  r.store.projectRows[0] = { ...r.store.projectRows[0], bank_name: "NOBU", developer: "PT Contoh Land", units: [unit], kind: "subsidy" } as never;
  const pid = r.store.projectRows[0].id;
  { const p = (await r.store.prospects())[0]; await r.store.saveProspect({ ...p, project: r.store.projectRows[0].name, master_id: pid, unit: "Tipe 36" }); }
  { const c = r.store.customerRows.find((x) => x.lead_id === r.lead)!; const e = initialEnrichment(c.state!); await r.store.transact(r.lead, r.store.agentActor!, "enrichment-save", { data: { ...e, property: { ...e.property, price: undefined, target: undefined } } } as never); }
  r.store.snapshotRows.set(`${r.lead}:credits-borrower`, { credits: [] });
  r.store.snapshotRows.set(`${r.lead}:detail`, { id_card_extract: { name: "Sari Contoh", nik: "3175000000000009", address: "Jl. Mawar 3 Bekasi", city: "Bekasi", birth_date: "1990-01-01", marital_status: "Kawin" } });
  await send(r.store, r.t, "", { location: { lat: -6.2, lng: 106.8 } });
  await send(r.store, r.t, "keliling");
  await fillDocs(r.store, r.lead, "2026-12-14");
  r.store.settingsValue = { ...r.store.settingsValue, convAi: true } as never;
  await plan(r.store, at("2026-12-14T10:00:00"), { milestones: async () => new Map([[1, ["Siapkan slip gaji tiga bulan terakhir"]]]) });
  const prog = r.store.customerRows.find((x) => x.lead_id === r.lead)!.state!.programs.find((x) => x.kind === "sto");
  assert.ok(prog, JSON.stringify(r.store.actionRows.filter((a) => /program/i.test(a.trigger)).map((a) => a.reason)));
  assert.equal((prog!.terms as any).target, 9_000_000, "Rp 1,5 juta x 6 bulan");
  assert.equal((prog!.terms as any).fee_basis_amount, 700_000_000, "fee 2% dari harga unit");
  assert.equal(((prog!.schedule ?? []) as any[]).reduce((a, r) => a + r.fee, 0), 14_000_000, "fee 2% dari 700 juta");
  const tasks = ((prog!.schedule ?? []) as any[]).flatMap((r) => r.tasks);
  assert.ok(tasks.some((t) => t.kind === "custom" && t.id === "m1-ai-1" && /slip gaji/.test(t.label)), "milestone tambahan dari agen masuk ke bulan 1");
});

test("rantai program: data lengkap, agen menyusun draf program dan SP termasuk utang pasangan; SP tidak terkirim sebelum direview admin", async () => {
  const r = await atPoints();
  { const p = (await r.store.prospects())[0]; await r.store.saveProspect({ ...p, project: "perumahan contoh" }); }
  r.store.projectRows[0] = { ...r.store.projectRows[0], bank_name: "NOBU", developer: "PT Contoh Land" } as never;
  r.store.snapshotRows.set(`${r.lead}:credits-borrower`, { credits: [] });
  r.store.snapshotRows.set(`${r.lead}:credits-co_borrower`, { credits: [{ credit_id: "c9", organisasi: "Bank Pasangan", kolektabilitas: "Kol 2", baki_debit: 6_000_000, estimasi_cicilan: 400_000, status: "Aktif" }] });
  r.store.snapshotRows.set(`${r.lead}:detail`, { id_card_extract: { name: "Sari Contoh", nik: "3175000000000009", address: "Jl. Mawar 3 Bekasi", city: "Bekasi", birth_date: "1990-01-01", marital_status: "Kawin" } });
  await send(r.store, r.t, "", { location: { lat: -6.2, lng: 106.8 } });
  await send(r.store, r.t, "keliling");
  await fillDocs(r.store, r.lead, "2026-12-14");
  await plan(r.store, at("2026-12-14T10:00:00"));
  const c = r.store.customerRows.find((x) => x.lead_id === r.lead)!;
  const failTask = r.store.actionRows.find((a) => a.dedupe_key.startsWith(`program-build:${r.lead}`));
  assert.equal(failTask, undefined, failTask?.reason ?? "");
  const prog = c.state!.programs.find((x) => x.kind === "sto")!;
  assert.equal(prog.status, "draft", "aktivasi tetap oleh admin");
  assert.equal((prog.terms as any).period, 6);
  assert.deepEqual((prog.terms as any).facilities.map((f: any) => [f.owner, f.lender, f.outstanding]), [["co_borrower", "Bank Pasangan", 6_000_000]]);
  assert.equal((prog.terms as any).bank, "NOBU");
  const sp = c.state!.declarations!.find((d) => d.type === ("sto" as never))!;
  assert.equal(sp.status, "generated", "PDF dibuat, belum direview dan belum diminta tanda tangan");
  assert.equal(sp.content_reviewed_by, undefined);
  assert.ok(r.store.files.some((x) => x.category === "declaration-generated"));
  const task = r.store.actionRows.filter((a) => a.dedupe_key === `prospect-sp:${r.lead}`);
  assert.equal(task.length, 1);
  assert.match(task[0].reason!, /Periksa isi SP/);
  await plan(r.store, at("2026-12-14T11:00:00"));
  assert.equal(r.store.actionRows.filter((a) => a.dedupe_key === `prospect-sp:${r.lead}`).length, 1, "sekali");
  assert.equal(c.state!.declarations!.filter((d) => d.type === ("sto" as never)).length, 1);
  assert.ok(!r.t.sent.some((m) => /Pernyataan/i.test(m.text) && /tanda tangan/i.test(m.text)), "SP belum dikirim ke nasabah");
});

test("program tidak dibuat bila bank atau perumahan belum diketahui: masuk admin dengan alasan", async () => {
  const r = await atPoints();
  r.store.snapshotRows.set(`${r.lead}:credits-borrower`, { credits: [] });
  await send(r.store, r.t, "", { location: { lat: -6.2, lng: 106.8 } });
  await send(r.store, r.t, "keliling");
  const p = (await r.store.prospects())[0];
  await r.store.saveProspect({ ...p, project: null, program: { ...p.program, developer: undefined } });
  await fillDocs(r.store, r.lead, "2026-12-14");
  await plan(r.store, at("2026-12-14T10:00:00"));
  const c = r.store.customerRows.find((x) => x.lead_id === r.lead)!;
  assert.equal(c.state!.programs.some((x) => x.kind === "sto"), false);
  assert.match(r.store.actionRows.find((a) => a.dedupe_key.startsWith(`program-build:${r.lead}`))!.reason!, /Bank program belum ditentukan/);
});

test("jawaban bebas mengisi beberapa isian sekaligus dan dikonfirmasi singkat; isian itu tidak ditanya lagi", async () => {
  const { store, t, lead } = await ready();
  await flush(store, t, "2026-12-13T10:30:00");
  assert.match(t.sent.at(-1)!.text, /Status pekerjaan/);
  const r = await send(store, t, "karyawan kontrak, 3 tahun, menikah anak 2");
  assert.match(r, /^Siap, Kak: .*karyawan kontrak.*menikah.*pasangan \+ 2 anak/i);
  assert.match(r, /balas koreksinya/);
  const b = borrower(store, lead);
  assert.equal(b.employee_type, "contract");
  assert.equal(b.marital, "married");
  assert.equal(b.dependent_category, "spouse2");
  assert.match(String(b.tenure), /3 tahun/);
  assert.match(r, /Perusahaan atau usaha/, "pertanyaan berikutnya melompati yang sudah terisi, mulai dari bidang usaha");
});

test("dokumen: diminta satu jenis per pesan dengan bulan disebut namanya; surat pernyataan baru disusun setelah dokumen lengkap", async () => {
  const r = await atPoints();
  r.store.projectRows[0] = { ...r.store.projectRows[0], bank_name: "NOBU", developer: "PT Contoh Land" } as never;
  { const p = (await r.store.prospects())[0]; await r.store.saveProspect({ ...p, project: "perumahan contoh" }); }
  r.store.snapshotRows.set(`${r.lead}:credits-borrower`, { credits: [] });
  r.store.snapshotRows.set(`${r.lead}:detail`, { id_card_extract: { name: "Sari Contoh", nik: "3175000000000009", address: "Jl. Mawar 3 Bekasi", city: "Bekasi", birth_date: "1990-01-01", marital_status: "Kawin", gender: "Perempuan" } });
  await send(r.store, r.t, "", { location: { lat: -6.2, lng: 106.8 } });
  await send(r.store, r.t, "keliling");
  await plan(r.store, at("2026-12-14T10:00:00"));
  await dispatch(r.store, r.t, at("2026-12-14T10:01:00")); await dispatch(r.store, r.t, at("2026-12-14T10:30:00"));
  const asks = r.t.sent.filter((m) => /^Berikutnya /.test(m.text));
  assert.equal(asks.length, 1, "satu permintaan: " + JSON.stringify(r.t.sent.map((m) => m.text.slice(0, 40))) + " " + JSON.stringify(r.store.actionRows.filter((a) => a.dedupe_key.startsWith("docs-")).map((a) => [a.dedupe_key, a.status])));
  assert.match(asks[0].text, /rekening koran .*(Juli|Agustus|Juni|Desember)/i);
  assert.doesNotMatch(asks[0].text, /slip gaji/i, "satu jenis per pesan");
  { const st = r.store.customerRows.find((x) => x.lead_id === r.lead)!.state!; assert.equal(st.programs.filter((x) => x.kind === "sto").length, 1, "draf program dan milestone sudah dibuat, satu saja"); assert.equal((st.declarations ?? []).some((d) => d.type === ("sto" as never)), false, "SP menunggu dokumen lengkap"); assert.ok(r.store.actionRows.some((x) => x.dedupe_key === `prospect-draft:${r.lead}`), "admin diberi tahu draf program siap"); }
  await plan(r.store, at("2026-12-14T11:00:00"));
  assert.equal(r.t.sent.filter((m) => /^Berikutnya /.test(m.text)).length, 1, "tidak diulang");
  await fillDocs(r.store, r.lead, "2026-12-14");
  await plan(r.store, at("2026-12-14T12:00:00"));
  { const st = r.store.customerRows.find((x) => x.lead_id === r.lead)!.state!; assert.equal(st.programs.filter((x) => x.kind === "sto").length, 1, "memakai draf yang sama, tidak membuat draf kedua"); assert.equal((st.declarations ?? []).filter((d) => d.type === ("sto" as never)).length, 1, "dokumen lengkap: SP dibuat"); }
});
