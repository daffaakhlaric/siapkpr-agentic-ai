import { categoryScore } from "./simple-rac";
export const categoryKeys = new Set([
  "age",
  "geolocation",
  "education",
  "dependents",
  "marital",
  "dual_income",
  "digital",
]);
export const racWeights = [
  ["age", "Usia", 2],
  ["occupation", "Stabilitas pekerjaan", 3],
  ["geolocation", "Geolokasi", 2],
  ["education", "Pendidikan", 3],
  ["dependents", "Tanggungan", 2],
  ["marital", "Status perkawinan", 1],
  ["dual_income", "Single / Dual income", 2],
  ["income_consistency", "Konsistensi pendapatan", 10],
  ["dti", "RPC", 20],
  ["slik", "SLIK", 20],
  ["recent_credit", "Pengajuan kredit terbaru", 5],
  // 3 Des: tes psikometri disembunyikan, bobot 2,5 dipindah ke Pola menabung (10 jadi 12,5).
  ["saving", "Pola menabung", 12.5],
  ["payment", "Perilaku pembayaran", 15],
  ["digital", "Jejak digital", 2.5],
] as const;
export const sensitive = new Set([
  "age",
  "occupation",
  "geolocation",
  "education",
  "dependents",
  "marital",
  "dual_income",
  "digital",
]);
export const slikDraft = {
  version: "slik-proposal-v4-draft",
  formula:
    "100 - [sum(S_i + R_i + (2 - T_i)/2 + log(1 + A_i)) * (D - 1)^1.1] - (L+C+B)",
  missing: [
    "Aturan D=0 dan D=1",
    "Basis logaritma",
    "Normalisasi nominal A_i",
    "Interpretasi dan batas T_i",
    "Penanganan hasil negatif/berlebih",
  ],
  status: "draft",
};
export type Rule = {
  key: string;
  weight: number;
  enabled: boolean;
  mandatory: boolean;
  source: string;
  formula: string;
  version: string;
  reviewed: boolean;
  fairness_reviewed: boolean;
  effective: string;
  ranges: { min: number; max: number; score: number }[];
  config: Record<string, number | string>;
};
export const draftRules = (): Rule[] =>
  racWeights.map(([key, , weight]) => ({
    key,
    weight,
    enabled: true,
    mandatory: true,
    source: "Dokumen terverifikasi / SkorPintar",
    formula: key,
    version: "4.0-draft",
    reviewed: false,
    fairness_reviewed: false,
    effective: "",
    ranges: [],
    config: {},
  }));
const clamp = (n: number) => Math.max(0, Math.min(100, n));
const mean = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length;
const std = (a: number[]) => Math.sqrt(mean(a.map((n) => (n - mean(a)) ** 2)));
function nums(v: unknown, n?: number): v is number[] {
  return (
    Array.isArray(v) &&
    (!n || v.length === n) &&
    v.every((x) => typeof x === "number" && Number.isFinite(x) && x >= 0)
  );
}
export function formula(
  key: string,
  v: any,
  c: Rule["config"],
): {
  score: number | null;
  reason: string;
  breakdown?: Record<string, number>;
} {
  const missing = (reason: string) => ({ score: null, reason }),
    ok = (n: number) =>
      Number.isFinite(n)
        ? {
            score: clamp(n),
            reason: "Dihitung dari input; rasio desimal; stddev populasi.",
          }
        : missing("Hasil tidak terdefinisi");
  if (key === "slik") return missing(slikDraft.missing.join("; "));
  if (!v || typeof v !== "object") return missing("Input belum tersedia");
  if (key === "income_consistency") {
    if (
      !nums(v.history, 6) ||
      v.history.some((n: number) => n <= 0) ||
      !["regular", "irregular", "none"].includes(v.bonus)
    )
      return missing("Perlu 6 bulan pendapatan positif dan keteraturan bonus");
    const growth = v.history
      .slice(1)
      .map((x: number, i: number) => x / v.history[i] - 1);
    return {
      ...ok(
        100 -
          (std(v.history) / mean(v.history)) * 50 +
          mean(growth) * 15 -
          std(growth) * 15 +
          ({ regular: 1, irregular: 0.5, none: 0 } as any)[v.bonus] * 20,
      ),
      breakdown: {
        average: mean(v.history),
        cv: std(v.history) / mean(v.history),
        growth: mean(growth),
        growth_deviation: std(growth),
        bonus_predictability: ({ regular: 1, irregular: 0.5, none: 0 } as any)[
          v.bonus
        ],
      },
    };
  }
  if (key === "saving") {
    if (
      !nums(v.history, 6) ||
      mean(v.history) === 0 ||
      !nums([v.monthly_rate, v.bonus_rate]) ||
      !(Number(c.msr_max) > 0) ||
      !(Number(c.bsr_max) > 0)
    )
      return missing(
        "Perlu 6 bulan tabungan, MSR_MAX, BSR_MAX dan rasio tabungan",
      );
    // V4.6: clamp only the final score; preserve the supplied consistency formula.
    const consistency = 100 - (100 * std(v.history)) / mean(v.history);
    return {
      ...ok(
        (40 * v.monthly_rate) / Number(c.msr_max) +
          (20 * v.bonus_rate) / Number(c.bsr_max) +
          (40 * consistency) / 100,
      ),
      breakdown: {
        average: mean(v.history),
        consistency,
        msr_max: Number(c.msr_max),
        bsr_max: Number(c.bsr_max),
      },
    };
  }
  if (key === "payment") {
    const pairs = [
      ["debt_ontime", "debt_total"],
      ["other_ontime", "other_total"],
      ["card_expenses", "expenses"],
      ["minimum_card", "card_total"],
    ];
    if (
      pairs.some(([a, b]) => !nums([v[a], v[b]]) || v[b] === 0 || v[a] > v[b])
    )
      return missing("Penyebut nol atau cakupan transaksi belum lengkap");
    return {
      ...ok(
        (50 * v.debt_ontime) / v.debt_total +
          (50 * v.other_ontime) / v.other_total -
          (40 * v.card_expenses) / v.expenses -
          (60 * v.minimum_card) / v.card_total,
      ),
      breakdown: {
        debt_points: (50 * v.debt_ontime) / v.debt_total,
        non_debt_points: (50 * v.other_ontime) / v.other_total,
        card_penalty: (40 * v.card_expenses) / v.expenses,
        minimum_penalty: (60 * v.minimum_card) / v.card_total,
      },
    };
  }
  if (key === "dti") {
    if (
      !nums([
        v.monthly_short,
        v.monthly_income,
        v.annual_long,
        v.annual_base,
        v.annual_bonus,
      ]) ||
      v.monthly_income === 0 ||
      v.annual_base + 0.5 * v.annual_bonus === 0
    )
      return missing("Input RPC atau penyebut belum valid");
    if (c.share_denominator !== "annual_debt_service")
      return missing(
        "Definisi penyebut porsi utang jangka pendek belum disetujui",
      );
    const st = v.monthly_short / v.monthly_income,
      lt = v.annual_long / (v.annual_base + 0.5 * v.annual_bonus),
      den = v.monthly_short * 12 + v.annual_long,
      share = den ? (v.monthly_short * 12) / den : 0;
    return {
      ...ok(
        100 *
          (1 - (0.4 * lt + 0.6 * st + (share > 1 / 3 ? 0.1 * st : 0)) / 0.5),
      ),
      breakdown: {
        short_ratio: st,
        long_ratio: lt,
        weighted_ratio: 0.4 * lt + 0.6 * st,
        short_share: share,
        penalty: share > 1 / 3 ? 0.1 * st : 0,
        normalization: 0.5,
      },
    };
  }
  if (key === "recent_credit") {
    if (
      ![v.unsecured, v.secured_rejected, v.secured_approved].every(
        (n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0,
      )
    )
      return missing(
        "Jumlah pengajuan harus bilangan bulat nonnegatif dan tersedia lengkap",
      );
    if (
      !nums([
        v.unsecured,
        v.secured_rejected,
        v.secured_approved,
        Number(c.unsecured_penalty),
        Number(c.rejection_penalty),
        Number(c.approval_reward),
      ]) ||
      [c.unsecured_penalty, c.rejection_penalty, c.approval_reward].some(
        (x) => x === undefined,
      )
    )
      return missing(
        "Riwayat pengajuan dan bobot penalti/reward belum tersedia",
      );
    return ok(
      100 -
        v.unsecured * Number(c.unsecured_penalty) -
        v.secured_rejected * Number(c.rejection_penalty) +
        v.secured_approved * Number(c.approval_reward),
    );
  }
  return missing("Gunakan rentang yang ditinjau administrator");
}
export function validateModel(rules: Rule[]) {
  if (
    rules.length !== racWeights.length ||
    new Set(rules.map((r) => r.key)).size !== racWeights.length ||
    racWeights.some(([k]) => !rules.some((r) => r.key === k))
  )
    throw new Error(`Model harus berisi ${racWeights.length} kriteria`);
  if (Math.abs(rules.reduce((s, r) => s + r.weight, 0) - 100) > 1e-8)
    throw new Error("Total bobot harus 100%");
  if (!rules.some((r) => r.enabled))
    throw new Error("Aktifkan setidaknya satu kriteria yang ditinjau");
  for (const r of rules) {
    if (!Number.isFinite(r.weight) || r.weight < 0)
      throw new Error("Bobot tidak valid");
    if (r.enabled && (!r.reviewed || !r.version || !r.effective || !r.source))
      throw new Error(
        r.key + ": review, tanggal efektif, versi dan sumber wajib",
      );
    if (r.enabled && sensitive.has(r.key) && !r.fairness_reviewed)
      throw new Error(r.key + ": review fairness belum selesai");
    if (r.enabled && r.key === "slik")
      throw new Error(
        "SLIK masih draf; nonaktifkan dengan alasan kebijakan atau selesaikan definisinya",
      );
    if (r.enabled && !/^\d{4}-\d{2}-\d{2}$/.test(r.effective))
      throw new Error("Tanggal efektif tidak valid");
    if (
      r.enabled &&
      sensitive.has(r.key) &&
      !r.ranges.length &&
      !(r.formula === "v44-category" && categoryKeys.has(r.key))
    )
      throw new Error(r.key + ": rentang skor belum disepakati");
    if (r.enabled && !r.ranges.length) {
      if (
        r.key === "dti" &&
        r.config.share_denominator !== "annual_debt_service"
      )
        throw new Error("Definisi penyebut RPC belum disetujui");
      if (
        r.key === "saving" &&
        (!(Number(r.config.msr_max) > 0) || !(Number(r.config.bsr_max) > 0))
      )
        throw new Error("MSR_MAX dan BSR_MAX wajib ditentukan");
      if (
        r.key === "recent_credit" &&
        ["unsecured_penalty", "rejection_penalty", "approval_reward"].some(
          (k) =>
            typeof r.config[k] !== "number" ||
            !Number.isFinite(r.config[k]) ||
            Number(r.config[k]) < 0,
        )
      )
        throw new Error("Parameter pengajuan kredit belum disepakati");
    }
    for (const [i, a] of r.ranges.entries()) {
      if (
        ![a.min, a.max, a.score].every(Number.isFinite) ||
        a.min > a.max ||
        a.score < 0 ||
        a.score > 100 ||
        r.ranges.slice(i + 1).some((b) => a.min <= b.max && b.min <= a.max)
      )
        throw new Error("Rentang tidak valid / tumpang tindih");
    }
  }
}
export function scoreModel(
  rules: Rule[],
  inputs: Record<string, any>,
  published = false,
  at = new Date().toISOString(),
) {
  const hasInput = (v: any): boolean =>
    v !== null &&
    v !== undefined &&
    v !== "" &&
    (typeof v !== "object" || Object.values(v).some(hasInput));
  const details = rules.map((r) => {
    let result: { score: number | null; reason: string };
    const raw = inputs[r.key];
    if (!r.enabled)
      result = {
        score: null,
        reason: "Dikecualikan oleh kebijakan; tidak dinormalisasi ulang",
      };
    else if (!r.reviewed || (sensitive.has(r.key) && !r.fairness_reviewed))
      result = { score: null, reason: [!hasInput(raw) ? 'Input terverifikasi belum tersedia' : '', !r.reviewed ? 'Formula indikator menunggu persetujuan' : '', sensitive.has(r.key) && !r.fairness_reviewed ? 'Review fairness belum selesai' : ''].filter(Boolean).join('; ') };
    else if (r.effective > at.slice(0, 10))
      result = { score: null, reason: "Aturan belum efektif" };
    else if (r.key === "slik") result = formula(r.key, raw, r.config);
    else if (r.formula === "v44-category" && categoryKeys.has(r.key)) {
      const score = categoryScore(r.key, raw, r.config);
      result = {
        score,
        reason:
          score === null
            ? "Kategori / batas belum dikonfigurasi"
            : "Pemetaan kategori V4.4",
      };
    } else if (r.ranges.length) {
      const hit =
        typeof raw === "number"
          ? r.ranges.find((a) => raw >= a.min && raw <= a.max)
          : null;
      result = {
        score: hit?.score ?? null,
        reason: hit ? "Rentang aturan cocok" : "Data / rentang belum cocok",
      };
    } else result = formula(r.key, raw, r.config);
    return {
      ...r,
      raw: raw ?? null,
      missing_data: !hasInput(raw),
      ...result,
      contribution:
        result.score === null ? null : (result.score * r.weight) / 100,
      calculated_at: at,
    };
  });
  const complete = details
      .filter((d) => d.score !== null)
      .reduce((s, d) => s + d.weight, 0),
    partial = details.reduce((s, d) => s + (d.contribution ?? 0), 0);
  return {
    version: "rac-v4.0",
    score:
      published && Math.abs(complete - 100) < 1e-8
        ? Math.round(partial * 100) / 100
        : null,
    coverage: complete,
    data_coverage: Math.round(
      (details.filter((d) => !d.missing_data).length / details.length) * 100,
    ),
    partial,
    details,
    calculated_at: at,
    notice: "Pendukung keputusan internal, bukan persetujuan bank.",
  };
}
/** State lama berisi 15 kriteria (dengan tes psikometri). Sejak 3 Des psikometri disembunyikan dan
 *  bobotnya dipindah ke Pola menabung. Fungsi ini menyesuaikan aturan tersimpan tanpa mengubah status review. */
export function upgradeRules(rules: Rule[] | undefined): Rule[] {
  if (!Array.isArray(rules) || !rules.length) return draftRules();
  const psycho = rules.find((r) => r.key === "psychometric");
  if (!psycho) return rules;
  return rules
    .filter((r) => r.key !== "psychometric")
    .map((r) => (r.key === "saving" ? { ...r, weight: Math.round((r.weight + psycho.weight) * 1000) / 1000 } : r));
}
