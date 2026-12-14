// "Kirim PDF ke nasabah": admin menekan satu klik, pesan masuk antrean dengan lampiran Ringkasan Hasil SLIK lengkap.
// PDF lengkap memuat nama kreditur dan nominal, jadi pengiriman hanya boleh setelah pemilik menyalakan slikPdfApproved (persetujuan legal;
// bawaan mati). Pesan otomatis ke nasabah tetap berupa resume teks tanpa nama kreditur, nominal, atau Kol.
import { wibDate } from "../agent/policy";
import { draftMessage, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import { firstName, optedIn } from "../agent/tools";
import { buildSlikReport, slikCheckNo } from "../slik-report";
import { slikReportPdf } from "../slik-report-pdf";
import { inConversation } from "./window";
import { portalWho } from "./portal-who";

const PLACEHOLDER = /^(draf|draft|prospek\b|nama belum tersedia)/i;
export const SLIK_PDF_KEY = (leadId: string, checkNo: string) => `slik-pdf:${leadId}:${checkNo}`;

export type SlikPdfOutcome = { ok: true; queued: boolean; checkNo: string } | { ok: false; reason: string };

export async function queueSlikPdf(store: AgentStore, leadId: string, actor: string, now: Date): Promise<SlikPdfOutcome> {
  const s = await store.settings();
  if (!s.slikPdfApproved) return { ok: false, reason: "Pengiriman PDF ringkasan SLIK ke nasabah belum disetujui legal. Nyalakan di Pengaturan agen setelah disetujui." };
  const consent = await store.consent(leadId);
  if (!optedIn(consent)) return { ok: false, reason: "Nomor nasabah belum opt-in atau sudah berhenti." };
  if (consent!.paused) return { ok: false, reason: "Percakapan sedang diambil alih admin." };
  const latest = (await store.slik(leadId).catch(() => []))[0];
  if (!latest) return { ok: false, reason: "Belum ada hasil BI Checking untuk nasabah ini." };
  const checkNo = slikCheckNo(latest.at, (latest.raw as { bi_check_run_id?: string } | null)?.bi_check_run_id);
  const key = SLIK_PDF_KEY(leadId, checkNo);
  if (await store.actionByKey(key)) return { ok: true, queued: false, checkNo };
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  const nama = (!PLACEHOLDER.test((c?.name ?? "").trim()) && firstName(c?.name ?? "")) || "Kak";
  // Prospek dari portal KPR (demo BRI): PDF dikirim sebagai bukti pemeriksaan, tanpa bahasa program SiapKPR.
  const portal = !!(await store.prospects().catch(() => [])).find((p) => p.lead_id === leadId)?.portal;
  const draft = portal
    ? await draftMessage(store, "reply_prospect_status", { status: `Berikut hasil pemeriksaan SLIK ${(await portalWho(store, leadId, c?.name)).sapa} dalam bentuk PDF sebagai bukti. Silakan disimpan.` })
    : await draftMessage(store, "slik_pdf_cover", { nama });
  draft.body = draft.body ? draft.body.replace(/\bKak Kak\b/g, "Kak") : null;
  await queueMessage(store, { lead_id: leadId, kind: "program_update", trigger: "Kirim PDF SLIK (admin)", dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "usulan", reason: draft.problem, body: draft.body, data: { slik_report: true, approved: true, by: actor, check_no: checkNo }, recipient: "customer", reply: await inConversation(store, leadId, now), not_after: wibDate(new Date(now.getTime() + 3 * 86_400_000)) }, now);
  await store.audit({ actor, lead_id: leadId, action_id: null, kind: "slik_pdf", body: null, reason: checkNo, result: "PDF ringkasan SLIK diantrekan ke nasabah" });
  return { ok: true, queued: true, checkNo };
}

/** PDF untuk lampiran pesan; nama kreditur dan nominal ikut tercetak, jadi hanya dipanggil dari tindakan yang sudah melewati sakelar legal. */
export async function slikPdfAttachment(store: AgentStore, leadId: string, today: string): Promise<{ bytes: Uint8Array; name: string } | null> {
  const latest = (await store.slik(leadId).catch(() => []))[0];
  const raw = latest?.raw as { credits?: unknown[]; bi_check_run_id?: string } | null | undefined;
  if (!latest || !raw || !Array.isArray(raw.credits)) return null;
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  const checkNo = slikCheckNo(latest.at, raw.bi_check_run_id);
  const report = buildSlikReport({ credits: raw.credits, checkDate: wibDate(new Date(latest.at)), printDate: today, checkNo, name: c?.name && !PLACEHOLDER.test(c.name.trim()) ? c.name : "Nasabah" });
  const pdf = await slikReportPdf(report);
  return { bytes: pdf.bytes, name: `Ringkasan-${checkNo}.pdf` };
}
