// Percakapan emas onboarding prospek (11 Des 2026). Setiap percakapan salah yang ditemukan di produksi ditambahkan di sini dengan
// perilaku yang benar. Jennie "dilatih" lewat set ini: ubah kode atau persona hanya bila seluruh set tetap lulus.
import test from "node:test";
import assert from "node:assert/strict";
import { dispatch, handleInbound, plan } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import type { BiRunner } from "../lib/v4/companion/bi-flow";
import { registerProspects } from "../lib/v4/companion/prospect";

const WA = "6281200000009";
const at = (s: string) => new Date(s + "+07:00");
const FIRST_OUT = /^Halo, saya Jennie/; // pesan pembuka: teks legal, dikecualikan dari uji gaya

type Bi = BiRunner & { calls: string[]; ocr: { name: string | null; dob: string | null; nik4: string | null } };
function runner(): Bi {
  const r: Bi = {
    calls: [], ocr: { name: "RUSHAN CONTOH", dob: "1994-05-14", nik4: "0001" },
    async upload() { r.calls.push("upload"); return { runId: "run1", ...r.ocr }; },
    async confirm() { r.calls.push("confirm"); },
    async check() { r.calls.push("check"); return { status: "ok" }; },
    async runs() { return []; },
    async recordConsent() { r.calls.push("consent"); },
  };
  return r;
}

let seq = 0;
async function world() {
  const store = new MemoryStore([]);
  store.agentActor = { id: "agent", role: "organization_admin" };
  // Sengaja TANPA slikNoticeApproved: prospek tidak boleh menunggu kotak itu.
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, prospectApproved: true, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, coldPerDay: 20, perDay: 100000 } as never;
  const t = new MockTransport();
  await t.connect();
  await registerProspects(store, [{ phone: "081200000009", nickname: "Rushan", source: "acara" }], { attested: true }, "a", at("2026-12-11T16:00:00"));
  const lead = (await store.prospects())[0].lead_id;
  const bi = runner();
  const w = { store, t, lead, bi, clock: at("2026-12-11T16:30:00").getTime(), out: [] as string[] };
  await tick(w, 0);
  return w;
}
type W = Awaited<ReturnType<typeof world>>;
const msgs = (w: W) => w.t.sent.map((m) => m.text);
/** Memajukan jam, menjalankan siklus agen, dan mengirim antrean. */
async function tick(w: W, minutes: number) {
  w.clock += minutes * 60_000;
  for (let i = 0; i < 3; i++) {
    await plan(w.store, new Date(w.clock + i * 60_000), { bi: w.bi });
    await dispatch(w.store, w.t, new Date(w.clock + i * 60_000 + 30_000));
  }
  w.clock += 3 * 60_000;
}
/** Nasabah mengirim sesuatu; mengembalikan balasan baru Jennie. */
async function say(w: W, input: Record<string, unknown> | string, wait = 2) {
  const before = w.t.sent.length;
  w.clock += wait * 60_000;
  const m = typeof input === "string" ? { text: input } : input;
  await handleInbound(w.store, { from: WA, text: "", wa_id: "g" + ++seq, ...m } as never, new Date(w.clock));
  await tick(w, 1);
  const fresh = msgs(w).slice(before);
  // Gaya berlaku untuk semua balasan Jennie kecuali pesan pembuka.
  for (const x of fresh.filter((x) => !FIRST_OUT.test(x))) {
    assert.doesNotMatch(x, /\bAnda\b/, "tidak ada 'Anda': " + x);
    assert.doesNotMatch(x, /cek dulu jenisnya|berkasnya sudah kami terima/i, x);
  }
  return fresh;
}
const png = (name = "KTP Rushan.png") => ({ document: { bytes: new Uint8Array([1, 2, 3]), mime: "image/png", name } });
const photo = () => ({ image: { bytes: new Uint8Array([1, 2, 3]), mime: "image/jpeg" } });
const has = (arr: string[], re: RegExp) => arr.some((x) => re.test(x));
const asksKtp = (arr: string[]) => has(arr, /kirim (foto )?KTP|silakan kirim foto KTP/i);

async function toKtp(w: W) {
  const a = await say(w, "YA");
  assert.ok(has(a, /Dengan mengirim foto KTP setelah pesan ini/), a.join(" | "));
  return a;
}
async function toSlik(w: W) {
  await toKtp(w);
  await say(w, photo());
  await say(w, "betul");
  w.store.slikRows.set(w.lead, [{ at: new Date(w.clock).toISOString(), raw: { credits: [] } }]);
  await tick(w, 30);
}

test("1. regresi 11 Des: YA, KTP sebagai berkas PNG, lalu 'Baik' tidak meminta KTP lagi", async () => {
  const w = await world();
  const a = await toKtp(w);
  assert.ok(!has(a, /STOP/), "tanpa kalimat STOP");
  const b = await say(w, png());
  assert.ok(has(b, /KTP-nya sudah saya terima/), b.join(" | "));
  assert.ok(!has(b, /cek dulu/i));
  const c = await say(w, "Baik");
  assert.ok(!asksKtp(c), "tidak meminta KTP yang sudah dikirim: " + c.join(" | "));
  assert.ok(w.bi.calls.includes("upload"), "KTP diproses OCR");
});

test("2. KTP sebagai foto biasa", async () => {
  const w = await world();
  await toKtp(w);
  const b = await say(w, photo());
  assert.ok(has(b, /KTP-nya sudah saya terima/));
});

test("3. KTP sebagai berkas WEBP dengan keterangan kosong", async () => {
  const w = await world();
  await toKtp(w);
  const b = await say(w, { document: { bytes: new Uint8Array([1]), mime: "image/webp", name: "IMG_20261211.webp" } });
  assert.ok(has(b, /KTP-nya sudah saya terima/));
});

test("4. KTP HEIC: alasan format disebut dan diminta kirim ulang sebagai JPG atau PNG, tidak diproses", async () => {
  const w = await world();
  await toKtp(w);
  const b = await say(w, { image: { bytes: new Uint8Array([1]), mime: "image/heic" } });
  assert.ok(has(b, /HEIC.*belum bisa saya baca[\s\S]*JPG atau PNG/i), b.join(" | "));
  assert.ok(!w.bi.calls.includes("upload"));
});

test("5. KTP lebih dari 5 MB: alasan ukuran", async () => {
  const w = await world();
  await toKtp(w);
  const b = await say(w, { image: { bytes: new Uint8Array(5 * 1024 * 1024 + 10), mime: "image/jpeg" } });
  assert.ok(has(b, /lebih dari 5 MB/), b.join(" | "));
});

test("6. OCR gagal baca: satu permintaan ulang dengan alasan; kirim ulang berhasil diproses", async () => {
  const w = await world();
  w.bi.ocr = { name: null, dob: null, nik4: null };
  await toKtp(w);
  const b = await say(w, photo());
  await tick(w, 5);
  const all = msgs(w);void b;
  assert.equal(all.filter((x) => /belum bisa saya baca penuh karena/.test(x)).length, 1, all.join(" | "));
  w.bi.ocr = { name: "RUSHAN CONTOH", dob: "1994-05-14", nik4: "0001" };
  const c = await say(w, photo());
  await tick(w, 5);
  assert.ok(has(msgs(w), /Nama RUSHAN CONTOH, lahir/), "setelah kirim ulang, data KTP ditampilkan");
});

test("7. KTP sebelum menjawab konfirmasi: konfirmasi 'betul' lalu status SLIK sedang diperiksa", async () => {
  const w = await world();
  await toKtp(w);
  await say(w, photo());
  await tick(w, 5);
  assert.ok(has(msgs(w), /NIK berakhiran 0001/));
  const d = await say(w, "betul");
  await tick(w, 5);
  assert.ok(has(msgs(w), /sedang saya periksa/));
  assert.ok(!asksKtp(d));
});

test("8. 'Baik' berulang saat SLIK diperiksa: paling banyak satu balasan status per 30 menit, tidak pernah meminta KTP", async () => {
  const w = await world();
  await toKtp(w);
  await say(w, photo());
  await say(w, "betul");
  const first = await say(w, "Baik", 40);
  const second = await say(w, "ok", 5);
  const third = await say(w, "👍", 5);
  assert.ok(!asksKtp([...first, ...second, ...third]));
  assert.ok(first.length <= 1 && second.length === 0 && third.length === 0, JSON.stringify([first, second, third]));
});

test("9. 'makasih' dan emoji saat KTP diproses tidak dibalas ulang dengan permintaan", async () => {
  const w = await world();
  await toKtp(w);
  await say(w, photo());
  const a = await say(w, "makasih ya", 3);
  const b = await say(w, "🙏", 3);
  assert.ok(!asksKtp([...a, ...b]));
  assert.ok(!has([...a, ...b], /sudah saya catat dan saya sampaikan ke tim/), "tidak dianggap pertanyaan");
});

test("10. pertanyaan 'aman nggak?' dijawab dari basis pengetahuan dengan 'Kakak', bukan 'Anda'", async () => {
  const w = await world();
  w.store.knowledgeRows = [{ version: 1, status: "disetujui", items: [{ id: "k1", title: "Keamanan data", text: "Data Anda aman: hanya dipakai untuk pemeriksaan kesiapan KPR dan tidak dibagikan tanpa persetujuan Anda.", tags: ["aman", "data"], source: "manual" }] } as never];
  await toKtp(w);
  const a = await say(w, "data saya aman nggak?");
  assert.ok(has(a, /Data Kakak aman/), a.join(" | "));
});

test("11. pertanyaan di luar basis pengetahuan: dicatat, diteruskan, dan langkah berikutnya disebut; KTP yang sudah ada tidak diminta lagi", async () => {
  const w = await world();
  await toKtp(w);
  await say(w, photo());
  const a = await say(w, "bagaimana kalau gaji saya tidak tetap?");
  assert.ok(has(a, /sudah saya catat/));
  assert.ok(!asksKtp(a));
  assert.ok(w.store.actionRows.some((x) => x.dedupe_key.startsWith("prospect-q:")));
});

test("12. hasil SLIK: resume dikirim sebagai teks di chat, tanpa ajakan YA/TIDAK, profil langsung dimulai dari pekerjaan", async () => {
  const w = await world();
  await toSlik(w);
  await tick(w, 60 * 25);
  await tick(w, 10);
  const all = msgs(w).join("\n");
  assert.match(all, /Resume hasil pemeriksaan SLIK/);
  assert.doesNotMatch(all, /Balas YA kalau setuju, atau TIDAK/);
  const p = (await w.store.prospects())[0];
  assert.ok(p.funnel.slik_at && p.agreed_at);
  await tick(w, 90);
  assert.match(msgs(w).join("\n"), /Status pekerjaan Kakak\?/, JSON.stringify(w.store.actionRows.filter((a) => a.lead_id === w.lead).map((a) => [a.kind, a.dedupe_key.slice(0, 30), a.status, a.reason?.slice(0, 80)])));
});

test("13. jawaban bebas profil mengisi beberapa isian dan dikonfirmasi", async () => {
  const w = await world();
  await toSlik(w);
  await tick(w, 60 * 25);
  await tick(w, 5);
  const a = await say(w, "karyawan kontrak, 3 tahun, menikah anak 2");
  assert.ok(has(a, /^Siap, Kak: .*karyawan kontrak.*menikah/i), a.join(" | "));
});

test("14. 'nanti dulu' saat profil: tidak dipaksa, diingatkan lagi", async () => {
  const w = await world();
  await toSlik(w);
  await tick(w, 60 * 25);
  await tick(w, 5);
  const a = await say(w, "nanti dulu ya");
  assert.ok(has(a, /ingatkan lagi/));
});

test("15. tidak jadi: dihentikan dengan sopan dan masuk admin", async () => {
  const w = await world();
  await toKtp(w);
  const a = await say(w, "saya tidak jadi deh");
  assert.ok(has(a, /tidak melanjutkan program/));
  assert.ok(w.store.actionRows.some((x) => x.dedupe_key.startsWith("prospect-declined:")));
});

test("16. STOP menghentikan semua pesan berikutnya", async () => {
  const w = await world();
  await toKtp(w);
  await say(w, "STOP");
  const before = w.t.sent.length;
  await tick(w, 120);
  assert.equal(w.t.sent.length, before);
});

test("17. berkas tak dikenal sebelum SLIK: ditanya jenisnya (bukan 'cek dulu'), tidak ada pertanyaan profil", async () => {
  const w = await world();
  await toKtp(w);
  const a = await say(w, { document: { bytes: new Uint8Array([37, 80, 68, 70, 45]), mime: "application/pdf", name: "scan.pdf" } });
  assert.ok(!has(a, /cek dulu/i));
  assert.ok(!has(a, /Status pekerjaan/), "profil belum dimulai sebelum hasil SLIK");
});

test("18. nasabah kembali besok hanya mengetik 'halo': dijawab status, bukan permintaan KTP yang sudah dikirim", async () => {
  const w = await world();
  await toKtp(w);
  await say(w, photo());
  await say(w, "betul");
  const a = await say(w, "halo", 60 * 20);
  assert.ok(!asksKtp(a), a.join(" | "));
});

test("19. tanpa kotak legal SLIK dicentang, YA tetap langsung meminta KTP (bukan 'tim kami akan menghubungi')", async () => {
  const w = await world();
  assert.equal((await w.store.settings()).slikNoticeApproved, false);
  const a = await say(w, "YA");
  assert.ok(has(a, /foto KTP/i));
  assert.ok(!has(a, /Tim kami akan menghubungi/));
});

test("20. semua pesan Jennie sesudah pembuka bergaya 'Kak' tanpa 'Anda' sepanjang alur KTP sampai profil", async () => {
  const w = await world();
  await toSlik(w);
  await tick(w, 60 * 25);
  await tick(w, 5);
  await say(w, "karyawan tetap");
  const rest = msgs(w).filter((x) => !FIRST_OUT.test(x));
  assert.ok(rest.length > 5);
  for (const x of rest) assert.doesNotMatch(x, /\bAnda\b/, x);
});
