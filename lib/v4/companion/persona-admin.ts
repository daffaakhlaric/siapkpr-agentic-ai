// Persona Jennie berversi: admin menyusun draf (teks gaya + contoh percakapan), versi baru berlaku setelah disetujui (Fase 3D).
import type { AgentStore } from "../agent/store";
import { DEFAULT_PERSONA, examplesProblem, personaProblem, type PersonaExample } from "./persona";

type PersonaSettings = { personaText?: string; personaDraft?: string; personaVersion?: number; personaExamples?: PersonaExample[]; personaExamplesDraft?: PersonaExample[] | null };

export async function personaView(store: AgentStore) {
  const s = (await store.settings()) as PersonaSettings;
  return {
    active: s.personaText || DEFAULT_PERSONA,
    isDefault: !s.personaText,
    draft: s.personaDraft || "",
    version: s.personaVersion ?? 0,
    defaultText: DEFAULT_PERSONA,
    examples: s.personaExamples ?? [],
    examplesDraft: s.personaExamplesDraft ?? null,
  };
}
export async function savePersonaDraft(store: AgentStore, text: string, actor: string, examples?: PersonaExample[]) {
  const problem = personaProblem(text) ?? (examples ? examplesProblem(examples) : null);
  if (problem) throw new Error(problem);
  const clean = examples?.map((e) => ({ customer: e.customer.trim(), jennie: e.jennie.trim() }));
  await store.saveSettings({ personaDraft: text.trim(), ...(clean ? { personaExamplesDraft: clean } : {}) } as never);
  await store.audit({ actor, lead_id: null, action_id: null, kind: "persona_draft", body: null, reason: null, result: "draf persona disimpan" });
}
export async function approvePersona(store: AgentStore, actor: string) {
  const v = await personaView(store);
  if (!v.draft) throw new Error("Tidak ada draf persona untuk disetujui.");
  const examples = v.examplesDraft ?? v.examples;
  const problem = personaProblem(v.draft) ?? examplesProblem(examples);
  if (problem) throw new Error(problem);
  await store.saveSettings({ personaText: v.draft, personaExamples: examples, personaDraft: "", personaExamplesDraft: null, personaVersion: v.version + 1 } as never);
  await store.audit({ actor, lead_id: null, action_id: null, kind: "persona_approve", body: null, reason: `versi ${v.version + 1}`, result: "persona disetujui" });
}
export async function discardPersonaDraft(store: AgentStore) {
  await store.saveSettings({ personaDraft: "", personaExamplesDraft: null } as never);
}
