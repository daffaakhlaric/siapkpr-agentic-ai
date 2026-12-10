// Berkas yang dikirim nasabah lewat WhatsApp: disimpan di storage + v2_documents (kategori whatsapp-masuk / payment_proof)
// sesaat setelah pesannya dicatat. Pesan tidak menyimpan tautan, jadi dicocokkan lewat waktu (dan nama berkas bila ada).
export const WA_FILE_CATEGORIES = ["whatsapp-masuk", "payment_proof"] as const;
const WINDOW_MS = 10 * 60_000;

type Msg = { id: string; direction: string; body: string; at: string };
type File = { path: string; name: string; created_at: string };

/** id pesan masuk -> path berkas. Tiap pesan paling banyak satu berkas. */
export function matchMessageFiles(messages: Msg[], files: File[]): Record<string, string> {
  const inbound = messages.filter((m) => m.direction === "in").sort((a, b) => a.at.localeCompare(b.at));
  const out: Record<string, string> = {};
  for (const f of [...files].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const t = Date.parse(f.created_at);
    const near = inbound.filter((m) => !out[m.id] && Date.parse(m.at) <= t + 5_000 && t - Date.parse(m.at) <= WINDOW_MS);
    const hit = near.find((m) => m.body.includes(f.name)) ?? near.filter((m) => !/^\[berkas\] /.test(m.body) || m.body.includes(f.name)).at(-1);
    if (hit) out[hit.id] = f.path;
  }
  return out;
}
