// Adapter Baileys diuji dengan pustaka tiruan; tidak ada koneksi ke WhatsApp.
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
process.env.INTEGRATION_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");
import { BaileysTransport } from "../lib/v4/agent/baileys";

function fakeLib() {
  const sockets: any[] = [];
  const make = ({ auth }: any) => {
    const ev = new EventEmitter();
    const sock = { ev, auth, sent: [] as any[], user: { id: "6281200000009:4@s.whatsapp.net" }, sendMessage: async (jid: string, content: any) => (sock.sent.push({ jid, content }), { key: { id: "wa-" + sock.sent.length } }), requestPairingCode: async () => "ABCD1234", logout: async () => {}, end: async () => {} };
    sockets.push(sock);
    return sock;
  };
  return { sockets, lib: { default: make, initAuthCreds: () => ({ registered: false, noiseKey: "rahasia-sesi" }), BufferJSON: { replacer: (_k: string, v: unknown) => v, reviver: (_k: string, v: unknown) => v }, DisconnectReason: { loggedOut: 401, restartRequired: 515 }, downloadMediaMessage: async () => Buffer.from([1, 2]) } };
}
const memory = () => {
  let value: string | null = null;
  return { load: async () => value, save: async (v: string | null) => void (value = v), peek: () => value };
};
const tick = () => new Promise((r) => setTimeout(r, 20));

test("kunci sesi tersimpan terenkripsi dan dipulihkan", async () => {
  const { lib, sockets } = fakeLib(), store = memory();
  const a = new BaileysTransport(lib, store);
  await a.connect();
  await sockets[0].auth.keys.set({ session: { x: { k: "kunci-1" } } });
  sockets[0].ev.emit("creds.update", {});
  await new Promise((r) => setTimeout(r, 150));
  assert.ok(store.peek() && !store.peek()!.includes("rahasia-sesi") && !store.peek()!.includes("kunci-1"));
  const b = new BaileysTransport(lib, store);
  await b.connect();
  assert.deepEqual(await sockets[1].auth.keys.get("session", ["x"]), { x: { k: "kunci-1" } });
});

test("status: QR hanya di memori, lalu terhubung; keluar dari ponsel menghapus sesi", async () => {
  const { lib, sockets } = fakeLib(), store = memory();
  const t = new BaileysTransport(lib, store);
  await t.connect();
  sockets[0].ev.emit("connection.update", { qr: "isi-qr" });
  assert.equal(t.status().qr, "isi-qr");
  assert.ok(!(store.peek() || "").includes("isi-qr"));
  sockets[0].ev.emit("connection.update", { connection: "open" });
  assert.equal(t.status().state, "connected");
  assert.equal(t.status().qr, null);
  assert.equal(t.status().phone, "•••• 0009");
  sockets[0].ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 401 } } } });
  await tick();
  assert.equal(t.status().state, "disconnected");
  assert.equal(store.peek(), null);
});

test("kirim ke jid nomor; pesan masuk @lid dibaca dari remoteJidAlt, grup dan pesan sendiri diabaikan", async () => {
  const { lib, sockets } = fakeLib();
  const t = new BaileysTransport(lib, memory());
  const got: any[] = [];
  t.onMessage((m) => void got.push(m));
  await t.connect();
  sockets[0].ev.emit("connection.update", { connection: "open" });
  assert.equal(await t.sendText("6281200000001", "halo"), "wa-1");
  assert.equal(sockets[0].sent[0].jid, "6281200000001@s.whatsapp.net");
  sockets[0].ev.emit("messages.upsert", { type: "notify", messages: [
    { key: { id: "1", remoteJid: "999@lid", remoteJidAlt: "6281200000001@s.whatsapp.net" }, message: { conversation: "kapan jatuh tempo" } },
    { key: { id: "2", remoteJid: "123@g.us" }, message: { conversation: "grup" } },
    { key: { id: "3", remoteJid: "6281200000001@s.whatsapp.net", fromMe: true }, message: { conversation: "saya" } },
    { key: { id: "4", remoteJid: "6281200000001@s.whatsapp.net" }, message: { imageMessage: { mimetype: "image/jpeg", caption: "bukti", fileLength: 2 } } },
  ] });
  await tick();
  assert.deepEqual(got.map((m) => [m.wa_id, m.from, m.text, !!m.image]), [["1", "6281200000001", "kapan jatuh tempo", false], ["4", "6281200000001", "bukti", true]]);
});

test("kode pairing diminta untuk sesi baru", async () => {
  const { lib, sockets } = fakeLib();
  const t = new BaileysTransport(lib, memory());
  await t.connect({ pairingPhone: "6281200000001" });
  sockets[0].ev.emit("connection.update", { qr: "isi-qr" });
  await tick();
  assert.equal(t.status().pairingCode, "ABCD-1234");
  assert.equal(t.status().qr, null);
});

test("pesan tiba: pengait onArrive dipanggil sebelum media diunduh; 'mengetik' dijaga lalu ditutup dengan paused", async () => {
  const { lib, sockets } = fakeLib();
  const order: string[] = [];
  lib.downloadMediaMessage = async () => (order.push("unduh"), Buffer.from([1]));
  const t = new BaileysTransport(lib, memory());
  t.onArrive((from, id) => order.push(`tiba:${from}:${id}`));
  t.onMessage((m) => void order.push(`pesan:${m.wa_id}`));
  await t.connect();
  sockets[0].ev.emit("connection.update", { connection: "open" });
  const presence: string[] = [];
  sockets[0].sendPresenceUpdate = async (s: string) => void presence.push(s);
  sockets[0].ev.emit("messages.upsert", { type: "notify", messages: [{ key: { id: "9", remoteJid: "6281200000001@s.whatsapp.net" }, message: { imageMessage: { mimetype: "image/jpeg", fileLength: 10 } } }] });
  await tick();
  assert.deepEqual(order, ["tiba:6281200000001:9", "unduh", "pesan:9"]);
  // dijaga 30 detik; balasan terkirim melepas penjagaan tanpa paused tambahan yang mengganggu
  await t.presence("6281200000001", "composing", 30_000);
  assert.ok(presence.includes("composing"));
  await t.sendText("6281200000001", "halo");
  await t.presence("6281200000001", "paused");
  assert.equal(presence.at(-1), "paused");
  assert.equal(presence.filter((p) => p === "composing").length, presence.filter((p) => p === "paused").length + 0, "setiap composing berpasangan dengan paused");
  await t.stop();
});
