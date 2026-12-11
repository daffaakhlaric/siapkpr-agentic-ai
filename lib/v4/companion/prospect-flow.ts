// Percakapan prospek setelah setuju dihubungi (Fase 3B): jawab dari basis pengetahuan, persetujuan program setelah SLIK, lalu profil.
// Urutan: YA, KTP, SLIK, hasil dan ajakan ikut program (surat pernyataan disiapkan tim), baru kelengkapan data (profil dan dokumen).
// Jennie tidak pernah menjawab "tidak tahu": bila basis pengetahuan tidak punya jawabannya, dicatat, diteruskan ke tim, dan nasabah diberi tahu langkah berikutnya.
import { wibDate } from "../agent/policy";
import { draftMessage, escalateToAdmin, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import type { TemplateCode, Vars } from "../agent/text";
import { firstName } from "../agent/tools";
import type { Inbound } from "../agent/transport";
import type { AgentAction, Customer } from "../agent/types";
import { activeItems, searchKnowledge } from "./knowledge";
import type { Prospect } from "./prospect";

const DAY = 86_400_000;
const YES = /^\s*(ya|iya|y|yes|boleh|ok|oke|okay|setuju|mau|lanjut|siap)\b/i;
const NO = /^\s*(tidak|nggak|enggak|gak|ga|jangan|belum|no|nanti dulu)\b/i;

async function say(store: AgentStore, lead: string, template: TemplateCode, vars: Vars, key: string, now: Date) {
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: lead, kind: "answer_question", trigger: "Prospek", dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { prospect: true }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + DAY)) }, now);
}

/** Kalimat langkah berikutnya sesuai posisi prospek. */
export async function nextStepLine(store: AgentStore, p: Prospect): Promise<string> {
  const s = await store.settings();
  if (p.declined_at) return "";
  if (p.agreed_at) return "Silakan lanjutkan menjawab pertanyaan data dari saya ya.";
  if (p.funnel.slik_at) return "Kalau Kakak setuju mengikuti program yang kami sarankan, balas YA.";
  if (!s.slikNoticeApproved) return "Tim kami akan menghubungi Kakak untuk langkah berikutnya.";
  const job = (await store.actions()).some((a) => a.kind === ("ktp_job" as AgentAction["kind"]) && a.lead_id === p.lead_id);
  return job ? "Data KTP Kakak sedang kami proses, hasil pemeriksaan akan kami kabari." : "Langkah berikutnya, mohon kirim foto KTP Kakak ya.";
}

/** Pesan teks dari prospek yang sudah setuju dihubungi dan belum ditangani jalur lain. Mengembalikan null bila bukan prospek. */
export async function handleProspectFlow(store: AgentStore, c: Customer, msg: Inbound, now: Date, live: boolean): Promise<"answered" | "recorded" | null> {
  const p = (await store.prospects()).find((x) => x.lead_id === c.lead_id);
  if (!p || p.status !== "aktif" || !msg.text) return null;
  const lead = c.lead_id, nama = firstName(p.nickname ?? c.name) || "Kak";
  const text = msg.text.trim();
  // Tahap persetujuan program: setelah hasil SLIK terkirim.
  if (p.funnel.slik_at && !p.agreed_at && !p.declined_at) {
    if (YES.test(text)) {
      await store.saveProspect({ ...p, agreed_at: now.toISOString() });
      await store.audit({ actor: "agen", lead_id: lead, action_id: null, kind: "program_agree", body: null, reason: "Prospek setuju mengikuti program", result: p.path ?? "" });
      if (live) await say(store, lead, "reply_prospect_agreed", { nama, jalur: p.path ?? "yang disarankan" }, `prospect-agreed:${lead}`, now);
      return "answered";
    }
    if (NO.test(text)) {
      await store.saveProspect({ ...p, declined_at: now.toISOString() });
      await escalateToAdmin(store, { lead_id: lead, key: `prospect-declined:${lead}`, reason: "Prospek belum setuju mengikuti program setelah hasil SLIK. Hubungi langsung bila perlu.", trigger: "Prospek belum setuju program" }, now);
      if (live) await say(store, lead, "reply_prospect_declined", { nama }, `prospect-declined:${lead}`, now);
      return "answered";
    }
  }
  // Pertanyaan atau cerita lain: jawab dari basis pengetahuan yang disetujui; bila tidak ada, catat dan teruskan ke tim.
  const hit = searchKnowledge(activeItems(await store.knowledgeVersions().catch(() => [])), text, 1)[0];
  if (!hit && /\?|bagaimana|berapa|apa |apakah|kapan|bisa/i.test(text))
    await escalateToAdmin(store, { lead_id: lead, key: `prospect-q:${msg.wa_id}`, reason: "Prospek bertanya dan jawabannya belum ada di basis pengetahuan. Jawab dari Inbox, lalu tambahkan butirnya di tab Aturan.", trigger: "Pertanyaan prospek" }, now);
  if (live) await say(store, lead, "reply_prospect_info", { nama, jawaban: hit ? `${hit.text}` : "Terima kasih, sudah saya catat dan saya sampaikan ke tim kami.", langkah: await nextStepLine(store, p) }, `prospect-info:${msg.wa_id}`, now);
  return "answered";
}
