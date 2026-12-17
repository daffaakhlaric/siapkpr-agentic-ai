// Klien Baileys khusus penguji: sesi sendiri di .wa-live/auth (di luar repo, di .gitignore), terpisah dari worker.
// Merekam pesan masuk, presence (composing) dari target, dan centang baca. Kode QR/pairing hanya ditampilkan di terminal, tidak disimpan.
import { mkdir } from "node:fs/promises";
import { normalize } from "./guard";
import type { Incoming, LiveClient } from "./runner";

const quiet: any = { level: "silent", child: () => quiet, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
const num = (jid: string) => normalize(String(jid).split("@")[0].split(":")[0]);
export const AUTH_DIR = ".wa-live/auth";

export class BaileysLiveClient implements LiveClient {
  private sock: any; private lib: any;
  private target = "";
  private incoming: Incoming[] = [];
  private typing: number[] = [];
  private ids = new Map<number, string>(); // sentAt -> id pesan
  private reads = new Map<string, number>(); // id pesan -> waktu dibaca
  private open = false;
  now() { return Date.now(); }
  wait(ms: number) { return new Promise<void>((r) => setTimeout(r, ms)); }

  /** Sambung (dan tautkan bila sesi belum ada). pairingPhone = nomor penguji untuk kode pairing; tanpa itu tampil QR di terminal. */
  async connect(opts: { pairingPhone?: string; target?: string; onQr?: (qr: string) => void; onCode?: (code: string) => void } = {}) {
    this.lib = await import("baileys");
    this.target = opts.target ? normalize(opts.target) : "";
    await mkdir(AUTH_DIR, { recursive: true });
    const { state, saveCreds } = await this.lib.useMultiFileAuthState(AUTH_DIR);
    const { version } = await this.lib.fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
    await new Promise<void>((resolve, reject) => {
      let requested = false;
      const start = () => {
        const sock = this.sock = this.lib.default({ auth: state, version, logger: quiet, markOnlineOnConnect: false, syncFullHistory: false });
        sock.ev.on("creds.update", saveCreds);
        sock.ev.on("messages.upsert", (u: any) => this.onMessages(u));
        sock.ev.on("presence.update", (u: any) => { for (const jid of Object.keys(u.presences ?? {})) if (this.isTarget(u.id) || this.isTarget(jid)) if (["composing", "recording"].includes(u.presences[jid]?.lastKnownPresence)) this.typing.push(Date.now()); });
        sock.ev.on("messages.update", (list: any[]) => { for (const { key, update } of list) if (key?.fromMe && update?.status >= 4) this.reads.set(String(key.id), Date.now()); });
        sock.ev.on("message-receipt.update", (list: any[]) => { for (const { key, receipt } of list) if (key?.fromMe && receipt?.readTimestamp) this.reads.set(String(key.id), Date.now()); });
        sock.ev.on("connection.update", async (u: any) => {
          if (u.qr && !state.creds.registered) {
            if (opts.pairingPhone && !requested) { requested = true; opts.onCode?.(String(await sock.requestPairingCode(normalize(opts.pairingPhone)))); }
            else if (!opts.pairingPhone) opts.onQr?.(u.qr);
          }
          if (u.connection === "open") { this.open = true; resolve(); }
          if (u.connection === "close") {
            const code = u.lastDisconnect?.error?.output?.statusCode;
            if (code === this.lib.DisconnectReason.loggedOut) return reject(new Error("Sesi penguji dikeluarkan dari ponsel. Jalankan login lagi."));
            if (!this.open || code === this.lib.DisconnectReason.restartRequired) setTimeout(start, 500); // restart setelah pindai QR
          }
        });
      };
      start();
      setTimeout(() => !this.open && reject(new Error("Waktu tunggu sambungan habis (120 dtk).")), 120_000).unref?.();
    });
    if (this.target) { try { await this.sock.presenceSubscribe(`${this.target}@s.whatsapp.net`); } catch {} }
  }
  private isTarget(jid: string) { return !!this.target && num(jid) === this.target; }
  private onMessages(u: any) {
    if (u.type !== "notify") return;
    for (const m of u.messages ?? []) {
      if (m.key?.fromMe || !m.message) continue;
      if (![m.key?.remoteJid, m.key?.remoteJidAlt].some((j) => typeof j === "string" && this.isTarget(j))) continue;
      const text = m.message.conversation || m.message.extendedTextMessage?.text || m.message.documentMessage?.caption || (m.message.documentMessage ? "[dokumen]" : "") || (m.message.imageMessage ? "[gambar]" : "");
      if (text) this.incoming.push({ at: Date.now(), text });
    }
  }
  async send(to: string, text: string) {
    const at = Date.now();
    const r = await this.sock.sendMessage(`${normalize(to)}@s.whatsapp.net`, { text });
    if (r?.key?.id) this.ids.set(at, String(r.key.id));
    return at;
  }
  async sendDocument(to: string, bytes: Uint8Array, fileName: string, mimetype = "application/pdf", caption?: string) {
    const at = Date.now();
    const r = await this.sock.sendMessage(`${normalize(to)}@s.whatsapp.net`, { document: Buffer.from(bytes), fileName, mimetype, ...(caption ? { caption } : {}) });
    if (r?.key?.id) this.ids.set(at, String(r.key.id));
    return at;
  }
  inbox(since: number) { return this.incoming.filter((m) => m.at >= since); }
  firstTyping(since: number) { return this.typing.find((t) => t >= since) ?? null; }
  readAt(sentAt: number) { const id = this.ids.get(sentAt); return id ? this.reads.get(id) ?? null : null; }
  async close() { try { this.sock?.end?.(undefined); } catch {} }
}
