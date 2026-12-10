import type { State } from "./engine";
const count = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
const weight = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
export function creditApplicationView(s: State, source: any) {
  const rule = s.rules.find((r) => r.key === "recent_credit"),
    snapshot = [...s.scores]
      .reverse()
      .find((score) => score.inputs?.recent_credit),
    input = snapshot?.inputs?.recent_credit as any,
    detail = snapshot?.details?.find((d: any) => d.key === "recent_credit");
  const config = detail?.config || rule?.config || {},
    rows = [
      {
        key: "unsecured",
        label: "Tanpa agunan: disetujui atau ditolak",
        count: count(input?.unsecured),
        weight: weight(config.unsecured_penalty),
        sign: -1,
      },
      {
        key: "secured_rejected",
        label: "Beragunan: ditolak",
        count: count(input?.secured_rejected),
        weight: weight(config.rejection_penalty),
        sign: -1,
      },
      {
        key: "secured_approved",
        label: "Beragunan: disetujui",
        count: count(input?.secured_approved),
        weight: weight(config.approval_reward),
        sign: 1,
      },
    ];
  const missing = rows.flatMap((r) => [
    ...(r.count === null ? [`Jumlah pengajuan: ${r.label}`] : []),
    ...(r.weight === null ? [`Bobot: ${r.label}`] : []),
  ]);
  const history =
    source?.last_bi_result?.responseData?.creditReport?.contractsHistory
      ?.credit;
  // These are source coverage signals, never substitutes for application counts.
  const coverage = {
    granted: Array.isArray(history?.grantedCredit)
      ? history.grantedCredit.length
      : null,
    notGranted: Array.isArray(history?.notGrantedCredit)
      ? history.notGrantedCredit.length
      : null,
  };
  const raw = missing.length
    ? null
    : 100 + rows.reduce((n, r) => n + r.sign * r.count! * r.weight!, 0);
  return {
    rows,
    missing,
    raw,
    score:
      missing.length === 0 && typeof detail?.score === "number"
        ? detail.score
        : null,
    contribution:
      missing.length === 0 && typeof detail?.contribution === "number"
        ? detail.contribution
        : null,
    version: detail?.version || rule?.version,
    reason: detail?.reason,
    date: snapshot?.calculated_at,
    evidence: snapshot?.evidence,
    coverage,
    modelStatus: s.model_status,
  };
}
