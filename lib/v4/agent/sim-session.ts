// Satu sesi simulasi agen lewat WhatsApp di proses worker. Nasabah karangan memakai nomor admin (WA_ADMIN_NUMBER);
// pesan keluar lewat transport sungguhan yang dibungkus SimTransport. Tidak ada yang ditulis ke database.
import type { InboundDeps } from "./engine";
import { normalizePhone } from "./inbound";
import { SimTransport } from "./sim-transport";
import { Simulator, type SimCommand, type SimKind, type SimOptions } from "./simulator";
import type { Inbound, WhatsAppTransport } from "./transport";

export const SIM_IDLE_MS = 2 * 3_600_000;

export type SimSessionDeps = {
  transport: () => WhatsAppTransport;
  transportName: () => string;
  adminPhone: string | null;
  inboundDeps: InboundDeps;
  pickDocument?: SimOptions["pickDocument"];
  ocrProof?: SimOptions["ocrProof"];
  delay?: (ms: number) => Promise<void>;
  now?: () => number;
};

export class SimSession {
  private sim: Simulator | null = null;
  private lastActive = 0;
  /** Semua perintah (mulai, jalankan, pesan masuk) berurutan: satu Simulator tidak boleh diubah dua proses sekaligus. */
  private chain: Promise<unknown> = Promise.resolve();
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(fn, fn);
    this.chain = p.catch(() => {});
    return p;
  }
  private readonly admin: string | null;
  constructor(private deps: SimSessionDeps) {
    this.admin = deps.adminPhone ? normalizePhone(deps.adminPhone) : null;
  }
  private now() {
    return this.deps.now ? this.deps.now() : Date.now();
  }
  private sweep() {
    if (this.sim && this.now() - this.lastActive > SIM_IDLE_MS) this.sim = null;
    return this.sim;
  }
  private touch() {
    this.lastActive = this.now();
  }

  available(): { ok: boolean; reason?: string; adminLast4: string | null } {
    const adminLast4 = this.admin?.slice(-4) ?? null;
    if (!this.admin) return { ok: false, reason: "Isi WA_ADMIN_NUMBER di env worker dulu.", adminLast4 };
    if (this.deps.transportName() === "mock" || this.deps.transport().status().state !== "connected")
      return { ok: false, reason: "WhatsApp belum terhubung (transport Baileys). Simulasi di layar tetap bisa dipakai.", adminLast4 };
    return { ok: true, adminLast4 };
  }

  async start(kind: SimKind) {
    const a = this.available();
    if (!a.ok) throw new Error(a.reason);
    return this.enqueue(() => this.begin(kind));
  }
  private async begin(kind: SimKind) {
    // Transport dibaca ulang tiap kirim: worker bisa mengganti transport tanpa memutus sesi simulasi.
    const live: WhatsAppTransport = {
      connect: async () => {}, disconnect: async () => {}, onMessage: () => {}, onReceipt: () => {},
      status: () => this.deps.transport().status(),
      sendText: (to, text) => this.deps.transport().sendText(to, text),
      sendDocument: (to, bytes, name, mime, caption) => this.deps.transport().sendDocument(to, bytes, name, mime, caption),
    };
    this.sim = null;
    this.touch();
    this.sim = await Simulator.create(kind, undefined, {
      phone: this.admin!,
      stage: "onboarding",
      transport: new SimTransport(live, this.admin!, { delay: this.deps.delay }),
      deps: this.deps.inboundDeps,
      pickDocument: this.deps.pickDocument,
      ocrProof: this.deps.ocrProof,
      realClock: true,
    });
    this.touch();
    return this.view()!;
  }

  /** Pesan masuk milik simulasi: hanya dari nomor admin dan hanya saat sesi aktif. */
  claims(from: string) {
    return !!this.sweep() && !!this.admin && normalizePhone(from) === this.admin;
  }
  receive(msg: Inbound) {
    return this.enqueue(async () => {
      const sim = this.sweep();
      if (!sim) return;
      this.touch();
      await sim.receive(msg);
      this.touch();
    });
  }
  run(command: SimCommand) {
    return this.enqueue(async () => {
      const sim = this.sweep();
      if (!sim) return null;
      this.touch();
      await sim.run(command);
      this.touch();
      return this.view();
    });
  }
  stop() {
    this.sim = null;
  }
  view() {
    const sim = this.sweep();
    return sim ? { ...sim.view(), channel: "whatsapp" as const, adminLast4: this.admin?.slice(-4) ?? null } : null;
  }
}
