// Skor total dari 14 indikator RAC: tiap indikator 0-100 (pita 100/75/50/25 atau rumus), dikali bobot, dijumlah.
// Skala total 1-1000 = rata-rata tertimbang dari indikator yang sudah punya skor x 10 (bobot yang belum ada tidak dihitung nol).
// Sumber tiap skor: "resmi" (hasil model terhitung), "pratinjau" (pita lembar bobot dari profil), "sementara" (rumus belum final).
import type { State } from "./engine";
import { memoByState } from "./memo";
import { initialEnrichment } from "./enrichment";
import { racDashboard } from "./rac-dashboard";
import { racPreview } from "./rac-preview";
import { indicativeStatementScores } from "./indicative-statement";
import { indicativeSlikScore } from "./slik-indicative";
import { simulateCreditApplications } from "./credit-application-simulation";
import { casFromFacilities } from "./credit-application-facilities";

export type ScoreSource = "resmi" | "pratinjau" | "sementara" | null;
export type TotalRow = { key: string; label: string; weight: number; score: number | null; source: ScoreSource };

function computeRacTotalRows(state: State, source: any, credits: any[], today: string): TotalRow[] {
  const m = racDashboard(state, source, today);
  const e = initialEnrichment(state);
  const pv: Record<string, number | null> = racPreview(e as any, today, (state.scores.at(-1) as any)?.inputs?.marital);
  const ind: Record<string, { score: number | null }> = indicativeStatementScores(state, today, credits);
  const slik = indicativeSlikScore(credits, today);
  const casScore = (() => { try { const sim = simulateCreditApplications(source, today); if (sim.available && sim.included > 0) return sim.score; } catch { /* sumber tidak lengkap */ } return casFromFacilities(credits, today).score; })();
  return m.rows.map((r) => {
    let score: number | null = r.score, src: ScoreSource = score !== null ? "resmi" : null;
    if (score === null && r.key in pv && pv[r.key] !== null) { score = pv[r.key]; src = "pratinjau"; }
    else if (score === null && r.key in ind && ind[r.key].score !== null) { score = ind[r.key].score; src = "sementara"; }
    else if (score === null && r.key === "slik" && slik.score !== null) { score = slik.score; src = "sementara"; }
    else if (score === null && r.key === "recent_credit" && casScore !== null) { score = casScore; src = "sementara"; }
    return { key: r.key, label: r.label, weight: Number(r.weight), score, source: src };
  });
}

/** Versi ber-cache untuk tampilan: dihitung sekali per state, sumber, daftar SLIK, dan tanggal. */
export const racTotalRows = memoByState((state: State, source: any, credits: any[], today: string) => computeRacTotalRows(state, source, credits, today), (source, credits, today) => today + "|" + JSON.stringify(credits || []).length + "|" + JSON.stringify(source ?? null)) as (state: State, source: any, credits: any[], today: string) => TotalRow[];

export function racTotal(rows: TotalRow[]) {
  const scored = rows.filter((r) => r.score !== null);
  const weightAll = rows.reduce((n, r) => n + r.weight, 0);
  const weightScored = scored.reduce((n, r) => n + r.weight, 0);
  const points = scored.reduce((n, r) => n + ((r.score as number) * r.weight) / 100, 0);
  const avg = weightScored > 0 ? (points / weightScored) * 100 : null; // 0-100, rata-rata tertimbang
  const band = (s: number) => rows.filter((r) => r.score === s).length;
  return {
    score100: avg === null ? null : Math.round(avg * 10) / 10,
    score1000: avg === null ? null : Math.max(1, Math.round(avg * 10)),
    points: Math.round(points * 100) / 100, // poin dari total bobot (maks = jumlah bobot, 100)
    weightScored, weightAll,
    coverage: weightAll > 0 ? Math.round((weightScored / weightAll) * 100) : 0,
    counts: { 100: band(100), 75: band(75), 50: band(50), 25: band(25), other: scored.filter((r) => ![100, 75, 50, 25].includes(r.score as number)).length, none: rows.length - scored.length },
    provisional: scored.some((r) => r.source !== "resmi"),
    scoredCount: scored.length, total: rows.length,
  };
}

