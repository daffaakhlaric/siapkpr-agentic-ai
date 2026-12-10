export type LeadRow = {
  id: string;
  name: string;
  rac_score: number | null;
  readiness: number | null;
  last_checked_at: string | null;
  next_action: string | null;
  journey_status?: string;
  updated_at: string;
};
/** Ambang peringatan dini. Berasal dari data lead yang ada, bukan model risiko kredit. */
export const alertRules = { staleDays: 30, lowReadiness: 50, lowScore: 40 };
export type Alert = { id: string; name: string; code: "no_score" | "stale" | "low_readiness" | "low_score"; label: string; detail: string };

const DAY = 86_400_000;
const days = (iso: string, now: Date) => Math.floor((now.getTime() - new Date(iso).getTime()) / DAY);

/** Riwayat scoring: lead yang pernah dinilai, terbaru dulu. */
export function scoringHistory(leads: LeadRow[], opts: { min?: number; max?: number; query?: string } = {}) {
  const q = (opts.query || "").trim().toLowerCase();
  return leads
    .filter((l) => l.rac_score !== null && !!l.last_checked_at)
    .filter((l) => (opts.min === undefined || l.rac_score! >= opts.min) && (opts.max === undefined || l.rac_score! <= opts.max))
    .filter((l) => !q || l.name.toLowerCase().includes(q))
    .sort((a, b) => b.last_checked_at!.localeCompare(a.last_checked_at!));
}

/** Peringatan dini dari kelengkapan dan kesegaran data. Satu lead bisa punya beberapa peringatan. */
export function earlyWarnings(leads: LeadRow[], now = new Date(), rules = alertRules): Alert[] {
  const out: Alert[] = [];
  for (const l of leads) {
    const a = (code: Alert["code"], label: string, detail: string) => out.push({ id: l.id, name: l.name, code, label, detail });
    if (l.rac_score === null) a("no_score", "Belum ada skor RAC", "Lengkapi data lalu jalankan penilaian.");
    else {
      if (l.rac_score < rules.lowScore) a("low_score", "Skor RAC rendah", `Skor ${l.rac_score}, di bawah ${rules.lowScore}.`);
      if (l.last_checked_at && days(l.last_checked_at, now) > rules.staleDays)
        a("stale", "Data penilaian lama", `Terakhir dicek ${days(l.last_checked_at, now)} hari lalu.`);
    }
    if (l.readiness !== null && l.readiness < rules.lowReadiness)
      a("low_readiness", "Kelengkapan rendah", `Kelengkapan ${l.readiness}%, di bawah ${rules.lowReadiness}%.`);
  }
  return out;
}

/** Daftar VVIP. Keputusan BTN: SEMUA nasabah BTN otomatis VVIP (penanganan khusus dan maintenance).
 *  Tidak ada penanda dan tidak ada kriteria skor. Daftar = seluruh nasabah, bisa dicari dan diurutkan. */
export type CustomerSort = "name" | "score" | "checked";
export function customerList(leads: LeadRow[], opts: { query?: string; sort?: CustomerSort } = {}) {
  const q = (opts.query || "").trim().toLowerCase();
  const rows = leads.filter((l) => !q || l.name.toLowerCase().includes(q));
  const sort = opts.sort || "name";
  return [...rows].sort((a, b) =>
    sort === "score"
      ? (b.rac_score ?? -1) - (a.rac_score ?? -1) || a.name.localeCompare(b.name)
      : sort === "checked"
        ? (b.last_checked_at || "").localeCompare(a.last_checked_at || "") || a.name.localeCompare(b.name)
        : a.name.localeCompare(b.name, "id"),
  );
}

const buckets = [["0 sampai 39", 0, 39], ["40 sampai 69", 40, 69], ["70 sampai 84", 70, 84], ["85 sampai 100", 85, 100]] as const;
/** Ringkasan portofolio dari data lead. Hitungan biasa, bukan model AI. */
export function portfolioInsights(leads: LeadRow[], now = new Date()) {
  const scored = leads.filter((l) => l.rac_score !== null);
  const avg = (v: number[]) => (v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null);
  const warnings = earlyWarnings(leads, now);
  const byCode = (c: Alert["code"]) => new Set(warnings.filter((w) => w.code === c).map((w) => w.id)).size;
  const actions = new Map<string, number>();
  for (const l of leads) if (l.next_action) actions.set(l.next_action, (actions.get(l.next_action) || 0) + 1);
  const out = {
    total: leads.length,
    scored: scored.length,
    averageScore: avg(scored.map((l) => l.rac_score!)),
    averageReadiness: avg(leads.filter((l) => l.readiness !== null).map((l) => l.readiness!)),
    distribution: buckets.map(([label, lo, hi]) => ({ label, count: scored.filter((l) => l.rac_score! >= lo && l.rac_score! <= hi).length })),
    topActions: [...actions].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([action, count]) => ({ action, count })),
    noScore: byCode("no_score"),
    stale: byCode("stale"),
    lowScore: byCode("low_score"),
    lowReadiness: byCode("low_readiness"),
    sentences: [] as string[],
  };
  if (out.total === 0) return out;
  if (out.noScore) out.sentences.push(`${out.noScore} dari ${out.total} nasabah belum punya skor RAC.`);
  if (out.stale) out.sentences.push(`${out.stale} nasabah penilaiannya lebih dari ${alertRules.staleDays} hari. Jalankan ulang sebelum diproses.`);
  if (out.lowReadiness) out.sentences.push(`${out.lowReadiness} nasabah kelengkapan datanya di bawah ${alertRules.lowReadiness}%.`);
  if (out.topActions[0]) out.sentences.push(`Langkah berikutnya paling banyak: ${out.topActions[0].action} (${out.topActions[0].count} nasabah).`);
  return out;
}
