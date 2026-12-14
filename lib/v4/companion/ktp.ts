// Jalur KTP otomatis (Fase 3B langkah 3-4): pemberitahuan SLIK, KTP diterima SETELAH pemberitahuan = persetujuan,
// OCR, konfirmasi nama dan tanggal lahir oleh nasabah, lalu BI Checking lewat pagar biaya.
// Semua mati sampai pemilik menyalakan slikNoticeApproved (legal). Pemeriksaan berbayar hanya lewat executeBiCheck.
import { createHash, randomUUID } from "node:crypto";
import { wibDate } from "../agent/policy";
import { draftMessage, escalateToAdmin, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import { firstName, optedIn } from "../agent/tools";
import type { Inbound } from "../agent/transport";
import type { AgentAction, Customer, NewAction } from "../agent/types";
import { tanggal, type TemplateCode } from "../agent/text";
import { executeBiCheck, type BiRunner } from "./bi-flow";
import { parseDob } from "./opening";

export const KTP_CONSENT_DAYS = 180;
/** Kunci permintaan turunan yang tetap berformat UUID (SkorPintar mewajibkan UUID) dan stabil untuk pekerjaan yang sama, jadi aman diulang. */
export function subKey(key: string, part: string) {
  const h = createHash("sha256").update(`${key}:${part}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export type JobStep = "received" | "awaiting_confirm" | "confirmed" | "ready_check" | "done" | "failed" | "uncertain";
export type JobData = { step: JobStep; path: string; msg_id: string; notice_at: string; ktp_at: string; key: string; run_id?: string; name?: string | null; dob?: string | null; nik4?: string | null; note?: string };

const noticeKey = (lead: string) => `ktp-notice:${lead}`;
const earlyKey = (lead: string) => `ktp-early:${lead}`;
const jobKey = (lead: string) => `ktp-job:${lead}`;
const DAY = 86_400_000;

/** Kalimat jalur KTP untuk prospek portal KPR BRI (sapaan "Anda", tanpa bahasa SiapKPR). */
const PORTAL_KTP: Partial<Record<TemplateCode, (v: Record<string, string>) => string>> = {
  reply_ktp_received: () => "KTP sudah saya terima. Saya baca datanya dulu ya, sebentar.",
  reply_ktp_confirm: (v) => `Nama ${v.nama_ktp}, lahir ${v.tgl}, NIK berakhiran ${v.nik4}. Sudah betul? Balas YA kalau betul. Kalau ada yang keliru, tulis koreksinya ya.`,
  reply_ktp_done: () => "Siap. Riwayat kredit Anda sedang saya periksa. Biasanya selesai hari ini, nanti hasilnya saya kirim di sini.",
  reply_ktp_unclear: (v) => `KTP belum bisa saya baca penuh karena ${v.alasan}. Silakan kirim ulang sebagai foto yang lurus, terang, dan tidak terpotong.`,
  reply_ktp_format: (v) => `KTP belum bisa saya proses karena ${v.alasan}. Silakan kirim ulang sebagai foto JPG atau PNG, maksimal 5 MB.`,
};
async function reply(store: AgentStore, leadId: string, template: TemplateCode, vars: Record<string, string>, key: string, now: Date) {
  const portalText = PORTAL_KTP[template];
  if (portalText && (await store.prospects()).some((p) => p.lead_id === leadId && p.portal)) { template = "reply_prospect_status"; vars = { status: portalText(vars) }; }
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: leadId, kind: "answer_question", trigger: "KTP", dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: {}, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + DAY)) }, now);
}
const job = async (store: AgentStore, leadId: string) => (await store.actions()).find((a) => a.dedupe_key === jobKey(leadId) && a.kind === "ktp_job") ?? null;
const jobData = (a: AgentAction) => a.data as unknown as JobData;
const setJob = (store: AgentStore, a: AgentAction, patch: Partial<JobData>, reason?: string) => store.updateAction(a.id, { data: { ...a.data, ...patch } as never, ...(reason ? { reason } : {}) });

/** Foto KTP: kiriman sebagai foto, atau berkas gambar (PNG/JPG yang dikirim sebagai dokumen). */
/** Alasan KTP tidak bisa diproses OCR, atau null bila format dan ukurannya cocok. */
export function ktpProblem(f: { bytes: Uint8Array; mime: string }): string | null {
  if (!/^image\/(jpeg|jpg|png|webp)$/i.test(f.mime)) return `formatnya ${f.mime.replace(/^image\//i, "").toUpperCase() || "ini"} belum bisa saya baca`;
  if (f.bytes.length > 5 * 1024 * 1024) return "ukuran fotonya lebih dari 5 MB";
  return null;
}
export const ktpFile = (msg: Inbound) => msg.image ?? (msg.document && /^image\//i.test(msg.document.mime) ? { bytes: msg.document.bytes, mime: msg.document.mime } : null);

/** Kirim pemberitahuan SLIK ke nasabah yang belum pernah diperiksa. Tidak berjalan tanpa persetujuan legal teks. */
export async function askForKtp(store: AgentStore, c: Customer, now: Date) {
  const settings = await store.settings();
  if (!settings.slikNoticeApproved) return false;
  const consent = await store.consent(c.lead_id);
  if (!optedIn(consent) || consent!.paused) return false;
  if ((await store.slik(c.lead_id).catch(() => [])).length || c.bi_consent_expires) return false; // sudah pernah diperiksa
  if ((c.state?.programs ?? []).some((p) => p.status !== "draft")) return false;
  // KTP sudah diterima atau sudah ada sebagai dokumen: tidak diminta lagi.
  if (await job(store, c.lead_id)) return false;
  if ((c.state?.financial_documents ?? []).some((d) => d.kind === ("ktp" as never) && d.status !== "superseded")) return false;
  // Prospek dari portal meminta KTP lewat alur portalnya sendiri (setelah AJUKAN, kunci pesan sama); siklus ini jangan menyerobot lebih dulu.
  if ((await store.prospects()).some((p) => p.lead_id === c.lead_id && p.portal)) return false;
  const draft = await draftMessage(store, "ktp_notice", { nama: firstName(c.name) });
  const row = await queueMessage(store, { lead_id: c.lead_id, kind: "ktp_notice" as NewAction["kind"], trigger: "Minta KTP untuk SLIK", dedupe_key: noticeKey(c.lead_id), status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: {}, recipient: "customer", reply: false, not_after: wibDate(new Date(now.getTime() + 3 * DAY)) }, now);
  return !!row;
}

/** Minta KTP ke nasabah yang belum pernah diperiksa, paling banyak waveSize per hari. */
export async function askKtpCycle(store: AgentStore, now: Date) {
  const settings = await store.settings();
  if (!settings.enabled || !settings.slikNoticeApproved) return;
  const today = wibDate(now);
  let left = settings.waveSize - (await store.actions()).filter((a) => a.kind === ("ktp_notice" as AgentAction["kind"]) && a.created_at.slice(0, 10) === today).length;
  for (const c of await store.customers()) {
    if (left <= 0) break;
    if (await askForKtp(store, c, now)) left--;
  }
}

/** KTP yang diterima langsung dipetakan sebagai dokumen KTP debitur (tab Dokumen); gagal tidak menghentikan jalur SLIK. */
async function mapKtp(store: AgentStore, leadId: string, path: string, now: Date) {
  const actor = store.agentActor;
  if (!actor) return;
  await store.transact(leadId, actor, "financial-document-save", { kind: "ktp", owner: "borrower", month: wibDate(now).slice(0, 7), path, name: "KTP (WhatsApp).png", metadata: {}, auto_note: "Dipetakan otomatis oleh Jennie dari KTP yang dikirim nasabah." } as never).catch(() => {});
}

async function startJob(store: AgentStore, leadId: string, path: string, msgId: string, noticeAt: string, now: Date) {
  const data: JobData = { step: "received", path, msg_id: msgId, notice_at: noticeAt, ktp_at: now.toISOString(), key: randomUUID() };
  await queueMessage(store, { lead_id: leadId, kind: "ktp_job" as NewAction["kind"], trigger: "KTP diterima", dedupe_key: jobKey(leadId), status: "ditahan", autonomy: "usulan", reason: "KTP diterima setelah pemberitahuan; menunggu diproses.", body: null, data: data as never, recipient: "admin", reply: false, not_after: null }, now);
}

/**
 * Pesan masuk dari nasabah pada jalur KTP. Mengembalikan "answered" bila ditangani, null bila bukan urusan jalur ini.
 * KTP hanya dianggap persetujuan bila tiba SETELAH pemberitahuan terkirim; sebelum itu disimpan dan nasabah diminta mengonfirmasi.
 */
export async function handleKtpInbound(store: AgentStore, c: Customer, msg: Inbound, now: Date, live: boolean): Promise<"answered" | null> {
  const settings = await store.settings();
  if (!settings.slikNoticeApproved && !(await store.prospects()).some((p) => p.lead_id === c.lead_id)) return null;
  const leadId = c.lead_id;
  const actions = await store.actions();
  const notice = actions.find((a) => a.dedupe_key === noticeKey(leadId));
  const existing = await job(store, leadId);
  const file = ktpFile(msg);
  const nama = firstName(c.name);
  // 1. Jawaban konfirmasi data KTP.
  if (existing && jobData(existing).step === "awaiting_confirm" && msg.text) {
    const said = msg.text.trim();
    // Pertanyaan bukan koreksi data: biarkan dijawab jalur percakapan, konfirmasi tetap menunggu.
    if (/\?/.test(said)) return null;
    if (/^(ya|iya|y|benar|betul|sesuai|ok|oke|baik|sip|siap|udah\s+(benar|betul)|sudah\s+(benar|betul)|sudah|udah)\b/i.test(said)) {
      await setJob(store, existing, { step: "confirmed" }, "Nasabah mengonfirmasi data KTP.");
      if (live) await reply(store, leadId, "reply_ktp_done", { nama }, `ktp-done:${msg.wa_id}`, now);
      return "answered";
    }
    await escalateToAdmin(store, { lead_id: leadId, key: `ktp-fix:${msg.wa_id}`, reason: "Nasabah mengoreksi data KTP hasil OCR. Periksa dan konfirmasi manual di detail lead.", trigger: "Koreksi data KTP" }, now);
    await setJob(store, existing, { step: "awaiting_confirm", note: "koreksi_manual" });
    return "answered";
  }
  // KTP yang gagal dibaca boleh dikirim ulang: pekerjaan yang sama dipakai lagi dengan berkas baru.
  const retry = !!existing && jobData(existing).step === "failed" && !!file && !!notice?.sent_at;
  if (existing && !retry) return null;
  // 2. "LANJUT" memakai foto yang tadi disimpan sebelum pemberitahuan.
  const early = actions.find((a) => a.dedupe_key === earlyKey(leadId));
  if (!file && early && notice?.sent_at && /^\s*lanjut\b/i.test(msg.text ?? "")) {
    await startJob(store, leadId, String(early.data.path), String(early.data.msg_id), notice.sent_at, now);
    if (live) await reply(store, leadId, "reply_ktp_received", { nama }, `ktp-recv:${msg.wa_id}`, now);
    return "answered";
  }
  if (!file) return null;
  // Format yang tidak bisa dibaca OCR (hanya JPG, PNG, WEBP sampai 5 MB): sebut alasannya, jangan diproses.
  const problem = ktpProblem(file);
  if (problem) {
    if (live) await reply(store, leadId, "reply_ktp_format", { nama, alasan: problem }, `ktp-format:${msg.wa_id}`, now);
    return "answered";
  }
  // 3. Foto sebelum pemberitahuan terkirim: simpan, kirim pemberitahuan, jangan proses.
  if (!notice?.sent_at) {
    const saved = await store.saveFile(leadId, file.bytes, file.mime, "ktp-whatsapp", "ktp-whatsapp").catch(() => null);
    if (!saved) return null;
    await queueMessage(store, { lead_id: leadId, kind: "escalation", trigger: "KTP sebelum pemberitahuan", dedupe_key: earlyKey(leadId), status: "ditahan", autonomy: "usulan", reason: "KTP diterima sebelum pemberitahuan SLIK terkirim; belum diproses.", body: null, data: { path: saved.path, msg_id: msg.wa_id }, recipient: "admin", reply: false, not_after: null }, now);
    if (!notice) await askForKtp(store, c, now);
    if (live) await reply(store, leadId, "reply_ktp_early", { nama }, `ktp-early-r:${msg.wa_id}`, now);
    return "answered";
  }
  // 4. Foto setelah pemberitahuan: persetujuan + proses.
  const saved = await store.saveFile(leadId, file.bytes, file.mime, "ktp-whatsapp", "ktp-whatsapp").catch(() => null);
  if (!saved) {
    await escalateToAdmin(store, { lead_id: leadId, key: `ktp-save:${msg.wa_id}`, reason: "KTP masuk tetapi gagal disimpan. Minta kirim ulang.", trigger: "KTP gagal disimpan" }, now);
    return "answered";
  }
  await mapKtp(store, leadId, saved.path, now);
  if (retry && existing) await setJob(store, existing, { step: "received", path: saved.path, msg_id: msg.wa_id, ktp_at: now.toISOString(), key: randomUUID(), run_id: undefined, name: undefined, dob: undefined, nik4: undefined }, "KTP dikirim ulang; menunggu diproses.");
  else await startJob(store, leadId, saved.path, msg.wa_id, notice.sent_at, now);
  if (live) await reply(store, leadId, "reply_ktp_received", { nama }, `ktp-recv:${msg.wa_id}`, now);
  return "answered";
}

/** Menjalankan langkah berikutnya tiap pekerjaan KTP. Dipanggil dari plan(); tanpa pelaksana (bi) tidak melakukan apa pun. */
export async function ktpPipeline(store: AgentStore, now: Date, bi?: BiRunner) {
  if (!bi) {
    // Tanpa akun agen (WA_AGENT_USER_ID) KTP tidak bisa diproses: jangan diam, beri tahu admin sekali per nasabah.
    for (const a of (await store.actions()).filter((x) => x.kind === ("ktp_job" as AgentAction["kind"]) && x.lead_id && jobData(x).step === "received" && now.getTime() - Date.parse(x.created_at) > 60_000))
      await escalateToAdmin(store, { lead_id: a.lead_id!, key: `ktp-no-agent:${a.lead_id}`, reason: "KTP prospek sudah diterima tetapi belum bisa diproses: akun agen WhatsApp (WA_AGENT_USER_ID) belum diatur di server dan worker. Isi variabel itu dengan id anggota admin organisasi, lalu restart.", trigger: "KTP menunggu akun agen" }, now);
    return;
  }
  const settings = await store.settings();
  const allProspects = await store.prospects();
  const prospects = new Set(allProspects.map((p) => p.lead_id));
  const portalLeads = new Set(allProspects.filter((p) => p.portal).map((p) => p.lead_id));
  const customers = await store.customers();
  for (const a of (await store.actions()).filter((x) => x.kind === ("ktp_job" as AgentAction["kind"]))) {
    if (!settings.slikNoticeApproved && !(a.lead_id && prospects.has(a.lead_id))) continue;
    const d = jobData(a), c = customers.find((x) => x.lead_id === a.lead_id);
    if (!c || !a.lead_id) continue;
    const fail = async (why: string, step: JobStep = "failed") => {
      await setJob(store, a, { step }, why);
      // Prospek portal sudah diberi tahu "sedang diperiksa"; jangan dibiarkan menunggu tanpa kabar bila pemeriksaan berhenti.
      if (portalLeads.has(a.lead_id!) && d.step !== "received") await reply(store, a.lead_id!, "reply_prospect_status", { status: "Pemeriksaan riwayat kredit Anda perlu ditinjau tim kami dulu, jadi belum bisa selesai otomatis. Tim kami akan menghubungi Anda lewat WhatsApp ini secepatnya." }, `ktp-halt:${a.id}`, now);
      await escalateToAdmin(store, { lead_id: a.lead_id!, key: `ktp-${step}:${a.id}:${d.step}`, reason: why, trigger: "Jalur KTP berhenti" }, now); };
    try {
      if (d.step === "received") {
        // Persetujuan dicatat sebelum data kredit disentuh; bukti: id/hash pemberitahuan, id pesan KTP, kedua waktu.
        const notice = (await store.actions()).find((x) => x.dedupe_key === noticeKey(a.lead_id!));
        const noticeHash = (await import("node:crypto")).createHash("sha256").update(notice?.body ?? "").digest("hex");
        await bi.recordConsent(a.lead_id, { notice_id: notice?.id ?? null, notice_hash: noticeHash, ktp_msg_id: d.msg_id, notice_at: d.notice_at, ktp_at: d.ktp_at, phone_hash: (await store.consent(a.lead_id))?.phone_hash ?? null, lead_id: a.lead_id }, new Date(now.getTime() + KTP_CONSENT_DAYS * DAY).toISOString());
        const r = await bi.upload(a.lead_id, d.path, d.key);
        if (!r.name || !r.dob || !r.nik4) {
          // Penyedia OCR tidak melaporkan penyebabnya; yang disebut hanya bagian yang memang tidak terbaca.
          const kurang = [!r.name && "namanya", !r.dob && "tanggal lahirnya", !r.nik4 && "NIK-nya"].filter(Boolean) as string[];
          const alasan = kurang.length === 3 ? "tulisan di fotonya belum terbaca jelas" : `${kurang.join(" dan ")} belum terbaca`;
          await setJob(store, a, { step: "failed" }, "KTP tidak terbaca penuh: " + alasan + ".");
          await reply(store, a.lead_id, "reply_ktp_unclear", { nama: firstName(c.name), alasan }, `ktp-unclear:${a.id}:${d.ktp_at}`, now);
          continue;
        }
        await setJob(store, a, { step: "awaiting_confirm", run_id: r.runId, name: r.name, dob: r.dob, nik4: r.nik4 }, "Menunggu nasabah mengonfirmasi data KTP.");
        const dob = r.dob ? parseDob(r.dob) : null;
        await reply(store, a.lead_id, "reply_ktp_confirm", { nama: firstName(c.name), nama_ktp: r.name ?? "(tidak terbaca)", tgl: /^\d{4}-\d{2}-\d{2}$/.test(String(dob ?? r.dob)) ? tanggal(String(dob ?? r.dob)) : dob ?? r.dob ?? "(tidak terbaca)", nik4: r.nik4 ?? "????" }, `ktp-confirm:${a.id}`, now);
      } else if (d.step === "confirmed") {
        await bi.confirm(a.lead_id, String(d.run_id), subKey(d.key, "confirm"));
        await setJob(store, a, { step: "ready_check" }, "Data KTP terkonfirmasi; menunggu BI Checking.");
      } else if (d.step === "ready_check") {
        const out = await executeBiCheck(store, bi, a.lead_id, { explicit: false, recheck: false, key: subKey(d.key, "check"), actor: "agen" }, now);
        if (out.status === "ok") await setJob(store, a, { step: "done" }, "BI Checking selesai.");
        else if (out.status === "uncertain") await fail("BI Checking belum pasti hasilnya. Jangan diulang; rekonsiliasi di Cek SLIK.", "uncertain");
        else if (out.status === "failed") await fail(`BI Checking gagal: ${out.message ?? "tanpa keterangan"}. Token dikembalikan bila gagal pasti.`);
        else await setJob(store, a, { note: out.blockers?.join(" ") }, `Menunggu klik admin: ${out.blockers?.join(" ")}`);
      }
    } catch (e) {
      await fail(`Langkah ${d.step} gagal: ${e instanceof Error ? e.message : "galat"}.`);
    }
  }
}
