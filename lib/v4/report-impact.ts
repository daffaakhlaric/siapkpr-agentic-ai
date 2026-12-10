// Kartu "Dampak otomasi": hanya dari log agen (agent_action, wa_message, agent_proof). Ukuran tanpa data bernilai null.
import { depositDues, wibDay, type ReportLead } from "./report-analytics";

export type ImpactAction = { lead_id: string | null; kind: string; status: string; recipient: string; sent_at: string | null; approved: boolean };
export type ImpactMessage = { lead_id: string; direction: string; at: string };
export type ImpactProof = { lead_id: string; status: string; received_at: string };

const percent = (part: number, all: number) => (all ? Math.round((part / all) * 100) : null);

export function automationImpact(input: { leads: Pick<ReportLead, "id" | "state">[]; actions: ImpactAction[]; messages: ImpactMessage[]; proofs: ImpactProof[]; firstSentAt: string | null; range: { from: string; to: string }; today: string; minutesPerAction: number }) {
  const ids = new Set(input.leads.map((l) => l.id));
  const within = (iso: string) => {
    const d = wibDay(iso);
    return d >= input.range.from && d <= input.range.to;
  };
  const sent = input.actions.filter((a) => a.lead_id && ids.has(a.lead_id) && a.recipient === "customer" && a.kind !== "manual" && a.status === "terkirim" && a.sent_at && within(a.sent_at));
  const received = input.messages.filter((m) => ids.has(m.lead_id) && m.direction === "in");
  const replied = sent.filter((a) => received.some((m) => m.lead_id === a.lead_id && m.at > a.sent_at!)).length;
  const proofs = input.proofs.filter((p) => ids.has(p.lead_id) && p.status !== "ulang" && within(p.received_at));
  const auto = proofs.filter((p) => p.status === "otomatis").length;
  // Otomatis = terkirim tanpa persetujuan manual, ditambah bukti yang divalidasi sendiri.
  const automatic = sent.filter((a) => !a.approved).length + auto;

  const dues = input.leads.flatMap((l) => depositDues(l.state, input.today));
  const since = input.firstSentAt ? wibDay(input.firstSentAt) : null;
  const rate = (rows: { onTime: boolean }[]) => percent(rows.filter((r) => r.onTime).length, rows.length);
  const current = rate(dues.filter((d) => d.due >= input.range.from && d.due <= input.range.to));
  const before = since ? rate(dues.filter((d) => d.due < since)) : null;
  const after = since ? rate(dues.filter((d) => d.due >= since)) : null;

  // Waktu dari pesan masuk sampai balasan pertama (agen atau admin) ke nasabah yang sama.
  const waits: number[] = [];
  const byLead = new Map<string, ImpactMessage[]>();
  for (const m of input.messages) if (ids.has(m.lead_id)) byLead.set(m.lead_id, [...(byLead.get(m.lead_id) ?? []), m]);
  for (const list of byLead.values()) {
    list.sort((a, b) => a.at.localeCompare(b.at));
    let asked: string | null = null;
    for (const m of list) {
      if (m.direction === "in") asked ??= m.at;
      else if (asked) {
        if (within(asked)) waits.push((Date.parse(m.at) - Date.parse(asked)) / 3_600_000);
        asked = null;
      }
    }
  }
  return {
    automatic,
    hoursSaved: Math.round(((automatic * input.minutesPerAction) / 60) * 10) / 10,
    minutesPerAction: input.minutesPerAction,
    sent: sent.length,
    replyRate: percent(replied, sent.length),
    autoProofRate: percent(auto, proofs.length),
    onTime: current,
    onTimeDelta: before === null || after === null ? null : after - before,
    responseHours: waits.length ? Math.round((waits.reduce((a, n) => a + n, 0) / waits.length) * 10) / 10 : null,
  };
}
export type Impact = ReturnType<typeof automationImpact>;
