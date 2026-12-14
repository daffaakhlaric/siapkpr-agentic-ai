// Prospek (Fase 3B): nomor yang didaftarkan tim SiapKPR sebelum menjadi nasabah. Satu prospek = satu lead lokal (draf, belum ke SkorPintar)
// + satu kontak WhatsApp berstatus menunggu persetujuan + satu catatan di sini (sumber, proyek incaran, tonggak corong).
// Pesan pertama hanya keluar setelah pemilik menyalakan prospectApproved (persetujuan legal). Tidak ada pemeriksaan berbayar di berkas ini.
import { normalizePhone } from "../agent/inbound";
import { wibDate } from "../agent/policy";
import { change, draftMessage, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import type { TemplateCode, Vars } from "../agent/text";
import { firstName } from "../agent/tools";
import type { AgentAction, Consent, Customer } from "../agent/types";
import type { PortalState } from "./portal-listings";

export const PROSPEK_SOURCE = "Prospek: menunggu persetujuan dihubungi";
export const PROSPEK_OPTIN = "Prospek: setuju dihubungi (membalas YA)";
export const HELD_PROSPECT = "Menunggu persetujuan legal teks prospek";
const DAY = 86_400_000;

/** Sumber nomor yang boleh dipilih tim dan kalimat yang dipakai di pesan pertama. */
export const SOURCES = {
  formulir_situs: { label: "Formulir di situs", say: "formulir yang Anda isi di situs SiapKPR" },
  acara: { label: "Acara", say: "acara yang Anda ikuti bersama kami" },
  referral_developer: { label: "Referral developer", say: "rujukan dari pihak developer perumahan" },
  iklan: { label: "Iklan", say: "tanggapan Anda atas iklan SiapKPR" },
  datang_langsung: { label: "Datang langsung", say: "kunjungan Anda langsung kepada kami" },
  lainnya: { label: "Lainnya", say: "kontak yang Anda berikan kepada kami" },
  portal: { label: "Portal rumah", say: "pertanyaan Anda lewat portal rumah" },
} as const;
export type SourceKey = keyof typeof SOURCES;

export const FUNNEL = ["registered_at", "consented_at", "ktp_at", "slik_at", "data_at", "letter_at", "program_at"] as const;
export type FunnelStep = (typeof FUNNEL)[number];
export const FUNNEL_LABEL: Record<FunnelStep, string> = { registered_at: "Didaftarkan", consented_at: "Setuju dihubungi", ktp_at: "KTP diterima", slik_at: "SLIK selesai", data_at: "Data lengkap", letter_at: "Surat siap", program_at: "Program aktif" };

export type ProspectStatus = "aktif" | "tidak_merespons" | "berhenti";
export type Prospect = {
  lead_id: string;
  nickname: string | null;
  source: SourceKey;
  /** proyek atau developer incaran, teks bebas dari tim */
  project: string | null;
  /** proyek dan unit dari Master proyek yang dipilih tim; harga unit dipakai otomatis. Satu unit boleh dipakai banyak prospek. */
  master_id?: string;
  unit?: string;
  registered_by: string;
  funnel: Partial<Record<FunnelStep, string>>;
  status: ProspectStatus;
  /** jalur yang disarankan setelah SLIK (lihat recommendPath) */
  path?: string;
  /** setuju mengikuti program setelah hasil SLIK; baru setelah ini profil dan dokumen ditanyakan */
  agreed_at?: string;
  /** pilihan program dari obrolan; built_at terisi setelah draf program dan SP dibuat agen */
  program?: { period?: 3 | 6 | 12; developer?: string; /** id draf program yang sudah dibuat agen (SP menyusul setelah dokumen lengkap) */ draft_id?: string; built_at?: string; tried_at?: string; sp_id?: string };
  declined_at?: string;
  /** alur KPR dari portal rumah (demo Bank BRI); tidak ada = prospek biasa */
  portal?: PortalState;
};

export type ProspectInput = { phone: string; nickname?: string | null; source?: string | null; project?: string | null; /** id proyek di Master proyek */ master_id?: string | null; /** tipe unit di proyek itu */ unit?: string | null };
export type ProspectRejection = { row: number; phone: string; problem: string };

const openStatuses = ["diusulkan", "disetujui", "ditahan"];
const isProspectAction = (a: AgentAction) => a.data.prospect === true;

/** Kontak prospek yang belum membalas YA. */
export const isProspek = (c: Consent | null | undefined): boolean => !!c && !c.opted_in_at && !c.opted_out_at && c.source === PROSPEK_SOURCE;

/** Pemeriksaan satu nomor sebelum didaftarkan; null bila boleh. */
export async function checkProspect(store: AgentStore, rawPhone: string): Promise<{ problem: string | null; phone: string | null }> {
  const phone = normalizePhone(rawPhone);
  if (!phone) return { problem: "Nomor WhatsApp tidak valid.", phone: null };
  const same = await store.consentsByPhone(store.hashPhone(phone));
  if (same.some((c) => c.opted_out_at)) return { problem: "Nomor ini pernah membalas STOP atau meminta berhenti, tidak boleh dihubungi lagi.", phone };
  if (same.length) return { problem: "Nomor ini sudah terdaftar sebagai nasabah atau prospek.", phone };
  return { problem: null, phone };
}

const last4 = (phone: string) => phone.slice(-4);

/**
 * Mendaftarkan prospek. Wajib: centang pemilik nomor sudah memberi nomornya, dan sumber nomor. Nomor yang gagal diperiksa dikembalikan
 * beserta alasannya; yang lolos didaftarkan (kecuali `dry`). Pesan pertama ditahan sampai prospectApproved dinyalakan.
 */
export async function registerProspects(store: AgentStore, rows: ProspectInput[], opts: { attested: boolean; dry?: boolean }, actor: string, now: Date) {
  if (!opts.attested) throw new Error("Centang dulu bahwa pemilik nomor sudah memberi nomornya untuk dihubungi SiapKPR.");
  if (!rows.length) throw new Error("Belum ada nomor.");
  if (rows.length > 500) throw new Error("Paling banyak 500 nomor sekali daftar.");
  const accepted: { row: number; phone: string; nickname: string | null; source: SourceKey; project: string | null; master_id?: string; unit?: string }[] = [];
  const masters = rows.some((r) => r.master_id) ? await store.projects().catch(() => []) : [];
  const rejected: ProspectRejection[] = [];
  const seen = new Set<string>();
  for (const [i, r] of rows.entries()) {
    const fail = (problem: string) => rejected.push({ row: i + 1, phone: String(r.phone ?? "").replace(/\d(?=\d{4})/g, "•"), problem });
    const source = String(r.source ?? "").trim() as SourceKey;
    if (!(source in SOURCES)) { fail("Sumber nomor wajib diisi dengan salah satu pilihan."); continue; }
    const { problem, phone } = await checkProspect(store, String(r.phone ?? ""));
    if (problem || !phone) { fail(problem ?? "Nomor WhatsApp tidak valid."); continue; }
    if (seen.has(phone)) { fail("Nomor ini dobel dalam daftar yang sama."); continue; }
    seen.add(phone);
    // Proyek dan unit dari Master proyek: harus ada; nama proyek diambil dari master. Satu unit boleh dipakai banyak prospek.
    let project = r.project?.trim().slice(0, 120) || null, master_id: string | undefined, unit: string | undefined;
    if (r.master_id) {
      const m = masters.find((x) => x.id === r.master_id);
      if (!m) { fail("Proyek tidak ditemukan di Master proyek."); continue; }
      if (r.unit && !m.units.some((u) => u.type === r.unit)) { fail("Tipe unit tidak ada di proyek ini."); continue; }
      master_id = m.id; project = m.name; unit = r.unit || undefined;
    }
    accepted.push({ row: i + 1, phone, nickname: r.nickname?.trim().slice(0, 40) || null, source, project, master_id, unit });
  }
  if (opts.dry) return { accepted: accepted.length, rejected };
  for (const a of accepted) {
    const leadId = await store.createProspectLead(a.nickname || `Prospek ····${last4(a.phone)}`);
    await store.saveConsent({ lead_id: leadId, phone: a.phone, phone_hash: store.hashPhone(a.phone), opted_in_at: null, opted_out_at: null, source: PROSPEK_SOURCE, paused: false, paused_reason: null });
    await store.saveProspect({ lead_id: leadId, nickname: a.nickname, source: a.source, project: a.project, ...(a.master_id ? { master_id: a.master_id } : {}), ...(a.unit ? { unit: a.unit } : {}), registered_by: actor, funnel: { registered_at: now.toISOString() }, status: "aktif" });
    await store.audit({ actor, lead_id: leadId, action_id: null, kind: "opt_in", body: null, reason: `${PROSPEK_SOURCE} (${SOURCES[a.source].label})`, result: "prospek didaftarkan; pemilik nomor menyatakan sudah memberi nomornya" });
    const draft = await draftMessage(store, "prospect_opening", { sumber: SOURCES[a.source].say });
    await queueMessage(store, { lead_id: leadId, kind: "opening", trigger: "Pembukaan prospek", dedupe_key: `prospect-open:${leadId}`, status: "ditahan", autonomy: "otomatis", reason: draft.problem ?? HELD_PROSPECT, body: draft.body, data: { opening: true, prospect: true, held: HELD_PROSPECT }, recipient: "customer", reply: false, not_after: null }, now, actor);
  }
  return { accepted: accepted.length, rejected };
}

/** Melepas pembukaan prospek yang ditahan, paling banyak coldPerDay per hari. Tanpa persetujuan legal tidak melepas apa pun. */
export async function releaseProspects(store: AgentStore, now: Date, actor = "agen") {
  const s = await store.settings();
  if (!s.prospectApproved) return 0;
  const today = wibDate(now);
  const rows = await store.actions();
  const used = rows.filter((a) => isProspectAction(a) && a.kind === "opening" && a.data.released_day === today).length;
  let room = Math.max(0, Math.floor(Number(s.coldPerDay))) - used;
  if (room <= 0) return 0;
  const consents = await store.consents();
  const held = rows.filter((a) => a.kind === "opening" && isProspectAction(a) && a.status === "ditahan" && a.data.held === HELD_PROSPECT && isProspek(consents.find((c) => c.lead_id === a.lead_id))).sort((a, b) => a.created_at.localeCompare(b.created_at));
  let n = 0;
  for (const a of held) {
    if (room-- <= 0) break;
    await change(store, a, { status: "disetujui", reason: null, data: { ...a.data, released_day: today } }, actor);
    n++;
  }
  return n;
}

const YES = /^\s*(ya|iya|y|yes|boleh|ok|oke|okay|setuju|mau|lanjut)\b/i;
const NO = /^\s*(tidak|nggak|enggak|gak|ga|jangan|bukan|no)\b/i;

async function cancelOpen(store: AgentStore, leadId: string, why: string) {
  for (const a of (await store.actions()).filter((x) => x.lead_id === leadId && x.recipient === "customer" && openStatuses.includes(x.status))) await change(store, a, { status: "dibatalkan", reason: why });
}
async function reply(store: AgentStore, leadId: string, template: TemplateCode, vars: Vars, key: string, now: Date) {
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: leadId, kind: "answer_question", trigger: "Prospek", dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { prospect: true }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + DAY)) }, now);
}

export type ProspectOutcome = "opted_in" | "declined" | "answered" | "recorded";
/** Balasan dari prospek yang belum setuju. Hanya YA yang membuka percakapan; pertanyaan dijawab dengan permintaan persetujuan, sekali per 24 jam. */
export async function handleProspectReply(store: AgentStore, c: Consent, text: string, now: Date): Promise<ProspectOutcome> {
  const lead = c.lead_id;
  const prospect = (await store.prospects()).find((p) => p.lead_id === lead);
  if (YES.test(text)) {
    await store.saveConsent({ ...c, opted_in_at: now.toISOString(), opted_out_at: null, source: PROSPEK_OPTIN, paused: false, paused_reason: null });
    await cancelOpen(store, lead, "Prospek sudah setuju dihubungi.");
    if (prospect) await store.saveProspect({ ...prospect, status: "aktif", funnel: { ...prospect.funnel, consented_at: prospect.funnel.consented_at ?? now.toISOString() } });
    await store.audit({ actor: "agen", lead_id: lead, action_id: null, kind: "opt_in", body: null, reason: PROSPEK_OPTIN, result: "prospek menyatakan setuju dihubungi" });
    const cust = (await store.customers()).find((x) => x.lead_id === lead);
    const nama = firstName(prospect?.nickname ?? cust?.name ?? "") || "Kak";
    // Alur: YA, lalu langsung minta KTP (pemberitahuan SLIK), baru SLIK dan profil. Prospek tidak menunggu kotak legal SLIK.
    {
      const draft = await draftMessage(store, "ktp_notice", { nama });
      await queueMessage(store, { lead_id: lead, kind: "ktp_notice" as AgentAction["kind"], trigger: "Minta KTP untuk SLIK", dedupe_key: `ktp-notice:${lead}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { prospect: true }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 3 * DAY)) }, now);
    }
    return "opted_in";
  }
  if (NO.test(text)) {
    await store.saveConsent({ ...c, opted_out_at: now.toISOString() });
    await cancelOpen(store, lead, "Prospek menolak dihubungi.");
    if (prospect) await store.saveProspect({ ...prospect, status: "berhenti" });
    await store.audit({ actor: "agen", lead_id: lead, action_id: null, kind: "opt_out", body: null, reason: "Prospek menolak", result: "tidak dihubungi lagi" });
    return "declined";
  }
  const rows = await store.actions();
  if (rows.some((a) => a.dedupe_key.startsWith(`prospect-ask:${lead}:`) && now.getTime() - Date.parse(a.created_at) < DAY)) return "recorded";
  await reply(store, lead, "reply_prospect_ask_yes", {}, `prospect-ask:${lead}:${now.getTime()}`, now);
  return "answered";
}

/** Tanpa balasan: tindak lanjut H+1 dan H+3 sejak pesan pertama terkirim, lalu H+4 dicatat tidak merespons. */
export async function prospectFollowUps(store: AgentStore, now: Date) {
  const s = await store.settings();
  if (!s.prospectApproved) return 0;
  const [rows, consents, messages, prospects] = await Promise.all([store.actions(), store.consents(), store.messages(), store.prospects()]);
  let n = 0;
  for (const p of prospects.filter((x) => x.status === "aktif")) {
    const c = consents.find((x) => x.lead_id === p.lead_id);
    if (!isProspek(c)) continue;
    const sent = rows.filter((a) => a.kind === "opening" && a.lead_id === p.lead_id && isProspectAction(a) && a.status === "terkirim" && a.sent_at).sort((a, b) => a.sent_at!.localeCompare(b.sent_at!))[0];
    if (!sent) continue;
    const from = Date.parse(sent.sent_at!);
    if (messages.some((m) => m.lead_id === p.lead_id && m.direction === "in" && Date.parse(m.at) >= from)) continue;
    const age = now.getTime() - from;
    const follow = async (key: string, template: TemplateCode) => {
      const draft = await draftMessage(store, template, {});
      const row = await queueMessage(store, { lead_id: p.lead_id, kind: "opening", trigger: "Prospek: tindak lanjut", dedupe_key: `${key}:${p.lead_id}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { opening: true, prospect: true }, recipient: "customer", reply: false, not_after: null }, now);
      if (row) n++;
    };
    if (age >= DAY) await follow("prospect-f1", "prospect_followup_1");
    if (age >= 3 * DAY) await follow("prospect-f2", "prospect_followup_2");
    if (age >= 4 * DAY) {
      await store.saveProspect({ ...p, status: "tidak_merespons" });
      await cancelOpen(store, p.lead_id, "Prospek tidak merespons.");
      n++;
    }
  }
  return n;
}

/** Tonggak corong dibaca dari data yang sudah ada (tidak butuh kait di jalur lain), dicatat sekali. */
export async function syncFunnel(store: AgentStore, now: Date) {
  const [prospects, customers, actions] = await Promise.all([store.prospects(), store.customers(), store.actions()]);
  let n = 0;
  for (const p of prospects) {
    const c: Customer | undefined = customers.find((x) => x.lead_id === p.lead_id);
    const f = { ...p.funnel };
    const set = (k: FunnelStep, at: string | null | undefined) => { if (at && !f[k]) f[k] = at; };
    set("ktp_at", actions.find((a) => a.kind === ("ktp_job" as AgentAction["kind"]) && a.lead_id === p.lead_id)?.created_at);
    if (!f.slik_at) set("slik_at", (await store.slikTimes(p.lead_id).catch(() => []))[0]);
    const decl = (c?.state?.declarations ?? []).find((d) => ["saving", "recovery", "sto"].includes(d.type));
    set("letter_at", decl ? (decl as { created_at?: string }).created_at ?? now.toISOString() : null);
    set("program_at", (c?.state?.programs ?? []).some((x) => x.status === "active" || x.status === "completed") ? now.toISOString() : null);
    if (FUNNEL.some((k) => f[k] !== p.funnel[k])) { await store.saveProspect({ ...p, funnel: f }); n++; }
  }
  return n;
}

/** Jumlah prospek yang sampai (atau melewati) tiap tahap corong. */
export function funnelCounts(prospects: Prospect[]) {
  return FUNNEL.map((k) => ({ step: k, label: FUNNEL_LABEL[k], count: prospects.filter((p) => !!p.funnel[k]).length }));
}

/** Tahap yang dibaca admin di tabel, dari tonggak dan status. */
export function prospectStage(p: Prospect, consent: Consent | null | undefined): string {
  if (consent?.opted_out_at || p.status === "berhenti") return "Berhenti";
  if (p.status === "tidak_merespons") return "Tidak merespons";
  const last = [...FUNNEL].reverse().find((k) => p.funnel[k]);
  return last === "registered_at" || !last ? "Menunggu persetujuan" : { consented_at: "Setuju, konsultasi awal", ktp_at: "KTP diterima", slik_at: "SLIK selesai", data_at: "Data lengkap", letter_at: "Surat siap", program_at: "Program aktif" }[last as Exclude<FunnelStep, "registered_at">];
}

