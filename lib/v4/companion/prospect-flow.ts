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
import { loadOnboarding } from "./onboarding";
import type { Prospect } from "./prospect";

const DAY = 86_400_000;
/** Ucapan singkat yang bukan pertanyaan dan bukan jawaban: tidak perlu permintaan baru. */
const ACK = /^\s*(?:(?:baik|baiklah|ok|oke|okay|siap|sip|sipp|ya|iya|yup|betul|benar|sudah|udah|makasih|terima\s*kasih|thanks|thx|mantap|noted|oke\s+kak|baik\s+kak|ya\s+kak|👍|🙏|😊)[\s.!,]*)+$/iu;
const DECLINE = /\b(tidak\s+jadi|nggak\s+jadi|gak\s+jadi|batal|tidak\s+mau\s+lanjut|nggak\s+mau\s+lanjut|gak\s+mau\s+lanjut)\b/i;
/** Isi basis pengetahuan ditulis untuk umum; ke prospek selalu "Kakak". */
const kak = (t: string) => t.replace(/\bAnda\b/g, "Kakak").replace(/\banda\b/g, "kakak");

async function say(store: AgentStore, lead: string, template: TemplateCode, vars: Vars, key: string, now: Date) {
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: lead, kind: "answer_question", trigger: "Prospek", dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { prospect: true }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + DAY)) }, now);
}

/** Kalimat langkah berikutnya dari data (onboardingState), bukan dari riwayat percakapan. */
export async function nextStepLine(store: AgentStore, p: Prospect, now: Date = new Date()): Promise<string> {
  if (p.declined_at) return "";
  const o = await loadOnboarding(store, p.lead_id, now);
  switch (o.ask) {
    case "ktp": return "Langkah berikutnya, silakan kirim foto KTP-nya ya, Kak.";
    case "konfirmasi_ktp": return "Tolong cek dulu data KTP yang saya kirim tadi, sudah betul, Kak?";
    case "profil": return "Silakan lanjut jawab pertanyaan dari saya ya, Kak.";
    case "dokumen": return "Dokumen yang masih kurang akan saya minta satu per satu, Kak.";
    default: return o.status;
  }
}

/** Pesan teks dari prospek yang sudah setuju dihubungi dan belum ditangani jalur lain. Mengembalikan null bila bukan prospek. */
export async function handleProspectFlow(store: AgentStore, c: Customer, msg: Inbound, now: Date, live: boolean): Promise<"answered" | "recorded" | null> {
  const p = (await store.prospects()).find((x) => x.lead_id === c.lead_id);
  if (!p || p.status !== "aktif" || p.portal || !msg.text) return null;
  const lead = c.lead_id, nama = firstName(p.nickname ?? c.name) || "Kak";
  const text = msg.text.trim();
  if (DECLINE.test(text) && !p.declined_at) {
    await store.saveProspect({ ...p, declined_at: now.toISOString() });
    await escalateToAdmin(store, { lead_id: lead, key: `prospect-declined-admin:${lead}`, reason: "Prospek menyatakan tidak melanjutkan. Hubungi langsung bila perlu.", trigger: "Prospek tidak melanjutkan" }, now);
    if (live) await say(store, lead, "reply_prospect_declined", { nama }, `prospect-declined:${lead}`, now);
    return "answered";
  }
  // Ucapan singkat ("baik", "ok"): tidak pernah memicu permintaan baru atau eskalasi. Paling banyak satu balasan status per 30 menit.
  if (ACK.test(text)) {
    const o = await loadOnboarding(store, lead, now);
    if (o.ask !== "tidak_ada" || !o.status) return "recorded";
    const recent = (await store.actions()).some((a) => a.lead_id === lead && a.dedupe_key.startsWith(`prospect-status:${lead}:`) && now.getTime() - Date.parse(a.created_at) < 30 * 60_000);
    if (recent) return "recorded";
    if (live) await say(store, lead, "reply_prospect_status", { nama, status: o.status }, `prospect-status:${lead}:${now.getTime()}`, now);
    return "answered";
  }
  // Pertanyaan atau cerita lain: jawab dari basis pengetahuan yang disetujui; bila tidak ada, catat dan teruskan ke tim.
  const hit = searchKnowledge(activeItems(await store.knowledgeVersions().catch(() => [])), text, 1)[0];
  if (!hit && /\?|bagaimana|berapa|apa |apakah|kapan|bisa/i.test(text))
    await escalateToAdmin(store, { lead_id: lead, key: `prospect-q:${msg.wa_id}`, reason: "Prospek bertanya dan jawabannya belum ada di basis pengetahuan. Jawab dari Inbox, lalu tambahkan butirnya di tab Aturan.", trigger: "Pertanyaan prospek" }, now);
  if (live) await say(store, lead, "reply_prospect_info", { nama, jawaban: hit ? kak(hit.text) : "Terima kasih, Kak, sudah saya catat dan saya sampaikan ke tim kami.", langkah: await nextStepLine(store, p, now) }, `prospect-info:${msg.wa_id}`, now);
  return "answered";
}
