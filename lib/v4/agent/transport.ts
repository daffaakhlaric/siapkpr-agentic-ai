// Lapisan pengiriman WhatsApp. Agen hanya mengenal antarmuka ini; implementasi dipilih lewat konfigurasi.
export type Inbound = { from: string; text: string; wa_id: string; /** pesan suara: belum ditranskripsi */ audio?: boolean; /** lokasi yang dibagikan lewat WhatsApp (share location) */ location?: { lat: number; lng: number; name?: string; address?: string }; image?: { bytes: Uint8Array; mime: string }; document?: { bytes: Uint8Array; mime: string; name: string } };
export type TransportStatus = { state: "disconnected" | "connecting" | "connected"; phone?: string | null; since?: string | null; qr?: string | null; pairingCode?: string | null; error?: string | null };
export interface WhatsAppTransport {
  /** pairingPhone diisi bila memilih kode pairing, kosong untuk kode QR */
  connect(options?: { pairingPhone?: string }): Promise<void>;
  status(): TransportStatus;
  sendText(to: string, text: string): Promise<string>;
  /** indikator "sedang mengetik" selama ms milidetik; opsional */
  typing?(to: string, ms: number): Promise<void>;
  /** menyalakan atau mematikan "sedang mengetik" tanpa batas waktu (dipakai saat pesan masuk sedang diproses); opsional */
  presence?(to: string, state: "composing" | "paused", holdMs?: number): Promise<void>;
  /** dipanggil begitu pesan tiba, sebelum media diunduh dan sebelum diproses (untuk centang biru dan "mengetik" segera); opsional */
  onArrive?(handler: (from: string, waId: string) => void): void;
  /** menandai pesan masuk sebagai dibaca (centang biru); opsional */
  markRead?(waId: string): Promise<void>;
  sendDocument(to: string, bytes: Uint8Array, fileName: string, mime: string, caption?: string): Promise<string>;
  onMessage(handler: (m: Inbound) => void | Promise<void>): void;
  onReceipt(handler: (waId: string, status: "terkirim" | "dibaca") => void | Promise<void>): void;
  disconnect(): Promise<void>;
}

/** Untuk tes dan percobaan: tidak mengirim apa pun ke luar. */
export class MockTransport implements WhatsAppTransport {
  sent: { to: string; text: string; id: string; document?: string; bytes?: Uint8Array }[] = [];
  fail = false;
  private connected = false;
  private handler: ((m: Inbound) => void | Promise<void>) | null = null;
  async connect() { this.connected = true; }
  status(): TransportStatus { return { state: this.connected ? "connected" : "disconnected" }; }
  async sendText(to: string, text: string) {
    if (!this.connected || this.fail) throw new Error("mock: gagal kirim");
    const id = `mock-${Date.now()}-${this.sent.length + 1}`;
    this.sent.push({ to, text, id });
    return id;
  }
  async sendDocument(to: string, bytes: Uint8Array, fileName: string, _mime?: string, caption?: string) {
    const id = await this.sendText(to, caption || "[dokumen] " + fileName);
    Object.assign(this.sent.at(-1)!, { document: fileName, bytes });
    return id;
  }
  onMessage(handler: (m: Inbound) => void | Promise<void>) { this.handler = handler; }
  onReceipt() {}
  async receive(m: Inbound) { await this.handler?.(m); }
  async disconnect() { this.connected = false; }
}

/** Kerangka WhatsApp Business Cloud API resmi. Belum diimplementasikan: butuh akun bisnis dan templat yang disetujui. */
export class CloudApiTransport implements WhatsAppTransport {
  private fail(): never {
    throw new Error("WhatsApp Cloud API belum diimplementasikan.");
  }
  async connect() { this.fail(); }
  status(): TransportStatus { return { state: "disconnected", error: "WhatsApp Cloud API belum diimplementasikan." }; }
  async sendText(): Promise<string> { return this.fail(); }
  async sendDocument(): Promise<string> { return this.fail(); }
  onMessage() {}
  onReceipt() {}
  async disconnect() {}
}
