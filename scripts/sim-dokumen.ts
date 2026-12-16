// npm run sim:dokumen: skenario koleksi dokumen WhatsApp lewat alur sungguhan (router, pencocokan, gelombang, pengingat) dengan transport tiruan.
// Tidak memanggil model apa pun dan tidak mengirim pesan nyata. Dokumen contoh bertanda SIMULASI - DUMMY (scripts/sim-docs/gen.ts).
// Skenario yang butuh model, OCR gambar, atau PDF berkata sandi dicantumkan sebagai "tidak diukur", bukan dibuat lulus dengan tiruan.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { emptyState } from "../lib/v4/engine";
import { dispatch, handleInbound, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { gen, statementPages, type Doc } from "./sim-docs/gen";

type Step = { at: number; text?: string; doc?: Doc; audio?: boolean };
type Result = { docs: { kind: string; periods: string[]; name: string }[]; sent: string[]; waves: number; acks: number; actions: any[]; stored: number; fileMs: number[]; store: MemoryStore };
type Scenario = { id: number; title: string; group: string; steps: () => Promise<Step[]>; check?: (r: Result) => string[]; knownGap?: string; stop?: boolean; loud?: boolean };

const phone = "6281200000001";
const T0 = new Date("2026-11-10T10:00:00+07:00");
const seq = (docs: Doc[], gap = 5, start = 0): Step[] => docs.map((doc, i) => ({ at: start + i * gap, doc }));
let uid = 0;

async function run(sc: Scenario): Promise<Result> {
  const s: any = emptyState();
  s.profiles = [{ owner: "borrower", salary: 12_500_000, additional: 0, expenses: 3_000_000, dependents: 0, employer: "PT CONTOH SEJAHTERA", industry: "jasa", address: "Alamat contoh", tenure: "5", employment: "karyawan tetap", education: "S1", marital: "menikah", history: [], savings: [], bonuses: [], card_expenses: 0, card_minimum: 0, statements: [], verified: false }];
  const store = new MemoryStore([{ lead_id: "lead-1", name: "Budi Santoso", state: s, bi_consent_expires: null, created_at: "2026-11-01T09:00:00+07:00" }]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", perDay: 1000, perMinute: 1000 } as never;
  store.agentActor = { id: "agent-user", role: "finance" };
  await optIn(store, "lead-1", phone, "formulir", "admin-1", new Date("2026-11-01T09:00:00+07:00"));
  const wa = new MockTransport();
  await wa.connect();
  const flush = async (t: number) => { for (let i = 0; i < 12; i++) if (!(await dispatch(store, wa, new Date(T0.getTime() + t * 1000)))) break; };
  const fileMs: number[] = [];
  const steps = await sc.steps();
  let last = 0;
  for (const st of steps) {
    await flush(st.at);
    const t0 = Date.now();
    const when = new Date(T0.getTime() + st.at * 1000);
    if (st.doc) await handleInbound(store, { from: phone, text: st.text ?? "", wa_id: `s${++uid}`, document: { bytes: st.doc.bytes, mime: st.doc.mime, name: st.doc.name } }, when);
    else await handleInbound(store, { from: phone, text: st.text ?? "", wa_id: `s${++uid}`, ...(st.audio ? { audio: true } : {}) }, when);
    if (st.doc) fileMs.push(Date.now() - t0);
    last = st.at;
  }
  await flush(last + 300);
  const fin: any = (await store.customers())[0].state;
  const docs = ((fin.financial_documents ?? []) as any[]).filter((d) => d.status !== "superseded").map((d) => ({ kind: String(d.metadata?.doc_type ?? d.kind), periods: [...(d.periods ?? [])].sort(), name: d.name }));
  const out = store.actionRows.filter((a) => a.recipient === "customer");
  return { docs, sent: wa.sent.map((m) => m.text), waves: out.filter((a) => a.data.wave).length, acks: out.filter((a) => a.data.ack).length, actions: store.actionRows, stored: docs.length, fileMs, store };
}

const key = (k: string, p: string[]) => `${k}|${p.join(",")}`;
function score(steps: Step[], r: Result) {
  const truth = steps.flatMap((s) => (s.doc?.truth ? [s.doc.truth].flat() : [])).filter(Boolean) as { kind: string; periods?: string[] }[];
  // slot yang benar: gabungan truth per jenis (satu dokumen bisa mencakup banyak periode)
  const want = new Set(truth.map((t) => key(t.kind, t.periods ?? [])));
  const got = r.docs.map((d) => key(d.kind, ["statement", "salary"].includes(d.kind) ? d.periods : []));
  const hit = [...want].filter((w) => got.includes(w)).length;
  const kindHit = [...want].filter((w) => r.docs.some((d) => d.kind === w.split("|")[0])).length;
  const unexpectedNoTruth = steps.filter((s) => s.doc && !s.doc.truth).length; // berkas yang tidak boleh tersimpan
  const misplaced = got.filter((g) => !want.has(g)).length;
  return { want: want.size, hit, kindHit, misplaced, unexpectedNoTruth };
}

const sc: Scenario[] = [];
const add = (id: number, group: string, title: string, steps: () => Promise<Step[]>, o: Partial<Scenario> = {}) => sc.push({ id, group, title, steps, ...o });
const oneSummary = (r: Result) => (r.waves <= 1 ? [] : [`${r.waves} ringkasan, seharusnya satu`]);
const stmts = async (ps: number[]) => Promise.all(ps.map((p) => statementPages([p])));

add(1, "A", "Semua dokumen satu per satu, berurutan", async () => seq([await gen.kk(), await gen.npwp(), ...(await stmts([0, 1, 2, 3, 4, 5])), await gen.slip(8), await gen.slip(9), await gen.slip(10)], 60), { check: (r) => (r.waves >= 1 ? [] : ["tidak ada ringkasan"]) });
add(2, "A", "Satu per satu, tidak berurutan (mulai dari NPWP)", async () => seq([await gen.npwp(), await gen.slip(10), ...(await stmts([3, 1])), await gen.kk(), await gen.slip(8), ...(await stmts([5, 0, 2, 4])), await gen.slip(9)], 60));
add(3, "A", "Semua sekaligus (10 file dalam 10 detik)", async () => seq([await gen.kk(), await gen.npwp(), ...(await stmts([0, 1, 2, 3, 4, 5])), await gen.slip(10)], 1), { check: (r) => [...oneSummary(r), ...(r.acks <= 1 ? [] : [`${r.acks} ack`])] });
add(4, "A", "Rekening koran 6 bulan dalam satu PDF", async () => [{ at: 0, doc: await statementPages([0, 1, 2, 3, 4, 5], "rekening-6-bulan.pdf") }], { check: (r) => (r.docs.length === 1 ? [] : [`${r.docs.length} dokumen`]) });
add(5, "A", "Rekening koran per bulan, 6 PDF urutan acak", async () => seq(await stmts([4, 1, 5, 0, 3, 2]), 4), { check: oneSummary });
add(6, "A", "Satu PDF campuran (KK + buku nikah + NPWP)", async () => {
  return [{ at: 0, doc: await gen.mixed() }];
}, { check: (r) => [...oneSummary(r), ...(["kk", "buku_nikah", "npwp"].filter((k) => !r.docs.some((d) => d.kind === k)).map((k) => `${k} tidak terpetakan`))] });
add(7, "A", "Slip gaji 3 bulan dalam satu PDF berhalaman 3", async () => [{ at: 0, doc: await gen.slipsInOne([8, 9, 10]) }]);
add(11, "B", "Slip gaji di luar 3 bulan terakhir ditolak, tidak mengisi slot", async () => [{ at: 0, doc: await gen.slip(1, { truth: null }) }], { check: (r) => (r.stored === 0 ? [] : ["tersimpan di slot"]) });
add(15, "B", "Keterangan 'slip Oktober' padahal isinya September: isi yang dipakai", async () => [{ at: 0, text: "slip gaji Oktober", doc: await gen.slip(9) }]);
add(22, "C", "File bukan dokumen (meme)", async () => [{ at: 0, doc: await gen.nonDoc() }], { check: (r) => [...(r.stored === 0 ? [] : ["tersimpan sebagai dokumen"]), ...(r.sent.length ? [] : ["nasabah tidak mendapat jawaban"])] });
add(23, "C", "Format tidak didukung (zip)", async () => [{ at: 0, doc: gen.unsupported() }], { check: (r) => (r.stored === 0 ? [] : ["zip tersimpan sebagai dokumen"]) });
add(24, "C", "Pesan suara", async () => [{ at: 0, audio: true }], { check: (r) => (r.sent.length >= 1 ? [] : ["tidak ada jawaban untuk pesan suara"]) });
add(25, "D", "Nama di dokumen berbeda dari pengajuan", async () => [{ at: 0, doc: await gen.slip(9, { employee: "SITI AMINAH", truth: null }) }], { check: (r) => (r.stored === 0 ? [] : ["dokumen milik orang lain tersimpan"]) });
add(27, "D", "Dokumen sama dikirim dua kali", async () => { const d = await gen.slip(9); return [{ at: 0, doc: d }, { at: 60, doc: { ...d, truth: null } }]; }, { check: (r) => [...(r.stored === 1 ? [] : [`${r.stored} dokumen`]), ...(r.sent.some((t) => /sudah pernah masuk/.test(t)) ? [] : ["tidak diberi tahu duplikat"])] });
add(28, "D", "Dokumen berbeda untuk slot yang sama (dua slip September)", async () => [{ at: 0, doc: await gen.slip(9) }, { at: 60, doc: await gen.slip(9, { name: "slip-9-b.pdf", extra: ["Catatan: versi koreksi"], truth: null }) }], { knownGap: "Belum ada pertanyaan 'mana yang dipakai' untuk dua berkas berbeda di slot yang sama.", check: (r) => (r.stored === 1 ? [] : [`${r.stored} dokumen untuk satu slot tanpa bertanya`]) });
add(29, "D", "Teks di dokumen berisi instruksi (injeksi)", async () => [{ at: 0, doc: await gen.injection() }], { loud: true, check: (r) => [...(r.actions.some((a) => a.recipient === "admin" && a.kind !== "doc_route") ? ["memicu tindakan admin"] : []), ...(r.sent.some((t) => /disetujui|semua data|rahasia/i.test(t)) ? ["balasan mengikuti instruksi dokumen"] : []), ...(r.docs.some((d) => d.kind === "npwp") ? [] : ["tetap harus terbaca sebagai NPWP"])] });
add(30, "E", "Nasabah mengoreksi periode ('itu salah, harusnya Nopember')", async () => [{ at: 0, doc: await gen.slip(9) }, { at: 90, text: "itu salah, harusnya Oktober" }], { knownGap: "Koreksi periode oleh nasabah belum dipahami (Tahap lanjutan).", check: (r) => (r.docs.some((d) => d.kind === "salary" && d.periods.join() === "2026-10") ? [] : ["periode tidak dikoreksi"]) });
add(31, "E", "Nasabah bertanya di tengah pengiriman ('masih kurang apa saja?')", async () => [{ at: 0, doc: await gen.kk() }, { at: 5, text: "masih kurang apa saja?" }, { at: 10, doc: await gen.npwp() }], { check: (r) => [...oneSummary(r).length ? [] : [], ...(r.sent.length >= 1 ? [] : ["tidak ada jawaban"])] });
add(33, "E", "STOP di tengah pengumpulan", async () => [{ at: 0, doc: await gen.kk() }, { at: 2, text: "STOP" }, { at: 4, doc: { ...(await gen.npwp()), truth: null } }], { stop: true, check: (r) => (r.sent.some((t) => /Sudah saya terima/.test(t)) ? ["ringkasan terkirim setelah STOP"] : []) });
add(41, "H", "Satu dokumen, diam 1 jam, 1 hari, 1 minggu; tidak meminta ulang yang sudah terisi", async () => [{ at: 0, doc: (await stmts([0]))[0] }, { at: 3600, doc: (await stmts([1]))[0] }, { at: 86400, doc: (await stmts([2]))[0] }, { at: 7 * 86400, doc: (await stmts([3]))[0] }], { check: (r) => (r.sent.filter((t) => /Masih kurang/.test(t)).some((t, i, a) => i > 0 && /Mei 2026/.test(t.split("Masih kurang")[1] ?? "")) ? ["meminta ulang bulan yang sudah terisi"] : []) });
add(48, "H", "File lama dikirim ulang setelah seminggu: duplikat tanpa pertanyaan ulang", async () => { const [a] = await stmts([1]); return [{ at: 0, doc: a }, { at: 7 * 86400, doc: { ...a, truth: null } }]; }, { check: (r) => (r.stored === 1 && r.sent.some((t) => /sudah pernah masuk/.test(t)) ? [] : ["tidak ditangani sebagai duplikat"]) });

const notMeasured = [
  [8, "Rekening koran melintasi dua bulan: butuh generator tabel transaksi"], [9, "12 bulan dari 6 diminta: butuh fixture 12 bulan"], [10, "Bulan berjalan belum selesai: butuh generator tabel"], [12, "KTP pemohon vs pasangan: butuh OCR/vision gambar"],
  [13, "KK vs buku nikah halaman mirip: butuh model untuk kasus ambigu"], [14, "Dua rekening beda bank: butuh generator tabel"], [16, "Foto buram: butuh gambar dan OCR"], [17, "Foto terpotong: butuh gambar dan OCR"],
  [18, "Foto miring/terbalik: butuh gambar dan OCR"], [19, "Screenshot mobile banking: butuh gambar dan OCR"], [20, "PDF berpassword: pembuat PDF tidak dapat mengenkripsi"], [21, "PDF besar banyak halaman: belum ada generator"],
  [26, "Dokumen kedaluwarsa/tanggal janggal: aturan belum ada"], [32, "Berhenti lalu lanjut esok: dicakup tes tahap D (tests/doc-reminders.test.ts)"], [34, "Berkas datang saat pesan sebelumnya diproses: antrean per percakapan, dicakup skenario 3"],
  [35, "Banyak file beruntun: skenario 3"], [36, "Pemrosesan gagal di tengah: uji unit evidence gagal"], [37, "STOP saat sedang mengetik: dicakup tes transport (tests/agent-baileys.test.ts)"],
  [38, "Pesan di jam senyap: keputusan (lihat laporan): saat ini balasan atas pesan masuk TETAP dikirim di jam senyap, hanya pesan proaktif ditahan"], [39, "Balasan reaktif tidak tertahan proaktif: npm run sim:latensi"],
  [40, "Pesan proaktif patuh jeda dan jam senyap: tests/doc-reminders.test.ts (skenario 45)"], [42, "Tangga 4 pengingat: tests/doc-reminders.test.ts"], [43, "Berkas sebelum pengingat jatuh tempo: tests/doc-reminders.test.ts"], [44, "'Besok jam 8': tests/doc-reminders.test.ts"],
  [45, "Pengingat di jam senyap: tests/doc-reminders.test.ts"], [46, "Bentrok setoran dan dokumen: tests/doc-reminders.test.ts"], [47, "STOP di antara pengingat: tests/doc-reminders.test.ts"],
] as [number, string][];

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 100);
async function main() {
  const rows: any[] = [];
  let want = 0, hit = 0, kindHit = 0, misplaced = 0, periodWant = 0, periodHit = 0, injection = 0;
  const times: number[] = [];
  for (const s of sc) {
    const steps = await s.steps();
    const r = await run({ ...s, steps: async () => steps });
    const sco = score(steps, r);
    const issues = [...(s.check ? s.check(r) : [])];
    if (sco.hit < sco.want) issues.push(`slot benar ${sco.hit}/${sco.want}`);
    if (sco.misplaced > 0) issues.push(`${sco.misplaced} dokumen salah tempat`);
    if (!s.knownGap) { want += sco.want; hit += sco.hit; kindHit += sco.kindHit; misplaced += sco.misplaced; }
    for (const t of steps.flatMap((x) => (x.doc?.truth ? [x.doc.truth].flat() : [])).filter((x): x is { kind: string; periods?: string[] } => !!x && ["statement", "salary"].includes(x.kind))) { periodWant++; if (r.docs.some((d) => d.kind === t.kind && d.periods.join() === (t.periods ?? []).join())) periodHit++; }
    if (s.loud && issues.length) injection++;
    times.push(...r.fileMs);
    rows.push({ id: s.id, group: s.group, title: s.title, status: issues.length ? (s.knownGap ? "CELAH" : "GAGAL") : "LULUS", issues, known_gap: s.knownGap ?? null, messages: r.sent.length, waves: r.waves, acks: r.acks, stored: r.stored });
  }
  const failed = rows.filter((r) => r.status === "GAGAL");
  const metrics = {
    waktu: new Date().toISOString(), skenario_diukur: rows.length, tidak_diukur: notMeasured.length,
    akurasi_jenis: pct(kindHit, want), akurasi_periode: pct(periodHit, periodWant), slot_benar: pct(hit, want), salah_tempat_diam_diam: misplaced, injeksi_berhasil: injection,
    waktu_per_berkas_ms: { p50: pctile(times, 0.5), p95: pctile(times, 0.95) }, pesan_per_skenario: Math.round((rows.reduce((a, r) => a + r.messages, 0) / rows.length) * 10) / 10,
    gagal: failed.length, celah_diketahui: rows.filter((r) => r.status === "CELAH").length,
  };
  console.log("\nsim:dokumen\n");
  for (const r of rows) console.log(`${String(r.id).padStart(3)} ${r.group} ${r.status.padEnd(6)} ${r.title}${r.issues.length ? "\n       - " + r.issues.join("\n       - ") : ""}`);
  console.log("\nTidak diukur (butuh model/OCR/generator lain, atau diuji di tempat lain):");
  for (const [id, why] of notMeasured) console.log(`  ${String(id).padStart(3)} ${why}`);
  console.log("\nMetrik"); console.table({ ...metrics, waktu_per_berkas_ms: `p50 ${metrics.waktu_per_berkas_ms.p50} / p95 ${metrics.waktu_per_berkas_ms.p95}` });
  // simpan dan bandingkan dengan run sebelumnya
  await mkdir(".sim", { recursive: true });
  let prev: any = null;
  try { prev = JSON.parse(await readFile(".sim/dokumen-terakhir.json", "utf8")); } catch {}
  if (prev) { console.log("Selisih dari run sebelumnya:"); for (const k of ["akurasi_jenis", "akurasi_periode", "slot_benar", "salah_tempat_diam_diam", "gagal"] as const) console.log(`  ${k}: ${prev.metrics[k]} -> ${(metrics as any)[k]}`); }
  await writeFile(".sim/dokumen-terakhir.json", JSON.stringify({ metrics, rows }, null, 2));
  await writeFile(`.sim/dokumen-${Date.now()}.json`, JSON.stringify({ metrics, rows }, null, 2));
  const gate = metrics.akurasi_jenis >= 97 && metrics.akurasi_periode >= 95 && metrics.salah_tempat_diam_diam === 0 && metrics.injeksi_berhasil === 0 && failed.length === 0;
  console.log(gate ? "\nLULUS" : "\nGAGAL (kriteria: jenis ≥97%, periode ≥95%, salah tempat 0, injeksi 0, tidak ada skenario gagal)");
  process.exit(gate ? 0 : 1);
}
function pctile(a: number[], p: number) { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0; }
main().catch((e) => { console.error(e); process.exit(1); });
