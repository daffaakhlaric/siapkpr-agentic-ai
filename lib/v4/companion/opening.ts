// Pembukaan kontak nasabah eksisting (Fase 3C). Nomor yang diisi admin untuk nasabah lama TIDAK langsung opt-in: kontaknya berstatus
// pembukaan sampai nasabah mengonfirmasi identitas (tanggal lahir). Sebelum itu tidak ada pesan apa pun selain pembukaan tanpa data pribadi.
import { initialEnrichment } from "../enrichment";
import { normalizePhone } from "../agent/inbound";
import { wibDate } from "../agent/policy";
import { change, draftMessage, escalateToAdmin, queueMessage } from "../agent/queue";
import type { TemplateCode, Vars } from "../agent/text";
import { firstName, optedIn } from "../agent/tools";
import type { AgentStore } from "../agent/store";
import type { AgentAction, Consent, Customer } from "../agent/types";

/** Sumber consent untuk kontak yang masih menunggu konfirmasi identitas. */
export const PEMBUKAAN_SOURCE = "Pembukaan: menunggu konfirmasi identitas";
/** Alasan jeda/berhenti bila nasabah menyatakan nomor ini bukan miliknya atau identitas gagal dikonfirmasi. */
export const WRONG_NUMBER = "Nomor salah";
/** Alasan pesan pembukaan ditahan sampai gelombang dilepas. */
export const HELD_OPENING = "Menunggu gelombang pembukaan";
export const DOB_SOURCE = "Dikonfirmasi tanggal lahir (pembukaan)";
const DAY = 86_400_000;
const openStatuses = ["diusulkan", "disetujui", "ditahan"];

/** Kontak yang sudah dibuat tetapi belum opt-in karena identitas belum dikonfirmasi. */
export const isPembukaan = (c: Consent | null | undefined): boolean => !!c && !c.opted_in_at && !c.opted_out_at && c.source === PEMBUKAAN_SOURCE;

const MONTHS: Record<string, number> = {
  januari: 1, jan: 1, january: 1, februari: 2, feb: 2, february: 2, pebruari: 2, maret: 3, mar: 3, march: 3, april: 4, apr: 4, mei: 5, may: 5, juni: 6, jun: 6, june: 6,
  juli: 7, jul: 7, july: 7, agustus: 8, agu: 8, agt: 8, aug: 8, august: 8, september: 9, sep: 9, sept: 9, oktober: 10, okt: 10, oct: 10, october: 10,
  november: 11, nov: 11, desember: 12, des: 12, dec: 12, december: 12,
};

function valid(y: number, m: number, d: number, today = new Date()): string | null {
  if (y < 1900 || y > today.getFullYear() - 17 || m < 1 || m > 12 || d < 1) return null;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > dim) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Tanggal lahir dari teks bebas (dd-mm-yyyy, d/m/yyyy, ddmmyyyy, yyyy-mm-dd, "8 April 1998"). null bila tidak ada tanggal yang sah. */
export function parseDob(text: string): string | null {
  const t = (text ?? "").toLowerCase();
  let m = t.match(/(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = t.match(/(?<!\d)(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})(?!\d)/);
  if (m) return valid(+m[3], +m[2], +m[1]);
  m = t.match(/(?<!\d)(\d{2})(\d{2})(\d{4})(?!\d)/);
  if (m) return valid(+m[3], +m[2], +m[1]);
  m = t.match(/(?<!\d)(\d{1,2})\s*([a-z]{3,9})\.?\s*(\d{4})(?!\d)/);
  if (m && MONTHS[m[2]]) return valid(+m[3], MONTHS[m[2]], +m[1]);
  return null;
}

const customerOf = async (store: AgentStore, leadId: string) => (await store.customers()).find((c) => c.lead_id === leadId);
const dobOf = (c: Customer | undefined): string | null => {
  try {
    const d: any = c?.state ? initialEnrichment(c.state) : null;
    const v = d?.borrower?.birth_date;
    return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
  } catch {
    return null;
  }
};

async function cancelOpen(store: AgentStore, leadId: string, why: string, only?: (a: AgentAction) => boolean) {
  for (const a of (await store.actions()).filter((x) => x.lead_id === leadId && x.recipient === "customer" && openStatuses.includes(x.status) && (only ? only(x) : true)))
    await change(store, a, { status: "dibatalkan", reason: why });
}
const isOpeningAction = (a: AgentAction) => a.kind === ("opening" as AgentAction["kind"]);

/** Balasan ke kontak pembukaan: satu-satunya jenis pesan selain pembukaan yang boleh keluar sebelum identitas terkonfirmasi. */
async function reply(store: AgentStore, leadId: string, template: TemplateCode, vars: Vars, key: string, now: Date) {
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: leadId, kind: "answer_question", trigger: "Pembukaan", dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { opening: true }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + DAY)) }, now);
}

/** Pemeriksaan sebelum nomor boleh dibuka; null bila boleh. Dipakai pratinjau impor dan startOpening. */
export async function checkOpening(store: AgentStore, leadId: string, rawPhone: string): Promise<{ problem: string | null; phone: string | null }> {
  const phone = normalizePhone(rawPhone);
  if (!phone) return { problem: "Nomor WhatsApp tidak valid.", phone: null };
  const hash = store.hashPhone(phone);
  const own = await store.consent(leadId);
  const fail = (problem: string) => ({ problem, phone });
  if (optedIn(own)) return fail("Nasabah ini sudah punya kontak WhatsApp aktif.");
  const same = await store.consentsByPhone(hash);
  if (same.some((c) => c.opted_out_at && c.paused_reason !== WRONG_NUMBER)) return fail("Nomor ini pernah membalas STOP atau meminta berhenti, tidak boleh dihubungi lagi.");
  if (same.some((c) => c.lead_id !== leadId && !c.opted_out_at)) return fail("Nomor ini sudah dipakai nasabah lain.");
  if (own?.opted_out_at && own.paused_reason !== WRONG_NUMBER) return fail("Nasabah ini meminta berhenti (STOP), tidak boleh dihubungi lagi.");
  return { problem: null, phone };
}

/** Nomor diisi admin untuk nasabah eksisting: kontak pembukaan dibuat dan pesan pembukaan ditahan sampai gelombang dilepas. */
export async function startOpening(store: AgentStore, leadId: string, rawPhone: string, actor: string, now: Date) {
  const { problem, phone } = await checkOpening(store, leadId, rawPhone);
  if (problem || !phone) throw new Error(problem ?? "Nomor WhatsApp tidak valid.");
  const hash = store.hashPhone(phone);
  if (await store.consent(leadId)) await cancelOpen(store, leadId, "Nomor diganti.", isOpeningAction);
  await store.saveConsent({ lead_id: leadId, phone, phone_hash: hash, opted_in_at: null, opted_out_at: null, source: PEMBUKAAN_SOURCE, paused: false, paused_reason: null });
  await store.audit({ actor, lead_id: leadId, action_id: null, kind: "opening_start", body: null, reason: PEMBUKAAN_SOURCE, result: "nomor dicatat, pembukaan menunggu gelombang" });
  const draft = await draftMessage(store, "opening_existing", {});
  return queueMessage(store, { lead_id: leadId, kind: "opening" as AgentAction["kind"], trigger: "Pembukaan nasabah eksisting", dedupe_key: `opening:${leadId}:${now.getTime()}`, status: "ditahan", autonomy: "otomatis", reason: draft.problem ?? HELD_OPENING, body: draft.body, data: { opening: true, held: HELD_OPENING }, recipient: "customer", reply: false, not_after: null }, now, actor);
}

/** Melepas pesan pembukaan yang ditahan, sebanyak ukuran gelombang per hari. Wajib ada persetujuan legal. */
export async function releaseWave(store: AgentStore, now: Date, actor = "agen") {
  const s: any = await store.settings();
  if (!s.openingApproved) throw new Error("Teks pembukaan belum disetujui legal. Aktifkan persetujuan legal di pengaturan sebelum melepas gelombang.");
  const today = wibDate(now),
    size = Math.max(0, Math.floor(Number(s.waveSize ?? 20)));
  const rows = await store.actions();
  const used = rows.filter((a) => isOpeningAction(a) && a.data.released_day === today).length;
  const room = size - used;
  if (room <= 0) return 0;
  const [customers, consents] = await Promise.all([store.customers(), store.consents()]);
  const held = rows.filter((a) => isOpeningAction(a) && a.status === "ditahan" && a.data.held === HELD_OPENING && isPembukaan(consents.find((c) => c.lead_id === a.lead_id)));
  const score = (a: AgentAction) => {
    const c = customers.find((x) => x.lead_id === a.lead_id);
    return (c?.state?.programs?.length ? 2 : 0) + (c?.bi_consent_expires && Date.parse(c.bi_consent_expires) > now.getTime() ? 1 : 0);
  };
  held.sort((a, b) => score(b) - score(a) || a.created_at.localeCompare(b.created_at) || String(a.lead_id).localeCompare(String(b.lead_id)));
  let n = 0;
  for (const a of held.slice(0, room)) {
    await change(store, a, { status: "disetujui", reason: null, data: { ...a.data, released_day: today } }, actor);
    n++;
  }
  return n;
}

async function confirm(store: AgentStore, c: Consent, source: string, actor: string, now: Date) {
  await store.saveConsent({ ...c, opted_in_at: now.toISOString(), opted_out_at: null, source, paused: false, paused_reason: null });
  await cancelOpen(store, c.lead_id, "Identitas sudah terkonfirmasi.", isOpeningAction);
  await store.audit({ actor, lead_id: c.lead_id, action_id: null, kind: "opt_in", body: null, reason: source, result: "identitas terkonfirmasi, opt-in dicatat" });
  const cust = await customerOf(store, c.lead_id);
  await reply(store, c.lead_id, "reply_identity_ok", { nama: firstName(cust?.name ?? "") || "Bapak/Ibu" }, `opening-ok:${c.lead_id}`, now);
}

/** Admin mengonfirmasi identitas secara manual (tanggal lahir tidak ada di data, atau sudah dicek lewat telepon). */
export async function confirmIdentity(store: AgentStore, leadId: string, actor: string, now: Date) {
  const c = await store.consent(leadId);
  if (!isPembukaan(c)) throw new Error("Nasabah ini tidak sedang menunggu konfirmasi identitas.");
  await confirm(store, c!, "Dikonfirmasi admin (pembukaan)", actor, now);
}

async function reject(store: AgentStore, c: Consent, why: string, now: Date) {
  await store.saveConsent({ ...c, opted_out_at: now.toISOString(), paused_reason: WRONG_NUMBER });
  await cancelOpen(store, c.lead_id, "Nomor ditandai salah.");
  await escalateToAdmin(store, { lead_id: c.lead_id, key: `opening-wrong:${c.lead_id}:${now.getTime()}`, reason: `${why} Nomor dimatikan; periksa dan isi nomor yang benar.`, trigger: "Pembukaan: identitas tidak cocok" }, now);
}

const WRONG = /salah\s+(nomor|sambung|orang|kirim)|nomor\s+(ini\s+|saya\s+)?salah|bukan\s+(saya|nomor\s+(saya|ini)|nasabah|milik\s+saya)|keliru\s+nomor/i;

export type OpeningOutcome = "confirmed" | "answered" | "rejected" | "queued" | "recorded";
/** Balasan dari kontak pembukaan: hanya tanggal lahir yang diproses; selain itu diminta menyebut tanggal lahir. */
export async function handleOpeningReply(store: AgentStore, c: Consent, text: string, now: Date): Promise<OpeningOutcome> {
  const lead = c.lead_id;
  if (WRONG.test(text)) {
    await reject(store, c, "Nasabah menyatakan nomor ini bukan miliknya (identitas tidak cocok).", now);
    return "rejected";
  }
  const dob = parseDob(text);
  const rows = await store.actions();
  if (dob) {
    const cust = await customerOf(store, lead);
    const known = dobOf(cust);
    if (!known) {
      await escalateToAdmin(store, { lead_id: lead, key: `opening-manual:${lead}`, reason: "Tanggal lahir belum ada di data; konfirmasi identitas harus manual oleh admin.", trigger: "Pembukaan: konfirmasi manual" }, now);
      if (!rows.some((a) => a.dedupe_key === `opening-manual-reply:${lead}`)) await reply(store, lead, "reply_identity_manual", {}, `opening-manual-reply:${lead}`, now);
      return "queued";
    }
    if (known === dob) {
      await confirm(store, c, DOB_SOURCE, "agen", now);
      return "confirmed";
    }
    if (rows.some((a) => a.dedupe_key === `opening-retry:${lead}`)) {
      await reject(store, c, "Tanggal lahir yang disebut dua kali tidak cocok (identitas tidak terkonfirmasi).", now);
      return "rejected";
    }
    await reply(store, lead, "reply_dob_retry", {}, `opening-retry:${lead}`, now);
    return "answered";
  }
  // Bukan tanggal lahir: minta sekali, jangan diulang dalam 24 jam.
  const recent = rows.some((a) => a.dedupe_key.startsWith(`opening-ask:${lead}:`) && now.getTime() - Date.parse(a.created_at) < DAY);
  if (recent) return "recorded";
  await reply(store, lead, "reply_ask_dob", {}, `opening-ask:${lead}:${now.getTime()}`, now);
  return "answered";
}

/** Tindak lanjut bila pembukaan tidak dibalas: pesan ke-2 setelah 2 hari, ke-3 setelah 5 hari, lalu tugas telepon admin setelah 8 hari. */
export async function openingFollowUps(store: AgentStore, now: Date) {
  const [rows, consents, messages] = await Promise.all([store.actions(), store.consents(), store.messages()]);
  let n = 0;
  for (const c of consents.filter(isPembukaan)) {
    const sent = rows.filter((a) => isOpeningAction(a) && a.lead_id === c.lead_id && a.status === "terkirim" && a.sent_at && a.data.held === HELD_OPENING).sort((a, b) => a.sent_at!.localeCompare(b.sent_at!))[0];
    if (!sent) continue;
    const from = Date.parse(sent.sent_at!);
    if (messages.some((m) => m.lead_id === c.lead_id && m.direction === "in" && Date.parse(m.at) >= from)) continue;
    const age = now.getTime() - from;
    const follow = async (key: string, template: TemplateCode) => {
      const draft = await draftMessage(store, template, {});
      const row = await queueMessage(store, { lead_id: c.lead_id, kind: "opening" as AgentAction["kind"], trigger: "Pembukaan: tindak lanjut", dedupe_key: `${key}:${c.lead_id}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { opening: true }, recipient: "customer", reply: false, not_after: null }, now);
      if (row) n++;
    };
    if (age >= 2 * DAY) await follow("opening-f1", "opening_followup_1");
    if (age >= 5 * DAY) await follow("opening-f2", "opening_followup_2");
    if (age >= 8 * DAY) {
      const r = await escalateToAdmin(store, { lead_id: c.lead_id, key: `opening-none:${c.lead_id}`, reason: "Pembukaan tidak dibalas 8 hari: telepon nasabah untuk memastikan nomor dan identitas.", trigger: "Pembukaan: tidak merespons" }, now);
      if (r) n++;
    }
  }
  return n;
}
