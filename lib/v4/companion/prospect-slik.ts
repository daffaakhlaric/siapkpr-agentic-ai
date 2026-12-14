// Mengirim hasil SLIK pertama ke prospek (Fase 3B langkah 5). Hanya membaca hasil yang sudah ada; tidak pernah memicu pemeriksaan berbayar.
import { wibDate } from "../agent/policy";
import { draftMessage, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import { inConversation } from "./window";
import { queueSlikPdf } from "./slik-pdf-send";
import { firstName, optedIn } from "../agent/tools";
import { tanggal } from "../agent/text";
import { PATH_LABEL, recommendPath, slikFacts, slikMessageVars } from "./recommend";
import { portalAskIncome, portalSlikResult } from "./portal-flow";

/** Nama di resume: nama KTP bila sudah ada; nama sementara ("Draft", "Prospek ····1234") diganti panggilan, lalu "Kakak". */
const fullName = (name?: string | null, nick?: string | null) => (name && !/^(draf|draft|prospek\b)/i.test(name.trim()) ? name.trim() : nick?.trim() || "Kakak");

export async function prospectSlikCycle(store: AgentStore, now: Date) {
  const s = await store.settings();
  if (!s.enabled) return 0;
  const [prospects, customers] = await Promise.all([store.prospects(), store.customers()]);
  let n = 0;
  for (const p of prospects.filter((x) => x.status === "aktif" && !x.path)) {
    const consent = await store.consent(p.lead_id);
    if (!optedIn(consent) || consent!.paused) continue;
    const latest = (await store.slik(p.lead_id).catch(() => []))[0];
    if (!latest) continue;
    const facts = slikFacts(latest.raw, wibDate(now));
    const path = recommendPath(facts);
    const c = customers.find((x) => x.lead_id === p.lead_id);
    // Prospek dari portal KPR (demo BRI): resume dan keputusan lanjut/berhenti mengikuti alur KPR, bukan program SiapKPR.
    if (p.portal) {
      const r = await portalSlikResult(store, p, c, latest, facts, now);
      if (r) { n++; // Waktu dibuat digeser 1 detik per pesan: antrean kirim mengurut dari waktu dibuat, jadi tanpa jeda urutannya acak.
        if (s.slikPdfApproved) await queueSlikPdf(store, p.lead_id, "agen", new Date(now.getTime() + 1000)).catch(() => null);
        if (facts.bad === 0) await portalAskIncome(store, p.lead_id, new Date(now.getTime() + 2000)); }
      continue;
    }
    const draft = await draftMessage(store, "prospect_slik_result", { nama_lengkap: fullName(c?.name, p.nickname), tgl: tanggal(wibDate(now)), ...slikMessageVars(facts, path) });
    const row = await queueMessage(store, { lead_id: p.lead_id, kind: "program_update", trigger: "Hasil SLIK prospek", dedupe_key: `prospect-slik:${p.lead_id}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { prospect: true, path }, recipient: "customer", reply: await inConversation(store, p.lead_id, now), not_after: wibDate(new Date(now.getTime() + 3 * 86_400_000)) }, now);
    // Tanpa ajakan YA/TIDAK: setelah hasil terkirim, pertanyaan profil langsung dimulai (profileCycle).
    await store.saveProspect({ ...p, path: PATH_LABEL[path], agreed_at: p.agreed_at ?? now.toISOString(), funnel: { ...p.funnel, slik_at: p.funnel.slik_at ?? latest.at } });
    if (row) {
      n++;
      // Resume teks tanpa nama kreditur selalu terkirim; PDF ringkasan lengkap menyusul hanya bila sakelar legal (slikPdfApproved) menyala.
      // Hanya untuk hasil yang baru dikirim, jadi menyalakan sakelar tidak mengirim PDF massal ke prospek lama.
      if (s.slikPdfApproved) await queueSlikPdf(store, p.lead_id, "agen", now).catch(() => null);
    }
  }
  return n;
}
