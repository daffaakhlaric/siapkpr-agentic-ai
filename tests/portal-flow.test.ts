// Alur KPR dari portal rumah (demo Bank BRI): masuk lewat kode rumah, ajukan, SLIK Kol 1 atau Kol 5 dari hasil nyata, RAC, persetujuan, SP3K, akad.
import test from "node:test";
import assert from "node:assert/strict";
import { dispatch, handleInbound, plan } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { listingFromText, simulate } from "../lib/v4/companion/portal-listings";
import { askPortalCustomer, assessPortal, decidePortalApproval, handlePortalEntry, portalCycle, portalSummary } from "../lib/v4/companion/portal-flow";
import { prospectSlikCycle } from "../lib/v4/companion/prospect-slik";
import { profileCycle } from "../lib/v4/companion/profile-chat";
import { tick as tickPlaybooks } from "../lib/v4/agent/playbook-engine";
import { askKtpCycle } from "../lib/v4/companion/ktp";
import { defaultDocumentPolicy, expectedMonths } from "../lib/v4/financial-documents";

const at = (s: string) => new Date(s + "+07:00");
let seq = 0;
const wa = "6281200000042";
const msg = (text: string) => ({ from: wa, text, wa_id: "in-" + ++seq });
const credit = (over: Record<string, unknown>) => ({ credit_id: String(Math.random()), organisasi: "Kreditur Rahasia", jenis_kredit: "Kredit Tanpa Agunan", kolektabilitas: "1", status: "Aktif", waktu_pinjam: "2022-01-01 - 2030-01-01", baki_debit: 5_000_000, plafon_awal: 9_000_000, estimasi_cicilan: 1_500_000, ...over });

async function world() {
  const store = new MemoryStore([]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, perDay: 100000, slikPdfApproved: true } as never;
  const t = new MockTransport();
  await t.connect();
  let clock = at("2026-12-14T10:00:00").getTime();
  const tick = () => new Date((clock += 90_000));
  const flush = async () => { for (let i = 0; i < 25; i++) await dispatch(store, t, tick()); };
  return { store, t, tick, flush };
}
const lead = async (store: MemoryStore) => (await store.prospects())[0].lead_id;

test("kode rumah dikenali dari teks bebas; simulasi memakai DP 10% dan tenor 20 tahun", () => {
  assert.equal(listingFromText("Saya tertarik dengan rumah ini, kode bri-kir-01 ya")?.name, "Kirana Residence");
  assert.equal(listingFromText("kode BRI KIR 01")?.code, "KI-0181");
  assert.equal(listingFromText("Halo Jennie, saya tertarik Kirana Residence (Cluster Arumdalu, Rp 985 jt, kode KI-0181). Saya mau ajukan KPR BRI.")?.name, "Kirana Residence");
  assert.equal(listingFromText("kode ZZ-9999"), null);
  assert.equal(listingFromText("kode BRI-XXX-99"), null);
  const s = simulate(1_000_000_000);
  assert.equal(s.dp, 100_000_000);
  assert.equal(s.loan, 900_000_000);
  assert.ok(s.floatInstallment > s.promoInstallment);
});

test("nomor baru dengan kode rumah dibuka sebagai prospek, dibalas rumah, promo, dan simulasi; AJUKAN meminta KTP", async () => {
  const { store, t, tick, flush } = await world();
  assert.equal(await handlePortalEntry(store, msg("halo"), tick()), false, "tanpa kode tidak dibuka");
  assert.equal(await handlePortalEntry(store, msg("Saya tertarik dengan rumah ini, kode BRI-KIR-01"), tick()), true);
  const l = await lead(store);
  assert.equal((await store.prospects())[0].portal?.stage, "rumah");
  assert.ok((await store.consent(l))?.opted_in_at, "nasabah memulai sendiri, jadi opt-in");
  await flush();
  assert.match(t.sent[0].text, /Kirana Residence/);
  assert.doesNotMatch(t.sent[0].text, /Promo yang sedang berlaku|Dari bank|Dari developer/, "pesan pembuka tanpa daftar promo");
  assert.doesNotMatch(t.sent.map((m) => m.text).join("\n"), /\bKak(ak)?\b/, "sebelum KTP sapaannya netral 'Anda'");
  assert.doesNotMatch(t.sent[0].text, /rumah lain|Kirim kodenya/, "rumah sudah dipilih di portal; tidak menawarkan rumah lain");
  assert.match(t.sent[1].text, /Angsuran tahun 1–3/);
  // pesan kedua dari nomor yang sama bukan nomor baru
  assert.equal(await handlePortalEntry(store, msg("BRI-KIR-01"), tick()), false);
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  const p = (await store.prospects())[0];
  assert.equal(p.portal?.stage, "berjalan");
  assert.match(p.portal?.app_no ?? "", /^KPR-\d{4}-\d{4}$/);
  const notice = store.actionRows.find((a) => a.dedupe_key === `ktp-notice:${l}`);
  assert.ok(notice && notice.kind === ("ktp_notice" as never));
  assert.match(notice.body ?? "", /kirim foto KTP Anda/);
});

test("SLIK nyata Kol 5: resume dan PDF tetap terkirim, pengajuan ditutup sopan, admin diberi tahu, tidak lanjut ke profil", async () => {
  const { store, t, tick, flush } = await world();
  await handlePortalEntry(store, msg("kode BRI-TNR-02"), tick());
  const l = await lead(store);
  await handleInbound(store, msg("ajukan"), tick(), {});
  store.slikRows.set(l, [{ at: "2026-12-14T03:30:00Z", raw: { credits: [credit({ kolektabilitas: "5", baki_debit: 18_000_000, jenis_kredit: "Kartu Kredit" })], bi_check_run_id: "abcdef12-0000-4000-8000-000000000000" } }]);
  assert.equal(await prospectSlikCycle(store, tick()), 1);
  await flush();
  const resume = t.sent.find((m) => /belum bisa kami lanjutkan/i.test(m.text));
  assert.ok(resume);
  assert.equal(resume!.text, "Terima kasih sudah mengajukan, Bapak/Ibu. Dari hasil pengecekan riwayat kredit, saat ini ada fasilitas kartu kredit yang tercatat menunggak, sehingga pengajuan KPR belum bisa kami lanjutkan.\n\nYang bisa Bapak/Ibu lakukan:\n• Melunasi tunggakan dan meminta surat keterangan lunas\n• Menunggu status di SLIK diperbarui menjadi lancar\n• Mengajukan kembali di portal ini, data Bapak/Ibu sudah tersimpan\n\nPetugas kami juga akan menghubungi Bapak/Ibu untuk membantu.");
  assert.doesNotMatch(resume!.text, /Status:|Riwayat kredit:|Fasilitas aktif/, "tanpa butir resume SiapKPR");
  assert.ok(t.sent.some((m) => m.document && Buffer.from(m.bytes!.slice(0, 4)).toString() === "%PDF"), "PDF SLIK ikut terkirim");
  const p = (await store.prospects())[0];
  assert.equal(p.portal?.stage, "ditolak");
  assert.ok(p.declined_at);
  assert.ok(store.actionRows.some((a) => a.dedupe_key === `portal-closed:${l}` && a.recipient === "admin"));
  assert.equal(await portalCycle(store, tick()), 0);
});

test("siklus minta KTP bawaan tidak menyerobot prospek portal; KTP diminta lewat alur portal setelah AJUKAN", async () => {
  const { store, tick } = await world();
  store.settingsValue = { ...store.settingsValue, slikNoticeApproved: true } as never;
  await handlePortalEntry(store, msg("kode KI-0181"), tick());
  const l = await lead(store);
  await askKtpCycle(store, tick());
  assert.equal(store.actionRows.some((a) => a.dedupe_key === `ktp-notice:${l}`), false, "belum AJUKAN: tidak ada permintaan KTP umum");
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  const notice = store.actionRows.find((a) => a.dedupe_key === `ktp-notice:${l}`);
  assert.match(notice?.body ?? "", /aplikasi KPR \*KPR-\d{4}-\d{4}\* sudah saya buat/);
});

const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
const file = (caption: string) => ({ ...msg(caption), image: { bytes: png, mime: "image/png" } });

test("kumpul dokumen: banyak berkas sekaligus dibalas sekali setelah tenang; nama berkas dikenali; banyak file per dokumen", async () => {
  const { store, t, tick, flush } = await world();
  store.agentActor = { id: "agent-user", role: "finance" };
  await handlePortalEntry(store, msg("kode BRI-LVP-03"), tick());
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  const p0 = (await store.prospects())[0];
  await store.saveProspect({ ...p0, portal: { ...p0.portal!, stage: "dokumen" as const, income: 30_000_000 } });
  const named = (name: string) => ({ ...msg(""), document: { bytes: png, mime: "application/pdf", name } });
  await flush();
  const base = tick().getTime();
  const sentBefore = t.sent.length;
  // kiriman beruntun (selisih beberapa detik): tidak ada balasan satu per satu
  const at0 = (sec: number) => new Date(base + sec * 1000);
  await handleInbound(store, file("KTP Pasangan"), at0(0), {});
  await handleInbound(store, named("01_KK.pdf"), at0(3), {});
  for (const m of ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun"]) await handleInbound(store, named(`Rekening_Koran_${m}.pdf`), at0(6), {});
  for (const m of ["Slip_Gaji_Jan", "Slip_Gaji_Feb"]) await handleInbound(store, named(`${m}.pdf`), at0(9), {});
  await handleInbound(store, file(""), at0(12), {});
  await handleInbound(store, file(""), at0(15), {});
  await portalCycle(store, at0(30)); // belum tenang: masih menunggu
  await flush();
  assert.equal(t.sent.length, sentBefore, "belum ada balasan selama nasabah masih mengirim");
  await portalCycle(store, at0(15 + 46)); // sudah tenang
  await flush();
  const reply = t.sent.slice(sentBefore);
  assert.equal(reply.length, 1, "satu balasan untuk semua kiriman");
  assert.match(reply[0].text, /Berkas yang sudah saya terima:\n• Kartu Keluarga\n• KTP pasangan & buku nikah\n• Slip gaji 3 bulan terakhir \(2 file\)\n• Rekening koran 6 bulan \(6 file\)/);
  assert.match(reply[0].text, /Masih kurang:\n• NPWP\n• Surat keterangan kerja\n• Kontak HRD/);
  assert.match(reply[0].text, /Ada 2 berkas yang belum bisa saya kenali\. Berkas pertama dokumen yang mana\?/);
  // dijawab satu per satu: berkas berikutnya ditanyakan, lalu ringkasan terakhir
  await handleInbound(store, msg("3"), at0(130), {});
  await flush();
  assert.match(t.sent.at(-1)!.text, /Berkas ini dokumen yang mana\?/);
  await handleInbound(store, msg("6"), at0(140), {});
  await flush();
  assert.match(t.sent.at(-1)!.text, /Masih kurang:\n• Kontak HRD/);
  // lengkap: tidak ada ringkasan lagi, langsung pemeriksaan
  await handleInbound(store, msg("Budi, hrd@perusahaan.co.id, 081234567890"), at0(150), {});
  const n0 = t.sent.length;
  assert.equal(await portalCycle(store, at0(150 + 46)), 1);
  await flush();
  assert.match(t.sent.slice(n0).map((m) => m.text).join("|"), /sudah lengkap dan terverifikasi/);
  assert.equal((await store.prospects())[0].portal?.stage, "persetujuan");
});

test("admin bank bisa setujui KPR langsung dari tahap dokumen: SP3K terkirim; tahap lain ditolak", async () => {
  const { store, t, tick, flush } = await world();
  store.agentActor = { id: "agent-user", role: "finance" };
  await handlePortalEntry(store, msg("kode BRI-LVP-03"), tick());
  const l = await lead(store);
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  assert.equal((await decidePortalApproval(store, l, "setuju", "admin", tick())).ok, false, "belum sampai dokumen");
  const p0 = (await store.prospects())[0];
  await store.saveProspect({ ...p0, portal: { ...p0.portal!, stage: "dokumen" as const, income: 30_000_000 } });
  assert.equal((await decidePortalApproval(store, l, "info", "admin", tick())).ok, false, "minta info hanya saat memo menunggu");
  assert.deepEqual(await decidePortalApproval(store, l, "setuju", "admin", tick()), { ok: true });
  await flush();
  assert.equal((await store.prospects())[0].portal?.stage, "sp3k");
  assert.ok(t.sent.some((m) => /KPR Anda disetujui/.test(m.text)));
  assert.equal((await decidePortalApproval(store, l, "setuju", "admin", tick())).ok, false, "sekali saja");
});

test("simulasi KPR dari chat disimpan di sistem; DBR = (cicilan KPR + cicilan SLIK) ÷ penghasilan, batas 33%", async () => {
  const { store, tick } = await world();
  store.agentActor = { id: "agent-user", role: "finance" };
  await handlePortalEntry(store, msg("kode BRI-LVP-03"), tick());
  const l = await lead(store);
  const listing = listingFromText("kode BRI-LVP-03")!;
  const expected = simulate(listing.price);
  let p = (await store.prospects())[0];
  assert.equal(p.portal?.sim?.loan, Math.round(expected.loan), "simulasi tersimpan sejak dikirim ke nasabah");
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  p = (await store.prospects())[0];
  assert.equal(p.portal?.sim?.promo_installment, Math.round(expected.promoInstallment));
  assert.equal(p.portal?.sim?.float_installment, Math.round(expected.floatInstallment));
  const prop = store.customerRows.find((c) => c.lead_id === l)!.state?.enrichment?.data?.property;
  assert.equal(prop?.kpr, Math.round(expected.loan), "plafon masuk profil properti");
  assert.equal(prop?.installment, Math.round(expected.promoInstallment), "cicilan KPR (bunga promo) masuk profil");
  assert.equal(prop?.tenor_years, 20);
  // rumus DBR: satu kartu kredit di SLIK dengan cicilan 1,5 jt
  store.slikRows.set(l, [{ at: "2026-12-14T03:30:00Z", raw: { credits: [credit({})] } }]);
  const c = store.customerRows.find((x) => x.lead_id === l)!;
  const cicilanKpr = Math.round(expected.promoInstallment);
  for (const [income, lolos] of [[Math.ceil((cicilanKpr + 1_500_000) / 0.33), true], [Math.ceil((cicilanKpr + 1_500_000) / 0.33) - 1_000_000, false]] as const) {
    await store.saveProspect({ ...p, portal: { ...p.portal!, income } });
    const a = await assessPortal(store, c, (await store.prospects())[0], tick(), true);
    assert.equal(a.obligationsTotal, 1_500_000);
    assert.ok(Math.abs(a.dbr! - (cicilanKpr + 1_500_000) / income) < 1e-9);
    assert.equal(a.checks.find((x) => /^DBR maksimal 33%/.test(x.label))!.ok, lolos);
  }
  // contoh pengguna: 3,5 jt ÷ 10 jt = 35% tidak lolos batas 33%
  assert.ok(3_500_000 / 10_000_000 > 0.33);
  const sum = await portalSummary(store, l, tick());
  assert.equal(sum?.sim.loan, Math.round(expected.loan));
  assert.equal(sum?.obligations.length, 1);
  assert.equal(sum?.docs.length, 7);
});

test("SLIK nyata Kol 1: pertanyaan penghasilan, tujuh dokumen masuk sistem, RAC dan skor, admin memutuskan, SP3K PDF, setuju, pilih akad", async () => {
  const { store, t, tick, flush } = await world();
  store.agentActor = { id: "agent-user", role: "finance" };
  await handlePortalEntry(store, msg("kode BRI-LVP-03"), tick());
  const l = await lead(store);
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  store.snapshotRows.set(`${l}:detail`, { id_card_extract: { gender: "LAKI-LAKI" } });
  store.customerRows.find((c) => c.lead_id === l)!.name = "ANDI PRATAMA";
  store.slikRows.set(l, [{ at: "2026-12-14T03:30:00Z", raw: { credits: [credit({})], bi_check_run_id: "abcdef12-0000-4000-8000-000000000000" } }]);
  assert.equal(await prospectSlikCycle(store, tick()), 1);
  await flush();
  const slikOnly = (await store.prospects())[0];
  assert.equal(slikOnly.portal?.stage, "penghasilan");
  assert.equal(slikOnly.path, "KPR BRI");
  assert.ok(slikOnly.agreed_at);
  const q = t.sent.find((m) => /Riwayat kredit/.test(m.text))!.text;
  assert.equal(q, "Riwayat kredit Bapak lancar.");
  const order = t.sent.map((m) => (m.document ? "pdf" : /penghasilan bersih per bulan\?/.test(m.text) ? "tanya" : /^Riwayat kredit/.test(m.text) ? "hasil" : "")).filter(Boolean);
  assert.deepEqual(order, ["hasil", "pdf", "tanya"], "hasil SLIK dan PDF dulu, baru pertanyaan penghasilan");
  assert.ok(t.sent.some((m) => m.document && /^Ringkasan-/.test(m.document)), "PDF SLIK terkirim sebagai bukti");
  // Antrean kirim mengurut dari waktu dibuat: hasil, PDF, pertanyaan harus punya waktu berbeda dan berurutan.
  const at = (re: RegExp) => store.actionRows.find((x) => x.body && re.test(x.body))?.created_at ?? "";
  assert.ok(at(/^Riwayat kredit/) < at(/penghasilan bersih per bulan\?/), "hasil SLIK dibuat lebih dulu dari pertanyaan penghasilan");
  // tidak ada alur SiapKPR yang menyela
  assert.equal(await profileCycle(store, tick()), 0);
  // jawaban penghasilan: tersimpan ke profil di sistem, lalu daftar dokumen persis skenario
  const t0 = t.sent.length;
  await handleInbound(store, msg("Sekitar Rp 30 juta per bulan"), tick(), {});
  await flush();
  const st1 = (await store.prospects())[0].portal!;
  assert.equal(st1.stage, "dokumen");
  assert.equal(st1.income, 30_000_000);
  assert.equal(store.customerRows.find((c) => c.lead_id === l)!.state?.enrichment?.data?.borrower?.salary, 30_000_000, "penghasilan masuk ke profil nasabah");
  assert.match(t.sent[t0].text, /^Kabar baik, pengajuan bisa lanjut\. Mohon lengkapi dokumen berikut:\n1\. Kartu Keluarga\n2\. KTP pasangan & buku nikah\n3\. NPWP\n4\. Slip gaji 3 bulan terakhir\n5\. Rekening koran 6 bulan\n6\. Surat keterangan kerja\n7\. Kontak HRD \(nama, email, telepon\)/);
  // berkas tanpa keterangan yang tidak dikenali: ditanya nomornya
  await handleInbound(store, file(""), tick(), {});
  await portalCycle(store, tick());
  await flush();
  assert.match(t.sent.at(-1)!.text, /Ada 1 berkas yang belum bisa saya kenali\. Berkas ini dokumen yang mana\? Balas dengan nomornya:/);
  await handleInbound(store, msg("1"), tick(), {});
  assert.equal((await store.prospects())[0].portal?.docs?.kk, "ada");
  // sisanya lewat keterangan nomor; pasangan boleh dilewati; kontak HRD lewat teks
  for (const n of ["3", "4", "5", "6"]) await handleInbound(store, file(n), tick(), {});
  await handleInbound(store, msg("saya belum menikah"), tick(), {});
  assert.equal(await portalCycle(store, tick()), 0, "HRD belum diisi");
  await handleInbound(store, msg("Budi, hrd@perusahaan.co.id, 081234567890"), tick(), {});
  const docs = store.customerRows.find((c) => c.lead_id === l)!.state?.financial_documents ?? [];
  assert.ok(docs.some((d) => d.kind === "kk") && docs.some((d) => d.kind === "salary") && docs.some((d) => d.kind === "statement") && docs.some((d) => d.kind === "employment"), "dokumen tersimpan di tab Dokumen");
  assert.equal(await portalCycle(store, tick()), 1);
  assert.equal(await portalCycle(store, tick()), 0, "sekali per pengajuan");
  await flush();
  assert.ok(t.sent.some((m) => m.text === "Semua dokumen Bapak sudah lengkap dan terverifikasi. Pengajuan sedang diputuskan oleh bank, saya kabari begitu ada hasil."));
  const st = (await store.prospects())[0].portal!;
  assert.equal(st.stage, "persetujuan");
  assert.ok(st.score && st.score.value >= 0 && st.score.value <= 1000);
  assert.ok(store.actionRows.some((a) => a.dedupe_key === `portal-approval:${l}` && a.recipient === "admin"));
  // keputusan hanya saat menunggu; minta info lalu nasabah menjawab membuka keputusan lagi
  assert.deepEqual(await decidePortalApproval(store, l, "info", "admin", tick(), "bukti dana uang muka"), { ok: true });
  assert.equal((await decidePortalApproval(store, l, "setuju", "admin", tick())).ok, false, "menunggu jawaban nasabah");
  await handleInbound(store, msg("sudah saya kirim ya"), tick(), {});
  assert.equal((await store.prospects())[0].portal?.approval?.status, "menunggu");
  assert.deepEqual(await decidePortalApproval(store, l, "setuju", "admin", tick()), { ok: true });
  await flush();
  const sp3k = t.sent.find((m) => m.document && /^SP3K/.test(m.document));
  assert.ok(sp3k && /^SP3K-KPR-/.test(sp3k.document!), "SP3K terkirim sebagai PDF");
  assert.equal(Buffer.from(sp3k!.bytes!.slice(0, 4)).toString(), "%PDF");
  assert.match(sp3k!.text, /^\*Selamat, Pak Andi! KPR Anda disetujui\.\*\n\nSP3K untuk Lavanya Park dengan plafon Rp [\d.]+ sudah terbit\. Silakan periksa lalu konfirmasi\./);
  await handleInbound(store, msg("SETUJU"), tick(), {});
  assert.equal((await store.prospects())[0].portal?.stage, "akad");
  await handleInbound(store, msg("2"), tick(), {});
  const done = (await store.prospects())[0].portal!;
  assert.equal(done.stage, "selesai");
  assert.ok(done.akad?.chosen);
  await flush();
  assert.ok(t.sent.some((m) => /Jadwal akad terkunci/.test(m.text) && /H-3 dan H-1\. Selamat, sebentar lagi rumah baru!$/.test(m.text)), "jadwal terkunci");
  assert.match(t.sent.at(-1)!.text, /Daftar dokumen yang perlu dibawa saat akad/, "daftar dokumen akad benar-benar dikirim");
  assert.ok(!t.sent.some((m) => /\bKak(ak)?\b/.test(m.text)), "tidak ada sapaan 'Kak' di seluruh alur portal");
});

test("DP dan tenor dari pesan portal dipakai di simulasi; sapaan tanpa nama tidak jadi 'Kak Kak'", async () => {
  const { store, t, tick, flush } = await world();
  await handlePortalEntry(store, msg("Halo Jennie, saya tertarik Kirana Residence (kode KI-0181). Simulasi: DP 20%, tenor 15 th, cicilan Rp 7 jt/bln."), tick());
  await flush();
  const sim = t.sent.find((m) => /Uang muka/.test(m.text))!.text;
  const s = simulate(750_000_000, 20, 15);
  assert.match(sim, /Uang muka 20%/);
  assert.match(sim, /Tenor: 15 tahun/);
  assert.ok(sim.includes(Math.round(s.promoInstallment).toLocaleString("id-ID")));
  assert.equal((await store.prospects())[0].portal?.dp, 20);
  assert.doesNotMatch(t.sent.map((m) => m.text).join("\n"), /Kak Kak/);
});

test("pemeriksaan KTP prospek portal berhenti (BI gagal): nasabah diberi kabar jujur, bukan dibiarkan menunggu", async () => {
  const { store, t, tick, flush } = await world();
  store.settingsValue = { ...store.settingsValue, slikNoticeApproved: true, autoBi: { enabled: true, perDay: 5, perMonth: 50 } } as never;
  await handlePortalEntry(store, msg("kode KI-0181"), tick());
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  await flush();
  const calls: string[] = [];
  const bi = {
    async upload() { calls.push("upload"); return { runId: "run1", name: "BUDI SANTOSO", dob: "1990-05-20", nik4: "0001" }; },
    async confirm() { calls.push("confirm"); },
    async check() { calls.push("check"); return { status: "failed" as const, message: "OCR belum dikonfirmasi" }; },
    async runs() { return []; },
    async recordConsent() { calls.push("consent"); },
  };
  await handleInbound(store, { ...msg(""), image: { bytes: new Uint8Array([1, 2, 3]), mime: "image/jpeg" } }, tick(), {});
  await plan(store, tick(), { bi } as never);
  await handleInbound(store, msg("YA"), tick(), {});
  await plan(store, tick(), { bi } as never);
  await plan(store, tick(), { bi } as never);
  await flush();
  assert.deepEqual(calls.filter((c) => c === "check"), ["check"]);
  assert.ok(t.sent.some((m) => /perlu ditinjau tim kami/.test(m.text ?? "")), "nasabah diberi tahu pemeriksaan butuh tinjauan tim");
  assert.equal(t.sent.filter((m) => /perlu ditinjau tim kami/.test(m.text ?? "")).length, 1, "hanya sekali");
});

test("prospek portal Kol 1 tanpa jenis kelamin di KTP: sapaan netral 'Bapak/Ibu', PDF sebagai bukti, tanpa pertanyaan profil SiapKPR", async () => {
  const { store, t, tick, flush } = await world();
  store.settingsValue = { ...store.settingsValue, convAi: true } as never;
  await handlePortalEntry(store, msg("kode KI-0181"), tick());
  const l = await lead(store);
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  store.customerRows.find((c) => c.lead_id === l)!.name = "ARIEF RACHMAN";
  store.slikRows.set(l, [{ at: "2026-12-14T03:30:00Z", raw: { credits: [credit({})], bi_check_run_id: "abcdef12-0000-4000-8000-000000000000" } }]);
  assert.equal(await prospectSlikCycle(store, tick()), 1);
  await flush();
  assert.equal(await profileCycle(store, tick()), 0, "prospek portal tidak masuk siklus profil SiapKPR");
  await flush();
  const texts = t.sent.map((m) => (m.document ? "[PDF] " : "") + m.text);
  assert.ok(texts.includes("Riwayat kredit Bapak/Ibu lancar."));
  assert.ok(texts.some((x) => /penghasilan bersih per bulan\?/.test(x)));
  const pdf = texts.find((x) => x.startsWith("[PDF]"))!;
  assert.match(pdf, /^\[PDF\] Berikut hasil pemeriksaan SLIK Bapak\/Ibu dalam bentuk PDF sebagai bukti\. Silakan disimpan\.$/);
  assert.ok(!texts.some((x) => /rencana program|SiapKPR|bekerja di mana|Status:|Fasilitas aktif/.test(x)), "tanpa bahasa atau butir SiapKPR");
});

test("siklus harian dan playbook SiapKPR tidak mengirim apa pun ke prospek portal (tidak ada 'lewat SiapKPR', tagihan dokumen, tindak lanjut)", async () => {
  const { store, t, tick, flush } = await world();
  await handlePortalEntry(store, msg("kode KI-0181"), tick());
  const l = await lead(store);
  const c = store.customerRows.find((x) => x.lead_id === l)!;
  c.created_at = "2026-12-14T02:00:00Z";
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  store.slikRows.set(l, [{ at: "2026-12-14T03:30:00Z", raw: { credits: [credit({})], bi_check_run_id: "abcdef12-0000-4000-8000-000000000000" } }]);
  await prospectSlikCycle(store, tick());
  for (let i = 0; i < 6; i++) { await plan(store, tick(), {}); await tickPlaybooks(store, tick()); await flush(); }
  const all = t.sent.map((m) => m.text ?? "").join("\n");
  assert.doesNotMatch(all, /SiapKPR|Berkas yang kami perlukan|rekening koran \(/i);
  assert.equal(store.runRows?.filter((r) => r.lead_id === l).length ?? 0, 0, "tidak ada run playbook untuk prospek portal");
});

test("keputusan pemutus: syarat dan tolak wajib catatan; syarat mengirim SP3K dengan syarat; tolak menutup; analis bisa bertanya ke nasabah", async () => {
  const { store, t, tick, flush } = await world();
  store.agentActor = { id: "agent-user", role: "finance" };
  await handlePortalEntry(store, msg("kode BRI-LVP-03"), tick());
  const l = await lead(store);
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  const p0 = (await store.prospects())[0];
  await store.saveProspect({ ...p0, portal: { ...p0.portal!, stage: "dokumen" as const, income: 30_000_000 } });
  assert.equal((await decidePortalApproval(store, l, "syarat", "admin", tick())).ok, false, "syarat butuh catatan");
  assert.equal((await decidePortalApproval(store, l, "tolak", "admin", tick(), "  ")).ok, false, "tolak butuh alasan");
  assert.deepEqual(await askPortalCustomer(store, l, "Mohon kirim slip gaji terbaru.", "admin", tick()), { ok: true });
  assert.equal((await askPortalCustomer(store, l, " ", "admin", tick())).ok, false);
  assert.deepEqual(await decidePortalApproval(store, l, "syarat", "admin", tick(), "Lampirkan surat keterangan kerja asli."), { ok: true });
  await flush();
  const after = (await store.prospects())[0].portal!;
  assert.equal(after.stage, "sp3k");
  assert.ok(t.sent.some((m) => /dari tim analis bank/.test(m.text) && /slip gaji terbaru/.test(m.text)));
  assert.ok(t.sent.some((m) => /disetujui dengan syarat|Persetujuan ini dengan syarat: Lampirkan surat keterangan kerja asli/.test(m.text)));
});

test("tolak: status ditolak, pengajuan ditutup, nasabah dikabari tanpa alasan internal", async () => {
  const { store, t, tick, flush } = await world();
  store.agentActor = { id: "agent-user", role: "finance" };
  await handlePortalEntry(store, msg("kode BRI-LVP-03"), tick());
  const l = await lead(store);
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  const p0 = (await store.prospects())[0];
  await store.saveProspect({ ...p0, portal: { ...p0.portal!, stage: "dokumen" as const, income: 30_000_000 } });
  assert.deepEqual(await decidePortalApproval(store, l, "tolak", "admin", tick(), "DBR melewati batas"), { ok: true });
  await flush();
  const st = (await store.prospects())[0].portal!;
  assert.equal(st.approval?.status, "ditolak");
  assert.ok(st.closed);
  const msgOut = t.sent.find((m) => /belum dapat kami setujui/.test(m.text));
  assert.ok(msgOut && !/DBR melewati/.test(msgOut.text));
});

test("prospek portal: berkas tidak masuk ke gelombang atau ack alur nasabah (jalur portal didahulukan)", async () => {
  const { store, t, tick, flush } = await world();
  store.agentActor = { id: "agent-user", role: "finance" };
  await handlePortalEntry(store, msg("kode BRI-LVP-03"), tick());
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  const p0 = (await store.prospects())[0];
  await store.saveProspect({ ...p0, portal: { ...p0.portal!, stage: "dokumen" as const, income: 30_000_000 } });
  await flush();
  await handleInbound(store, { ...msg(""), document: { bytes: png, mime: "application/pdf", name: "01_KK.pdf" } }, tick(), {});
  await handleInbound(store, { ...msg(""), document: { bytes: png, mime: "application/pdf", name: "NPWP.pdf" } }, tick(), {});
  assert.ok(!store.actionRows.some((a) => a.data.wave === true || a.data.ack === true), "tidak ada ack atau ringkasan gelombang untuk prospek portal");
  void t;
});

test("berkas portal: gagal simpan sesaat diulang; gagal terus: nasabah diminta mengirim ulang (tidak diam)", async () => {
  const { store, t, tick, flush } = await world();
  store.agentActor = { id: "agent-user", role: "finance" };
  await handlePortalEntry(store, msg("kode BRI-LVP-03"), tick());
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  const p0 = (await store.prospects())[0];
  await store.saveProspect({ ...p0, portal: { ...p0.portal!, stage: "dokumen" as const, income: 30_000_000 } });
  await flush();
  const named = (name: string) => ({ ...msg(""), document: { bytes: png, mime: "application/pdf", name } });
  const real = store.saveFile.bind(store);
  let calls = 0;
  store.saveFile = async (...a: Parameters<typeof real>) => { if (++calls <= 2) throw new Error("sesaat"); return real(...a); };
  await handleInbound(store, named("Rekening_Koran_Jan.pdf"), tick(), {});
  assert.equal(calls, 3, "dua kali gagal, percobaan ketiga berhasil");
  assert.equal((await store.prospects())[0].portal?.docs_count?.rekening, 1);
  store.saveFile = async () => { throw new Error("rusak"); };
  const before = store.actionRows.length;
  await handleInbound(store, named("Rekening_Koran_Feb.pdf"), tick(), {});
  const added = store.actionRows.slice(before);
  assert.ok(added.some((a) => a.recipient === "customer" && /kirim ulang/.test(a.body ?? "")), "nasabah diberi tahu");
  assert.ok(added.some((a) => a.recipient === "admin"), "admin juga diberi tahu");
  void t;
});

test("agen demo T1: jelajah lewat chat, tolak + alasan, ganti rumah dengan konfirmasi, 'oke tapi kemahalan' bukan AJUKAN", async () => {
  const { store, t, tick, flush } = await world();
  await handlePortalEntry(store, msg("kode KI-0181"), tick());
  await handleInbound(store, msg("ada rumah subsidi?"), tick(), {});
  await handleInbound(store, msg("oke tapi kemahalan"), tick(), {});
  await flush();
  let p = (await store.prospects())[0];
  assert.equal(p.portal?.stage, "rumah", "kalimat penolakan tidak mengajukan KPR");
  assert.equal(p.portal?.prefs?.rejected?.[0]?.reason, "terlalu mahal");
  const out = t.sent.map((m) => m.text).join("\n");
  assert.match(out, /Bumi Cendana/);
  await handleInbound(store, msg("AJUKAN"), tick(), {});
  assert.equal((await store.prospects())[0].portal?.stage, "berjalan");
  await handleInbound(store, msg("ganti ke CE-0216 aja"), tick(), {});
  p = (await store.prospects())[0];
  assert.equal(p.portal?.code, "KI-0181", "belum berubah sebelum dikonfirmasi");
  assert.equal(p.portal?.prefs?.pendingSwitch, "CE-0216");
  await handleInbound(store, msg("ya"), tick(), {});
  await flush();
  p = (await store.prospects())[0];
  assert.equal(p.portal?.code, "CE-0216");
  assert.equal(p.portal?.sim?.price, 185_000_000);
  assert.equal(p.project, "Bumi Cendana");
  assert.match(t.sent.map((m) => m.text).join("\n"), /Sudah saya ganti ke \*Bumi Cendana\*/);
});

test("prospek portal: 'kamu bot?' dan minta petugas dijawab atas nama bank, bukan program SiapKPR", async () => {
  const { store, t, tick, flush } = await world();
  await handlePortalEntry(store, msg("kode KI-0181, saya mau ajukan KPR BTN"), tick());
  await flush();
  await handleInbound(store, msg("kamu bot ya?"), tick(), {});
  await flush();
  await handleInbound(store, msg("saya mau bicara dengan petugas"), tick(), {});
  await flush();
  const out = t.sent.map((m) => m.text).join("\n");
  assert.match(out, /asisten digital KPR Bank BTN, bukan manusia/);
  assert.match(out, /sambungkan ke tim Bank BTN/);
  assert.doesNotMatch(out, /progres program|tim SiapKPR/);
});

test("prospek portal: keluhan dan pesan aneh tidak mematikan agen; keluhan tetap sampai ke admin", async () => {
  const { store, t, tick, flush } = await world();
  await handlePortalEntry(store, msg("kode KI-0181, saya mau ajukan KPR BTN"), tick());
  await flush();
  await handleInbound(store, msg("bank bodoh, lemot banget balasnya"), tick(), {});
  await flush();
  await handleInbound(store, msg("saya kesal, lemot banget pelayanannya"), tick(), {});
  await flush();
  const l = await lead(store);
  assert.equal((await store.consent(l))?.paused, false, "agen tidak berhenti");
  assert.ok(store.actionRows.some((a) => a.dedupe_key?.startsWith("esc:") || a.kind === ("escalation" as never)), "admin diberi tahu");
  await handleInbound(store, msg("😀😀😀"), tick(), {});
  await flush();
  await handleInbound(store, msg("halo selamat pagi"), tick(), {});
  await flush();
  assert.doesNotMatch(t.sent.map((m) => m.text).join("\n"), /menabung|program/i, "tidak memakai templat program SiapKPR");
  assert.match(t.sent.map((m) => m.text).join("\n"), /asisten KPR Bank BTN/);
  assert.equal((await store.consent(l))?.paused, false);
  await handleInbound(store, msg("jangan hubungi saya lagi, ini mengganggu"), tick(), {});
  assert.equal((await store.consent(l))?.paused, true, "permintaan jangan dihubungi tetap menghentikan agen");
  await store.saveConsent({ ...(await store.consent(l))!, paused: false, paused_reason: null });
  await handleInbound(store, msg("ada rumah subsidi?"), tick(), {});
  await flush();
  const out = t.sent.map((m) => m.text).join("\n");
  assert.match(out, /Mohon maaf atas ketidaknyamanannya/);
  assert.match(out, /Bumi Cendana/, "setelah keluhan agen masih menjawab pertanyaan rumah");
});

test("ganti rumah lewat kode: sapaan rumah dikirim sebelum simulasi (urutan pasti)", async () => {
  const { store, t, tick, flush } = await world();
  await handlePortalEntry(store, msg("kode KI-0181, saya mau ajukan KPR BTN"), tick());
  await flush();
  const before = t.sent.length;
  await handleInbound(store, msg("SA-0202"), tick(), {});
  await flush();
  const got = t.sent.slice(before).map((m) => m.text);
  assert.equal(got.length, 2);
  assert.match(got[0], /Terima kasih sudah tertarik dengan \*Griya Samara\*/);
  assert.match(got[1], /simulasi KPR-nya/);
});
