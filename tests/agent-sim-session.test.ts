// Sesi simulasi WhatsApp di worker: rute pesan masuk, syarat mulai, batas 2 jam, bukti tanpa penyimpanan. Transport tiruan.
import test from "node:test";
import assert from "node:assert/strict";
import { SimSession } from "../lib/v4/agent/sim-session";
import { MockTransport } from "../lib/v4/agent/transport";

async function setup(over: Partial<ConstructorParameters<typeof SimSession>[0]> = {}) {
  const wa = new MockTransport();
  await wa.connect();
  let clock = Date.parse("2026-12-10T05:00:00Z");
  const session = new SimSession({ transport: () => wa, transportName: () => "baileys", adminPhone: "6281200000001", inboundDeps: {}, delay: async () => {}, now: () => clock, ...over });
  return { wa, session, advance: (ms: number) => (clock += ms) };
}

test("belum mulai: nomor admin tidak diklaim (tetap ke agen produksi)", async () => {
  const { session } = await setup();
  assert.equal(session.claims("081200000001"), false);
  assert.equal(session.view(), null);
});

test("mulai: pesan pertama ke nomor admin bertanda [SIMULASI]; hanya nomor admin yang diklaim, format apa pun", async () => {
  const { wa, session } = await setup();
  const v = await session.start("saving");
  assert.equal(v.channel, "whatsapp");
  assert.equal(v.stage, "onboarding");
  assert.equal(wa.sent[0].to, "6281200000001");
  assert.match(wa.sent[0].text, /^\[SIMULASI\] Halo .*Berkas yang kami perlukan/);
  assert.equal(session.claims("081200000001"), true);
  assert.equal(session.claims("+62 812-0000-0001"), true);
  assert.equal(session.claims("6281299999999"), false);
});

test("balasan dari HP admin masuk ke simulasi dan dijawab lewat WhatsApp", async () => {
  const { wa, session } = await setup();
  await session.start("saving");
  await session.receive({ from: "081200000001", text: "rek koran", wa_id: "in-1", document: { bytes: new Uint8Array([1]), mime: "application/pdf", name: "rk.pdf" } });
  assert.match(wa.sent.at(-1)!.text, /^\[SIMULASI\] .*sudah kami terima/);
});

test("syarat mulai: nomor admin dan WhatsApp tersambung", async () => {
  const noAdmin = await setup({ adminPhone: null });
  await assert.rejects(noAdmin.session.start("saving"), /WA_ADMIN_NUMBER/);
  assert.equal(noAdmin.session.available().ok, false);
  const mock = await setup({ transportName: () => "mock" });
  await assert.rejects(mock.session.start("saving"), /belum terhubung/);
  const off = new MockTransport();
  const down = await setup({ transport: () => off });
  await assert.rejects(down.session.start("saving"), /belum terhubung/);
});

test("2 jam tanpa aktivitas: sesi berakhir, nomor admin kembali ke produksi", async () => {
  const { session, advance } = await setup();
  await session.start("saving");
  advance(2 * 3_600_000 + 60_000);
  assert.equal(session.claims("081200000001"), false);
  assert.equal(session.view(), null);
  assert.equal(await session.run({ type: "next_day", days: 1 }), null);
});

test("berhenti: sesi hilang", async () => {
  const { session } = await setup();
  await session.start("debt");
  session.stop();
  assert.equal(session.view(), null);
});

test("[review] perintah simulasi berurutan: Majukan hari menunggu pesan masuk yang sedang diproses", async () => {
  const wa = new MockTransport();
  await wa.connect();
  let release!: (v: string | null) => void;
  const slowAi = new Promise<string | null>((r) => (release = r));
  const session = new SimSession({ transport: () => wa, transportName: () => "baileys", adminPhone: "6281200000001", inboundDeps: {}, delay: async () => {}, pickDocument: () => slowAi });
  await session.start("saving");
  const sentBefore = wa.sent.length;
  const r1 = session.receive({ from: "081200000001", text: "ini", wa_id: "g1", document: { bytes: new Uint8Array([1]), mime: "application/pdf", name: "x.pdf" } });
  const r2 = session.run({ type: "next_day", days: 2 });
  await new Promise((r) => setTimeout(r, 30));
  release(null);
  await Promise.all([r1, r2]);
  const texts = wa.sent.slice(sentBefore).map((m) => m.text);
  assert.match(texts[0], /berkas ini dokumen apa/, texts.join(" || "));
});
