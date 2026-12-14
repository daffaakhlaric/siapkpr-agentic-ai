// Baris tabel Nasabah (hanya baca): tahap, penanganan, penghasilan, dan langkah berikutnya per nasabah.
// Murni: semua data datang dari argumen, tidak ada pembacaan database atau jam di sini.
import type { InboxStage } from "./inbox-stage";

export type CustomerTableRow = {
  lead_id: string;
  name: string;
  phone: string | null;
  stage: InboxStage;
  handler: "agent" | "admin" | "escalated" | "stopped" | "none";
  /** langkah berikutnya, kalimat pendek siap tampil; null bila tidak ada */
  next: string | null;
  /** jumlah berkas pengajuan yang masih kurang */
  gaps: number;
  salary: number | null;
  salary_verified: boolean;
  /** pengajuan KPR dari portal (demo BRI): nomor aplikasi dan rumah yang dipilih; null bila belum mengajukan */
  kpr: { app_no: string; house: string | null; stage?: string } | null;
};

const sentence = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
/** Satu langkah dipotong di batas kata agar muat satu baris tabel; kalimat penuh ada di percakapan. */
export function shortStep(step: string | undefined, max = 70): string | null {
  const t = (step ?? "").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length <= max) return sentence(t);
  const cut = t.slice(0, max);
  return sentence(cut.slice(0, Math.max(cut.lastIndexOf(" "), 20)).trimEnd().replace(/[,:;(]$/, "")) + "…";
}

export function salaryOf(state: { profiles?: { owner: string; salary?: unknown; verified?: unknown }[] } | null | undefined): { amount: number | null; verified: boolean } {
  const p = state?.profiles?.find((x) => x.owner === "borrower") ?? state?.profiles?.[0];
  const amount = typeof p?.salary === "number" && Number.isFinite(p.salary) && p.salary > 0 ? p.salary : null;
  return { amount, verified: !!p?.verified };
}
