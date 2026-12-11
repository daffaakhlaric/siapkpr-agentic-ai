// Persona Jennie berversi: admin menyusun draf, versi baru berlaku setelah disetujui (Fase 3D).
import type { AgentStore } from "../agent/store";
import { DEFAULT_PERSONA, personaProblem } from "./persona";

export async function personaView(store: AgentStore) {
  const s = (await store.settings()) as { personaText?: string; personaDraft?: string; personaVersion?: number };
  return { active: s.personaText || DEFAULT_PERSONA, isDefault: !s.personaText, draft: s.personaDraft || "", version: s.personaVersion ?? 0, defaultText: DEFAULT_PERSONA };
}
export async function savePersonaDraft(store: AgentStore, text: string, actor: string) {
  const problem = personaProblem(text);
  if (problem) throw new Error(problem);
  await store.saveSettings({ personaDraft: text.trim() } as never);
  await store.audit({ actor, lead_id: null, action_id: null, kind: "persona_draft", body: null, reason: null, result: "draf persona disimpan" });
}
export async function approvePersona(store: AgentStore, actor: string) {
  const v = await personaView(store);
  if (!v.draft) throw new Error("Tidak ada draf persona untuk disetujui.");
  const problem = personaProblem(v.draft);
  if (problem) throw new Error(problem);
  await store.saveSettings({ personaText: v.draft, personaDraft: "", personaVersion: v.version + 1 } as never);
  await store.audit({ actor, lead_id: null, action_id: null, kind: "persona_approve", body: null, reason: `versi ${v.version + 1}`, result: "persona disetujui" });
}
export async function discardPersonaDraft(store: AgentStore) {
  await store.saveSettings({ personaDraft: "" } as never);
}
