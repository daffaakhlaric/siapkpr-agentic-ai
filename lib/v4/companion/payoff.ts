// Bukti lunas pinjaman dari nasabah (Fase 4). Agen menyimpan berkas dan membuka tugas admin "konfirmasi kreditur".
// Fasilitas TIDAK dianggap lunas sebelum admin mengonfirmasi atau SLIK terbaru menunjukkannya (Fase 5).
import { wibDate } from "../agent/policy";
import { escalateToAdmin, draftMessage, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import { firstName, getMilestoneStatus, getStoStatus } from "../agent/tools";
import type { Inbound } from "../agent/transport";
import type { Customer } from "../agent/types";

/** Keterangan berkas yang menyebut pelunasan, bukan pembayaran setoran. */
export const claimsPayoff = (text: string) => /\b(lunas|pelunasan|dilunasi|melunasi|sudah lunas|closing|penutupan)\b/i.test(text ?? "");

/** Jumlah tugas pelunasan utang yang masih terbuka di program aktif (Save to Own terpadu atau pelunasan utang). */
export function openDebtTasks(c: Customer, today: string): number {
  const rows = (getStoStatus(c, today)?.rows ?? getMilestoneStatus(c, today)?.rows ?? []) as { tasks?: { kind?: string; done: boolean }[] }[];
  return rows.flatMap((r) => r.tasks ?? []).filter((t) => t.kind === "debt" && !t.done).length;
}

export async function receivePayoffProof(store: AgentStore, c: Customer, msg: Inbound, live: boolean, now: Date) {
  const file = (msg.document ?? msg.image)!;
  const saved = await store.saveFile(c.lead_id, file.bytes, file.mime, msg.document?.name || "bukti-lunas-whatsapp", "payoff-proof").then(() => true, () => false);
  await escalateToAdmin(store, {
    lead_id: c.lead_id,
    key: `payoff:${msg.wa_id}`,
    reason: saved
      ? "Nasabah mengirim bukti lunas pinjaman (Dokumen, bagian Berkas dari WhatsApp). Konfirmasi ke kreditur atau tunggu SLIK terbaru; pinjaman belum dianggap lunas sebelum itu."
      : "Nasabah mengirim bukti lunas, tetapi berkas gagal disimpan. Minta kirim ulang.",
    trigger: "Konfirmasi kreditur",
  }, now);
  if (live) {
    const draft = await draftMessage(store, saved ? "reply_payoff_received" : "image_unclear", { nama: firstName(c.name) });
    await queueMessage(store, { lead_id: c.lead_id, kind: "answer_question", trigger: "Bukti lunas", dedupe_key: `payoff-ack:${msg.wa_id}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: {}, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now);
  }
  return "escalated" as const;
}
