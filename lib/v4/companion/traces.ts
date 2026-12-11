// Jejak agen per nasabah untuk admin: jawaban percakapan (alat yang dipakai, perbaikan, fallback) dan pemetaan berkas.
// Murni: dari baris tindakan agen yang sudah dimuat.
import type { AgentAction } from "../agent/types";
import { kindLabels, monthLabel, type DocKind } from "./document-router";

export type Trace = { id: string; at: string; title: string; detail: string };
const LIMIT = 20;

function conversation(a: AgentAction): Trace {
  const d = a.data as Record<string, any>;
  const shadow = d.shadow === true;
  const title = shadow ? "Jawaban agen (bayangan, tidak dikirim)" : "Jawaban agen";
  if (d.outcome === "answer") {
    const tools = (d.tools as string[] | undefined)?.length ? `Alat: ${(d.tools as string[]).join(", ")}.` : "Tanpa alat.";
    const fix = d.first_pass === false ? " Lolos validasi setelah perbaikan." : "";
    return { id: a.id, at: a.created_at, title, detail: `${tools}${fix} “${String(d.text ?? "")}”` };
  }
  return { id: a.id, at: a.created_at, title, detail: `Memakai templat lama: ${String(d.why ?? a.reason ?? "model tidak menghasilkan jawaban yang lolos validasi")}.` };
}

function doc(a: AgentAction): Trace {
  const d = a.data as Record<string, any>;
  const labels: Record<string, string> = { dipetakan: "dipetakan", antrean: "menunggu admin", menunggu_jawaban: "menunggu jawaban nasabah", ditolak: "ditolak dan dijawab", diabaikan: "diabaikan admin", bayangan: "dicatat (bayangan)" };
  const guess = d.kind ? `${kindLabels[d.kind as DocKind] ?? d.kind}${Array.isArray(d.periods) && d.periods.length ? " " + d.periods.map(monthLabel).join(", ") : ""}` : "jenis belum diketahui";
  const evidence = Array.isArray(d.evidence) && d.evidence.length ? ` Bukti: ${d.evidence.join("; ")}.` : "";
  return { id: a.id, at: a.created_at, title: `Berkas WhatsApp ${labels[String(d.state)] ?? String(d.state ?? "")}`.trim(), detail: `Dugaan: ${guess} (keyakinan ${Math.round(Number(d.confidence ?? 0) * 100)}%).${evidence}` };
}

export function traceView(actions: AgentAction[], leadId: string): Trace[] {
  return actions
    .filter((a) => a.lead_id === leadId && ((a.kind as string) === "conversation" || (a.kind as string) === "doc_route"))
    .sort((x, y) => y.created_at.localeCompare(x.created_at))
    .slice(0, LIMIT)
    .map((a) => ((a.kind as string) === "conversation" ? conversation(a) : doc(a)));
}
