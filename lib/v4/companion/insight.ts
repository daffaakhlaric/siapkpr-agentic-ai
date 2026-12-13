// Insight Jennie (hanya baca): laporan harian, rencana per nasabah, median waktu balas, dan koreksi admin terbaru.
// Fungsi murni: semua data datang dari argumen. Tidak ada angka yang dikarang; yang belum tercatat bernilai null.
import { inboxStageLabels, type InboxStage } from "./inbox-stage";
import { shortStep } from "./customer-table";
import type { AgentAction, Customer, Message } from "../agent/types";

const DAY = 86_400_000;
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)] : null);

/** Sasaran tiap tahap: aturan tetap, bukan hasil model. */
export const STAGE_TARGET: Record<InboxStage, string> = {
  prospek: "KTP diterima dan persetujuan dihubungi tercatat",
  ktp: "KTP terbaca, dikonfirmasi nasabah, dan SLIK dijalankan",
  slik: "Hasil SLIK dikirim dan jalur program dipilih",
  data: "Data profil dan dokumen pendukung lengkap",
  surat: "Surat pernyataan ditandatangani nasabah",
  jalan: "Program berjalan dengan setoran tepat waktu",
  lulus: "Lulus program dan siap diajukan ke bank",
  berhenti: "Nasabah berhenti dihubungi",
};
const PROGRESS: Record<InboxStage, number> = { prospek: 0, ktp: 1, slik: 2, data: 3, surat: 4, jalan: 5, lulus: 6, berhenti: -1 };

export type PlanRow = {
  lead_id: string; name: string; stage: InboxStage; stage_label: string;
  status: "ok" | "attention" | "slow"; status_label: string;
  next: { when: string; text: string } | null;
  target: string;
  done: { at: string; text: string }[];
  todo: { when: string | null; text: string }[];
  why: string; needs: string[];
};

export type PlanInput = {
  customers: Customer[];
  stages: Record<string, InboxStage>;
  handlers: Record<string, string>;
  planned: { lead_id: string; trigger: string }[];
  actions: AgentAction[];
  risk: Record<string, { level: "Sedang" | "Tinggi"; reasons: string[] }>;
  steps: (c: Customer) => string[];
  docsByLead: Record<string, number>;
  biWaiting: Set<string>;
  limit?: number;
};

export function buildPlans(i: PlanInput): PlanRow[] {
  const rows = i.customers.filter((c) => i.stages[c.lead_id] && i.stages[c.lead_id] !== "berhenti").map((c): PlanRow & { _today: number } => {
    const id = c.lead_id, stage = i.stages[id];
    const mine = i.actions.filter((a) => a.lead_id === id);
    const esc = mine.find((a) => a.kind === "escalation" && ["diusulkan", "ditahan", "disetujui"].includes(a.status));
    const todayItems = i.planned.filter((p) => p.lead_id === id).map((p) => ({ when: "Hari ini" as string | null, text: p.trigger }));
    const seen = new Set(todayItems.map((t) => t.text.toLowerCase()));
    const steps = i.steps(c).map((s) => shortStep(s, 96)).filter((s): s is string => !!s && !seen.has(s.toLowerCase())).map((text) => ({ when: null as string | null, text }));
    const todo = [...todayItems, ...steps].slice(0, 4);
    const needs: string[] = [];
    if (esc?.reason) needs.push(esc.reason.replace(/\.$/, ""));
    if (i.biWaiting.has(id)) needs.push("Jalankan BI Checking (butuh satu klik Anda)");
    if (i.docsByLead[id]) needs.push(`Periksa ${i.docsByLead[id]} berkas di Dokumen masuk`);
    const risk = i.risk[id];
    const attention = i.handlers[id] === "escalated" || !!esc || i.biWaiting.has(id) || !!i.docsByLead[id];
    const status = attention ? "attention" : risk ? "slow" : "ok";
    const why = esc?.reason ? `Menunggu Anda: ${esc.reason.replace(/\.$/, "")}.`
      : status === "attention" && needs.length ? `Menunggu Anda: ${needs[0].charAt(0).toLowerCase()}${needs[0].slice(1)}.`
      : risk ? `Berisiko tertinggal: ${risk.reasons[0] ?? "pola respons melambat"}.`
      : todo[0] ? `Tahap ${inboxStageLabels[stage]}: langkah berikutnya mengikuti urutan proses, yaitu ${todo[0].text.charAt(0).toLowerCase()}${todo[0].text.slice(1)}.`
      : `Tahap ${inboxStageLabels[stage]}: menunggu respons nasabah.`;
    const done = mine.filter((a) => a.sent_at).sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at))).slice(0, 4).map((a) => ({ at: a.sent_at!, text: a.trigger || a.kind }));
    return {
      lead_id: id, name: c.name, stage, stage_label: inboxStageLabels[stage],
      status, status_label: status === "attention" ? "Perlu Anda" : status === "slow" ? "Lambat" : "Sesuai rencana",
      next: todo[0] ? { when: todo[0].when ?? "Berikutnya", text: todo[0].text } : null,
      target: STAGE_TARGET[stage], done, todo, why, needs, _today: todayItems.length,
    };
  });
  const rank = { attention: 0, slow: 1, ok: 2 } as const;
  rows.sort((a, b) => rank[a.status] - rank[b.status] || b._today - a._today || PROGRESS[b.stage] - PROGRESS[a.stage] || a.name.localeCompare(b.name, "id"));
  return rows.slice(0, i.limit ?? 100).map(({ _today, ...r }) => r);
}

export type Report = { since: string; replied: number; docsMapped: number; attention: number; slow: number; silentProspects: number; customers: number };
/** Laporan 24 jam terakhir. */
export function buildReport(i: { messages: Message[]; actions: AgentAction[]; plans: PlanRow[]; silentProspects: number; now: Date }): Report {
  const since = new Date(i.now.getTime() - DAY).toISOString();
  return {
    since,
    replied: i.messages.filter((m) => m.direction === "out" && m.author === "agent" && m.at >= since).length,
    docsMapped: i.actions.filter((a) => a.kind === ("doc_route" as AgentAction["kind"]) && a.data.state === "dipetakan" && a.created_at >= since).length,
    attention: i.plans.filter((p) => p.status === "attention").length,
    slow: i.plans.filter((p) => p.status === "slow").length,
    silentProspects: i.silentProspects,
    customers: i.plans.length,
  };
}

/** Median menit dari pesan masuk nasabah sampai pesan keluar berikutnya (maksimal 24 jam), 30 hari terakhir. */
export function replyMedian(messages: Message[], now: Date, days = 30): { minutes: number | null; n: number } {
  const since = now.getTime() - days * DAY;
  const by = new Map<string, Message[]>();
  for (const m of messages) (by.get(m.lead_id) ?? by.set(m.lead_id, []).get(m.lead_id)!).push(m);
  const gaps: number[] = [];
  for (const list of by.values()) {
    list.sort((a, b) => a.at.localeCompare(b.at));
    for (let k = 0; k < list.length; k++) {
      const m = list[k];
      if (m.direction !== "in" || Date.parse(m.at) < since) continue;
      // Pesan masuk beruntun dihitung dari yang pertama saja.
      if (k > 0 && list[k - 1].direction === "in") continue;
      const out = list.slice(k + 1).find((x) => x.direction === "out");
      const gap = out ? Date.parse(out.at) - Date.parse(m.at) : null;
      if (gap !== null && gap >= 0 && gap <= DAY) gaps.push(gap);
    }
  }
  const med = median(gaps);
  return { minutes: med === null ? null : Math.round((med / 60_000) * 10) / 10, n: gaps.length };
}

const CORR_TAG: Record<string, string> = { doc_route: "Dokumen", conversation: "Percakapan", answer_question: "Percakapan" };
export type Correction = { at: string; text: string; tag: string };
/** Koreksi admin atas kerja agen: jawaban yang diubah, hasil audit sampel yang tidak tepat, dan saran pemetaan yang ditolak. */
export function recentCorrections(actions: AgentAction[], limit = 5): Correction[] {
  const out: Correction[] = [];
  for (const a of actions) {
    const at = a.sent_at ?? a.created_at;
    const tag = CORR_TAG[a.kind] ?? "Pesan";
    if (typeof a.data.correction === "string" && a.data.correction.trim()) out.push({ at, tag, text: `Jawaban diubah admin: ${a.data.correction.trim().slice(0, 140)}` });
    else if (a.data.audit_result === "kurang_tepat" || a.data.audit_result === "pelanggaran") out.push({ at, tag, text: `Audit sampel menilai ${a.data.audit_result === "pelanggaran" ? "pelanggaran" : "kurang tepat"}: ${(a.body ?? a.trigger).slice(0, 120)}` });
    else if (a.kind === ("doc_route" as AgentAction["kind"]) && a.data.admin && a.data.admin_accepted === false) out.push({ at, tag: "Dokumen", text: "Saran pemetaan dokumen diubah admin sebelum disimpan." });
  }
  return out.sort((x, y) => y.at.localeCompare(x.at)).slice(0, limit);
}
