// Gelombang kiriman berkas: beberapa berkas yang datang berdekatan dijawab dengan SATU ringkasan, bukan satu balasan per berkas.
// Jendela tunggu diperpanjang tiap berkas baru (batas atas 2 menit sejak berkas pertama). Daftar "masih kurang" selalu dari database.
import { wibDate } from "../agent/policy";
import { queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";

export const WAVE_SEC = 20;
export const WAVE_MAX_MS = 120_000;
/** Ack ("saya terima") hanya sekali per gelombang: tidak diulang bila gelombang atau ack lain terbentuk dalam jendela ini. */
export const ACK_WINDOW_MS = 60_000;

export type WaveItem = { ok: boolean; text: string };

/** Ringkasan satu gelombang. `left` = daftar yang masih kurang (kalimat dari database), kosong bila lengkap. */
export function waveBody(name: string, items: WaveItem[], left: string): string {
  const head = `Sudah saya terima ${items.length} file${name ? `, Kak ${name}` : ""}:`;
  const lines = items.map((i) => `${i.ok ? "✓" : "?"} ${i.text}`);
  const tail = left ? `Masih kurang: ${left}.` : "Dokumen yang diminta sudah lengkap. Tim kami lanjut memeriksa dan saya kabari langkah berikutnya.";
  return [head, ...lines, "", tail].join("\n");
}

/** Satu ack singkat per gelombang; langsung dikirim (balasan didahulukan di antrean). */
export async function ackWave(store: AgentStore, leadId: string, now: Date) {
  const rows = await store.actions();
  const recent = rows.some((a) => a.lead_id === leadId && (a.data.wave === true || a.data.ack === true) && now.getTime() - Date.parse(a.created_at) < ACK_WINDOW_MS);
  if (recent) return;
  await queueMessage(store, { lead_id: leadId, kind: "answer_question", trigger: "Berkas WhatsApp", dedupe_key: `docack:${leadId}:${now.getTime()}`, status: "disetujui", autonomy: "otomatis", reason: null, body: "Saya terima, saya baca dulu ya.", data: { ack: true }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now);
}

/** Menambah satu hasil ke gelombang yang masih terbuka (belum terkirim), atau membuka yang baru. */
export async function addToWave(store: AgentStore, leadId: string, item: WaveItem, name: string, left: string, now: Date, waveSec = WAVE_SEC) {
  const rows = await store.actions();
  const open = rows.find((a) => a.lead_id === leadId && a.data.wave === true && a.recipient === "customer" && a.status === "disetujui");
  if (open) {
    const items = [...((open.data.items as WaveItem[]) ?? []), item];
    const started = Date.parse(String(open.data.started));
    const at = new Date(Math.min(now.getTime() + waveSec * 1000, started + WAVE_MAX_MS));
    await store.updateAction(open.id, { body: waveBody(name, items, left), data: { ...open.data, items }, next_attempt_at: at.toISOString() });
    return;
  }
  const items = [item];
  const row = await queueMessage(store, { lead_id: leadId, kind: "answer_question", trigger: "Berkas WhatsApp", dedupe_key: `docwave:${leadId}:${now.getTime()}`, status: "disetujui", autonomy: "otomatis", reason: null, body: waveBody(name, items, left), data: { wave: true, started: now.toISOString(), items }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now);
  if (row && row.status === "disetujui") await store.updateAction(row.id, { next_attempt_at: new Date(now.getTime() + waveSec * 1000).toISOString() });
}
