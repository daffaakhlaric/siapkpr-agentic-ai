// Pengaman penguji WhatsApp: semua pengiriman wajib lewat Guard. Tanpa konfigurasi lengkap, penguji menolak berjalan.
export type Env = Record<string, string | undefined>;
export class GuardError extends Error {}

const digits = (s: string) => s.replace(/\D/g, "");
/** Normalisasi nomor ke bentuk 62xxxxxxxx. */
export const normalize = (s: string) => { const d = digits(s); return d.startsWith("0") ? "62" + d.slice(1) : d.startsWith("8") ? "62" + d : d; };
/** Nomor disamarkan di laporan: 62812****3456. */
export const mask = (s: string) => { const d = normalize(s); return d.length <= 8 ? "****" : d.slice(0, 5) + "****" + d.slice(-4); };

export type Config = { allow: string[]; target: string; minGapMs: number; maxPerRun: number };
export function loadConfig(env: Env = process.env): Config {
  if (env.NODE_ENV === "production") throw new GuardError("Ditolak: NODE_ENV=production.");
  if (env.ALLOW_WA_LIVE_TEST !== "1") throw new GuardError("Ditolak: set ALLOW_WA_LIVE_TEST=1 untuk mengizinkan uji langsung.");
  const allow = (env.WA_TEST_ALLOWLIST ?? "").split(",").map((x) => normalize(x.trim())).filter(Boolean);
  if (!allow.length) throw new GuardError("Ditolak: WA_TEST_ALLOWLIST kosong (daftar nomor tujuan yang boleh dikirimi).");
  const target = normalize(env.WA_TEST_TARGET ?? "");
  if (!target) throw new GuardError("Ditolak: WA_TEST_TARGET kosong.");
  if (!allow.includes(target)) throw new GuardError("Ditolak: WA_TEST_TARGET tidak ada di WA_TEST_ALLOWLIST.");
  return { allow, target, minGapMs: Number(env.WA_TEST_MIN_GAP_MS ?? 3000), maxPerRun: Number(env.WA_TEST_MAX_MESSAGES ?? 200) };
}

/** Penjaga kirim: daftar putih, jeda minimal, batas per run, dan tombol berhenti. */
export class Guard {
  private last = -Infinity; private sent = 0; stopped = false;
  constructor(readonly cfg: Config, private now: () => number = Date.now, private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))) {}
  stop() { this.stopped = true; }
  /** Dipanggil sebelum setiap kirim; menunggu jeda minimal, atau melempar bila dilarang. */
  async beforeSend(to: string) {
    if (this.stopped) throw new GuardError("Dihentikan (--stop).");
    if (!this.cfg.allow.includes(normalize(to))) throw new GuardError(`Ditolak: ${mask(to)} tidak ada di daftar putih.`);
    if (this.sent >= this.cfg.maxPerRun) throw new GuardError("Ditolak: batas pesan per run tercapai.");
    const wait = this.last + this.cfg.minGapMs - this.now();
    if (wait > 0) await this.sleep(wait);
    this.last = this.now(); this.sent++;
  }
}
