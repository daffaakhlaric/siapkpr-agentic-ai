// Siklus pendamping nasabah (Jennie): satu model tahap untuk semua kemampuan dan playbook.
// Fungsi murni dari data nasabah dan tanggal; tidak membaca atau menulis apa pun.
// Rancangan: docs/PROMPT-AGEN-PENDAMPING-NASABAH.md (Fase 1).
import { journeyDue } from "../agent/journey";
import { listDueActions, type Due } from "../agent/tools";
import type { AgentAction, Customer } from "../agent/types";

export const STAGES = ["prospek", "onboarding", "surat", "berjalan", "menuju_lulus", "lulus", "berhenti"] as const;
export type Stage = (typeof STAGES)[number];

export const stageLabels: Record<Stage, string> = {
  prospek: "Prospek",
  onboarding: "Onboarding",
  surat: "Surat pernyataan",
  berjalan: "Program berjalan",
  menuju_lulus: "Menuju lulus",
  lulus: "Lulus",
  berhenti: "Berhenti",
};

/** Yang dikerjakan agen di tiap tahap, untuk papan dan linimasa. */
export const stageWork: Record<Stage, string> = {
  prospek: "Menyapa, meminta izin, konsultasi awal, meminta KTP, BI Checking, kirim hasil",
  onboarding: "Meminta dokumen yang kurang dan memetakan dokumen yang masuk",
  surat: "Menyiapkan surat pernyataan, mengirim, menindaklanjuti, menerima kembali",
  berjalan: "Pengingat setoran, tagihan utang per milestone, bukti bayar, resume bulanan",
  menuju_lulus: "SLIK akhir, hitung ulang skor, paket kesiapan",
  lulus: "Ucapan dan langkah ke bank, lalu pesan otomatis berhenti",
  berhenti: "Tidak ada pesan otomatis",
};

export type StageContext = {
  /** lead_id yang membalas STOP atau dihentikan admin */
  stopped?: ReadonlySet<string>;
  /** lead_id yang kelulusannya sudah dikonfirmasi admin (Fase 5) */
  graduated?: ReadonlySet<string>;
  /** lead_id prospek (Fase 3B) yang belum punya program berjalan */
  prospects?: ReadonlySet<string>;
};

/** Surat program (Save to Own, pelunasan, Save to Own terpadu) yang belum selesai diverifikasi. */
const PROGRAM_LETTERS = new Set(["saving", "recovery", "sto"]);
const letterOpen = (c: Customer) => (c.state?.declarations ?? []).some((d) => PROGRAM_LETTERS.has(d.type) && !["verified", "superseded"].includes(d.status));

/**
 * Tahap nasabah. Urutan keputusan: berhenti, lulus, menuju lulus, surat, berjalan, onboarding.
 * Tanpa program (atau program masih draf tanpa surat) dihitung onboarding, karena di situlah dokumen ditagih.
 * `prospek` baru terisi di Fase 3B (nomor didaftarkan tim); `lulus` menunggu konfirmasi admin di Fase 5.
 */
export function stageOf(c: Customer, _today: string, ctx: StageContext = {}): Stage {
  if (ctx.stopped?.has(c.lead_id)) return "berhenti";
  const programs = c.state?.programs ?? [];
  if (programs.length && programs.every((p) => p.status === "completed")) return ctx.graduated?.has(c.lead_id) ? "lulus" : "menuju_lulus";
  if (letterOpen(c)) return "surat";
  if (programs.some((p) => p.status === "active")) return "berjalan";
  if (ctx.prospects?.has(c.lead_id)) return "prospek";
  return "onboarding";
}

export type CompanionAction = Due & { stage: Stage; /** alasan yang ditampilkan admin */ why: string };

export type NextActionsInput = {
  lastOut: Record<string, string>;
  lastIn: Record<string, string>;
  summaryDay: number;
  actions: AgentAction[];
  ctx?: StageContext;
  /** lead_id yang tidak boleh mendapat tindakan baru (hanya untuk tampilan; plan() tidak memakainya) */
  stopped?: ReadonlySet<string>;
};

/**
 * Tindakan berikutnya untuk semua nasabah. Isi, jadwal, dedupe key, dan urutannya sama persis dengan penggabungan lama
 * (kabar program, pengingat bayar, lalu urusan surat), supaya migrasi tidak menghasilkan pesan ganda atau hilang.
 * Yang ditambahkan hanya tahap dan alasan untuk admin.
 */
export function nextActions(customers: Customer[], today: string, input: NextActionsInput): CompanionAction[] {
  const live = input.stopped ? customers.filter((c) => !input.stopped!.has(c.lead_id)) : customers;
  const journey = journeyDue(live, today, input.actions);
  const dues: Due[] = [
    ...journey.filter((d) => d.capability === "program_update"),
    ...listDueActions(live, today, { lastOut: input.lastOut, lastIn: input.lastIn }, input.summaryDay),
    ...journey.filter((d) => d.capability !== "program_update"),
  ];
  const stages = new Map(live.map((c) => [c.lead_id, stageOf(c, today, input.ctx)]));
  return dues.map((d) => ({ ...d, stage: stages.get(d.lead_id) ?? "onboarding", why: d.trigger }));
}
