// Model AI untuk agen WhatsApp: kunci API, alamat penyedia, dan model diatur dari halaman Agen AI.
// Kunci disimpan terenkripsi (kunci enkripsi integrasi), tidak pernah dikirim balik ke browser dan tidak masuk log.
// Penyedia bawaan: Claude (Anthropic). Penyedia lain yang kompatibel dengan OpenAI tetap bisa dipakai lewat alamat penyedia (lib/llm.ts).
import { decrypt, encrypt } from "@/lib/v2/crypto";
import { claudeBaseUrl, defaultModel, llmCall, llmHeaders } from "@/lib/llm";

export const defaultBaseUrl = claudeBaseUrl;
export { defaultModel };
type Stored = { base_url: string; model: string; key_cipher?: string; key_last4?: string };
type ConfigStore = { config<T>(kind: `_${string}`): Promise<T | null>; saveConfig(kind: `_${string}`, settings: unknown): Promise<void> };
type Env = Record<string, string | undefined>;
const KIND = "_ai" as const;

const privateHost = (h: string) => /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1\]?$|\[?f[cd])/i.test(h);
/** Alamat penyedia: https saja (http hanya untuk localhost), tanpa kredensial di alamat, tanpa jaringan privat. */
export function checkBaseUrl(value: string): string {
  let u: URL;
  try {
    u = new URL(value.trim());
  } catch {
    throw new Error("Alamat penyedia tidak valid. Contoh: https://api.anthropic.com/v1");
  }
  const local = u.hostname === "localhost";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) throw new Error("Alamat penyedia harus memakai https.");
  if (u.username || u.password) throw new Error("Alamat penyedia tidak boleh memuat kredensial.");
  if (!local && (privateHost(u.hostname) || u.hostname.endsWith(".local") || u.hostname.endsWith(".internal"))) throw new Error("Alamat jaringan privat tidak diizinkan.");
  return (u.origin + u.pathname).replace(/\/$/, "");
}

export async function saveAi(store: ConfigStore, input: { base_url: string; model: string; api_key?: string; clear_key?: boolean }) {
  const prev = await store.config<Stored>(KIND);
  const model = input.model.trim();
  if (!/^[\w.:\/@+-]{1,120}$/.test(model)) throw new Error("Nama model tidak valid.");
  const next: Stored = { base_url: checkBaseUrl(input.base_url), model };
  const key = input.api_key?.trim();
  if (key) {
    if (key.length < 8 || /\s/.test(key)) throw new Error("Kunci API tidak valid.");
    next.key_cipher = encrypt(key);
    next.key_last4 = key.slice(-4);
  } else if (!input.clear_key && prev?.key_cipher) {
    next.key_cipher = prev.key_cipher;
    next.key_last4 = prev.key_last4;
  }
  await store.saveConfig(KIND, next);
}

/** Pengaturan yang dipakai agen: database lebih dulu, env server sebagai cadangan. Kunci hanya ada di memori server/worker. */
export async function aiEnv(store: ConfigStore, env: Env = process.env): Promise<Env> {
  const saved = await store.config<Stored>(KIND).catch(() => null);
  let key: string | undefined;
  if (saved?.key_cipher) {
    try {
      key = decrypt<string>(saved.key_cipher);
    } catch {
      key = undefined; // kunci enkripsi berubah: pakai cadangan env, jangan gagal
    }
  }
  return { AI_API_KEY: key || env.AI_API_KEY, AI_BASE_URL: (key && saved?.base_url) || env.AI_BASE_URL || saved?.base_url, AI_MODEL: (key && saved?.model) || env.AI_MODEL || saved?.model };
}

export async function aiView(store: ConfigStore, env: Env = process.env) {
  const saved = await store.config<Stored>(KIND).catch(() => null);
  const resolved = await aiEnv(store, env);
  const fromDb = !!saved?.key_cipher && resolved.AI_API_KEY !== undefined && resolved.AI_API_KEY !== env.AI_API_KEY;
  return {
    base_url: saved?.base_url || env.AI_BASE_URL || defaultBaseUrl,
    model: saved?.model || env.AI_MODEL || defaultModel,
    configured: !!resolved.AI_API_KEY,
    source: (fromDb ? "database" : env.AI_API_KEY ? "env" : null) as "database" | "env" | null,
    last4: fromDb ? saved?.key_last4 ?? null : null,
  };
}

const base = (env: Env) => checkBaseUrl(env.AI_BASE_URL || defaultBaseUrl);

export async function listModels(env: Env, fetcher: typeof fetch = fetch): Promise<string[]> {
  if (!env.AI_API_KEY) throw new Error("Kunci API belum diisi.");
  const checked = { ...env, AI_BASE_URL: base(env) };
  const res = await fetcher(`${checked.AI_BASE_URL}/models?limit=100`, { headers: llmHeaders(checked), signal: AbortSignal.timeout(15000), cache: "no-store" });
  if (!res.ok) throw new Error(`Penyedia menolak permintaan (${res.status}).`);
  const json: any = await res.json();
  const ids = (Array.isArray(json?.data) ? json.data : []).map((m: any) => m?.id).filter((x: unknown): x is string => typeof x === "string");
  return [...new Set(ids)].sort().slice(0, 300) as string[];
}

/** Satu panggilan kecil tanpa data nasabah, untuk memastikan kunci dan model berfungsi. */
export async function testAi(env: Env, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; ms: number; error?: string }> {
  const t = Date.now();
  if (!env.AI_API_KEY) return { ok: false, ms: 0, error: "Kunci API belum diisi." };
  try {
    const r = await llmCall({ ...env, AI_BASE_URL: base(env) }, { system: "Balas dengan satu kata.", user: "Balas satu kata: siap", maxTokens: 256 }, fetcher);
    if (!r.ok) return { ok: false, ms: Date.now() - t, error: `Penyedia menolak permintaan (${r.status}). Periksa kunci dan nama model.` };
    return { ok: true, ms: Date.now() - t };
  } catch {
    return { ok: false, ms: Date.now() - t, error: "Penyedia tidak bisa dihubungi." };
  }
}
