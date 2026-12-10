// Klien layanan verifikasi (vendor) untuk server. Nama vendor TIDAK boleh tampil di UI bank.
// Kunci hanya dari process.env (ADVANCE_ACCESS_KEY, ADVANCE_SECRET_KEY) dan tidak pernah ditulis ke log, respons, atau galat.
// Autentikasi (dokumen vendor, "Token Authentication API"):
//   POST {base}/openapi/auth/ticket/v1/generate-token  { accessKey, timestamp(13 digit), signature=sha256(accessKey+secretKey+timestamp), periodSecond }
//   -> data.token, data.expiredTime. Token dipakai lewat header X-ACCESS-TOKEN.
import { createHash } from "node:crypto";

export type AdvanceMode = "dummy" | "live";
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; headers: { get(name: string): string | null }; json(): Promise<any> }>;
export type AdvanceConfig = { mode: AdvanceMode; accessKey?: string; secretKey?: string; base: string; /** Alamat API layanan bisnis (KYB). Beda dari base (token dan layanan individu). */ kybBase?: string; /** Pasangan kunci khusus KYB; tanpa itu dipakai accessKey/secretKey. */ kybAccessKey?: string; kybSecretKey?: string; fetch?: FetchLike; now?: () => number; timeoutMs?: number; periodSecond?: number };
export type VendorResult = { code: string; message: string; data: any; transactionId: string | null; pricing: "FREE" | "PAY" | null; retryAfter: number | null; httpStatus: number };

/** Galat jaringan/timeout: hasil TIDAK PASTI (bisa saja sudah ditagih), jangan diulang otomatis. */
export class VendorUncertainError extends Error {
  constructor(message = "Hasil pemeriksaan belum pasti (jaringan/timeout). Rekonsiliasi sebelum mengulang.") {
    super(message);
  }
}
export class VendorConfigError extends Error {}

export function advanceConfigFromEnv(env: Record<string, string | undefined> = process.env): AdvanceConfig {
  const mode: AdvanceMode = env.ADVANCE_MODE?.trim().toLowerCase() === "live" ? "live" : "dummy";
  return { mode, accessKey: env.ADVANCE_ACCESS_KEY?.trim() || undefined, secretKey: env.ADVANCE_SECRET_KEY || undefined, ...(env.ADVANCE_KYB_ACCESS_KEY?.trim() && env.ADVANCE_KYB_SECRET_KEY ? { kybAccessKey: env.ADVANCE_KYB_ACCESS_KEY.trim(), kybSecretKey: env.ADVANCE_KYB_SECRET_KEY } : {}), base: (env.ADVANCE_API_BASE?.trim() || "https://api.advance.ai").replace(/\/$/, ""), kybBase: (env.ADVANCE_KYB_API_BASE?.trim() || "https://openapi.advance.ai").replace(/\/$/, "") };
}
/** Live hanya bila mode live DAN kunci lengkap. */
export function liveReady(cfg: AdvanceConfig) {
  return cfg.mode === "live" && !!cfg.accessKey && !!cfg.secretKey;
}
export const signature = (accessKey: string, secretKey: string, timestamp: number | string) => createHash("sha256").update(`${accessKey}${secretKey}${timestamp}`).digest("hex");

export class AdvanceClient {
  private token: { value: string; expiresAt: number } | null = null;
  private pending: Promise<string> | null = null;
  private kybToken: { value: string; expiresAt: number } | null = null;
  private kybPending: Promise<string> | null = null;
  private readonly fetcher: FetchLike;
  private readonly now: () => number;
  constructor(private readonly cfg: AdvanceConfig) {
    this.fetcher = cfg.fetch || ((url, init) => fetch(url, init as RequestInit) as any);
    this.now = cfg.now || Date.now;
  }
  /** Token dipakai ulang sampai 60 detik sebelum kedaluwarsa; satu permintaan token pada satu waktu. */
  async getToken(force = false): Promise<string> {
    if (!liveReady(this.cfg)) throw new VendorConfigError("Layanan verifikasi belum dikonfigurasi untuk mode live.");
    if (!force && this.token && this.token.expiresAt - 60_000 > this.now()) return this.token.value;
    if (this.pending) return this.pending;
    this.pending = (async () => {
      const timestamp = this.now();
      const res = await this.raw("/openapi/auth/ticket/v1/generate-token", { accessKey: this.cfg.accessKey, timestamp, signature: signature(this.cfg.accessKey!, this.cfg.secretKey!, timestamp), periodSecond: String(this.cfg.periodSecond ?? 3600) }, null);
      if (res.code !== "SUCCESS" || !res.data?.token) throw new VendorConfigError(`Token layanan verifikasi ditolak (${res.code}).`);
      const exp = Number(res.data.expiredTime);
      this.token = { value: String(res.data.token), expiresAt: Number.isFinite(exp) && exp > 0 ? exp : timestamp + (this.cfg.periodSecond ?? 3600) * 1000 };
      return this.token.value;
    })().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }
  /** Token layanan bisnis (KYB): POST {kybBase}/v1/auth/tokens { accessKey, timestamp(ms), signature=sha256(accessKey+secretKey+timestamp), expiresIn } -> accessToken (Bearer). */
  async getKybToken(force = false): Promise<string> {
    if (!liveReady(this.cfg)) throw new VendorConfigError("Layanan verifikasi belum dikonfigurasi untuk mode live.");
    if (!force && this.kybToken && this.kybToken.expiresAt - 60_000 > this.now()) return this.kybToken.value;
    if (this.kybPending) return this.kybPending;
    // Host sesuai dokumen AdvanGuard (dikonfirmasi Advance AI 10 Des 2026). Ganti lewat ADVANCE_KYB_API_BASE bila perlu.
    const DOC_BASE = "https://openapi.advance.ai";
    const at = async (base: string) => {
      const timestamp = this.now();
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 15_000);
      try {
        const r = await this.fetcher(base + "/v1/auth/tokens", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accessKey: this.cfg.kybAccessKey || this.cfg.accessKey, timestamp, signature: signature((this.cfg.kybAccessKey || this.cfg.accessKey)!, (this.cfg.kybSecretKey || this.cfg.secretKey)!, timestamp), expiresIn: this.cfg.periodSecond ?? 3600 }), signal: ctrl.signal });
        let json: any = null;
        try { json = await r.json(); } catch { throw new VendorUncertainError("Respons layanan verifikasi tidak bisa dibaca."); }
        if (!json?.accessToken) throw new VendorConfigError("Token layanan KYB ditolak (" + (json?.error?.type || r.status) + "). Pastikan ADVANCE_KYB_ACCESS_KEY dan ADVANCE_KYB_SECRET_KEY berisi kunci AdvanGuard (KYB) dari Advance AI, bukan kunci API lama.");
        const ttl = Number(json.expiresIn);
        this.kybToken = { value: String(json.accessToken), expiresAt: timestamp + (Number.isFinite(ttl) && ttl > 0 ? ttl : 3600) * 1000 };
        return this.kybToken.value;
      } catch (e) {
        if (e instanceof VendorUncertainError || e instanceof VendorConfigError) throw e;
        throw new VendorUncertainError();
      } finally { clearTimeout(timer); }
    };
    this.kybPending = at(this.cfg.kybBase || DOC_BASE).finally(() => { this.kybPending = null; });
    return this.kybPending;
  }
  private async raw(path: string, body: unknown, token: string | null): Promise<VendorResult> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 15_000);
    try {
      const r = await this.fetcher(this.cfg.base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { "X-ACCESS-TOKEN": token } : {}) }, body: JSON.stringify(body), signal: ctrl.signal });
      let json: any = null;
      try {
        json = await r.json();
      } catch {
        throw new VendorUncertainError("Respons layanan verifikasi tidak bisa dibaca.");
      }
      const ra = Number(r.headers.get("Retry-After"));
      return { code: String(json?.code || (r.status >= 500 ? "ERROR" : "CLIENT_ERROR")), message: String(json?.message || ""), data: json?.data ?? null, transactionId: json?.transactionId ?? null, pricing: json?.pricingStrategy === "PAY" ? "PAY" : json?.pricingStrategy === "FREE" ? "FREE" : null, retryAfter: Number.isFinite(ra) && ra > 0 ? ra : null, httpStatus: r.status };
    } catch (e) {
      if (e instanceof VendorUncertainError) throw e;
      throw new VendorUncertainError();
    } finally {
      clearTimeout(timer);
    }
  }
  /** Layanan bisnis (KYB): token dari base biasa, dikirim sebagai Bearer ke alamat KYB. Galat HTTP 401 (iam_failed) meminta token baru SEKALI. */
  async business(path: string, body: unknown, method: "POST" | "GET" = "POST"): Promise<{ httpStatus: number; json: any }> {
    const send = async (token: string) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 30_000);
      try {
        const r = await this.fetcher((path.startsWith("http://") || path.startsWith("https://")) ? path : (this.cfg.kybBase || "https://openapi.advance.ai") + path, method === "GET" ? ({ method: "GET", headers: { Authorization: "Bearer " + token }, signal: ctrl.signal } as unknown as Parameters<FetchLike>[1]) : { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify(body), signal: ctrl.signal });
        let json: any = null;
        try { json = await r.json(); } catch { throw new VendorUncertainError("Respons layanan verifikasi tidak bisa dibaca."); }
        return { httpStatus: r.status, json };
      } catch (e) {
        if (e instanceof VendorUncertainError) throw e;
        throw new VendorUncertainError();
      } finally { clearTimeout(timer); }
    };
    let res = await send(await this.getKybToken());
    if (res.httpStatus === 401) res = await send(await this.getKybToken(true));
    return res;
  }
  /** Panggilan API. IAM_FAILED (token tidak sah, belum ditagih) -> minta token baru SEKALI lalu ulangi. Status lain tidak diulang otomatis. */
  async call(path: string, body: unknown): Promise<VendorResult> {
    let res = await this.raw(path, body, await this.getToken());
    if (res.code === "IAM_FAILED") res = await this.raw(path, body, await this.getToken(true));
    return res;
  }
}

let shared: { client: AdvanceClient; key: string } | null = null;
/** Klien bersama per proses server (token di memori). Dibuat ulang bila env berubah (mis. mode diganti tanpa restart). */
export function advanceClient() {
  const cfg = advanceConfigFromEnv();
  const key = signature(cfg.mode, `${cfg.accessKey ?? ""}|${cfg.secretKey ?? ""}|${cfg.kybBase ?? ""}|${cfg.kybAccessKey ?? ""}|${cfg.kybSecretKey ?? ""}`, cfg.base);
  if (!shared || shared.key !== key) shared = { client: new AdvanceClient(cfg), key };
  return shared.client;
}

/** Cadangan untuk demo: bila layanan live gagal, sibuk, atau belum aktif, hasil contoh (bertanda "data contoh") dipakai. Matikan dengan ADVANCE_FALLBACK_DUMMY=false. */
export const fallbackToDummyOn = () => process.env.ADVANCE_FALLBACK_DUMMY?.trim().toLowerCase() !== "false";
/** Jalankan panggilan live; bila gagal (galat, atau bad() memberi alasan) dan cadangan aktif, kembalikan hasil contoh beserta alasan (fell). */
export async function liveOrSample<R>(live: boolean, call: () => Promise<R>, bad: (r: R) => string | null, sample: () => R): Promise<{ res: R; fell: string | null; liveRes: R | null }> {
  if (!live) return { res: sample(), fell: null, liveRes: null };
  try {
    const res = await call();
    const why = bad(res);
    // liveRes: respons asli layanan (termasuk transactionId) walau diganti hasil contoh, untuk dilaporkan ke penyedia layanan.
    if (why && fallbackToDummyOn()) return { res: sample(), fell: why, liveRes: res };
    return { res, fell: null, liveRes: res };
  } catch (e) {
    if (fallbackToDummyOn()) return { res: sample(), fell: e instanceof Error ? e.message : "galat", liveRes: null };
    throw e;
  }
}
