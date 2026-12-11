// Siklus SLIK dan kelulusan (Fase 5), dijalankan di plan(). Agen tidak pernah memanggil BI Checking (berbayar):
// ia membaca hasil yang sudah ada, membandingkan, memberi kabar, dan MENGUSULKAN pemeriksaan ulang kepada admin.
import { wibDate } from "../agent/policy";
import { draftMessage, escalateToAdmin, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import { firstName, optedIn } from "../agent/tools";
import type { Customer } from "../agent/types";
import { biRecheck, compareSlik, graduation, slikSummaryText, toSlikSnapshot, type Graduation, type SlikComparison } from "./slik";

const live = (c: Customer) => (c.state?.programs ?? []).some((p) => p.status === "active" || p.status === "completed");
const allDone = (c: Customer) => (c.state?.programs ?? []).length > 0 && (c.state?.programs ?? []).every((p) => p.status === "completed");

/** SLIK terbaru dan sebelumnya untuk satu nasabah; kosong bila belum pernah diperiksa. */
export async function slikOf(store: AgentStore, c: Customer) {
  const snaps = await store.slik(c.lead_id).catch(() => []);
  const latest = snaps[0] ? toSlikSnapshot(snaps[0].raw, snaps[0].at) : null;
  const prev = snaps[1] ? toSlikSnapshot(snaps[1].raw, snaps[1].at) : null;
  return { latest, prev, cmp: latest ? compareSlik(prev, latest, c) : null, at: snaps[0]?.at ?? null };
}

export async function slikCycle(store: AgentStore, now: Date) {
  const settings = await store.settings();
  if (!settings.enabled) return;
  const today = wibDate(now);
  const graduated = new Set((settings as { graduated?: string[] }).graduated ?? []);
  const [customers, actions] = await Promise.all([store.customers(), store.actions()]);
  for (const c of customers) {
    if (!live(c) || graduated.has(c.lead_id)) continue;
    const consent = await store.consent(c.lead_id);
    if (consent?.opted_out_at) continue;
    const s = await slikOf(store, c);
    if (s.latest && s.cmp) {
      const key = `slik-result:${c.lead_id}:${s.latest.at.slice(0, 10)}`;
      if (!actions.some((a) => a.dedupe_key === key)) {
        const cmp: SlikComparison = s.cmp;
        const parts = [
          cmp.newFacilities.length ? `Ada ${cmp.newFacilities.length} fasilitas baru di SLIK: periksa, ini melanggar janji tidak menambah utang.` : "",
          cmp.settled > 0 ? `SLIK menunjukkan ${cmp.settled} dari ${cmp.targets} pinjaman target lunas. Konfirmasi ke kreditur lalu catat penutupannya.` : "",
        ].filter(Boolean);
        await escalateToAdmin(store, { lead_id: c.lead_id, key, reason: parts.join(" ") || "Hasil SLIK baru dicatat; tidak ada perubahan pada pinjaman target.", trigger: cmp.newFacilities.length ? "Fasilitas baru di SLIK" : "Hasil SLIK baru" }, now);
        if (cmp.targets > 0 && optedIn(consent) && !consent!.paused) {
          const draft = await draftMessage(store, "slik_progress", { nama: firstName(c.name), ringkasan: slikSummaryText(cmp) });
          await queueMessage(store, { lead_id: c.lead_id, kind: "program_update", trigger: "Hasil SLIK terbaru", dedupe_key: `${key}:msg`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: {}, recipient: "customer", reply: false, not_after: wibDate(new Date(now.getTime() + 3 * 86_400_000)) }, now);
        }
      }
    }
    const payoff = actions.filter((a) => a.lead_id === c.lead_id && a.dedupe_key.startsWith("payoff:")).map((a) => a.created_at).sort().at(-1) ?? null;
    const rc = biRecheck(c, { today, lastCheckAt: s.at, payoffClaimAt: payoff });
    if (rc.due)
      await escalateToAdmin(store, {
        lead_id: c.lead_id,
        key: `slik-recheck:${c.lead_id}:${rc.trigger}:${today.slice(0, 7)}`,
        reason: rc.blockers.length ? `Usulan BI Checking ulang ditunda. ${rc.reason} ${rc.blockers.join(" ")}` : `Usulan BI Checking ulang (berbayar). ${rc.reason} Jalankan lewat Cek SLIK bila Anda setuju.`,
        trigger: "Usulan BI Checking ulang",
      }, now);
    if (allDone(c) && graduation(c, today, { cmp: s.cmp, at: s.at }).ready)
      await escalateToAdmin(store, { lead_id: c.lead_id, key: `graduation-ready:${c.lead_id}`, reason: "Semua kriteria lulus terpenuhi. Periksa buktinya lalu konfirmasi lulus di Hari ini.", trigger: "Siap lulus" }, now);
  }
}

/** Kriteria lulus per nasabah yang semua programnya selesai, untuk layar admin. */
export async function graduationList(store: AgentStore, customers: Customer[], today: string): Promise<{ lead_id: string; name: string; graduation: Graduation }[]> {
  const done = new Set(((await store.settings()) as { graduated?: string[] }).graduated ?? []);
  const out = [];
  for (const c of customers.filter((x) => allDone(x) && !done.has(x.lead_id))) {
    const s = await slikOf(store, c);
    out.push({ lead_id: c.lead_id, name: c.name, graduation: graduation(c, today, { cmp: s.cmp, at: s.at }) });
  }
  return out;
}

/** Admin mengonfirmasi lulus: hanya bila semua program selesai dan semua kriteria terpenuhi. Nasabah dikabari tanpa janji persetujuan KPR. */
export async function confirmGraduation(store: AgentStore, leadId: string, actor: string, now: Date) {
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  if (!c) throw new Error("Nasabah tidak ditemukan.");
  if (!allDone(c)) throw new Error("Masih ada program yang belum selesai.");
  const today = wibDate(now);
  const s = await slikOf(store, c);
  const g = graduation(c, today, { cmp: s.cmp, at: s.at });
  if (!g.ready) throw new Error("Kriteria belum terpenuhi: " + g.items.filter((i) => !i.met).map((i) => i.label).join("; "));
  const cur = ((await store.settings()) as { graduated?: string[] }).graduated ?? [];
  if (cur.includes(leadId)) return;
  await store.saveSettings({ graduated: [...cur, leadId] } as never);
  await store.audit({ actor, lead_id: leadId, action_id: null, kind: "graduation", body: null, reason: null, result: "lulus dikonfirmasi" });
  const consent = await store.consent(leadId);
  if (optedIn(consent) && !consent!.paused) {
    const draft = await draftMessage(store, "graduated_notice", { nama: firstName(c.name) });
    await queueMessage(store, { lead_id: leadId, kind: "program_update", trigger: "Lulus program", dedupe_key: `graduated:${leadId}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: {}, recipient: "customer", reply: false, not_after: wibDate(new Date(now.getTime() + 3 * 86_400_000)) }, now);
  }
}
