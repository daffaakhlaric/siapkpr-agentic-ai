// Keringanan dalam batas kebijakan (Fase 3D): admin menetapkan batas; Jennie boleh menawarkan geser tanggal setor dalam batas itu;
// perubahan diajukan ke admin (level 1) dan dijalankan lewat mesin V4 (schedule-shift). Di luar kebijakan: eskalasi seperti biasa.
import { wibDate } from "../agent/policy";
import { change, draftMessage, escalateToAdmin, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import { rupiah, tanggal } from "../agent/text";
import { firstName } from "../agent/tools";
import type { Actor, Customer } from "../agent/types";

export type ReliefPolicy = { enabled: boolean; maxDays: number; oncePerProgram: boolean };
export const defaultReliefPolicy: ReliefPolicy = { enabled: false, maxDays: 7, oncePerProgram: true };
export type ReliefOffer = { programId: string; month: number; from: string; to: string; days: number; total: number };

export const policyOf = (settings: unknown): ReliefPolicy => ({ ...defaultReliefPolicy, ...((settings as { reliefPolicy?: Partial<ReliefPolicy> }).reliefPolicy ?? {}) });
export function validatePolicy(p: ReliefPolicy): string | null {
  if (!Number.isInteger(p.maxDays) || p.maxDays < 1 || p.maxDays > 14) return "Batas geser 1 sampai 14 hari.";
  return null;
}

const DAY = 86_400_000;
const add = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

/** Tawaran yang boleh diberikan sekarang, atau null (kebijakan mati, di luar batas, sudah pernah, tidak ada setoran yang bisa digeser). */
export function reliefOffer(c: Customer, today: string, policy: ReliefPolicy): ReliefOffer | null {
  if (!policy.enabled || !c.state) return null;
  for (const p of c.state.programs) {
    if (p.status !== "active" || (p.kind !== "saving" && p.kind !== "sto")) continue;
    if (policy.oncePerProgram && (p.reliefs?.length ?? 0) > 0) continue;
    const rows = p.schedule as unknown as { month: number; due: string; total: number }[];
    for (const [i, r] of rows.entries()) {
      if (c.state.payments.some((x) => x.program === p.id && x.month === r.month && (x.status === "pending" || x.status === "verified"))) continue;
      // Hanya setoran terdekat yang belum dibayar, paling telat 14 hari lalu atau paling cepat 30 hari lagi.
      if (r.due < add(today, -14) || r.due > add(today, 30)) return null;
      const to = add(r.due, policy.maxDays);
      if (to < today || (rows[i + 1] && to >= rows[i + 1].due)) return null;
      return { programId: p.id, month: r.month, from: r.due, to, days: policy.maxDays, total: r.total };
    }
  }
  return null;
}

/** Tawaran ke nasabah. Admin tetap diberi tahu, tetapi percakapan tidak dihentikan. */
export async function offerRelief(store: AgentStore, customer: Customer, offer: ReliefOffer, waId: string, now: Date) {
  const leadId = customer.lead_id;
  const draft = await draftMessage(store, "reply_relief_offer", { nama: firstName(customer.name), ke: String(offer.month), dari: tanggal(offer.from), sampai: tanggal(offer.to), hari: String(offer.days) });
  await queueMessage(store, { lead_id: leadId, kind: "answer_question", trigger: "Pesan masuk", dedupe_key: `relief-offer:${waId}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { relief_offer: offer }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + DAY)) }, now);
  await escalateToAdmin(store, { lead_id: leadId, key: `relief-note:${waId}`, reason: `Nasabah minta keringanan. Jennie menawarkan geser setoran ke-${offer.month} sampai ${tanggal(offer.to)} (sesuai kebijakan). Menunggu jawaban nasabah.`, trigger: "Minta keringanan" }, now);
}

/** Nasabah menjawab ya atas tawaran: diajukan ke admin (tidak berlaku sebelum disetujui). */
export async function proposeRelief(store: AgentStore, customer: Customer, offer: ReliefOffer, waId: string, now: Date) {
  const policy = policyOf(await store.settings());
  const still = reliefOffer(customer, wibDate(now), policy);
  const leadId = customer.lead_id;
  const nama = firstName(customer.name);
  if (!still || still.programId !== offer.programId || still.month !== offer.month) {
    await escalateToAdmin(store, { lead_id: leadId, key: `relief-stale:${waId}`, reason: "Nasabah menerima tawaran geser jadwal, tetapi tawaran sudah tidak berlaku. Hubungi nasabah.", trigger: "Keringanan" }, now);
    return "stale" as const;
  }
  await queueMessage(store, { lead_id: leadId, kind: "relief_request", trigger: "Keringanan dalam kebijakan", dedupe_key: `relief:${offer.programId}:${offer.month}`, status: "diusulkan", autonomy: "usulan", reason: `Nasabah menerima geser setoran ke-${offer.month} dari ${tanggal(offer.from)} ke ${tanggal(offer.to)} (${offer.days} hari, sesuai kebijakan).`, body: null, data: { level_hold: true, relief: still, nama }, recipient: "admin", reply: false, not_after: null }, now);
  return "proposed" as const;
}

async function tell(store: AgentStore, leadId: string, template: "reply_relief_done" | "reply_relief_no", vars: Record<string, string>, key: string, now: Date) {
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: leadId, kind: "answer_question", trigger: "Keringanan", dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { approved: true }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 3 * DAY)) }, now);
}

export async function approveRelief(store: AgentStore, id: string, actor: Actor, now: Date) {
  const a = (await store.actions()).find((x) => x.id === id);
  if (!a || a.kind !== "relief_request" || !a.data.relief) throw new Error("Usulan keringanan tidak ditemukan.");
  if (a.status !== "diusulkan") throw new Error("Usulan ini sudah diproses.");
  const o = a.data.relief as ReliefOffer;
  const customer = (await store.customers()).find((c) => c.lead_id === a.lead_id);
  if (!customer) throw new Error("Nasabah tidak ditemukan.");
  await store.transact(a.lead_id!, actor, "schedule-shift", { program: o.programId, month: o.month, days: o.days, reason: "Keringanan dalam batas kebijakan (WhatsApp)" });
  await change(store, a, { status: "selesai", reason: `Disetujui admin: setoran ke-${o.month} digeser ke ${tanggal(o.to)}.`, data: { ...a.data, applied: true } }, actor.id);
  await tell(store, a.lead_id!, "reply_relief_done", { nama: firstName(customer.name), ke: String(o.month), sampai: tanggal(o.to), nominal: rupiah(o.total) }, `relief-done:${a.id}`, now);
}

export async function rejectRelief(store: AgentStore, id: string, actor: Actor, now: Date) {
  const a = (await store.actions()).find((x) => x.id === id);
  if (!a || a.kind !== "relief_request" || !a.data.relief) throw new Error("Usulan keringanan tidak ditemukan.");
  if (a.status !== "diusulkan") throw new Error("Usulan ini sudah diproses.");
  const customer = (await store.customers()).find((c) => c.lead_id === a.lead_id);
  await change(store, a, { status: "ditolak", reason: "Ditolak admin." }, actor.id);
  await tell(store, a.lead_id!, "reply_relief_no", { nama: firstName(customer?.name ?? "") || "Bapak/Ibu" }, `relief-no:${a.id}`, now);
}
