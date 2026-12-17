// Transport Baileys (tidak resmi). Hanya dipakai worker; pustakanya disuntikkan supaya proyek tetap bisa dibangun tanpa paket.
// Kunci sesi disimpan terenkripsi lewat `SessionStore`; kode QR dan pairing hanya ada di memori.
import { decrypt, encrypt } from "../../v2/crypto";
import type { Inbound, TransportStatus, WhatsAppTransport } from "./transport";

export type SessionStore = { load(): Promise<string | null>; save(cipher: string | null): Promise<void> };
const quiet: any = { level: "silent", child: () => quiet, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} }; // log pustaka bisa memuat nomor
const digits = (jid: string) => jid.split("@")[0].split(":")[0];

export class BaileysTransport implements WhatsAppTransport {
  private sock: any = null;
  private state: TransportStatus = { state: "disconnected" };
  private handler: ((m: Inbound) => void | Promise<void>) | null = null;
  private receipt: ((id: string, status: "terkirim" | "dibaca") => void | Promise<void>) | null = null;
  private saving: Promise<void> = Promise.resolve();
  private auth: { creds: any; keys: Record<string, Record<string, any>> } | null = null;
  private pairingPhone: string | null = null;
  private closing = false;
  constructor(private lib: any, private store: SessionStore) {}

  private pendingSave = false;
  /** Penyimpanan sesi digabung: banyak perubahan kunci dalam satu pengiriman hanya menulis sekali (snapshot terbaru), dan pengiriman tidak menunggunya. */
  private persist() {
    if (this.pendingSave) return this.saving;
    this.pendingSave = true;
    this.saving = this.saving.then(async () => {
      await new Promise((r) => setTimeout(r, 60)); // kumpulkan perubahan beruntun
      this.pendingSave = false;
      const snapshot = this.auth;
      if (snapshot) await this.store.save(encrypt(JSON.stringify(snapshot, this.lib.BufferJSON.replacer)));
    }).catch(() => { this.pendingSave = false; });
    return this.saving;
  }

  async connect(options: { pairingPhone?: string } = {}) {
    this.closing = false;
    this.pairingPhone = options.pairingPhone ?? this.pairingPhone;
    const saved = await this.store.load();
    this.auth = saved ? JSON.parse(decrypt<string>(saved), this.lib.BufferJSON.reviver) : { creds: this.lib.initAuthCreds(), keys: {} };
    const auth = this.auth!;
    const keys = {
      get: async (type: string, ids: string[]) => Object.fromEntries(ids.filter((id) => auth.keys[type]?.[id]).map((id) => {
        const value = auth.keys[type][id];
        return [id, type === "app-state-sync-key" ? this.lib.proto.Message.AppStateSyncKeyData.fromObject(value) : value];
      })),
      set: async (data: Record<string, Record<string, any>>) => {
        for (const [type, values] of Object.entries(data)) {
          auth.keys[type] ||= {};
          for (const [id, value] of Object.entries(values)) if (value) auth.keys[type][id] = value; else delete auth.keys[type][id];
        }
        void this.persist(); // jangan menahan pengiriman; kunci tetap di memori dan disimpan sesaat lagi
      },
    };
    const make = this.lib.default ?? this.lib.makeWASocket;
    const sock = make({ auth: { creds: auth.creds, keys }, logger: quiet, markOnlineOnConnect: false, syncFullHistory: false });
    this.sock = sock;
    this.state = { state: "connecting" };
    sock.ev.on("creds.update", (patch: any) => {
      Object.assign(auth.creds, patch);
      void this.persist();
    });
    sock.ev.on("connection.update", (u: any) => void this.onConnection(sock, u));
    sock.ev.on("messages.upsert", (u: any) => void this.onMessages(sock, u));
    sock.ev.on("messages.update", (list: any[]) => {
      for (const { key, update } of list) if (key?.fromMe !== false && update?.status >= 3) void this.receipt?.(key.id, update.status >= 4 ? "dibaca" : "terkirim");
    });
  }

  private async onConnection(sock: any, u: any) {
    if (sock !== this.sock) return;
    if (u.qr) {
      if (this.pairingPhone && !this.auth?.creds.registered) {
        if (!this.state.pairingCode) {
          const code = String(await sock.requestPairingCode(this.pairingPhone));
          this.state = { state: "connecting", qr: null, pairingCode: code.replace(/^(.{4})(.+)$/, "$1-$2") };
        }
      } else this.state = { state: "connecting", qr: u.qr, pairingCode: null };
    }
    if (u.connection === "open") {
      this.pairingPhone = null;
      this.state = { state: "connected", phone: "•••• " + digits(sock.user?.id || "").slice(-4), since: new Date().toISOString(), qr: null, pairingCode: null };
    }
    if (u.connection === "close") {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      if (code === this.lib.DisconnectReason.loggedOut) {
        this.auth = null;
        await this.saving;
        await this.store.save(null);
        this.state = { state: "disconnected", qr: null, error: "Perangkat dikeluarkan dari ponsel. Tautkan ulang." };
      } else if (!this.closing) {
        // Termasuk "restart required" setelah pindai QR: sambungkan lagi dengan sesi tersimpan.
        this.state = { state: "connecting" };
        await this.saving;
        const delay = code === this.lib.DisconnectReason.restartRequired ? 0 : 5000;
        setTimeout(() => void (this.closing || sock !== this.sock ? undefined : this.connect()), delay).unref?.();
      }
    }
  }

  private async onMessages(sock: any, u: any) {
    if (u.type !== "notify") return;
    for (const m of u.messages) {
      // Baileys 7 bisa memberi pengirim sebagai @lid; nomor aslinya ada di remoteJidAlt.
      const jid = [m.key?.remoteJid, m.key?.remoteJidAlt].find((j) => typeof j === "string" && j.endsWith("@s.whatsapp.net"));
      if (!jid || m.key.fromMe || !m.message) continue;
      this.keys.set(String(m.key.id), m.key);
      if (typeof m.key.remoteJid === "string") this.jids.set(digits(jid), m.key.remoteJid);
      try { this.arrive?.(digits(jid), String(m.key.id)); } catch {}
      const image = m.message.imageMessage;
      const doc = m.message.documentMessage || m.message.documentWithCaptionMessage?.message?.documentMessage;
      const text = m.message.conversation || m.message.extendedTextMessage?.text || image?.caption || doc?.caption || "";
      let media: Inbound["image"];
      if (image && Number(image.fileLength || 0) <= 5 * 1024 * 1024)
        try { media = { bytes: new Uint8Array(await this.lib.downloadMediaMessage(m, "buffer", {}, { logger: quiet, reuploadRequest: sock.updateMediaMessage })), mime: image.mimetype || "image/jpeg" }; } catch {}
      let file: Inbound["document"];
      if (doc && Number(doc.fileLength || 0) <= 10 * 1024 * 1024)
        try { file = { bytes: new Uint8Array(await this.lib.downloadMediaMessage(m, "buffer", {}, { logger: quiet, reuploadRequest: sock.updateMediaMessage })), mime: doc.mimetype || "application/octet-stream", name: String(doc.fileName || "dokumen").slice(0, 120) }; } catch {}
      this.keys.set(String(m.key.id), m.key);
      if (this.keys.size > 300) this.keys.delete(this.keys.keys().next().value as string);
      const audio = !!m.message.audioMessage;
      // Lokasi yang dibagikan nasabah (bukan lokasi langsung): hanya titik akhir, tanpa riwayat.
      const loc = m.message.locationMessage;
      const location = loc && Number.isFinite(Number(loc.degreesLatitude)) && Number.isFinite(Number(loc.degreesLongitude)) ? { lat: Number(loc.degreesLatitude), lng: Number(loc.degreesLongitude), ...(loc.name ? { name: String(loc.name).slice(0, 200) } : {}), ...(loc.address ? { address: String(loc.address).slice(0, 300) } : {}) } : undefined;
      if (!text && !media && !file && !audio && !location) continue;
      await this.handler?.({ from: digits(jid), text, wa_id: m.key.id, image: media, document: file, ...(audio ? { audio: true } : {}), ...(location ? { location } : {}) });
    }
  }

  status() { return this.state; }
  private async send(to: string, content: unknown) {
    if (this.state.state !== "connected") throw new Error("WhatsApp belum terhubung.");
    this.release(to, false); // pesan terkirim menghapus "mengetik" dengan sendirinya
    const sent = await this.sock.sendMessage(`${to}@s.whatsapp.net`, content);
    if (!sent?.key?.id) throw new Error("Pengiriman tidak dikonfirmasi.");
    return String(sent.key.id);
  }
  sendText(to: string, text: string) { return this.send(to, { text }); }
  private keys = new Map<string, unknown>();
  /** nomor -> jid asli pengirim (bisa @lid): presence dikirim ke jid yang dipakai WhatsApp untuk percakapan itu */
  private jids = new Map<string, string>();
  private jidOf(to: string) { return this.jids.get(to) ?? `${to}@s.whatsapp.net`; }
  private subscribed = new Set<string>();
  private lastPresenceError = 0;
  private presenceFailed(e: unknown) {
    if (Date.now() - this.lastPresenceError > 60_000) { this.lastPresenceError = Date.now(); console.error("Presence WhatsApp gagal:", e instanceof Error ? e.message.slice(0, 120) : "galat"); }
  }
  private async subscribe(to: string) {
    if (this.subscribed.has(to)) return;
    this.subscribed.add(to);
    try { await this.sock.presenceSubscribe?.(this.jidOf(to)); } catch (e) { this.presenceFailed(e); }
  }
  private arrive: ((from: string, waId: string) => void) | null = null;
  onArrive(handler: (from: string, waId: string) => void) { this.arrive = handler; }
  /** "Mengetik" yang dijaga: WhatsApp menghapusnya sendiri, jadi diperbarui tiap 8 detik sampai balasan terkirim atau batas waktu, lalu selalu ditutup dengan "paused". */
  private holds = new Map<string, number>();
  private holdTimer: ReturnType<typeof setInterval> | null = null;
  private release(to: string, pause: boolean) {
    if (!this.holds.delete(to)) return;
    if (pause && this.state.state === "connected") void Promise.resolve(this.sock?.sendPresenceUpdate("paused", this.jidOf(to))).catch((e) => this.presenceFailed(e));
    if (!this.holds.size && this.holdTimer) { clearInterval(this.holdTimer); this.holdTimer = null; }
  }
  private tickHolds() {
    const now = Date.now();
    for (const [to, until] of [...this.holds]) {
      if (now >= until) { this.release(to, true); continue; }
      void this.presence(to, "composing");
    }
  }
  async markRead(waId: string) {
    const key = this.keys.get(waId);
    if (!key || this.state.state !== "connected") return;
    try { await this.sock.readMessages([key]); } catch {}
  }
  /** Sesi dibuat tanpa status online (markOnlineOnConnect: false), dan WhatsApp sering mengabaikan "mengetik" dari akun offline: online sebentar, kembali offline setelah 20 detik tanpa kegiatan. */
  private offTimer: ReturnType<typeof setTimeout> | null = null;
  private lastOnline = 0;
  private async goOnline() {
    if (Date.now() - this.lastOnline > 5_000) { try { await this.sock.sendPresenceUpdate("available"); this.lastOnline = Date.now(); } catch {} }
    if (this.offTimer) clearTimeout(this.offTimer);
    this.offTimer = setTimeout(() => { this.lastOnline = 0; void Promise.resolve(this.sock?.sendPresenceUpdate("unavailable")).catch(() => {}); }, 20_000);
    this.offTimer.unref?.();
  }
  async presence(to: string, state: "composing" | "paused", holdMs = 0) {
    if (this.state.state !== "connected") return;
    if (state === "paused") this.release(to, false);
    else if (holdMs > 0) {
      this.holds.set(to, Date.now() + holdMs);
      if (!this.holdTimer) { this.holdTimer = setInterval(() => this.tickHolds(), 8_000); this.holdTimer.unref?.(); }
    }
    try {
      if (state === "composing") { await this.goOnline(); await this.subscribe(to); }
      await this.sock.sendPresenceUpdate(state, this.jidOf(to));
    } catch (e) { this.presenceFailed(e); }
  }
  async typing(to: string, ms: number) {
    if (this.state.state !== "connected") return;
    this.release(to, false);
    const jid = this.jidOf(to);
    try {
      await this.goOnline();
      await this.subscribe(to);
      await this.sock.sendPresenceUpdate("composing", jid);
      await new Promise((r) => setTimeout(r, ms));
      await this.sock.sendPresenceUpdate("paused", jid);
    } catch (e) { this.presenceFailed(e); }
  }
  sendDocument(to: string, bytes: Uint8Array, fileName: string, mime: string, caption?: string) { return this.send(to, { document: Buffer.from(bytes), fileName, mimetype: mime, caption }); }
  onMessage(handler: (m: Inbound) => void | Promise<void>) { this.handler = handler; }
  onReceipt(handler: (id: string, status: "terkirim" | "dibaca") => void | Promise<void>) { this.receipt = handler; }

  /** Berhenti tanpa menghapus sesi (worker dimatikan). */
  async stop() {
    this.closing = true;
    this.holds.clear();
    if (this.holdTimer) { clearInterval(this.holdTimer); this.holdTimer = null; }
    await this.saving;
    await this.sock?.end?.(undefined);
    this.state = { state: "disconnected" };
  }
  /** Putuskan dari admin: keluar dari perangkat tertaut dan hapus sesi. */
  async disconnect() {
    this.closing = true;
    this.pairingPhone = null;
    try { await this.sock?.logout?.(); } catch {}
    this.auth = null;
    await this.saving;
    await this.store.save(null);
    this.state = { state: "disconnected" };
  }
}
