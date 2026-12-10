import type { State } from "./engine";
import { racWeights } from "./rac";
import {
  bankStatementAssessment,
  statementIndicators,
} from "./bank-statements";
import { completeness, initialEnrichment } from "./enrichment";
import { coverageMonths } from "./financial-documents";
import { statementProgress } from "./smart-onboarding";
import { biCheckingScore } from "./bi-score";
import { sourceDob } from "./birth-date";
import { ageOn } from "./simple-rac";
import {racDiagnostics} from './rac-diagnostics';
export function racDashboard(
  state: State,
  source: any,
  today: string,
  index = state.scores.length - 1,
) {
  const snapshot = state.scores[index],
    bank = bankStatementAssessment(state, "borrower", today),
    historical = index !== state.scores.length - 1;
  const rows = racWeights.map(([key, label, weight]) => {
    const stored = snapshot?.details?.find((d: any) => d.key === key),
      rule = state.rules.find((r) => r.key === key),
      card = bank.cards.find((c) => c.key === key);
    return {
      key,
      label,
      weight: stored?.weight ?? rule?.weight ?? weight,
      score:
        stored?.score ??
        (!snapshot && !historical ? card?.score : null) ??
        null,
      contribution:
        stored?.contribution ??
        (!snapshot && !historical ? card?.contribution : null) ??
        null,
      reason:
        stored?.reason ||
        stored?.explanation ||
        card?.reason ||
        "Data atau verifikasi belum lengkap.",
      source: stored?.source || rule?.source || "Belum tersedia",
      version: stored?.version || rule?.version || "Belum tersedia",
      raw: stored?.raw ?? snapshot?.inputs?.[key] ?? null,
      breakdown: stored?.breakdown,
      config: stored?.config || rule?.config || {},
    };
  });
  const weights = { bank: 0, slik: 0, other: 0 };
  for (const row of rows)
    weights[
      statementIndicators.some(([key]) => key === row.key)
        ? "bank"
        : row.key === "slik"
          ? "slik"
          : "other"
    ] += row.weight;
  const profile = completeness(initialEnrichment(state), coverageMonths(state).statement),
    statements = statementProgress(state, "borrower", today),
    calculated = rows.filter((r) => r.score !== null).length;
  return {
    stale:!!snapshot&&!historical&&(state.events.some(event=>event.at>snapshot.calculated_at&&/^(profile-|enrichment-submit|financial-document-|statement-|rules-|model-)/.test(event.action)&&event.action!=='statement-score')||(snapshot.inputs?.age!=null&&ageOn(sourceDob(source,today)||undefined,today)!==snapshot.inputs.age)),
    diagnostics:racDiagnostics(state,source,today),
    snapshot,
    rows,
    weights,
    totalWeight: weights.bank + weights.slik + weights.other,
    bank,
    profile,
    statements,
    calculated,
    review: 14 - calculated,
    providerScore: biCheckingScore(source),
    age: ageOn(sourceDob(source, today) || undefined, today),
  };
}
