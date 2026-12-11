// Pagar biaya dan pelaksana BI Checking (berbayar) untuk agen pendamping (Fase 3B/5).
// Semua jalur (KTP baru, cek ulang SLIK, klik admin) lewat executeBiCheck, jadi pagarnya hanya ada di satu tempat.
// Sakelar autoBi.enabled MATI secara bawaan: tanpa itu agen menyiapkan semuanya lalu menunggu satu klik admin.
import { wibDate } from "../agent/policy";
import type { AgentStore } from "../agent/store";
import type { Settings } from "../agent/types";

export type BiRunRow = { lead_id: string; status: string; created_at: string };
/** Pelaksana langkah SkorPintar. Implementasi nyata: lib/v4/agent/bi-runner.ts (memakai lib/v2/intake.ts yang sama dengan route admin). */
export interface BiRunner {
  /** unggah KTP lalu baca OCR; hasilnya untuk dikonfirmasi nasabah (NIK hanya 4 digit akhir) */
  upload(leadId: string, path: string, key: string): Promise<{ runId: string; name: string | null; dob: string | null; nik4: string | null }>;
  confirm(leadId: string, runId: string, key: string): Promise<void>;
  /** BI Checking berbayar + simpan hasil kredit. "uncertain" tidak boleh diulang otomatis. */
  check(leadId: string, o: { recheck: boolean; key: string }): Promise<{ status: "ok" | "failed" | "uncertain"; message?: string }>;
  runs(sinceIso: string): Promise<BiRunRow[]>;
  /** catat persetujuan dari pemberitahuan + KTP (bukti audit) */
  recordConsent(leadId: string, evidence: Record<string, unknown>, expiresAt: string): Promise<void>;
}

export const MIN_DAYS_BETWEEN = 30;
const COUNTED = ["processing", "succeeded", "uncertain"];
const DAY = 86_400_000;

export type Gate = { ok: boolean; blockers: string[] };
/**
 * Pagar sebelum setiap BI Checking. `explicit` = admin menekan tombol (kuota otomatis dilewati, jarak 30 hari tidak).
 * Hasil "uncertain" dan "processing" ikut dihitung supaya tidak ada pengeluaran ganda yang tidak terlihat.
 */
export function biGate(autoBi: Settings["autoBi"] | undefined, runs: BiRunRow[], leadId: string, now: Date, o: { explicit: boolean }): Gate {
  const blockers: string[] = [];
  const counted = runs.filter((r) => COUNTED.includes(r.status));
  const last = counted.filter((r) => r.lead_id === leadId).map((r) => r.created_at).sort().at(-1);
  if (last && now.getTime() - Date.parse(last) < MIN_DAYS_BETWEEN * DAY) blockers.push("Kurang dari 30 hari sejak BI Checking terakhir nasabah ini.");
  if (!o.explicit) {
    if (!autoBi?.enabled) blockers.push("BI Checking otomatis dimatikan.");
    const day = counted.filter((r) => wibDate(new Date(r.created_at)) === wibDate(now)).length;
    const month = counted.filter((r) => wibDate(new Date(r.created_at)).slice(0, 7) === wibDate(now).slice(0, 7)).length;
    if (!autoBi || day >= autoBi.perDay) blockers.push("Batas harian BI Checking otomatis tercapai.");
    if (!autoBi || month >= autoBi.perMonth) blockers.push("Batas bulanan BI Checking otomatis tercapai.");
  }
  return { ok: blockers.length === 0, blockers };
}

export type CheckOutcome = { status: "ok" | "failed" | "uncertain" | "blocked"; blockers?: string[]; message?: string };
/** Satu-satunya pintu BI Checking dari sisi agen. Tidak pernah mengulang hasil yang belum pasti. */
export async function executeBiCheck(store: AgentStore, bi: BiRunner, leadId: string, o: { explicit: boolean; recheck: boolean; key: string; actor: string }, now: Date): Promise<CheckOutcome> {
  const settings = await store.settings();
  const gate = biGate(settings.autoBi, await bi.runs(new Date(now.getTime() - 35 * DAY).toISOString()), leadId, now, { explicit: o.explicit });
  if (!gate.ok) return { status: "blocked", blockers: gate.blockers };
  const r = await bi.check(leadId, { recheck: o.recheck, key: o.key });
  await store.audit({ actor: o.actor, lead_id: leadId, action_id: null, kind: "bi_check", body: null, reason: o.explicit ? "klik admin" : "otomatis", result: r.status });
  return r;
}
