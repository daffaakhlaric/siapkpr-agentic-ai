// Surat program yang menunggu admin (Fase 4): periksa isi sebelum dikirim, dan verifikasi setelah ditandatangani.
// Agen menyiapkan dan menindaklanjuti; kedua keputusan ini tetap oleh manusia.
import type { Customer } from "../agent/types";

const PROGRAM_LETTERS = new Set(["saving", "recovery", "sto"]);
export type LetterTask = { type: string; lead_id: string; name: string; declaration_id: string; title: string; step: "periksa" | "verifikasi"; since: string };

export function lettersForAdmin(customers: Customer[]): LetterTask[] {
  const out: LetterTask[] = [];
  for (const c of customers)
    for (const d of c.state?.declarations ?? []) {
      if (!PROGRAM_LETTERS.has(d.type)) continue;
      const base = { type: d.type, lead_id: c.lead_id, name: c.name, declaration_id: d.id, title: d.template.title };
      if ((d.status === "draft" || d.status === "generated") && !d.content_reviewed_by) out.push({ ...base, step: "periksa", since: d.created_at });
      else if (d.status === "signed") out.push({ ...base, step: "verifikasi", since: d.history.at(-1)?.at ?? d.created_at });
    }
  return out.sort((a, b) => a.since.localeCompare(b.since));
}
