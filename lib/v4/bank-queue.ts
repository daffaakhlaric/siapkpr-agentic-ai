// Antrean pengajuan Bank BTN: tahap, kelas risiko, skor, titik verifikasi, kelengkapan, token, dan SLA per lead.
// Semua nilai diturunkan dari data nyata (lead, state V4, buku besar token, snapshot SkorPintar).
// Bila datanya belum ada, nilainya kosong (null / "none"), tidak dikarang.
import type { State } from "./engine";
import { completeness, initialEnrichment } from "./enrichment";
import { coverageMonths, documentGaps, documentStatus } from "./financial-documents";
import { packageCatalog, isCheckPackage, type CheckPackage, type LedgerRow } from "./check-packages";

export type StageKey = "draft" | "masuk" | "profiling" | "scoring" | "review" | "analisa";
export const stageLabels: Record<StageKey, string> = {
  draft: "Draf",
  masuk: "Pengajuan masuk",
  profiling: "Profiling berjalan",
  scoring: "Scoring",
  review: "Siap direview",
  analisa: "Analisa lanjut",
};
/** Tahap yang dihitung di kartu "Posisi pengajuan" (draf tidak termasuk). */
export const pipelineStages: StageKey[] = ["masuk", "profiling", "scoring", "review", "analisa"];

export type RiskKey = "lo" | "mid" | "hi" | "na" | "dr";
export const riskLabels: Record<RiskKey, string> = { lo: "Risiko rendah", mid: "Risiko sedang", hi: "Risiko tinggi", na: "Belum dinilai", dr: "Draf" };
/** SEMENTARA (TODO): batas kelas risiko belum ditetapkan BTN. Memakai skala skor di mockup Riwayat scoring
 *  (Baik >= 80, Cukup >= 60). Ganti dengan batas resmi lalu matikan riskBandsProvisional. */
export const riskBands = { low: 80, medium: 60 } as const;
export const riskBandsProvisional = true;
export function riskClass(score: number | null): RiskKey {
  if (score === null || !Number.isFinite(score)) return "na";
  return score >= riskBands.low ? "lo" : score >= riskBands.medium ? "mid" : "hi";
}

export type Dot = "ok" | "review" | "none";
export const dotLabels = ["Dokumen", "Telepon", "Perusahaan", "Lokasi", "SLIK"] as const;
export function verificationText(dots: Dot[]) {
  const ok = dots.filter((d) => d === "ok").length,
    review = dots.filter((d) => d === "review").length,
    none = dots.filter((d) => d === "none").length;
  if (none === dots.length) return "Belum dijalankan";
  if (none) return `${ok + review} dari ${dots.length} selesai`;
  return review ? `${ok} sesuai, ${review} telaah` : "Semua sesuai";
}

export type QueueInput = {
  lead: {
    id: string;
    name: string;
    external_id?: string | null;
    intake_status?: string | null;
    journey_status?: string | null;
    check_package?: string | null;
    project_id?: string | null;
    assigned_sales?: string | null;
    last_checked_at?: string | null;
    created_at?: string;
    updated_at: string;
  };
  state: State | null;
  ledger: LedgerRow[];
  /** kolektabilitas saat ini dan terburuk dari ringkasan kredit SkorPintar, bila sudah ada. */
  credit?: { kolektabilitas?: unknown; historical_worst_kol?: unknown } | null;
  projectName?: string | null;
  metered: boolean;
};

export type QueueRow = ReturnType<typeof queueRow>;
const kol = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/\D/g, ""));
  return Number.isFinite(n) && n >= 1 && n <= 5 ? n : null;
};
export const reference = (id: string) => "KPR-" + id.replace(/-/g, "").slice(0, 6).toUpperCase();
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/** Langkah draf (1 sampai 8) diturunkan dari data yang sudah tersimpan. */
export function draftStep(input: QueueInput) {
  const l = input.lead,
    s = input.state;
  const e = s ? initialEnrichment(s) : null,
    b = e?.borrower;
  if (!l.external_id) return 1;
  if (!["ocr_confirmed", "bi_completed", "published"].includes(l.intake_status || "")) return 2;
  if (!b?.phone && !b?.home_address) return 3;
  if (!b?.employment && b?.salary == null) return 4;
  if (e?.application === "joint" && !e.co_borrower.name) return 5;
  if (!e?.statements.length && !(s?.financial_documents || []).some((d) => d.kind === "statement")) return 6;
  if (!e?.property.name && e?.property.price == null) return 7;
  return 8;
}

export function leadCharged(ledger: LedgerRow[], leadId: string) {
  const mine = ledger.filter((r) => r.lead_id === leadId);
  return mine.filter((r) => r.reason === "package").length > mine.filter((r) => r.reason === "refund").length;
}

export function queueRow(input: QueueInput, today: string) {
  const { lead: l, state: s, ledger } = input;
  const charged = !input.metered || leadCharged(ledger, l.id);
  const latest = s?.scores.at(-1);
  const partial = latest ? (typeof latest.partial === "number" ? latest.partial : (latest.details || []).reduce((a: number, d: any) => a + (d.contribution ?? 0), 0)) : null;
  const coverage = latest ? (typeof latest.coverage === "number" ? latest.coverage : null) : null;
  const official = typeof latest?.score === "number" ? latest.score : null;
  const enrich = s ? initialEnrichment(s) : null;
  const profile = enrich ? completeness(enrich, coverageMonths(s).statement) : null;
  // Lead tanpa state V4 tetap diperiksa terhadap kebijakan dokumen bawaan (mis. rekening koran 6 bulan).
  const gaps = documentGaps(s ?? ({ profiles: [], financial_documents: [] } as unknown as State), "borrower", today);
  const docs = (s?.financial_documents || []).filter((d) => d.owner === "borrower" && d.status !== "superseded");
  const verifiedDocs = docs.filter((d) => documentStatus(d, today) === "verified").length;
  const pendingDocs = docs.filter((d) => ["pending", "uploaded", "rejected"].includes(documentStatus(d, today))).length;
  const biDone = ["bi_completed", "published"].includes(l.intake_status || "") || l.journey_status === "bi_completed" || !!l.last_checked_at;

  let stage: StageKey;
  if (!charged) stage = "draft";
  else if (!biDone) stage = "masuk";
  else if (partial !== null && latest) stage = "review";
  else if ((profile && profile.percent < 100) || gaps.length) stage = "profiling";
  else stage = "scoring";

  // Titik verifikasi: dokumen, telepon, perusahaan, lokasi, SLIK.
  const docDot: Dot = !docs.length ? "none" : verifiedDocs === docs.length && !gaps.length ? "ok" : "review";
  const phoneDot: Dot = "none"; // layanan validasi nomor HP belum tersambung
  const companyDot: Dot = "none"; // verifikasi perusahaan pemberi kerja belum tersambung
  const addressCheck = enrich?.borrower.address_check as { dummy?: boolean } | undefined;
  const locationDot: Dot = addressCheck ? "review" : "none"; // layanan alamat masih dummy: selalu perlu telaah
  const current = kol(input.credit?.kolektabilitas),
    worst = kol(input.credit?.historical_worst_kol);
  const slikDot: Dot = !biDone || current === null ? "none" : current <= 1 && (worst === null || worst <= 2) ? "ok" : "review";
  const dots: Dot[] = [docDot, phoneDot, companyDot, locationDot, slikDot];

  const docTotal = verifiedDocs + gaps.length;
  const pkg: CheckPackage | null = isCheckPackage(l.check_package) ? l.check_package : null;
  const tokens = ledger.filter((r) => r.lead_id === l.id && r.reason !== "topup").reduce((a, r) => a - r.amount, 0);
  const upgraded = ledger.some((r) => r.lead_id === l.id && r.reason === "upgrade");
  const refunded = ledger.some((r) => r.lead_id === l.id && r.reason === "refund");
  const step = stage === "draft" ? draftStep(input) : null;
  const scoreValue = official ?? partial;
  const risk: RiskKey = stage === "draft" ? "dr" : riskClass(scoreValue);

  return {
    id: l.id,
    name: l.name,
    initials: initials(l.name),
    reference: reference(l.id),
    property: enrich?.property.name || input.projectName || s?.project_label?.name || null,
    analyst: l.assigned_sales || null,
    stage,
    stageLabel: stage === "draft" ? `Draf · langkah ${step} dari 8` : stageLabels[stage],
    status:
      stage === "draft"
        ? `Disimpan ${new Date(l.updated_at).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" })}`
        : stage === "masuk"
          ? "Menunggu BI Checking"
          : stage === "profiling"
            ? pendingDocs
              ? "Verifikasi berjalan"
              : "Perlu data"
            : stage === "scoring"
              ? "Menunggu penilaian"
              : "Siap direview",
    draftStep: step,
    risk,
    riskLabel: riskLabels[risk],
    score: scoreValue === null ? null : Math.round(scoreValue * 10) / 10,
    scoreMax: official !== null ? 100 : coverage,
    scoreOfficial: official !== null,
    dots,
    verification: stage === "draft" ? "Belum dijalankan" : verificationText(dots),
    docs: { done: verifiedDocs, total: docTotal, pending: pendingDocs, pct: docTotal ? Math.round((verifiedDocs / docTotal) * 100) : 0, missing: gaps },
    profilePct: profile?.percent ?? 0,
    package: pkg,
    packageLabel: pkg ? packageCatalog[pkg].label : null,
    tokens,
    tokenNote: !pkg ? "tanpa paket" : stage === "draft" ? (refunded ? "dikembalikan, belum dijalankan" : "belum dipotong") : upgraded ? "dipotong + naik paket" : "dipotong saat dijalankan",
    // SLA belum ditetapkan BTN dan belum ada data batas waktu per pengajuan.
    sla: null as null | { hours: number; overdue: boolean },
    needsData: stage === "masuk" || (stage === "profiling" && !pendingDocs),
    verifying: pendingDocs > 0,
    action: stage === "draft" ? "Lanjutkan" : gaps.length ? "Lengkapi dokumen" : stage === "review" ? "Review" : "Buka",
    updated_at: l.updated_at,
    kolCurrent: current,
    kolWorst: worst,
  };
}

export type QueueTab = "all" | "draft" | "review" | "data" | "verif";
export const queueTabs: [QueueTab, string][] = [
  ["all", "Semua"],
  ["draft", "Draf"],
  ["review", "Siap direview"],
  ["data", "Perlu data"],
  ["verif", "Verifikasi berjalan"],
];
export function inTab(r: QueueRow, tab: QueueTab) {
  return tab === "all" || (tab === "draft" ? r.stage === "draft" : tab === "review" ? r.stage === "review" : tab === "data" ? r.needsData : r.verifying && r.stage !== "draft");
}

export function queueSummary(rows: QueueRow[]) {
  const live = rows.filter((r) => r.stage !== "draft");
  return {
    total: rows.length,
    drafts: rows.length - live.length,
    stages: pipelineStages.map((k) => ({ key: k, label: stageLabels[k], count: live.filter((r) => r.stage === k).length })),
    risk: {
      assessed: live.filter((r) => r.risk !== "na").length,
      lo: live.filter((r) => r.risk === "lo").length,
      mid: live.filter((r) => r.risk === "mid").length,
      hi: live.filter((r) => r.risk === "hi").length,
      na: live.filter((r) => r.risk === "na").length,
    },
    needDocs: live.filter((r) => r.docs.missing.length > 0).length,
    tabs: queueTabs.map(([k, label]) => ({ key: k, label, count: rows.filter((r) => inTab(r, k)).length })),
  };
}

/** Urutan default: SLA terdekat dulu. SLA belum ada datanya, jadi sementara yang terbaru diperbarui dulu. */
export function sortQueue(rows: QueueRow[]) {
  return [...rows].sort((a, b) => {
    const sa = a.sla?.hours ?? Infinity,
      sb = b.sla?.hours ?? Infinity;
    return sa - sb || b.updated_at.localeCompare(a.updated_at);
  });
}

/** Riwayat scoring satu lead: setiap perhitungan skor tersimpan, dengan selisih terhadap perhitungan sebelumnya.
 *  Nilai resmi bila model terbit dan cakupan 100; selain itu nilai indikatif (parsial dibagi cakupan). */
export function scoringEntries(lead: { id: string; name: string }, state: State | null) {
  const out: { lead_id: string; name: string; reference: string; at: string; value: number | null; official: boolean; coverage: number | null; delta: number | null; first: boolean; trigger: string; version: string }[] = [];
  let prev: number | null = null;
  (state?.scores || []).forEach((s: any, i: number) => {
    const partial = typeof s.partial === "number" ? s.partial : (s.details || []).reduce((a: number, d: any) => a + (d.contribution ?? 0), 0);
    const coverage = typeof s.coverage === "number" ? s.coverage : null;
    const value = typeof s.score === "number" ? s.score : coverage ? Math.round((partial / coverage) * 1000) / 10 : null;
    out.push({
      lead_id: lead.id,
      name: lead.name,
      reference: reference(lead.id),
      at: s.calculated_at || "",
      value,
      official: typeof s.score === "number",
      coverage,
      delta: i === 0 || value === null || prev === null ? null : Math.round((value - prev) * 10) / 10,
      first: i === 0,
      trigger: i === 0 ? "Pemeriksaan awal" : s.evidence || "Hitung ulang",
      version: s.version || "rac-v4.0",
    });
    if (value !== null) prev = value;
  });
  return out;
}
/** Kategori skor untuk riwayat (skala mockup Riwayat scoring): Baik >= 80, Cukup >= 60, Rendah. SEMENTARA, sama dengan riskBands. */
export const scoreBand = (v: number | null) => (v === null ? null : v >= riskBands.low ? "Baik" : v >= riskBands.medium ? "Cukup" : "Rendah");
/** Pola pekerjaan portofolio dari profil (status pekerjaan). */
export function employmentMix(states: (State | null)[]) {
  const counts = { permanent: 0, contract: 0, business: 0, unknown: 0 };
  for (const s of states) {
    const t = s ? (initialEnrichment(s).borrower.employee_type as string | undefined) : undefined;
    if (t === "permanent" || t === "contract" || t === "business") counts[t]++;
    else counts.unknown++;
  }
  return counts;
}

/** Penanda peringatan selesai disimpan sebagai catatan lead (note-add) supaya tercatat di audit. */
export const alertDoneTag = (code: string) => `[peringatan-selesai:${code}]`;
export type BankAlertRow = { id: string; name: string; code: string; label: string; detail: string; severity: "hi" | "mid" | "info"; source: string; done: boolean };
/** Daftar peringatan dini dengan tingkat (Tinggi/Sedang/Info) dari aturan kelengkapan/skor dan kolektabilitas SLIK. */
export function alertList(
  warnings: { id: string; name: string; code: string; label: string; detail: string }[],
  rows: { id: string; name: string; kolCurrent: number | null; kolWorst: number | null }[],
  notes: Map<string, string[]>,
): BankAlertRow[] {
  const sev = (code: string): BankAlertRow["severity"] => (code === "low_score" || code === "kol" ? "hi" : code === "no_score" ? "info" : "mid");
  const src = (code: string) => (code === "kol" ? "SLIK" : code === "no_score" || code === "low_score" ? "Scoring" : "Data lead");
  const out: BankAlertRow[] = warnings.map((w) => ({ ...w, severity: sev(w.code), source: src(w.code), done: false }));
  for (const r of rows)
    if (r.kolCurrent !== null && r.kolCurrent > 1)
      out.push({ id: r.id, name: r.name, code: "kol", label: `Kolektabilitas Kol ${r.kolCurrent}`, detail: `Kolektabilitas saat ini Kol ${r.kolCurrent}${r.kolWorst ? `, terburuk Kol ${r.kolWorst}` : ""}.`, severity: "hi", source: "SLIK", done: false });
  for (const a of out) a.done = (notes.get(a.id) || []).some((t) => t.includes(alertDoneTag(a.code)));
  const order = { hi: 0, mid: 1, info: 2 } as const;
  return out.sort((a, b) => Number(a.done) - Number(b.done) || order[a.severity] - order[b.severity]);
}
