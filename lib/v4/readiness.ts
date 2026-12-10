// Mortgage Readiness Score: skor sorotan 1–1.000 dari seluruh indikator profil dan kredit (racTotal), dengan grade risiko,
// peluang persetujuan, plafon yang disarankan, dan poin utama. SEMENTARA: batas grade dan peluang adalah asumsi kerja (TODO: BTN).
import { annuity, maxPlafon } from "./bank-detail";

export type Level = "high" | "medium" | "low";
export const readinessGrade = (s: number | null) => (s === null ? null : s >= 750 ? "Low Risk" : s >= 500 ? "Medium Risk" : "High Risk");
export const readinessGradeId = (s: number | null) => (s === null ? "Belum ada" : s >= 750 ? "Risiko rendah" : s >= 500 ? "Risiko sedang" : "Risiko tinggi");

export function readinessSummary(input: {
  score1000: number | null; provisional: boolean; coverage: number;
  rows: { label: string; score: number | null }[];
  rpc: number | null; limit: number | null; overLimit: boolean | null;
  kolNow: number | null; income: number | null; existing: number | null; maxTenor: number | null;
}) {
  const s = input.score1000;
  let level: Level | null = s === null ? null : s >= 750 ? "high" : s >= 500 ? "medium" : "low";
  const bad = input.overLimit === true || (input.kolNow !== null && input.kolNow >= 3);
  if (level && bad) level = level === "high" ? "medium" : "low";
  const tenor = Math.max(1, Math.min(30, input.maxTenor ?? 20));
  const room = input.income && input.limit !== null ? maxPlafon(input.income, input.existing ?? 0, input.limit, tenor, 7) : null;
  const recommended = level !== null && level !== "low" && room !== null && room > 0 ? Math.floor(room / 1e6) * 1e6 : null;
  const insights: string[] = [];
  const scored = input.rows.filter((r) => r.score !== null).sort((a, b) => a.score! - b.score!);
  if (scored[0] && scored[0].score! < 75) insights.push(`Skor terendah: ${scored[0].label} (${scored[0].score!.toLocaleString("id-ID", { maximumFractionDigits: 1 })}).`);
  if (input.rpc !== null) insights.push(`RPC ${input.rpc.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%${input.limit !== null ? ` terhadap batas ${input.limit}%` : ""}${input.overLimit ? ": melewati batas." : "."}`);
  if (input.kolNow !== null) insights.push(input.kolNow >= 3 ? `Kolektibilitas SLIK saat ini Kol ${input.kolNow}: ada tunggakan.` : `Kolektibilitas SLIK saat ini Kol ${input.kolNow}.`);
  insights.push(`${input.coverage}% bobot indikator sudah terhitung${input.provisional ? "; sebagian sementara" : ""}.`);
  return { score: s, grade: readinessGrade(s), level, recommended, tenor, insights: insights.slice(0, 4), provisional: input.provisional, annuityNote: recommended ? Math.round(annuity(recommended, tenor, 7)) : null };
}
