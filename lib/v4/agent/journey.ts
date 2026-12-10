// Tahap percakapan di luar pengingat pembayaran: program mulai, surat pernyataan (kirim, follow up, terima kembali),
// dan penutupan program. Tahap selalu diturunkan dari state saat itu, tidak disimpan terpisah.
import { createHash } from "node:crypto";
import { declarationPdf } from "../declaration-pdf";
import type { Declaration } from "../declarations";
import { validFileSignature } from "../file-validation";
import { primaryKind, programView } from "../program-summary";
import { wibDate } from "./policy";
import { change, draftMessage, escalateToAdmin, queueMessage } from "./queue";
import type { AgentStore } from "./store";
import { rupiah, tanggal, type TemplateCode } from "./text";
import { firstName, type Due } from "./tools";
import type { Inbound } from "./transport";
import type { AgentAction, Customer } from "./types";

/** NIK, nomor rekening, atau deret panjang lain: hanya empat digit terakhir yang tersisa. */
export const maskNumbers = (s: string) => s.replace(/\d(?:[ -]?\d){8,}/g, (m) => "•••• " + m.replace(/\D/g, "").slice(-4));

/** Surat yang masih menunggu tanda tangan nasabah (diminta admin, atau ditolak dan harus diulang). */
export const pendingDeclarations = (c: Customer | undefined): Declaration[] => (c?.state?.declarations ?? []).filter((d) => d.status === "awaiting_signature" || d.status === "rejected");

/** Kunci permintaan tanda tangan; penolakan membuat putaran baru. */
export const signKey = (d: Declaration) => `sign:${d.id}:${d.history.filter((h) => h.action === "declaration-reject").length}`;

/** Salinan surat untuk dikirim lewat WhatsApp: identitas disamarkan, tanpa data kreditur/KOL/outstanding. */
export async function declarationCopy(c: Customer | undefined, id: string) {
  const d = pendingDeclarations(c).find((x) => x.id === id);
  if (!d) return null;
  return { bytes: await declarationPdf(d, d.program_snapshot, { chat: true }), name: `${d.template.title}.pdf` };
}

const days = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / 86_400_000);
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

export function journeyDue(customers: Customer[], today: string, actions: AgentAction[]): Due[] {
  const out: Due[] = [];
  for (const c of customers) {
    const add = (due: Omit<Due, "lead_id" | "not_after" | "vars"> & { vars?: Record<string, string> }) =>
      out.push({ ...due, lead_id: c.lead_id, not_after: addDays(today, 3), vars: { nama: firstName(c.name), ...due.vars } });

    const kind = primaryKind(c.state);
    const view = kind ? programView(c.state, kind, today) : null;
    if (view && view.program.status !== "draft") {
      const id = view.program.id;
      const data = { programId: id };
      const label = kind === "saving" || kind === "sto" ? "Save to Own" : "pelunasan utang";
      const allPaid = view.rows.length > 0 && view.rows.every((r) => r.status === "paid");
      if (view.complete)
        add({ capability: "program_update", key: `done:${id}`, template: kind === "debt" ? "program_done_debt" : "program_done_saving", vars: { total: rupiah(view.collected) }, trigger: "Program selesai", data });
      else if (kind === "debt" && allPaid)
        add({ capability: "program_update", key: `paid:${id}`, template: "debt_paid_waiting", trigger: "Semua pembayaran tercatat", data });
      // Hanya sebelum jatuh tempo pertama, supaya program lama tidak disambut saat agen pertama dinyalakan.
      else if (view.program.status === "active" && view.paidRows === 0 && view.next && view.next.due >= today)
        add({ capability: "program_update", key: `welcome:${id}`, template: "program_welcome", vars: { program: label, nominal: rupiah(view.next.total), tanggal: tanggal(view.next.due) }, trigger: "Program aktif", data });
    }

    for (const d of c.state?.declarations ?? []) {
      const data = { declarationId: d.id };
      const judul = d.template.title;
      if (d.status === "verified" && actions.some((a) => a.dedupe_key.startsWith(`sign:${d.id}:`))) {
        add({ capability: "program_update", key: `signed-ok:${d.id}`, template: "sign_verified", vars: { judul }, trigger: "Surat diverifikasi", data });
        continue;
      }
      if (d.status !== "awaiting_signature" && d.status !== "rejected") continue;
      const key = signKey(d);
      const request = actions.find((a) => a.dedupe_key === key);
      if (!request) {
        add({ capability: "signature_request", key, template: d.status === "rejected" ? "sign_redo" : "sign_request", vars: { judul }, trigger: "Minta tanda tangan", data: { ...data, attach: true } });
        continue;
      }
      if (request.status !== "terkirim" || !request.sent_at) continue;
      const waited = days(wibDate(new Date(request.sent_at)), today);
      if (waited >= 9) add({ capability: "signature_request", key: `${key}:esc`, template: null, trigger: "Surat belum ditandatangani", reason: `${judul} belum dikembalikan ${waited} hari. Hubungi nasabah.`, data });
      else if (waited >= 2)
        // Pengingat teks saja, setelah suratnya sendiri sudah disetujui admin dan terkirim.
        add({ capability: "signature_request", key: `${key}:f${waited >= 5 ? 2 : 1}`, template: waited >= 5 ? "sign_follow_2" : "sign_follow_1", vars: { judul }, trigger: "Follow up tanda tangan", data, autonomy: "otomatis" });
    }
  }
  return out;
}

const reply = async (store: AgentStore, leadId: string, template: TemplateCode, vars: Record<string, string>, key: string, now: Date) => {
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: leadId, kind: "program_update", trigger: "Balasan berkas", dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: {}, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now);
};

/** Surat bertanda tangan yang dikirim nasabah. Agen hanya mencatat unggahan; verifikasi tetap oleh petugas. */
export async function receiveSigned(store: AgentStore, c: Customer, msg: Inbound, file: { bytes: Uint8Array; mime: string; name?: string }, mode: { live: boolean }, now: Date) {
  const nama = firstName(c.name);
  if (!validFileSignature(file.bytes, file.mime)) {
    if (mode.live) await reply(store, c.lead_id, "sign_unreadable", { nama }, `unreadable:${msg.wa_id}`, now);
    return "unreadable" as const;
  }
  const actions = await store.actions();
  const sentAt = (d: Declaration) => actions.filter((a) => a.dedupe_key.startsWith(`sign:${d.id}:`) && a.sent_at).map((a) => a.sent_at!).sort().at(-1) ?? "";
  const d = pendingDeclarations(c).sort((a, b) => sentAt(b).localeCompare(sentAt(a)))[0];
  let saved: { path: string };
  try {
    saved = await store.saveFile(c.lead_id, file.bytes, file.mime, file.name || "surat-bertanda-tangan", "declaration-signed");
  } catch {
    await escalateToAdmin(store, { lead_id: c.lead_id, key: `signed:${msg.wa_id}`, reason: `${d.template.title} bertanda tangan masuk tetapi berkas gagal disimpan.`, trigger: "Surat bertanda tangan" }, now);
    if (mode.live) await reply(store, c.lead_id, "sign_unreadable", { nama }, `unreadable:${msg.wa_id}`, now);
    return "unreadable" as const;
  }
  let problem = !mode.live ? "Agen tidak aktif untuk percakapan ini" : !store.agentActor ? "Petugas agen belum diatur (WA_AGENT_USER_ID)" : null;
  if (!problem)
    try {
      await store.transact(c.lead_id, store.agentActor!, "declaration-signed", { id: d.id, path: saved.path, hash: createHash("sha256").update(file.bytes).digest("hex"), signer: d.fields.name || c.name, signed_date: wibDate(now) });
    } catch (e) {
      problem = e instanceof Error ? e.message : "gagal mencatat";
    }
  // Pengingat dan kiriman ulang untuk surat ini tidak diperlukan lagi.
  for (const a of actions.filter((x) => x.lead_id === c.lead_id && x.data.declarationId === d.id && ["diusulkan", "disetujui", "ditahan"].includes(x.status)))
    await change(store, a, { status: "dibatalkan", reason: "Surat bertanda tangan sudah masuk." });
  await escalateToAdmin(store, { lead_id: c.lead_id, key: `signed:${msg.wa_id}`, reason: problem ? `${d.template.title} bertanda tangan masuk (ada di Dokumen), catat manual: ${problem}.` : `${d.template.title} bertanda tangan masuk. Periksa lalu verifikasi.`, trigger: "Surat bertanda tangan" }, now);
  if (mode.live) await reply(store, c.lead_id, "sign_received", { nama, judul: d.template.title }, `signed-ack:${msg.wa_id}`, now);
  return "signed" as const;
}
