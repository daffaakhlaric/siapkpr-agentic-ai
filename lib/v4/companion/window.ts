// Percakapan yang sedang berjalan: nasabah menulis kurang dari 24 jam lalu. Pesan lanjutan dalam jendela ini diperlakukan sebagai
// balasan (tidak tertahan aturan "satu pesan otomatis per 24 jam"), karena nasabah sedang menunggu langkah berikutnya.
import type { AgentStore } from "../agent/store";

export async function inConversation(store: AgentStore, lead: string, now: Date): Promise<boolean> {
  const last = (await store.messages()).filter((m) => m.lead_id === lead && m.direction === "in").map((m) => Date.parse(m.at)).sort((a, b) => b - a)[0];
  return !!last && now.getTime() - last < 86_400_000;
}
