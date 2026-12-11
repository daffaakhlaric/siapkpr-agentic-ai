// Panggilan model dengan alat (tool use) lewat API Messages Anthropic. fetch disuntik; tidak ada panggilan jaringan.
import test from "node:test";
import assert from "node:assert/strict";
import { llmChat, type ChatMessage, type ToolDef } from "../lib/llm";

const env = { AI_API_KEY: "kunci-uji", AI_MODEL: "claude-sonnet-5-5" };
const tools: ToolDef[] = [{ name: "jadwal_berikutnya", description: "Jadwal pembayaran berikutnya.", input_schema: { type: "object", properties: {}, additionalProperties: false } }];
const messages: ChatMessage[] = [{ role: "user", content: "kapan jatuh tempo?" }];

function stub(response: unknown, status = 200) {
  const calls: { url: string; init: RequestInit; body: any }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(response), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

test("permintaan memuat sistem, pesan, dan alat; header memakai x-api-key", async () => {
  const { fetcher, calls } = stub({ content: [{ type: "text", text: "Halo" }], stop_reason: "end_turn" });
  const r = await llmChat(env, { system: "Aturan.", messages, tools, maxTokens: 500 }, fetcher);
  assert.equal(r.ok, true);
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/messages");
  assert.equal((calls[0].init.headers as Record<string, string>)["x-api-key"], "kunci-uji");
  assert.equal(calls[0].body.model, "claude-sonnet-5-5");
  assert.equal(calls[0].body.system, "Aturan.");
  assert.deepEqual(calls[0].body.tools, tools);
  assert.deepEqual(calls[0].body.messages, messages);
  assert.equal(calls[0].body.max_tokens, 500);
});

test("jawaban berisi teks dan pemanggilan alat dibaca sebagai blok", async () => {
  const { fetcher } = stub({ content: [{ type: "text", text: "Saya cek dulu." }, { type: "tool_use", id: "tu_1", name: "jadwal_berikutnya", input: {} }], stop_reason: "tool_use" });
  const r = await llmChat(env, { system: "x", messages, tools, maxTokens: 300 }, fetcher);
  assert.equal(r.stop, "tool_use");
  assert.deepEqual(r.blocks, [{ type: "text", text: "Saya cek dulu." }, { type: "tool_use", id: "tu_1", name: "jadwal_berikutnya", input: {} }]);
});

test("hasil alat dikirim balik sebagai tool_result dalam pesan pengguna", async () => {
  const { fetcher, calls } = stub({ content: [{ type: "text", text: "Jatuh tempo 18 Des." }], stop_reason: "end_turn" });
  const followUp: ChatMessage[] = [
    ...messages,
    { role: "assistant", content: [{ type: "tool_use", id: "tu_1", name: "jadwal_berikutnya", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "tu_1", content: "{\"tanggal\":\"18 Des 2026\"}" }] },
  ];
  await llmChat(env, { system: "x", messages: followUp, tools, maxTokens: 300 }, fetcher);
  assert.deepEqual(calls[0].body.messages.at(-1), { role: "user", content: [{ type: "tool_result", tool_use_id: "tu_1", content: "{\"tanggal\":\"18 Des 2026\"}" }] });
});

test("penolakan model, galat HTTP, dan blok tak dikenal tidak melempar galat", async () => {
  assert.equal((await llmChat(env, { system: "x", messages, tools, maxTokens: 100 }, stub({ content: [], stop_reason: "refusal" }).fetcher)).blocks, null);
  const bad = await llmChat(env, { system: "x", messages, tools, maxTokens: 100 }, stub({ error: "x" }, 500).fetcher);
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 500);
  const odd = await llmChat(env, { system: "x", messages, tools, maxTokens: 100 }, stub({ content: [{ type: "thinking", thinking: "..." }, { type: "text", text: "ok" }], stop_reason: "end_turn" }).fetcher);
  assert.deepEqual(odd.blocks, [{ type: "text", text: "ok" }], "blok berpikir tidak diteruskan");
});

test("penyedia non-Anthropic tidak didukung untuk alat: tidak ada panggilan, hasil null", async () => {
  const { fetcher, calls } = stub({});
  const r = await llmChat({ ...env, AI_BASE_URL: "https://api.openai.com/v1" }, { system: "x", messages, tools, maxTokens: 100 }, fetcher);
  assert.equal(r.ok, false);
  assert.equal(r.unsupported, true);
  assert.equal(calls.length, 0);
});

test("kunci kosong: tidak ada panggilan", async () => {
  const { fetcher, calls } = stub({});
  const r = await llmChat({}, { system: "x", messages, tools, maxTokens: 100 }, fetcher);
  assert.equal(r.ok, false);
  assert.equal(calls.length, 0);
});

test("cacheSystem menandai prompt sistem untuk prompt caching; tanpa itu tetap teks biasa", async () => {
  const { fetcher, calls } = stub({ content: [{ type: "text", text: "Halo" }], stop_reason: "end_turn" });
  await llmChat(env, { system: "Aturan.", messages, tools, maxTokens: 500, cacheSystem: true }, fetcher);
  assert.deepEqual(calls[0].body.system, [{ type: "text", text: "Aturan.", cache_control: { type: "ephemeral" } }]);
  await llmChat(env, { system: "Aturan.", messages, tools, maxTokens: 500 }, fetcher);
  assert.equal(calls[1].body.system, "Aturan.");
});
