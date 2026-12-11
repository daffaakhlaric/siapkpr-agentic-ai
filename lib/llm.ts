// Satu pintu untuk memanggil model bahasa. Utama: Claude lewat API Messages milik Anthropic.
// Penyedia lain yang kompatibel dengan OpenAI (chat/completions) tetap bisa dipakai lewat alamat penyedia.
// Memakai fetch yang bisa disuntik (tes, worker) dan tidak butuh paket tambahan di server.
export const claudeBaseUrl = "https://api.anthropic.com/v1";
export const defaultModel = "claude-sonnet-5-5";
const anthropicVersion = "2023-06-01";

/** Model yang disarankan untuk agen, urut dari yang direkomendasikan. */
export const modelChoices = [
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "Direkomendasikan: seimbang antara pemahaman balasan yang ambigu, kecepatan, dan biaya." },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "Paling teliti untuk balasan rumit dan agen yang makin otonom. Lebih mahal dan sedikit lebih lambat." },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "Paling cepat dan murah. Cukup untuk memilah balasan sederhana dengan volume besar." },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2", note: "Paling mampu untuk penalaran panjang. Dipakai bila sudah ada tugas agen yang benar-benar rumit." },
] as const;

type Env = Record<string, string | undefined>;
export const baseOf = (env: Env) => (env.AI_BASE_URL || claudeBaseUrl).replace(/\/$/, "");
export const isAnthropic = (base: string) => {
  try {
    const h = new URL(base).hostname;
    return h === "api.anthropic.com" || h.endsWith(".anthropic.com");
  } catch {
    return false;
  }
};
/** Header sesuai penyedia: Claude memakai x-api-key, penyedia lain memakai Bearer. */
export function llmHeaders(env: Env): Record<string, string> {
  return isAnthropic(baseOf(env))
    ? { "x-api-key": String(env.AI_API_KEY), "anthropic-version": anthropicVersion, "content-type": "application/json" }
    : { Authorization: `Bearer ${env.AI_API_KEY}`, "Content-Type": "application/json" };
}
// Model Claude generasi 5 berpikir secara adaptif; untuk tugas pendek cukup usaha rendah.
const supportsEffort = (model: string) => /^claude-(opus|sonnet|haiku)-5|^claude-(fable|mythos)/.test(model);

/** Satu giliran tanya-jawab. Kembalikan teks jawaban (null bila kosong atau ditolak model) dan status HTTP. */
export async function llmCall(env: Env, req: { system: string; user: string; maxTokens: number; temperature?: number; timeoutMs?: number }, fetcher: typeof fetch = fetch): Promise<{ ok: boolean; status: number; text: string | null }> {
  const base = baseOf(env);
  const model = env.AI_MODEL || defaultModel;
  const native = isAnthropic(base);
  const body = native
    ? { model, max_tokens: req.maxTokens, system: req.system, messages: [{ role: "user", content: req.user }], ...(supportsEffort(model) ? { output_config: { effort: "low" } } : {}) }
    : { model, temperature: req.temperature ?? 0, max_tokens: req.maxTokens, messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }] };
  const res = await fetcher(`${base}${native ? "/messages" : "/chat/completions"}`, { method: "POST", headers: llmHeaders(env), signal: AbortSignal.timeout(req.timeoutMs ?? 20000), body: JSON.stringify(body) });
  if (!res.ok) return { ok: false, status: res.status, text: null };
  const json: any = await res.json();
  if (native) {
    if (json?.stop_reason === "refusal") return { ok: true, status: res.status, text: null };
    const text = (Array.isArray(json?.content) ? json.content : []).filter((b: any) => b?.type === "text" && typeof b.text === "string").map((b: any) => b.text).join("");
    return { ok: true, status: res.status, text: text || null };
  }
  const content = json?.choices?.[0]?.message?.content;
  return { ok: true, status: res.status, text: typeof content === "string" ? content : null };
}

/* ---------- Percakapan dengan alat (tool use) ---------- */
export type ChatBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
  | { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };
export type ChatMessage = { role: "user" | "assistant"; content: string | ChatBlock[] };
export type ToolDef = { name: string; description: string; input_schema: Record<string, unknown> };

/**
 * Satu giliran percakapan dengan alat. Hanya API Messages milik Anthropic yang didukung; penyedia lain (format fungsi berbeda)
 * mengembalikan `unsupported` tanpa panggilan jaringan, dan pemanggil memakai jalur templat. Tanpa kunci: tidak ada panggilan.
 * `blocks` null bila model menolak. Blok selain teks dan tool_use (mis. berpikir) tidak diteruskan.
 */
export async function llmChat(
  env: Env,
  req: { system: string; messages: ChatMessage[]; tools: ToolDef[]; maxTokens: number; timeoutMs?: number; /** tandai prompt sistem untuk prompt caching Anthropic (hemat biaya pada percakapan berulang) */ cacheSystem?: boolean },
  fetcher: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; blocks: ChatBlock[] | null; stop: string | null; unsupported?: boolean }> {
  const base = baseOf(env);
  if (!env.AI_API_KEY) return { ok: false, status: 0, blocks: null, stop: null };
  if (!isAnthropic(base)) return { ok: false, status: 0, blocks: null, stop: null, unsupported: true };
  const model = env.AI_MODEL || defaultModel;
  const body = { model, max_tokens: req.maxTokens, system: req.cacheSystem ? [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }] : req.system, messages: req.messages, tools: req.tools, ...(supportsEffort(model) ? { output_config: { effort: "low" } } : {}) };
  const res = await fetcher(`${base}/messages`, { method: "POST", headers: llmHeaders(env), signal: AbortSignal.timeout(req.timeoutMs ?? 30000), body: JSON.stringify(body) });
  if (!res.ok) return { ok: false, status: res.status, blocks: null, stop: null };
  const json: any = await res.json();
  const stop = typeof json?.stop_reason === "string" ? json.stop_reason : null;
  if (stop === "refusal") return { ok: true, status: res.status, blocks: null, stop };
  const blocks: ChatBlock[] = (Array.isArray(json?.content) ? json.content : []).flatMap((b: any): ChatBlock[] => {
    if (b?.type === "text" && typeof b.text === "string") return [{ type: "text", text: b.text }];
    if (b?.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string") return [{ type: "tool_use", id: b.id, name: b.name, input: b.input && typeof b.input === "object" ? b.input : {} }];
    return [];
  });
  return { ok: true, status: res.status, blocks, stop };
}
