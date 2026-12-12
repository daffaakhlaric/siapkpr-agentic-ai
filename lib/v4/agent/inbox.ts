// Inbox WhatsApp admin SiapKPR (seperti Qontak/Qiscus): daftar percakapan, label, status penanganan.
// Fungsi murni; data dari AgentStore. Lihat docs/superpowers/specs/2026-12-10-inbox-design.md.
import type { ConversationState } from "./types";
import type { InboxStage } from "../companion/inbox-stage";

/** Agen aktif lagi 1 jam setelah pesan admin terakhir (keputusan pemilik 10 Des 2026). */
export const RESUME_MS = 60 * 60_000;
/** Alasan jeda karena admin mengambil alih; hanya jeda ini yang aktif lagi otomatis. */
export const TAKEOVER_REASON = "Diambil alih admin.";

/** Label bebas: huruf kecil, spasi tunggal, tanpa ganda, maks 10 label @ 30 karakter. */
export function normalizeLabels(list: string[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const l = String(raw ?? "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 30).trim();
    if (l && !out.includes(l)) out.push(l);
    if (out.length === 10) break;
  }
  return out;
}

export type Handler = "agent" | "admin" | "escalated" | "stopped" | "none";
type InboxInput = {
  customers: { lead_id: string; name: string }[];
  consents: { lead_id: string; phone: string; paused: boolean; paused_reason: string | null; opted_in_at: string | null; opted_out_at: string | null }[];
  messages: { lead_id: string; direction: string; author: string; body: string; at: string }[];
  conversations: ConversationState[];
  /** tahap per nasabah (opsional; hanya tampilan) */
  stages?: Record<string, InboxStage>;
};
export type InboxRow = {
  lead_id: string;
  name: string;
  phone: string | null;
  last: { body: string; author: string; at: string } | null;
  unread: boolean;
  handler: Handler;
  paused_reason: string | null;
  resume_at: string | null;
  labels: string[];
  /** sampai mana prosesnya; kosong bila tahap belum dihitung */
  stage?: InboxStage;
};

/** Satu baris per nasabah yang punya kontak WhatsApp atau pesan; urut pesan terbaru. */
export function buildInbox({ customers, consents, messages, conversations, stages }: InboxInput): InboxRow[] {
  const names = new Map(customers.map((c) => [c.lead_id, c.name]));
  const latest = new Map<string, InboxInput["messages"][number]>();
  const lastIn = new Map<string, string>();
  for (const m of messages) {
    const cur = latest.get(m.lead_id);
    if (!cur || m.at > cur.at) latest.set(m.lead_id, m);
    if (m.direction === "in" && (!lastIn.get(m.lead_id) || m.at > lastIn.get(m.lead_id)!)) lastIn.set(m.lead_id, m.at);
  }
  const ids = new Set([...consents.map((c) => c.lead_id), ...latest.keys()]);
  const rows: InboxRow[] = [];
  for (const id of ids) {
    const consent = consents.find((c) => c.lead_id === id) ?? null;
    const conv = conversations.find((c) => c.lead_id === id);
    const last = latest.get(id) ?? null;
    const optedIn = !!consent?.opted_in_at && !consent.opted_out_at;
    const handler: Handler = !consent ? "none" : !optedIn ? "stopped" : !consent.paused ? "agent" : consent.paused_reason === TAKEOVER_REASON ? "admin" : "escalated";
    const inAt = lastIn.get(id);
    rows.push({
      lead_id: id,
      name: names.get(id) ?? "Nasabah",
      phone: consent ? "•••• " + consent.phone.slice(-4) : null,
      last: last ? { body: last.body.slice(0, 120), author: last.author, at: last.at } : null,
      unread: !!inAt && (!conv?.read_at || inAt > conv.read_at),
      handler,
      paused_reason: consent?.paused ? consent.paused_reason : null,
      resume_at: handler === "admin" ? conv?.resume_at ?? null : null,
      labels: conv?.labels ?? [],
      ...(stages?.[id] ? { stage: stages[id] } : {}),
    });
  }
  return rows.sort((a, b) => (b.last?.at ?? "").localeCompare(a.last?.at ?? ""));
}
