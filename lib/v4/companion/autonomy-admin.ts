import type { AgentStore } from "../agent/store";
import { capabilities, resolvePolicies, wibDate } from "../agent/policy";
import { escalateToAdmin } from "../agent/queue";
import { accuracy, auditSample, capabilityStats, capFor, evaluateLevel, initialLevel, type Level, type LevelState } from "./autonomy";

type WithLevels = { levels?: Record<string, LevelState>; levelsDay?: string };

export async function levelsOf(store: AgentStore): Promise<Record<string, LevelState>> {
  return ((await store.settings()) as WithLevels).levels ?? {};
}

/** Dihitung sekali sehari dari plan(). Perubahan turun diberitahukan ke admin. */
export async function runLevels(store: AgentStore, now: Date, force = false) {
  const s = (await store.settings()) as WithLevels;
  const today = wibDate(now);
  if (!force && s.levelsDay === today) return 0;
  const [actions, policies] = await Promise.all([store.actions(), store.policies()]);
  const resolved = resolvePolicies(policies);
  const levels = { ...(s.levels ?? {}) };
  let changed = 0;
  for (const c of capabilities) {
    const cur = levels[c.kind] ?? { level: initialLevel(c.kind, resolved[c.kind].autonomy), changed_at: now.toISOString(), why: "Level awal mengikuti perilaku sekarang." };
    const r = evaluateLevel(capabilityStats(actions, c.kind, now), cur.level, capFor(c.kind), cur.lock);
    levels[c.kind] = r.change === "tetap" ? cur : { ...cur, level: r.level, changed_at: now.toISOString(), why: r.why, ...(r.change === "turun" ? { enforce: true } : {}) };
    if (r.change !== "tetap") {
      changed++;
      await store.audit({ actor: "agen", lead_id: null, action_id: null, kind: "autonomy", body: null, reason: `${c.kind}: ${r.change} ke level ${r.level}`, result: r.why });
      if (r.change === "turun") await escalateToAdmin(store, { lead_id: null as unknown as string, key: `level-down:${c.kind}:${today}`, reason: `Level otonomi "${c.label}" diturunkan ke ${r.level}. ${r.why}`, trigger: "Otonomi turun" }, now).catch(() => {});
    }
  }
  await store.saveSettings({ levels, levelsDay: today } as never);
  return changed;
}

export async function setLevelLock(store: AgentStore, kind: string, lock: Level | null, actor: string, now: Date) {
  if (!capabilities.some((c) => c.kind === kind)) throw new Error("Kemampuan tidak dikenal.");
  const levels = await levelsOf(store);
  const resolved = resolvePolicies(await store.policies());
  const cur = levels[kind] ?? { level: initialLevel(kind, resolved[kind as keyof typeof resolved].autonomy), changed_at: now.toISOString(), why: "Level awal." };
  const next: LevelState = { ...cur, ...(lock === null ? { lock: undefined } : { lock }), level: lock !== null && cur.level > lock ? lock : cur.level, ...(lock !== null ? { enforce: true } : {}) };
  if (lock === null) delete next.lock;
  await store.saveSettings({ levels: { ...levels, [kind]: next } } as never);
  await store.audit({ actor, lead_id: null, action_id: null, kind: "autonomy_lock", body: null, reason: kind, result: lock === null ? "kunci dicabut" : `maksimum ${lock}` });
}

export async function levelsView(store: AgentStore, now: Date) {
  const [levels, actions, resolved] = [await levelsOf(store), await store.actions(), resolvePolicies(await store.policies())];
  const rows = capabilities.map((c) => {
    const st = capabilityStats(actions, c.kind, now);
    const lv = levels[c.kind] ?? { level: initialLevel(c.kind, resolved[c.kind].autonomy), changed_at: "", why: "" };
    return { kind: c.kind, label: c.label, level: lv.level, cap: capFor(c.kind), lock: lv.lock ?? null, why: lv.why, events: st.events, accuracy: accuracy(st), violations: st.violations, complaints: st.complaints };
  });
  const sample = auditSample(actions, Object.fromEntries(rows.map((r) => [r.kind, { level: r.level as Level, changed_at: "", why: "" }])), now).slice(0, 20).map((a) => ({ id: a.id, kind: a.kind, body: a.body, sent_at: a.sent_at }));
  return { rows, sample };
}

export async function reviewSample(store: AgentStore, id: string, verdict: "ok" | "kurang_tepat" | "pelanggaran", actor: string) {
  const a = (await store.actions()).find((x) => x.id === id);
  if (!a) throw new Error("Tindakan tidak ditemukan.");
  const { change } = await import("../agent/queue");
  await change(store, a, { data: { ...a.data, audit_result: verdict, audited_by: actor, ...(verdict === "pelanggaran" ? { violation: true } : {}) } }, actor);
}
