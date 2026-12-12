// Tahap nasabah di Inbox: "sampai mana prosesnya" dalam bahasa admin. Murni dari data yang sudah ada
// (siklus pendamping, tonggak prospek, persetujuan); tidak membaca atau menulis apa pun.
import type { Consent } from "../agent/types";
import type { FunnelStep, Prospect } from "./prospect";
import type { Stage } from "./lifecycle";

// Salinan FUNNEL dan labelnya dari prospect.ts: berkas itu menarik kode server, sedangkan Inbox (klien) memakai berkas ini.
// tests/inbox-stage.test.ts memastikan keduanya tidak melenceng.
export const FUNNEL_STEPS = ["registered_at", "consented_at", "ktp_at", "slik_at", "data_at", "letter_at", "program_at"] as const satisfies readonly FunnelStep[];
export const FUNNEL_STEP_LABEL: Record<FunnelStep, string> = { registered_at: "Didaftarkan", consented_at: "Setuju dihubungi", ktp_at: "KTP diterima", slik_at: "SLIK selesai", data_at: "Data lengkap", letter_at: "Surat siap", program_at: "Program aktif" };

export const INBOX_STAGES = ["prospek", "ktp", "slik", "data", "surat", "jalan", "lulus", "berhenti"] as const;
export type InboxStage = (typeof INBOX_STAGES)[number];
export const inboxStageLabels: Record<InboxStage, string> = {
  prospek: "Prospek",
  ktp: "Menunggu KTP",
  slik: "SLIK diproses",
  data: "Lengkapi data",
  surat: "Surat pernyataan",
  jalan: "Program berjalan",
  lulus: "Menuju lulus",
  berhenti: "Berhenti",
};

/** Berapa langkah corong (FUNNEL) yang sudah lewat untuk nasabah yang bukan prospek terdaftar. */
const DONE_FOR_STAGE: Record<InboxStage, number> = { prospek: 1, ktp: 2, slik: 3, data: 4, surat: 5, jalan: 7, lulus: 7, berhenti: 0 };

/**
 * Tahap Inbox. Tahap siklus (surat, program berjalan, lulus, berhenti) menang; selebihnya dari tonggak prospek,
 * dan nasabah yang bukan prospek dianggap sedang melengkapi data (di situ dokumen ditagih).
 */
export function inboxStage(lifecycle: Stage, prospect: Prospect | null | undefined, consent: Consent | null | undefined): InboxStage {
  if (lifecycle === "berhenti" || consent?.opted_out_at || prospect?.status === "berhenti") return "berhenti";
  if (lifecycle === "menuju_lulus" || lifecycle === "lulus") return "lulus";
  if (lifecycle === "berjalan") return "jalan";
  if (lifecycle === "surat") return "surat";
  if (!prospect) return "data";
  const f = prospect.funnel;
  if (f.program_at) return "jalan";
  if (f.letter_at || f.data_at) return "surat";
  if (f.slik_at) return "data";
  if (f.ktp_at) return "slik";
  if (f.consented_at) return "ktp";
  return "prospek";
}

export type JourneyStep = { key: FunnelStep; label: string; state: "done" | "current" | "todo"; at: string | null };
/** Perjalanan nasabah dari tonggak prospek; tanpa data prospek, diturunkan dari tahapnya. */
export function journeySteps(stage: InboxStage, prospect: Prospect | null | undefined): JourneyStep[] {
  const done = prospect ? FUNNEL_STEPS.filter((k) => !!prospect.funnel[k]).length : DONE_FOR_STAGE[stage];
  return FUNNEL_STEPS.map((key, i) => ({
    key,
    label: FUNNEL_STEP_LABEL[key],
    state: i < done ? "done" : i === done && stage !== "berhenti" ? "current" : "todo",
    at: prospect?.funnel[key] ?? null,
  }));
}
