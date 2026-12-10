// Pembungkus transport sungguhan untuk simulasi lewat WhatsApp: hanya boleh mengirim ke nomor admin,
// setiap pesan diberi penanda [SIMULASI], dan diberi jeda 1–3 detik supaya terasa natural. Sesi WhatsApp dikelola worker.
import { normalizePhone } from "./inbound";
import type { Inbound, TransportStatus, WhatsAppTransport } from "./transport";

export const SIM_PREFIX = "[SIMULASI] ";

export class SimTransport implements WhatsAppTransport {
  private readonly admin: string | null;
  private readonly delay: (ms: number) => Promise<void>;
  private readonly random: () => number;
  constructor(private inner: WhatsAppTransport, adminPhone: string, opts: { delay?: (ms: number) => Promise<void>; random?: () => number } = {}) {
    this.admin = normalizePhone(adminPhone);
    this.delay = opts.delay ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.random = opts.random ?? Math.random;
  }
  private async guard(to: string) {
    if (!this.admin || normalizePhone(to) !== this.admin) throw new Error("Simulasi hanya boleh mengirim ke nomor admin.");
    await this.delay(1000 + this.random() * 2000);
    return this.admin;
  }
  async sendText(to: string, text: string) {
    return this.inner.sendText(await this.guard(to), SIM_PREFIX + text);
  }
  async sendDocument(to: string, bytes: Uint8Array, fileName: string, mime: string, caption?: string) {
    return this.inner.sendDocument(await this.guard(to), bytes, fileName, mime, SIM_PREFIX + (caption ?? fileName));
  }
  status(): TransportStatus {
    return this.inner.status();
  }
  async connect() {}
  async disconnect() {}
  onMessage(_handler: (m: Inbound) => void | Promise<void>) {}
  onReceipt(_handler: (waId: string, status: "terkirim" | "dibaca") => void | Promise<void>) {}
}
