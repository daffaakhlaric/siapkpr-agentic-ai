// Otonomi bertingkat per kemampuan (Fase 3D). Level naik dan turun otomatis menurut data, dibatasi level maksimum per kemampuan.
// 0 bayangan, 1 usulan, 2 otomatis dengan audit sampel 10%, 3 otomatis penuh dengan audit sampel 2%.
// Catatan: level tercatat dan tampil di Kinerja; penegakan di pengiriman mengikuti keputusan 10 Des (tanpa antrean persetujuan), jadi
// level 0/1 belum menahan pesan. Yang dijalankan: perhitungan naik/turun, batas maksimum, audit sampel, dan pemberitahuan admin.
import type { AgentAction, Capability } from "../agent/types";

export type Level = 0 | 1 | 2 | 3;
export const levelLabels: Record<Level, string> = { 0: "Bayangan", 1: "Usulan", 2: "Otomatis + audit 10%", 3: "Otomatis penuh + audit 2%" };
export const SAMPLE_RATE: Record<Level, number> = { 0: 0, 1: 0, 2: 0.1, 3: 0.02 };

/** Level maksimum yang tidak bisa dilewati walau metrik bagus. */
export const LEVEL_CAPS: Partial<Record<Capability, Level>> = {
  saving_reminder: 3, monthly_summary: 3, milestone_reminder: 3, answer_question: 3, program_update: 3,
  signature_request: 2, rescore_news: 2, score_explain: 2, readiness_pack: 2,
  consent_renewal: 1, relief_request: 1, late_risk: 1,
};
export const capFor = (kind: string): Level => LEVEL_CAPS[kind as Capability] ?? 1;

export type Stats = { events: number; reviewed: number; corrected: number; violations: number; complaints: number; sampled: number; sampleBad: number };
/** enforce: level benar-benar menahan pesan (level 0 bayangan, 1 menunggu klik admin). Menyala hanya setelah level diturunkan otomatis atau dikunci pemilik; level awal tidak mengubah perilaku. */
export type LevelState = { level: Level; lock?: Level; changed_at: string; why: string; enforce?: boolean };

const DAY = 86_400_000;
/** Deterministik: satu tindakan selalu masuk atau tidak masuk sampel, supaya hasilnya tidak berubah tiap dihitung. */
export function hashFraction(id: string): number {
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967296;
}

export function capabilityStats(actions: AgentAction[], kind: string, now: Date, days = 14): Stats {
  const since = now.getTime() - days * DAY;
  const sent = actions.filter((a) => a.kind === kind && a.recipient === "customer" && a.sent_at && Date.parse(a.sent_at) >= since);
  const complaintLeads = new Set(actions.filter((a) => a.kind === "escalation" && a.trigger === "Keluhan nasabah." && Date.parse(a.created_at) >= since).map((a) => a.lead_id));
  const sampled = sent.filter((a) => typeof a.data.audit_result === "string");
  return {
    events: sent.length,
    reviewed: sent.filter((a) => a.data.approved || typeof a.data.correction === "string" || typeof a.data.audit_result === "string").length,
    corrected: sent.filter((a) => typeof a.data.correction === "string").length,
    violations: sent.filter((a) => a.data.violation === true || a.data.audit_result === "pelanggaran").length,
    complaints: sent.filter((a) => complaintLeads.has(a.lead_id)).length,
    sampled: sampled.length,
    sampleBad: sampled.filter((a) => a.data.audit_result !== "ok").length,
  };
}

export const accuracy = (s: Stats) => (s.reviewed ? Math.round(((s.reviewed - s.corrected - s.sampleBad) / s.reviewed) * 1000) / 10 : null);

/** Keputusan naik atau turun satu level. cap = batas kemampuan; lock = batas yang dikunci pemilik. */
export function evaluateLevel(s: Stats, current: Level, cap: Level, lock?: Level): { level: Level; change: "naik" | "turun" | "tetap"; why: string } {
  const max = Math.min(cap, lock ?? 3) as Level;
  const acc = accuracy(s);
  if (current > max) return { level: max, change: "turun", why: `Melebihi batas maksimum ${max}.` };
  const sampleAcc = s.sampled ? ((s.sampled - s.sampleBad) / s.sampled) * 100 : null;
  if (current > 0 && (s.violations > 0 || s.complaints > 0 || (sampleAcc !== null && sampleAcc < 90)))
    return { level: (current - 1) as Level, change: "turun", why: s.violations ? "Ada pelanggaran yang lolos ke nasabah." : s.complaints ? "Ada keluhan terkait." : "Akurasi sampel di bawah 90%." };
  if (current < max && s.events >= 50 && acc !== null && acc >= 95 && s.violations === 0 && s.complaints === 0)
    return { level: (current + 1) as Level, change: "naik", why: `${s.events} kejadian, akurasi ${acc}%, tanpa pelanggaran atau keluhan.` };
  return { level: current, change: "tetap", why: "" };
}

/** Level awal mengikuti perilaku sekarang: otomatis = 2, usulan = 1, mati = 0, dibatasi kemampuan. */
export const initialLevel = (kind: string, autonomy: "otomatis" | "usulan" | "mati"): Level => Math.min(capFor(kind), autonomy === "otomatis" ? 2 : autonomy === "usulan" ? 1 : 0) as Level;

/** Tindakan terkirim 7 hari terakhir yang masuk sampel audit, menurut level kemampuannya dan belum ditinjau. */
export function auditSample(actions: AgentAction[], levels: Record<string, LevelState>, now: Date) {
  const since = now.getTime() - 7 * DAY;
  return actions.filter((a) => {
    if (a.recipient !== "customer" || !a.sent_at || Date.parse(a.sent_at) < since || typeof a.data.audit_result === "string") return false;
    const lvl = (levels[a.kind]?.level ?? 0) as Level;
    return SAMPLE_RATE[lvl] > 0 && hashFraction(a.id) < SAMPLE_RATE[lvl];
  });
}
