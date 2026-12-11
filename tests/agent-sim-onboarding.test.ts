// Simulasi tahap "baru bergabung": minta dokumen, terima per jenis, lengkap, aktifkan program. Data karangan, transport tiruan.
import test from "node:test";
import assert from "node:assert/strict";
import { Simulator } from "../lib/v4/agent/simulator";

const phone = "6281200000000";
const pdf = (name = "a.pdf") => ({ bytes: new Uint8Array([1]), mime: "application/pdf", name });
const lastAgent = (sim: Simulator) => [...sim.view().transcript].reverse().find((m) => m.from === "agen")?.body ?? "";
let n = 0;
const send = (sim: Simulator, text: string, file = true) => sim.receive({ from: phone, text, wa_id: `w${++n}`, ...(file ? { document: pdf() } : {}) });

test("mulai di tahap onboarding: agen meminta berkas", async () => {
  const sim = await Simulator.create("saving", "2026-12-10", { stage: "onboarding" });
  const v = sim.view();
  assert.equal(v.stage, "onboarding");
  assert.match(v.transcript.find((m) => m.from === "agen")!.body, /Berkas yang kami perlukan: .*rekening koran/i);
  assert.ok(v.docs.remaining.length >= 2);
});

test("dokumen dikenali dari keterangan, sisa disebutkan; tidak jelas ditanyakan", async () => {
  const sim = await Simulator.create("saving", "2026-12-10", { stage: "onboarding" });
  await send(sim, "rek koran");
  assert.match(lastAgent(sim), /rekening koran .*sudah masuk, Kak Budi Contoh\. Masih kurang:/i);
  assert.ok(sim.view().docs.received.some((d) => /rekening koran/.test(d)));
  await sim.receive({ from: phone, text: "", wa_id: "foto1", image: { bytes: new Uint8Array([2]), mime: "image/jpeg" } });
  assert.match(lastAgent(sim), /berkas ini dokumen apa\?/);
});

test("AI galat atau label asing: tetap bertanya, tidak macet", async () => {
  const boom = await Simulator.create("saving", "2026-12-10", { stage: "onboarding", pickDocument: async () => { throw new Error("x"); } });
  await send(boom, "ini");
  assert.match(lastAgent(boom), /berkas ini dokumen apa\?/);
  const odd = await Simulator.create("saving", "2026-12-10", { stage: "onboarding", pickDocument: async () => "foto_rumah" });
  await send(odd, "ini");
  assert.match(lastAgent(odd), /berkas ini dokumen apa\?/);
  const ai = await Simulator.create("saving", "2026-12-10", { stage: "onboarding", pickDocument: async () => "slip_gaji" });
  await send(ai, "ini punya saya");
  assert.match(lastAgent(ai), /slip gaji .*sudah masuk/i);
});

test("semua berkas masuk: lengkap, lalu Aktifkan program mengirim sambutan program", async () => {
  const sim = await Simulator.create("saving", "2026-12-10", { stage: "onboarding" });
  await assert.rejects(sim.run({ type: "activate_program" }), /Berkas belum lengkap/);
  for (const d of [...sim.view().docs.remaining]) await send(sim, d);
  assert.match(lastAgent(sim), /Dokumen Kakak sudah lengkap/);
  const v = await sim.run({ type: "activate_program" });
  assert.equal(v.stage, "program");
  assert.match(lastAgent(sim), /Save to Own/);
});

test("majukan hari tanpa kirim berkas: agen menagih berkas", async () => {
  const sim = await Simulator.create("saving", "2026-12-10", { stage: "onboarding" });
  await sim.run({ type: "next_day", days: 2 });
  assert.match(lastAgent(sim), /kami masih menunggu berkas berikut/);
});

test("tanpa opsi: perilaku lama (tahap program)", async () => {
  const sim = await Simulator.create("saving", "2026-12-10");
  assert.equal(sim.view().stage, "program");
  assert.ok(sim.view().transcript.length > 0);
});

test("foto bukti dari kanal nyata: nominal jatuh tempo bila tak terbaca, 'kurang' menguji selisih, tanpa penyimpanan", async () => {
  const sim = await Simulator.create("saving", "2026-12-10", { ocrProof: async () => null });
  await sim.run({ type: "next_due" });
  await sim.receive({ from: phone, text: "bukti transfer", wa_id: "p1", image: { bytes: new Uint8Array([9]), mime: "image/jpeg" } });
  const first = sim.view().proofs.at(-1)!;
  assert.equal(first.amount, 5_000_000);
  await sim.receive({ from: phone, text: "bukti kurang", wa_id: "p2", image: { bytes: new Uint8Array([8]), mime: "image/jpeg" } });
  assert.ok(sim.view().proofs.some((p) => p.amount === 4_900_000 || p.amount === -100_000 + 5_000_000));
});

test("[review] 'ok' di tahap onboarding: langkah berikutnya memakai berkas yang benar-benar masih kurang", async () => {
  const sim = await Simulator.create("saving", "2026-12-10", { stage: "onboarding" });
  await send(sim, "rek koran");
  await sim.receive({ from: phone, text: "ok", wa_id: "ok1" });
  const last = lastAgent(sim);
  assert.match(last, /langkah berikutnya/);
  assert.match(last, /slip gaji/);
  assert.ok(!/rekening koran/.test(last), last);
});
