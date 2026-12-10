import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

process.env.INTEGRATION_ENCRYPTION_KEY = randomBytes(32).toString("base64");
import { aiEnv, aiView, checkBaseUrl, listModels, saveAi, testAi } from "../lib/v4/agent/ai-config";

const memory = () => {
  const rows = new Map<string, unknown>();
  return { rows, async config(k: string) { return (rows.get(k) as any) ?? null; }, async saveConfig(k: string, v: unknown) { rows.set(k, v); } } as any;
};
const KEY = "kunci-contoh-1234567890";

test("kunci disimpan terenkripsi dan tidak bocor ke tampilan", async () => {
  const s = memory();
  await saveAi(s, { base_url: "https://api.example.com/v1/", model: "model-contoh", api_key: KEY });
  assert.ok(!JSON.stringify([...s.rows.values()]).includes(KEY));
  const view = await aiView(s, {});
  assert.deepEqual([view.configured, view.source, view.last4, view.base_url, view.model], [true, "database", "7890", "https://api.example.com/v1", "model-contoh"]);
  assert.ok(!JSON.stringify(view).includes(KEY));
  assert.equal((await aiEnv(s, {})).AI_API_KEY, KEY);
});

test("menyimpan tanpa kunci baru mempertahankan kunci lama; hapus kunci mengosongkan", async () => {
  const s = memory();
  await saveAi(s, { base_url: "https://api.example.com/v1", model: "a", api_key: KEY });
  await saveAi(s, { base_url: "https://api.example.com/v1", model: "b" });
  assert.deepEqual([(await aiEnv(s, {})).AI_API_KEY, (await aiEnv(s, {})).AI_MODEL], [KEY, "b"]);
  await saveAi(s, { base_url: "https://api.example.com/v1", model: "b", clear_key: true });
  assert.equal((await aiView(s, {})).configured, false);
});

test("tanpa pengaturan di database, env server dipakai", async () => {
  const env = { AI_API_KEY: "kunci-env-1234567890", AI_MODEL: "m-env" };
  assert.equal((await aiEnv(memory(), env)).AI_MODEL, "m-env");
  assert.deepEqual([(await aiView(memory(), env)).source, (await aiView(memory(), env)).last4], ["env", null]);
});

test("alamat penyedia dibatasi", () => {
  assert.equal(checkBaseUrl("https://openrouter.ai/api/v1/"), "https://openrouter.ai/api/v1");
  assert.equal(checkBaseUrl("http://localhost:11434/v1"), "http://localhost:11434/v1");
  for (const bad of ["http://api.example.com/v1", "https://user:pw@api.example.com", "https://169.254.169.254/latest", "https://10.0.0.5/v1", "ftp://x.com", "bukan url"]) assert.throws(() => checkBaseUrl(bad), bad);
});

test("daftar model dan uji koneksi memakai kunci tanpa menampilkannya", async () => {
  let seen = "";
  const fetcher = (async (url: string, init: any) => {
    seen = init.headers.Authorization;
    return url.includes("/models") ? new Response(JSON.stringify({ data: [{ id: "b" }, { id: "a" }, { id: "a" }] })) : new Response("{}", { status: 401 });
  }) as any;
  const env = { AI_API_KEY: KEY, AI_BASE_URL: "https://api.example.com/v1" };
  assert.deepEqual(await listModels(env, fetcher), ["a", "b"]);
  assert.equal(seen, "Bearer " + KEY);
  const r = await testAi(env, fetcher);
  assert.equal(r.ok, false);
  assert.ok(!JSON.stringify(r).includes(KEY));
});

test("bawaan Claude: alamat, model, dan header Anthropic", async () => {
  const view = await aiView(memory(), {});
  assert.deepEqual([view.base_url, view.model], ["https://api.anthropic.com/v1", "claude-sonnet-5-5"]);
  const calls: { url: string; headers: any }[] = [];
  const fetcher = (async (url: string, init: any) => (calls.push({ url, headers: init.headers }), url.includes("/models") ? new Response(JSON.stringify({ data: [{ id: "claude-opus-5-5" }] })) : new Response(JSON.stringify({ content: [{ type: "text", text: "siap" }] })))) as any;
  const env = { AI_API_KEY: KEY };
  assert.deepEqual(await listModels(env, fetcher), ["claude-opus-5-5"]);
  assert.equal((await testAi(env, fetcher)).ok, true);
  assert.deepEqual(calls.map((c) => c.url), ["https://api.anthropic.com/v1/models?limit=100", "https://api.anthropic.com/v1/messages"]);
  for (const c of calls) assert.equal(c.headers["x-api-key"], KEY);
});
