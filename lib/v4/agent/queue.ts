// Menulis dan mengubah antrean tindakan agen; setiap perubahan masuk audit.
import { checkMessage, defaultTemplates, render, type TemplateCode, type Vars } from "./text";
import type { AgentStore } from "./store";
import type { AgentAction, NewAction } from "./types";

export const log = (store: AgentStore, a: Pick<AgentAction, "id" | "lead_id" | "kind" | "body" | "reason">, result: string, actor = "agen") =>
  store.audit({ actor, lead_id: a.lead_id, action_id: a.id, kind: a.kind, body: a.body, reason: a.reason, result });

export async function change(store: AgentStore, a: AgentAction, patch: Partial<AgentAction>, actor = "agen") {
  await store.updateAction(a.id, patch);
  Object.assign(a, patch);
  await log(store, a, a.status, actor);
}

/**
 * Keputusan pemilik 10 Des 2026: agen sepenuhnya otonom, tanpa antrean persetujuan.
 * Usulan ke nasabah atau ke admin langsung disetujui; persetujuan langkah playbook (mis. paket ke bank) langsung selesai,
 * sehingga alur lanjut ke tugas admin. Eskalasi ("ditahan") tidak tersentuh: keluhan dan keringanan tetap ditangani manusia.
 */
export function autoApprove<T extends { status: AgentAction["status"]; kind: string; autonomy: AgentAction["autonomy"]; reason: string | null; data?: Record<string, unknown> }>(a: T): T {
  if (a.status !== "diusulkan" || a.data?.level_hold) return a;
  if (a.kind === "playbook_approval") return { ...a, status: "selesai", autonomy: "otomatis", reason: `${a.reason ? a.reason + ". " : ""}Disetujui otomatis (tanpa antrean persetujuan).` };
  return { ...a, status: "disetujui", autonomy: "otomatis" };
}

/** Menulis satu tindakan ke antrean; null bila sudah pernah dibuat. */
export async function queueMessage(store: AgentStore, action: NewAction, now: Date, actor = "agen") {
  action = autoApprove(action);
  // Mode bayangan: pesan otomatis ke nasabah hanya dicatat, tidak masuk antrean kirim maupun persetujuan.
  if (action.recipient === "customer" && action.kind !== "manual" && action.kind !== "test") {
    const { mode } = await store.settings();
    // Kunci diberi akhiran supaya percobaan tidak membuat pesan aslinya dianggap sudah pernah dibuat.
    if (mode !== "normal" && !action.dedupe_key.endsWith("~sim")) action = { ...action, dedupe_key: action.dedupe_key + "~sim" };
    if (mode === "bayangan") action = { ...action, status: "selesai", reason: "Mode bayangan: tidak dikirim, hanya dicatat.", data: { ...action.data, shadow: true } };
  }
  const row = await store.insertAction(action, now);
  if (row) await log(store, row, row.status, actor);
  return row;
}

/** Templat diisi dari data lalu diperiksa. `problem` berisi alasan bila pesan harus ditahan. */
export async function draftMessage(store: AgentStore, template: TemplateCode, vars: Vars): Promise<{ body: string | null; problem: string | null }> {
  const text = (await store.templates())[template] || defaultTemplates[template];
  const r = render(text, vars);
  if (!r.ok) return { body: null, problem: `Data belum lengkap untuk pesan ini (${r.missing.join(", ")}).` };
  return { body: r.body, problem: checkMessage(r.body!, text, vars) };
}

export function escalateToAdmin(store: AgentStore, input: { lead_id: string; key: string; reason: string; trigger: string; body?: string | null }, now: Date) {
  return queueMessage(store, { lead_id: input.lead_id, kind: "escalation", trigger: input.trigger, dedupe_key: input.key, status: "ditahan", autonomy: "usulan", reason: input.reason, body: input.body ?? null, data: {}, recipient: "admin", reply: false, not_after: null }, now);
}
