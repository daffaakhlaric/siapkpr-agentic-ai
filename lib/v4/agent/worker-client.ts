// Web server bicara ke worker WhatsApp di mesin yang sama. Kode QR/pairing hanya lewat jalur ini dan tidak disimpan.
import type { TransportStatus } from "./transport";

export type WorkerReply = { reachable: boolean; error?: string; code?: number; transport?: string; status?: TransportStatus & { qrImage?: string | null }; view?: unknown; available?: unknown };
/** timeoutMs: simulasi lewat WhatsApp mengirim beberapa pesan berjeda 1–3 detik, jadi butuh waktu lebih panjang. */
export async function workerCall(command: "status" | "link" | "unlink" | "sim", body?: unknown, env: Record<string, string | undefined> = process.env, timeoutMs = 8000): Promise<WorkerReply> {
  if (!env.WA_WORKER_TOKEN) return { reachable: false, error: "WA_WORKER_TOKEN belum diisi." };
  try {
    const base = env.WA_WORKER_URL || `http://127.0.0.1:${Number(env.WA_WORKER_PORT) || 3101}`;
    const res = await fetch(`${base.replace(/\/$/, "")}/${command}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${env.WA_WORKER_TOKEN}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await res.json();
    return res.ok ? { reachable: true, ...json } : { reachable: false, code: res.status, error: json.error || "Worker menolak permintaan." };
  } catch {
    return { reachable: false, error: "Worker WhatsApp tidak berjalan di server ini." };
  }
}

/** Jawaban worker /sim untuk route web: worker mati 503, galat worker diteruskan, sesi habis saat run 409. */
export function simProxy(reply: WorkerReply, action: "start" | "run" | "stop" | "status" = "status"): { status: number; body: unknown } {
  if (!reply.reachable) return { status: reply.code && reply.code < 500 ? reply.code : 503, body: { error: reply.error || "Worker WhatsApp tidak berjalan." } };
  if (action === "run" && !reply.view) return { status: 409, body: { error: "Sesi simulasi sudah berakhir. Mulai ulang." } };
  return { status: 200, body: { view: reply.view ?? null, ...(reply.available !== undefined ? { available: reply.available } : {}) } };
}
