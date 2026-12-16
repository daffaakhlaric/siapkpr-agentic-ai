// Langkah 8 onboarding: setelah profil lengkap, dokumen pendukung diminta SATU JENIS per pesan, dengan bulan yang disebut namanya.
// Berkas yang masuk dipetakan oleh router (document-intake), yang langsung membalas apa yang tercatat dan apa yang masih kurang.
import { missingDocuments } from "../agent/playbook-engine";
import { wibDate } from "../agent/policy";
import { draftMessage, escalateToAdmin, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import { firstName, optedIn } from "../agent/tools";
import { monthLabel } from "./document-router";
import { inConversation } from "./window";

const DAY = 86_400_000;
type Group = { label: string; months: string[] };

/** Kekurangan dokumen dikelompokkan per jenis, urutan sesuai kemunculan. */
export function groupGaps(gaps: string[]): Group[] {
  const groups = new Map<string, string[]>();
  for (const g of gaps) {
    const m = /^(.*?) (\d{4}-\d{2})$/.exec(g);
    const label = m ? m[1] : g;
    groups.set(label, [...(groups.get(label) ?? []), ...(m ? [m[2]] : [])]);
  }
  return [...groups].map(([label, months]) => ({ label, months }));
}

const HOW: [RegExp, string][] = [
  [/rekening koran/i, "Kirim PDF resminya dari aplikasi atau internet banking ya, bukan foto atau tangkapan layar."],
  [/slip gaji/i, "Foto atau PDF-nya boleh."],
  [/bukti penghasilan/i, "Misalnya mutasi rekening usaha atau bukti penghasilan lain yang Kakak punya."],
  [/surat keterangan kerja/i, "Surat dari kantor, foto atau PDF boleh."],
  [/nib/i, "Foto atau PDF NIB-nya boleh."],
];
export const describeGroup = (g: Group): { dokumen: string; cara: string } => {
  const months = g.months.length ? ` ${g.months.length === 1 ? monthLabel(g.months[0]) : `${monthLabel(g.months[0])} sampai ${monthLabel(g.months.at(-1)!)}`}` : "";
  return { dokumen: g.label.toLowerCase() + months, cara: HOW.find(([re]) => re.test(g.label))?.[1] ?? "Kirim foto atau PDF-nya ke chat ini ya." };
};

/** Dari plan(): minta dokumen pertama yang masih kurang sekali, ingatkan sekali setelah 2 hari, lalu serahkan ke admin setelah 5 hari. */
export async function docsCycle(store: AgentStore, now: Date) {
  const s = await store.settings();
  if (!s.enabled) return 0;
  const [prospects, customers, actions] = await Promise.all([store.prospects(), store.customers(), store.actions()]);
  const today = wibDate(now);
  let n = 0;
  for (const p of prospects.filter((x) => x.status === "aktif" && !x.portal && x.agreed_at && x.funnel.data_at && !x.declined_at)) {
    const c = customers.find((x) => x.lead_id === p.lead_id);
    const consent = await store.consent(p.lead_id);
    if (!c || !optedIn(consent) || consent!.paused) continue;
    const gaps = missingDocuments(c, today, true);
    if (!gaps.length) continue;
    const group = groupGaps(gaps)[0], v = describeGroup(group);
    const key = `docs-ask:${p.lead_id}:${group.label.toLowerCase().replace(/\W+/g, "-")}`;
    const asked = actions.find((a) => a.dedupe_key === key);
    const nama = firstName(p.nickname ?? c.name) || "Kak";
    const send = async (k: string, template: "docs_ask_one" | "docs_ask_nudge") => {
      const draft = await draftMessage(store, template, { nama, dokumen: v.dokumen, cara: v.cara });
      return queueMessage(store, { lead_id: p.lead_id, kind: "answer_question", trigger: "Minta dokumen prospek", dedupe_key: k, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { prospect: true, docs: true }, recipient: "customer", reply: await inConversation(store, p.lead_id, now), not_after: null }, now);
    };
    if (!asked) { if (await send(key, "docs_ask_one")) n++; continue; }
    if (s.docReminder.enabled) continue; // tangga pengingat baru (doc-reminders) yang memegang tindak lanjut
    const age = now.getTime() - Date.parse(asked.created_at);
    if (age >= 2 * DAY && !actions.some((a) => a.dedupe_key === `${key}:nudge`)) { if (await send(`${key}:nudge`, "docs_ask_nudge")) n++; }
    else if (age >= 5 * DAY) await escalateToAdmin(store, { lead_id: p.lead_id, key: `docs-stalled:${p.lead_id}`, reason: `Prospek belum mengirim ${v.dokumen} setelah diminta dan diingatkan. Hubungi langsung atau minta lewat Inbox.`, trigger: "Dokumen prospek tertunda" }, now);
  }
  return n;
}
