// Belajar dari koreksi admin tanpa melatih model: koreksi dicatat, yang berulang diusulkan sebagai aturan eksplisit,
// dan baru berlaku setelah admin menekan "Terapkan".
import { ruleLabels, type Playbook, type Rule } from "./playbooks";

export const correctionReasons = {
  libur: "Hari libur",
  sudah_dihubungi: "Sudah dihubungi manual",
  isi: "Isi pesan kurang tepat",
  cek: "Perlu dicek dulu",
  lain: "Lainnya",
} as const;
export type Correction = keyof typeof correctionReasons;

const ruleFor: Record<Correction, Rule | null> = { libur: "lewati_libur", sudah_dihubungi: "jeda_setelah_admin", isi: "wajib_persetujuan", cek: "wajib_persetujuan", lain: null };
const byKind: Record<string, string> = { saving_reminder: "pengingat_setoran", monthly_summary: "resume_bulanan" };

export function proposeRules(actions: { kind: string; created_at: string; data: Record<string, unknown> }[], books: Playbook[], now: Date) {
  const since = now.getTime() - 7 * 86_400_000;
  const corrections = actions.filter((a) => typeof a.data.correction === "string" && Date.parse(String(a.data.corrected_at ?? a.created_at)) >= since);
  const tally = new Map<string, number>();
  for (const a of corrections) {
    const code = String(a.data.playbook ?? byKind[a.kind] ?? "");
    const rule = ruleFor[a.data.correction as Correction];
    if (code && rule) tally.set(`${code}|${rule}`, (tally.get(`${code}|${rule}`) ?? 0) + 1);
  }
  const proposals = [...tally].flatMap(([key, count]) => {
    const [code, rule] = key.split("|") as [string, Rule];
    const book = books.find((b) => b.code === code);
    // Satu koreksi bisa kebetulan; usulkan setelah berulang.
    return book && count >= 2 && !book.rules.includes(rule) ? [{ code, rule, count, text: `${book.name}: ${ruleLabels[rule].toLowerCase()}` }] : [];
  });
  return { corrections: corrections.length, proposals };
}
