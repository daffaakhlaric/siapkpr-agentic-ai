// Percakapan Jennie di dalam handleInbound (Fase 3): menjalankan runConversation, mengirim jawabannya sebagai balasan,
// menjalankan efek catatan (janji bayar, minta admin), dan mencatat jejak untuk admin. Tidak mengubah uang, program, atau dokumen.
import { wibDate } from "../agent/policy";
import { escalateToAdmin, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import { tanggal, type TemplateCode } from "../agent/text";
import type { Inbound } from "../agent/transport";
import type { Customer } from "../agent/types";
import { runConversation, type ConversationModel, type ConversationResult } from "./conversation";
import type { KnowledgeHit } from "./conversation-tools";
import { knowledgeFor } from "./knowledge-admin";
import { memoryForPrompt } from "./memory";
import { examplesForPrompt, type PersonaExample } from "./persona";

export type ConversationDeps = {
  model: ConversationModel;
  /** basis pengetahuan yang sudah disetujui admin (Fase 3B); tanpa ini pertanyaan produk diserahkan ke admin */
  knowledge?: (question: string) => Promise<KnowledgeHit[]>;
};
export type ConvOptions = {
  /** mode bayangan: hanya jejak, tanpa efek dan tanpa pesan; alur templat tetap berjalan di sampingnya */
  shadow: boolean;
  say: (template: TemplateCode, vars: Record<string, string>, key: string) => Promise<unknown>;
};

/** Maksud yang boleh dijawab model. Keluhan, keringanan, ack, sapaan, dan STOP tidak pernah lewat sini. */
export const CONVERSATION_INTENTS: ReadonlySet<string> = new Set(["ask_schedule", "ask_amount", "ask_tasks", "ask_upload", "ask_document", "ask_progress", "paid_claim", "promise", "other"]);

const HISTORY_FETCH = 12;

/** "answered" bila pesan sudah ditangani; null bila alur templat harus melanjutkan. */
export async function converseInbound(store: AgentStore, customer: Customer, msg: Inbound, now: Date, opts: ConvOptions, deps: ConversationDeps): Promise<"answered" | null> {
  const leadId = customer.lead_id;
  const history = (await store.messages())
    .filter((m) => m.lead_id === leadId && m.wa_id !== msg.wa_id)
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-HISTORY_FETCH)
    .map((m) => ({ author: m.author, body: m.body }));
  let result: ConversationResult;
  try {
    result = await runConversation({ customer, today: wibDate(now), text: msg.text, history, model: deps.model, knowledge: deps.knowledge ?? knowledgeFor(store), memory: memoryForPrompt(await store.memory(leadId).catch(() => [])), persona: ((await store.settings()) as { personaText?: string }).personaText || undefined, examples: examplesForPrompt(((await store.settings()) as { personaExamples?: PersonaExample[] }).personaExamples) || undefined });
  } catch {
    result = { outcome: "fallback", why: "percakapan gagal dijalankan", tools: [], effects: [], rounds: 0 };
  }

  await store.insertAction({
    lead_id: leadId,
    kind: "conversation",
    trigger: opts.shadow ? "Jawaban agen (bayangan)" : "Jawaban agen",
    dedupe_key: `convrun:${msg.wa_id}`,
    status: "selesai",
    autonomy: "otomatis",
    reason: result.outcome === "fallback" ? result.why : null,
    body: null,
    data: {
      outcome: result.outcome,
      tools: result.tools,
      rounds: result.rounds,
      effects: result.effects.map((e) => e.type),
      shadow: opts.shadow,
      ...(result.outcome === "answer" ? { text: result.text, facts: result.facts, first_pass: result.firstPass } : { why: result.why }),
    },
    recipient: "admin",
    reply: false,
    not_after: null,
  }, now);

  if (opts.shadow) return null;

  // Efek catatan: hanya tugas untuk admin; agen tetap aktif.
  for (const e of result.effects) {
    if (e.type === "promise")
      await escalateToAdmin(store, { lead_id: leadId, key: `conv-promise:${msg.wa_id}`, reason: `Nasabah berjanji membayar ${tanggal(e.date)}. Cek buktinya saat jatuh tempo.`, trigger: "Janji bayar" }, now);
    else await escalateToAdmin(store, { lead_id: leadId, key: `conv-admin:${msg.wa_id}`, reason: e.reason, trigger: "Pesan masuk" }, now);
  }

  if (result.outcome === "answer") {
    await queueMessage(store, {
      lead_id: leadId,
      kind: "answer_question",
      trigger: "Pesan masuk",
      dedupe_key: `conv:${msg.wa_id}`,
      status: "disetujui",
      autonomy: "otomatis",
      reason: null,
      body: result.text,
      data: { conversation: true, facts: result.facts, tools: result.tools },
      recipient: "customer",
      reply: true,
      not_after: wibDate(new Date(now.getTime() + 86_400_000)),
    }, now);
    return "answered";
  }
  // Model meminta admin tetapi tidak menjawab: tim sudah diberi tahu di atas, nasabah dijawab jujur belum ada info (tanpa eskalasi ganda).
  if (result.effects.some((e) => e.type === "admin")) {
    await opts.say("reply_unknown", {}, `conv:${msg.wa_id}`);
    return "answered";
  }
  return null;
}
