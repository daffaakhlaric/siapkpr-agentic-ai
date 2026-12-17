// Orkestrasi agen: rencana harian, pengiriman antrean, pesan masuk, dan tindakan admin.
// Setiap perubahan tercatat di audit agen. State V4 hanya diubah lewat mesin pembayaran (validation.ts).
import { canSendNow, isQuiet, resolvePolicies, wibDate, wibTime } from "./policy";
import { classify, normalizePhone, type Intent } from "./inbound";
import { hasSensitiveNumber, rupiah, tanggal, type TemplateCode, type Vars } from "./text";
import { autoApprove, change, draftMessage, escalateToAdmin, queueMessage } from "./queue";
import { recordPaymentProof } from "./validation";
import { syncContacts } from "./contacts";
import { nextActions } from "../companion/lifecycle";
import { answerDocQuestion, routeInboundFile, type DocumentDeps } from "../companion/document-intake";
import { introduce, referToPrevious, splitBubbles, typingDelay, varyOpener } from "../companion/message-shape";
import { offerRelief, policyOf, proposeRelief, reliefOffer, type ReliefOffer } from "../companion/relief";
import { runLevels } from "../companion/autonomy-admin";
import { extractFacts, mergeFacts } from "../companion/memory";
import { asksForHuman, asksIfBot } from "../companion/persona";
import { handleOpeningReply, isPembukaan, openingFollowUps } from "../companion/opening";
import { handleProspectReply, isProspek, prospectFollowUps, releaseProspects, syncFunnel } from "../companion/prospect";
import { CONVERSATION_INTENTS, converseInbound, type ConversationDeps } from "../companion/conversation-intake";
import { claimsPayoff, openDebtTasks, receivePayoffProof } from "../companion/payoff";
import { slikCycle } from "../companion/slik-cycle";
import { handleProfileAnswer, profileCycle } from "../companion/profile-chat";
import { handleProspectFlow } from "../companion/prospect-flow";
import { prospectSlikCycle } from "../companion/prospect-slik";
import { programCycle } from "../companion/program-build";
import type { MilestoneAi } from "../companion/milestones-ai";
import { docsCycle } from "../companion/docs-step";
import { reminderCycle } from "../companion/doc-reminders";
import type { BiRunner } from "../companion/bi-flow";
import { slikPdfAttachment } from "../companion/slik-pdf-send";
import { handlePortalFile, handlePortalText, portalCycle, portalSp3kAttachment } from "../companion/portal-flow";
import { bankOf } from "../portal-bank";
import { askKtpCycle, handleKtpInbound, ktpFile, ktpPipeline } from "../companion/ktp";
import { resumePdf } from "./resume-pdf";
import { declarationCopy, maskNumbers, pendingDeclarations, receiveSigned, signKey } from "./journey";
import { DOC_WORDS, nextSteps, numbered, pendingDocuments } from "./next-steps";
import { RESUME_MS, TAKEOVER_REASON } from "./inbox";
import { AgentNotMigratedError } from "./errors";
import { documentList, missingDocuments } from "./playbook-engine";
import { priorities } from "./insights";
import { resolvePlaybooks, type Playbook } from "./playbooks";
import { sendAt } from "./send-time";
import { correctionReasons, type Correction } from "./corrections";
import type { ProofReading } from "./proof";
import { firstName, getSavingsSummary, nextPayment, optedIn, stillRelevant, type Due } from "./tools";
import type { AgentStore } from "./store";
import type { Inbound, WhatsAppTransport } from "./transport";
import type { ActionKind, AgentAction, Consent, Customer, NewAction } from "./types";

const openStatuses = ["diusulkan", "disetujui", "ditahan"];
const manualKinds: ActionKind[] = ["manual", "test"];
export { draftMessage, escalateToAdmin, queueMessage, recordPaymentProof };

/** Langkah onboarding prospek yang harus terasa langsung (KTP, hasil SLIK, pertanyaan profil). Dipanggil worker tiap putaran, bukan hanya tiap 15 menit. */
export async function fastCycle(store: AgentStore, now: Date, deps: { bi?: BiRunner } = {}) {
  await ktpPipeline(store, now, deps.bi).catch(() => {});
  await prospectSlikCycle(store, now).catch(() => {});
  await profileCycle(store, now).catch(() => {});
  await portalCycle(store, now).catch(() => {});
}

export async function plan(store: AgentStore, now: Date, deps: { bi?: BiRunner; milestones?: MilestoneAi } = {}) {
  await syncContacts(store, now);
  await autoResume(store, now);
  await openingFollowUps(store, now);
  await releaseProspects(store, now).catch(() => {});
  await prospectFollowUps(store, now).catch(() => {});
  await syncFunnel(store, now).catch(() => {});
  await runLevels(store, now).catch(() => {});
  await slikCycle(store, now, deps.bi).catch(() => {});
  await prospectSlikCycle(store, now).catch(() => {});
  await profileCycle(store, now).catch(() => {});
  await docsCycle(store, now).catch(() => {});
  await reminderCycle(store, now).catch(() => {});
  await portalCycle(store, now).catch(() => {});
  await programCycle(store, now, { milestones: (await store.settings()).convAi ? deps.milestones : undefined }).catch(() => {});
  await askKtpCycle(store, now).catch(() => {});
  await ktpPipeline(store, now, deps.bi).catch(() => {});
  // Tanpa antrean persetujuan (keputusan 10 Des 2026): usulan lama yang masih menunggu ikut dilepas.
  for (const a of (await store.actions()).filter((x) => x.status === "diusulkan" && !x.data.level_hold)) {
    const next = autoApprove(a);
    await change(store, a, { status: next.status, autonomy: next.autonomy, reason: next.reason });
  }
  const settings = await store.settings();
  const time = wibTime(now),
    today = wibDate(now);
  if (!settings.enabled || time < "08:00") return;
  const policies = resolvePolicies(await store.policies());
  if (time >= "09:00") {
    const portalLeads = new Set((await store.prospects()).filter((p) => p.portal).map((p) => p.lead_id));
    const [allCustomers, messages] = await Promise.all([store.customers(), store.messages()]);
    const customers = allCustomers.filter((c) => !portalLeads.has(c.lead_id)); // prospek portal KPR punya alur sendiri
    const lastOut: Record<string, string> = {},
      lastIn: Record<string, string> = {};
    for (const m of messages) {
      const map = m.direction === "out" ? lastOut : lastIn;
      if (!map[m.lead_id] || map[m.lead_id] < m.at) map[m.lead_id] = m.at;
    }
    // Satu siklus pendamping: urutan antrean tetap (kabar program, lalu pengingat bayar berbatas waktu, baru urusan surat).
    const dues: Due[] = nextActions(customers, today, { lastOut, lastIn, summaryDay: settings.summaryDay, actions: await store.actions() });
    // Pengaturan playbook hanya berlaku setelah tabelnya ada; tanpa itu jadwal pengingat tetap seperti semula.
    const books: Playbook[] = await store.playbooks().then((rows) => resolvePlaybooks(rows), () => []);
    const sentRows = books.length ? await store.actions() : [];
    const graduated = new Set(settings.graduated ?? []);
    for (const due of dues) {
      if (graduated.has(due.lead_id)) continue; // lulus: pesan otomatis berhenti
      const policy = policies[due.capability];
      if (!policy.active || policy.autonomy === "mati") continue;
      const book = books.find((b) => b.handledBy === due.capability);
      if (book?.rules.includes("jeda_setelah_admin") && sentRows.some((a) => a.lead_id === due.lead_id && a.kind === "manual" && a.sent_at && now.getTime() - Date.parse(a.sent_at) < 3 * 86_400_000)) continue;
      const autonomy = book?.rules.includes("wajib_persetujuan") ? "usulan" : (due.autonomy ?? policy.autonomy);
      // Surat tanda tangan dipicu admin (tombol "Minta tanda tangan"): dianggap kiriman admin, tidak menunggu batas 1 pesan otomatis/24 jam.
      const data = due.capability === "signature_request" ? { ...due.data, approved: true } : due.data;
      const common = { lead_id: due.lead_id, kind: due.capability, trigger: due.trigger, dedupe_key: due.key, autonomy, data, reply: false, not_after: due.not_after };
      if (!due.template) {
        await queueMessage(store, { ...common, status: "ditahan", reason: due.reason ?? "Tanda risiko untuk admin, tidak dikirim ke nasabah.", body: null, recipient: "admin", not_after: null }, now);
        continue;
      }
      const consent = await store.consent(due.lead_id);
      const draft = await draftMessage(store, due.template, due.vars);
      const held = draft.problem ?? (!optedIn(consent) ? "Nomor belum opt-in atau sudah berhenti." : consent!.paused ? "Percakapan diambil alih admin." : null);
      // Tanggal gajian yang disebut nasabah sendiri (ingatan) menggantikan tanggal gajian umum untuk pengingat bayar.
      const said = (await store.memory(due.lead_id).catch(() => [])).find((f) => f.kind === "tanggal_gajian")?.value.match(/\d{1,2}/)?.[0];
      const at = sendAt(said ? { ...settings, payday: Number(said) } : settings, { now, inbound: messages.filter((m) => m.lead_id === due.lead_id && m.direction === "in").map((m) => m.at), billing: due.capability === "saving_reminder" || due.capability === "milestone_reminder", skipHolidays: book?.rules.includes("lewati_libur") });
      // Bila digeser melewati libur, batas relevansinya ikut digeser.
      const not_after = at && due.not_after && wibDate(at) > due.not_after ? wibDate(at) : due.not_after;
      // Level otonomi (Fase 3D): level 0 hanya disusun (bayangan), level 1 menunggu klik admin. Level awal mengikuti perilaku sekarang, jadi ini hanya berlaku bila diturunkan atau dikunci.
      const ls = (settings as { levels?: Record<string, { level: number; enforce?: boolean }> }).levels?.[due.capability];
      const level = ls?.enforce ? ls.level : undefined;
      const status = held ? "ditahan" : level === 0 ? "selesai" : level === 1 || autonomy === "usulan" ? "diusulkan" : "disetujui";
      const levelData = !held && level === 0 ? { ...common.data, shadow: true } : !held && level === 1 ? { ...common.data, level_hold: true } : common.data;
      const row = await queueMessage(store, { ...common, data: levelData, not_after, status, reason: held ?? (level === 0 ? "Level otonomi 0 (bayangan): disusun, tidak dikirim." : level === 1 ? "Level otonomi 1: menunggu persetujuan admin." : null), body: draft.body, recipient: "customer" }, now);
      if (row && at && row.status === "disetujui") await store.updateAction(row.id, { next_attempt_at: at.toISOString() });
    }
  }
  const digest = policies.admin_digest;
  if (digest.active && digest.autonomy !== "mati") {
    const rows = await store.actions();
    const count = (f: (a: AgentAction) => boolean) => String(rows.filter(f).length);
    const draft = await draftMessage(store, "admin_digest", {
      tanggal: tanggal(today),
      usulan: count((a) => a.status === "diusulkan"),
      eskalasi: count((a) => a.kind === "escalation" && a.status === "ditahan"),
      ditahan: count((a) => a.recipient === "customer" && a.status === "ditahan"),
      gagal: count((a) => a.status === "gagal"),
      prioritas: priorities(await store.customers(), today, { pending: pendingProofs(await store.proofs()) }).map((p) => p.name).join(", ") || "tidak ada",
    });
    await queueMessage(store, { lead_id: null, kind: "admin_digest", trigger: "Ringkasan harian", dedupe_key: `digest:${today}`, status: draft.problem ? "ditahan" : digest.autonomy === "usulan" ? "diusulkan" : "disetujui", autonomy: digest.autonomy, reason: draft.problem, body: draft.body, data: {}, recipient: "admin", reply: false, not_after: today }, now);
  }
}

const pendingProofs = (rows: { lead_id: string; status: string }[]) => rows.filter((p) => p.status === "perlu_cek").reduce<Record<string, number>>((m, p) => ({ ...m, [p.lead_id]: (m[p.lead_id] ?? 0) + 1 }), {});

/** Mengirim paling banyak satu pesan dari antrean. Worker memanggilnya berulang dengan jeda acak. */
/** onlyReplies: jalur cepat balasan; pesan proaktif tetap lewat putaran worker dengan jeda anti-blokir. */
export async function dispatch(store: AgentStore, wa: WhatsAppTransport, now: Date, opts: { onlyReplies?: boolean } = {}): Promise<AgentAction | null> {
  const settings = await store.settings();
  const rows = await store.actions();
  // Sewa kirim yang kedaluwarsa (worker mati di tengah jalan): hasilnya tidak pasti, jangan diulang otomatis.
  for (const a of rows.filter((x) => x.status === "mengirim" && x.next_attempt_at && Date.parse(x.next_attempt_at) < now.getTime()))
    await change(store, a, { status: "gagal", reason: "Hasil kirim tidak pasti, periksa manual." });
  const simulate = settings.mode !== "normal";
  if (wa.status().state !== "connected" && !simulate) return null;
  // Jam tenang hanya menahan pesan proaktif; balasan atas pesan nasabah dan pesan admin berlaku 24 jam. Simulasi dan bayangan mengabaikan jam tenang.
  const quiet = !simulate && isQuiet(settings, now);
  const today = wibDate(now);
  if (!rows.some((a) => a.status === "disetujui")) return null;
  const [customers, messages] = await Promise.all([store.customers(), store.messages()]);
  const sent = rows.filter((a) => a.sent_at || a.data.simulated_at).map((a) => ({ at: a.sent_at ?? String(a.data.simulated_at), cold: a.data.cold === true }));
  const queue = rows
    .filter((a) => a.status === "disetujui" && (!a.next_attempt_at || Date.parse(a.next_attempt_at) <= now.getTime()) && (!opts.onlyReplies || a.reply))
    .sort((a, b) => Number(b.reply) - Number(a.reply) || a.created_at.localeCompare(b.created_at));
  for (const a of queue) {
    const manual = manualKinds.includes(a.kind);
    if (quiet && !a.reply) continue;
    if (!manual && !settings.enabled) continue;
    // Pengingat dokumen diperiksa ulang tepat sebelum kirim: nasabah baru aktif, dokumen sudah lengkap, batas 1 pesan proaktif per hari, dan setoran lebih diutamakan.
    if (a.data.reminder && a.recipient === "customer") {
      const cust = customers.find((x) => x.lead_id === a.lead_id);
      if (messages.some((m) => m.lead_id === a.lead_id && m.direction === "in" && m.at > a.created_at && !/^\s*(nanti|sebentar|tunggu|belum sempat)\b[\s.!,a-z]*$/i.test(m.body))) { await change(store, a, { status: "dibatalkan", reason: "Nasabah baru aktif; pengingat dibatalkan dan tangga mengulang." }); continue; }
      if (cust && !missingDocuments(cust, today, true).length) { await change(store, a, { status: "dibatalkan", reason: "Dokumen sudah lengkap." }); continue; }
      if (rows.some((x) => x.lead_id === a.lead_id && x.id !== a.id && x.recipient === "customer" && !x.reply && ((x.sent_at && wibDate(new Date(x.sent_at)) === today) || (x.status === "disetujui" && ["saving_reminder", "milestone_reminder"].includes(x.kind))))) continue;
    }
    if (a.not_after && a.not_after < today) {
      await change(store, a, { status: "dibatalkan", reason: "Sudah lewat waktunya." });
      continue;
    }
    let to: string,
      cold = false;
    if (a.recipient === "admin") {
      if (!store.adminPhone) {
        await change(store, a, { status: "ditahan", reason: "Nomor admin belum diisi." });
        continue;
      }
      to = store.adminPhone;
    } else {
      const consent = await store.consent(a.lead_id!);
      // Pesan pembukaan boleh keluar ke kontak yang menunggu konfirmasi identitas; setelah terkonfirmasi tidak relevan lagi.
      const opening = a.kind === "opening" || a.data.opening === true;
      if (a.kind === "opening" && optedIn(consent)) {
        await change(store, a, { status: "dibatalkan", reason: "Identitas sudah terkonfirmasi." });
        continue;
      }
      if (!optedIn(consent) && !(opening && (isPembukaan(consent) || isProspek(consent)))) {
        await change(store, a, { status: "ditahan", reason: "Nomor belum opt-in atau sudah berhenti." });
        continue;
      }
      if (consent!.paused && !manual && a.kind !== "escalation_reply") {
        await change(store, a, { status: "ditahan", reason: "Percakapan diambil alih admin." });
        continue;
      }
      const customer = customers.find((c) => c.lead_id === a.lead_id);
      if (customer && !stillRelevant(a, customer, today)) {
        await change(store, a, { status: "dibatalkan", reason: "Sudah tidak relevan (misalnya sudah dibayar)." });
        continue;
      }
      // Satu pesan otomatis per nasabah dalam 24 jam, kecuali balasan atas pesan masuk atau pesan admin.
      // Yang disetujui admin lewat "Setujui dan kirim" bukan pesan otomatis: langsung boleh keluar.
      if (!manual && !a.reply && !a.data.approved && rows.some((x) => x.lead_id === a.lead_id && x.sent_at && !x.reply && !manualKinds.includes(x.kind) && now.getTime() - Date.parse(x.sent_at) < 86_400_000)) continue;
      cold = !messages.some((m) => m.lead_id === a.lead_id && m.direction === "in");
      to = consent!.phone;
    }
    if (!canSendNow(settings, sent, now, cold)) continue;
    // Simulasi dan bayangan: semua pemeriksaan sama, tetapi tidak ada yang dikirim.
    if (simulate && !manual) {
      await change(store, a, { status: "selesai", reason: "Mode simulasi: tidak dikirim.", data: { ...a.data, cold, simulated_at: now.toISOString() }, dedupe_key: a.dedupe_key.endsWith("~sim") ? a.dedupe_key : a.dedupe_key + "~sim" });
      return a;
    }
    if (wa.status().state !== "connected") continue;
    let file: { bytes: Uint8Array; name: string } | null = null;
    if (a.data.resume) {
      const cust = customers.find((c) => c.lead_id === a.lead_id);
      file = cust ? await resumePdf(cust, wibDate(now)).then((bytes) => ({ bytes, name: `Resume-${wibDate(now).slice(0, 7)}.pdf` })).catch(() => null) : null;
      // Resume gagal dibuat: pesan teks tetap terkirim tanpa lampiran.
    } else if (a.data.slik_report && a.lead_id) {
      // PDF ringkasan SLIK lengkap, hanya untuk tindakan admin yang sudah melewati sakelar legal (slikPdfApproved).
      file = await slikPdfAttachment(store, a.lead_id, wibDate(now)).catch(() => null);
      if (!file) {
        await change(store, a, { status: "ditahan", reason: "PDF ringkasan SLIK tidak bisa dibuat." });
        continue;
      }
    } else if (a.data.portal_sp3k && a.lead_id) {
      file = await portalSp3kAttachment(store, a.lead_id, now).catch(() => null);
      if (!file) {
        await change(store, a, { status: "ditahan", reason: "SP3K tidak bisa dibuat." });
        continue;
      }
    } else if (a.data.attach) {
      file = await declarationCopy(customers.find((c) => c.lead_id === a.lead_id), String(a.data.declarationId)).catch(() => null);
      if (!file) {
        await change(store, a, { status: "ditahan", reason: "Lampiran surat tidak bisa dibuat." });
        continue;
      }
    }
    const attempts = a.attempts + 1;
    const sendT0 = Date.now();
    const eligibleAt = Date.parse(a.next_attempt_at && a.attempts === 0 && Date.parse(a.next_attempt_at) <= now.getTime() ? a.next_attempt_at : a.created_at);
    if (!(await store.claim(a.id, { status: "mengirim", attempts, next_attempt_at: new Date(now.getTime() + 5 * 60_000).toISOString() }))) continue;
    Object.assign(a, { status: "mengirim", attempts });
    let waId: string;
    try {
      if (file) waId = await wa.sendDocument(to, file.bytes, file.name, "application/pdf", a.body!);
      else {
        let text = a.body!;
        if (settings.humanize && a.recipient === "customer" && !simulate) {
          const cust = customers.find((c) => c.lead_id === a.lead_id);
          const nm = firstName(cust?.name ?? "");
          const prior = rows.filter((x) => x.lead_id === a.lead_id && x.sent_at && x.id !== a.id);
          const family = (k: string) => k.replace(/:[^:]+$/, "");
          const before = ["saving_reminder", "milestone_reminder", "signature_request"].includes(a.kind) && !a.reply
            ? prior.filter((x) => x.kind === a.kind && family(x.dedupe_key) === family(a.dedupe_key) && now.getTime() - Date.parse(x.sent_at!) < 14 * 86_400_000).sort((x, y) => y.sent_at!.localeCompare(x.sent_at!))[0]
            : undefined;
          if (before) text = referToPrevious(text, nm, before.sent_at!, now);
          if (a.kind !== "manual" && !messages.some((m) => m.lead_id === a.lead_id && m.direction === "out" && m.author === "agent")) text = introduce(text, nm);
          text = varyOpener(text, firstName(cust?.name ?? ""), messages.filter((m) => m.lead_id === a.lead_id && m.direction === "out").sort((x, y) => y.at.localeCompare(x.at)).slice(0, 3).map((m) => m.body));
        }
        const bubbles = settings.humanize && a.recipient === "customer" && !simulate && wa.typing ? splitBubbles(text) : [text];
        waId = "";
        let tType = 0, tSend = 0;
        for (const [i, b] of bubbles.entries()) {
          const t1 = Date.now();
          if (wa.typing && a.recipient === "customer" && !simulate) await wa.typing(to, typingDelay(b.length)).catch(() => {});
          const t2 = Date.now();
          const id = await wa.sendText(to, b);
          tType += t2 - t1; tSend += Date.now() - t2;
          if (i === 0) waId = id;
        }
        latencySink.fn?.("kirim_ketik", tType);
        latencySink.fn?.("kirim_teks", tSend);
        a.body = text;
      }
    } catch {
      await change(store, a, attempts > 3
        ? { status: "gagal", reason: "Gagal setelah tiga kali diulang, perlu manual." }
        : { status: "disetujui", reason: `Gagal kirim, diulang (${attempts}/3).`, next_attempt_at: new Date(now.getTime() + [1, 5, 15][attempts - 1] * 60_000).toISOString() });
      return a;
    }
    if (a.recipient === "customer") {
      // Waktu tunggu antrean dihitung dari saat boleh dikirim (next_attempt_at bila ada), bukan dari saat dibuat.
      latencySink.fn?.(a.reply ? "balasan_antre" : "proaktif_antre", Math.max(0, now.getTime() - eligibleAt));
      latencySink.fn?.("kirim", Date.now() - sendT0);
    }
    await change(store, a, { status: "terkirim", sent_at: now.toISOString(), next_attempt_at: null, data: { ...a.data, cold } });
    if (a.recipient === "customer")
      await store.insertMessage({ lead_id: a.lead_id!, direction: "out", author: a.kind === "manual" ? "admin" : "agent", body: file ? `${a.body}\n[Lampiran: ${file.name}]` : a.body!, status: "terkirim", wa_id: waId, action_id: a.id, at: now.toISOString() });
    return a;
  }
  return null;
}

export type InboundDeps = {
  /** router dokumen (Fase 2): membaca isi berkas yang masuk; bawaan membaca teks PDF tanpa OCR */
  document?: DocumentDeps;
  /** percakapan Jennie dengan alat (Fase 3): model dan basis pengetahuan; tanpa ini templat lama berjalan */
  conversation?: ConversationDeps;
  /** mengelompokkan balasan yang tidak dikenali aturan; tidak menulis teks apa pun */
  llm?: (text: string) => Promise<Intent>;
  readProof?: (image: NonNullable<Inbound["image"]>, leadId: string) => Promise<ProofReading>;
  /** geokode alamat teks (Nominatim lewat proksi server); bawaan memanggil layanan nyata */
  geocode?: (query: string) => Promise<{ lat: number; lng: number; label: string; kind?: string }[]>;
};

/** Pencatat waktu per tahap (milidetik); worker memasangnya, tes dan simulasi memakainya untuk persentil. Tidak memuat isi pesan. */
export const latencySink: { fn?: (stage: string, ms: number) => void } = {};

export async function handleInbound(store: AgentStore, msg: Inbound, now: Date, deps: InboundDeps = {}) {
  const phone = normalizePhone(msg.from);
  let matches = phone ? await store.consentsByPhone(store.hashPhone(phone)) : [];
  // Jeda admin yang sudah lewat 1 jam berakhir dulu, supaya pesan ini dijawab agen.
  if (matches.some((m) => m.paused && m.paused_reason === TAKEOVER_REASON)) {
    for (const m of matches) await autoResume(store, now, m.lead_id);
    matches = await store.consentsByPhone(store.hashPhone(phone!));
  }
  if (!matches.length) return "ignored" as const; // bukan nasabah: tidak disimpan
  const consent = matches.find(optedIn) ?? matches[0];
  const leadId = consent.lead_id;
  const isNew = await store.insertMessage({ lead_id: leadId, direction: "in", author: "customer", body: msg.text || (msg.location ? "[lokasi]" : msg.image ? "[foto]" : msg.document ? `[berkas] ${msg.document.name}` : ""), status: "diterima", wa_id: msg.wa_id, action_id: null, at: now.toISOString() });
  if (!isNew) return "duplicate" as const;
  let intent: Intent = msg.text ? classify(msg.text) : "other";

  if (intent === "stop") {
    for (const c of matches) {
      await store.saveConsent({ ...c, opted_out_at: now.toISOString() });
      for (const a of (await store.actions()).filter((x) => x.lead_id === c.lead_id && x.recipient === "customer" && openStatuses.includes(x.status)))
        await change(store, a, { status: "dibatalkan", reason: "Nasabah membalas STOP." });
    }
    await escalateToAdmin(store, { lead_id: leadId, key: `stop:${msg.wa_id}`, reason: "Nasabah membalas STOP. Semua pesan otomatis ke nomor ini dimatikan.", trigger: "STOP" }, now);
    return "stopped" as const;
  }
  // Kontak pembukaan (nasabah eksisting): hanya konfirmasi identitas yang diproses, tidak ada jalur lain.
  if (isPembukaan(consent)) return handleOpeningReply(store, consent, msg.text ?? "", now);
  // Prospek yang belum membalas YA: hanya persetujuan dihubungi yang diproses.
  if (isProspek(consent)) return handleProspectReply(store, consent, msg.text ?? "", now);
  if (!optedIn(consent)) return "recorded" as const;
  const settings = await store.settings();
  const { enabled, mode } = settings;
  const policies = resolvePolicies(await store.policies());
  // Satu nomor milik beberapa nasabah: jangan menjawab atau memvalidasi, datanya bisa milik orang lain.
  const shared = matches.filter(optedIn).length > 1;
  // Surat bertanda tangan: PDF, atau foto dengan keterangan SURAT. Foto tanpa keterangan saat surat ditunggu ditanyakan dulu.
  const customer = (await store.customers()).find((c) => c.lead_id === leadId);
  const waiting = !shared && pendingDeclarations(customer).length > 0;
  const saysLetter = /surat|\bttd\b|tanda ?tangan|pernyataan/i.test(msg.text),
    saysProof = /bukti|transfer|bayar|setor|\btf\b|struk/i.test(msg.text);
  const file = msg.document ?? msg.image;
  // Router dokumen (Fase 2): isi berkas dibaca lebih dulu. Bukti bayar dan surat bertanda tangan tetap diproses seperti semula.
  // Kejujuran Jennie (Fase 3D): minta bicara dengan orang selalu dipenuhi; ditanya bot atau manusia dijawab jujur. Tidak lewat model.
  if (msg.audio && !msg.text && !shared) {
    await queueReply(store, leadId, "reply_voice", { nama: firstName(customer?.name ?? "") || "Bapak/Ibu" }, `voice:${msg.wa_id}`, now);
    await escalateToAdmin(store, { lead_id: leadId, key: `voice-admin:${msg.wa_id}`, reason: "Nasabah mengirim pesan suara. Belum ada transkripsi; dengarkan di Inbox lalu balas.", trigger: "Pesan suara" }, now);
    return "answered" as const;
  }
  // Ingatan: fakta yang disebut nasabah sendiri. Gagal menyimpan (tabel belum ada) tidak boleh mengganggu balasan.
  if (msg.text && !shared) {
    const found = extractFacts(msg.text, now);
    if (found.length) await store.memory(leadId).then((cur) => store.saveMemory(leadId, mergeFacts(cur, found))).catch(() => {});
  }
  if (msg.text && !shared) {
    const nama = firstName(customer?.name ?? "") || "Bapak/Ibu";
    if (asksForHuman(msg.text)) {
      const portalSt = (await store.prospects()).find((p) => p.lead_id === leadId)?.portal;
      const draft = portalSt ? await draftMessage(store, "reply_human_handoff_portal", { nama, bank: bankOf(portalSt).name }) : await draftMessage(store, "reply_human_handoff", { nama });
      await queueMessage(store, { lead_id: leadId, kind: "escalation_reply", trigger: "Minta bicara dengan orang", dedupe_key: `handoff:${msg.wa_id}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: {}, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now);
      await takeover(store, leadId, "agen", now);
      await escalateToAdmin(store, { lead_id: leadId, key: `handoff-admin:${msg.wa_id}`, reason: "Nasabah minta bicara dengan orang. Percakapan diambil alih; balas dari Inbox.", trigger: "Minta bicara dengan orang" }, now);
      return "answered" as const;
    }
    if (asksIfBot(msg.text)) {
      const botSt = (await store.prospects()).find((p) => p.lead_id === leadId)?.portal;
      if (botSt) await queueReply(store, leadId, "reply_is_bot_portal", { bank: bankOf(botSt).name }, `isbot:${msg.wa_id}`, now);
      else await queueReply(store, leadId, "reply_is_bot", {}, `isbot:${msg.wa_id}`, now);
      return "answered" as const;
    }
  }
  const docSay = (template: TemplateCode, vars: Vars, key: string) => queueReply(store, leadId, template, { nama: firstName(customer?.name ?? ""), ...vars }, key, now);
  // Jawaban angka atas "ini dokumen apa?" atau pertanyaan bulan berkas didahulukan: pertanyaan itu baru saja diajukan.
  if (customer && !shared && /^\s*[1-5]\s*[.)]?\s*$/.test(msg.text) && mode === "normal" && enabled && !consent.paused) {
    const answered = await answerDocQuestion(store, customer, msg, now, docSay);
    if (answered) return answered;
  }
  // Berkas dokumen prospek portal KPR (tujuh dokumen): disimpan ke tab Dokumen tanpa lewat alur dokumen SiapKPR.
  if (customer && !shared && file && (mode === "normal" || mode === "bayangan")) {
    const pf = await handlePortalFile(store, customer, msg, now, enabled && !consent.paused && mode === "normal");
    if (pf) return pf;
  }
  // Prospek dari portal KPR (demo BRI): pilih rumah, ajukan, SP3K, dan jadwal akad. Tanpa status portal tidak melakukan apa pun.
  if (customer && !shared && msg.text && (mode === "normal" || mode === "bayangan")) {
    const portal = await handlePortalText(store, customer, msg, now, enabled && !consent.paused && mode === "normal");
    if (portal) return portal;
  }
  // Jalur KTP (hanya bila pemilik menyetujui teks pemberitahuan): KTP setelah pemberitahuan = persetujuan, lalu OCR dan konfirmasi.
  if (customer && !shared && (msg.image || msg.text || ktpFile(msg)) && (mode === "normal" || mode === "bayangan")) {
    const ktp = await handleKtpInbound(store, customer, msg, now, enabled && !consent.paused && mode === "normal");
    if (ktp) return ktp;
  }
  // Pertanyaan profil prospek (Fase 3B langkah 6): jawaban teks atas pertanyaan yang sedang menunggu.
  if (customer && !shared && (msg.text || msg.location) && (mode === "normal" || mode === "bayangan")) {
    const wizardAi = deps.conversation && settings.convAi ? { model: deps.conversation.model, geocode: deps.geocode, persona: (settings as { personaText?: string }).personaText || undefined } : undefined;
    const profile = await handleProfileAnswer(store, customer, msg, now, enabled && !consent.paused && mode === "normal", deps.geocode, wizardAi);
    if (profile) return profile;
  }
  // Prospek: persetujuan program, jawaban dari basis pengetahuan, dan langkah berikutnya. Tidak pernah "maaf, tidak paham".
  if (customer && !shared && msg.text && (mode === "normal" || mode === "bayangan")) {
    const flow = await handleProspectFlow(store, customer, msg, now, enabled && !consent.paused && mode === "normal");
    if (flow) return flow;
  }
  // Bukti lunas pinjaman: disimpan dan dibuka tugas "konfirmasi kreditur"; tidak otomatis menandai lunas.
  if (file && customer && !shared && claimsPayoff(msg.text) && openDebtTasks(customer, wibDate(now)) > 0 && !waiting)
    return receivePayoffProof(store, customer, msg, enabled && !consent.paused && mode === "normal", now);
  if (file && customer && !shared && !saysProof && (mode === "normal" || mode === "bayangan")) {
    const outcome = await routeInboundFile(store, customer, msg, now, { live: enabled && !consent.paused && mode === "normal", shadow: mode === "bayangan", waiting, say: docSay }, deps.document);
    if (outcome !== "skipped") return outcome;
  }
  if (file && waiting && !saysProof && (msg.document || saysLetter)) {
    const signed = await receiveSigned(store, customer!, msg, file, { live: enabled && !consent.paused && mode === "normal" }, now);
    return signed;
  }
  if (msg.image && waiting && !saysProof) {
    // Bisa jadi surat bertanda tangan: jangan pernah dibaca sebagai bukti bayar.
    if (enabled && !consent.paused) {
      await queueReply(store, leadId, "image_unclear", { nama: firstName(customer!.name) }, `unclear:${msg.wa_id}`, now);
      return "answered" as const;
    }
    return keepFile(store, leadId, msg, now);
  }
  // Foto bukti tetap dicatat walau agen mati atau diambil alih, tetapi hanya divalidasi otomatis bila keduanya aktif.
  const proofPolicy = policies.payment_proof;
  if (msg.image && proofPolicy.active && proofPolicy.autonomy !== "mati") {
    const live = enabled && !consent.paused;
    await recordPaymentProof(store, leadId, msg, deps.readProof, { auto: live && mode === "normal" && proofPolicy.autonomy === "otomatis" && !shared, reply: live && !shared, autonomy: proofPolicy.autonomy }, now);
    return "proof" as const;
  }
  // Berkas lain (struk PDF, foto saat validasi dimatikan) tetap disimpan supaya admin bisa membukanya.
  if (msg.image || msg.document) return keepFile(store, leadId, msg, now);
  if (consent.paused) return "recorded" as const;
  if (!enabled) {
    await escalateToAdmin(store, { lead_id: leadId, key: `esc:${msg.wa_id}`, reason: "Pesan masuk saat agen dimatikan.", trigger: "Pesan masuk" }, now);
    return "escalated" as const;
  }
  // Jawaban atas pertanyaan periode dokumen ("1 untuk Juni, 2 untuk Juli").
  if (customer && !shared && mode === "normal") {
    const answered = await answerDocQuestion(store, customer, msg, now, docSay);
    if (answered) return answered;
  }
  // "ya/mau/setuju" dibaca sebagai persetujuan hanya bila ada pertanyaan agen yang masih terbuka; "terima kasih" tidak.
  const yes = YES.test(msg.text.trim()) && !!(await lastQuestion(store, leadId, now));
  if (intent === "other" && !yes && deps.llm) intent = await deps.llm(msg.text).catch(() => "other" as const);

  const answer = policies.answer_question;
  const canAnswer = !shared && !!customer && answer.active && answer.autonomy !== "mati";
  const say = async (template: TemplateCode, vars: Vars = {}) => {
    await queueReply(store, leadId, template, { nama: firstName(customer!.name), ...vars }, `answer:${msg.wa_id}`, now, answer.autonomy === "usulan");
    return "answered" as const;
  };
  // Prospek portal KPR: pesan yang tidak ditangani alur portal/pengetahuan dijawab atas nama bank, bukan dengan templat program menabung SiapKPR.
  // Keluhan dan pesan di luar jangkauan tidak mematikan agen; "jangan hubungi", OJK, dan penipuan tetap menghentikan (alur lama di bawah).
  const portalProspect = canAnswer && !shared && !HARD_COMPLAINT.test(msg.text ?? "") && !["ack", "relief", "stop"].includes(intent) && !yes ? (await store.prospects()).find((p) => p.lead_id === leadId)?.portal : undefined;
  if (portalProspect) {
    const bank = bankOf(portalProspect).name;
    if (intent === "greeting") return say("reply_greeting_portal", { bank });
    if (intent === "complaint") await escalateToAdmin(store, { lead_id: leadId, key: `esc:${msg.wa_id}`, reason: "Keluhan nasabah portal. Agen tetap aktif; tinjau percakapan di Inbox.", trigger: "Pesan masuk", body: await conversationSummary(store, leadId) }, now);
    return say(intent === "complaint" ? "reply_complaint_portal" : "reply_outofscope_portal", { bank });
  }
  // "ok/ya/siap": jawaban atas pertanyaan agen sebelumnya, lalu langkah berikutnya. Tanpa keduanya tidak dibalas.
  if ((intent === "ack" || yes) && canAnswer) return acknowledge(store, customer!, msg, now, answer.autonomy === "usulan", yes);
  if (intent === "ack") return "recorded" as const;
  // Kabar/pertanyaan soal berkas pengajuan (mis. "saya hanya ada rekening koran Juni"), bukan surat pernyataan: jawab daftar berkas.
  if (canAnswer && !pendingDeclarations(customer).length && (intent === "ask_document" || (intent === "other" && DOC_WORDS.test(msg.text)))) {
    const gaps = pendingDocuments(customer!, wibDate(now));
    if (gaps.length) return say("reply_docs_partial", { dokumen: documentList(gaps) });
  }
  // Promo: SiapKPR tidak punya promo. Jawab jujur dan alihkan.
  if (canAnswer && intent !== "complaint" && intent !== "relief" && PROMO.test(msg.text)) return say("reply_no_promo");
  // Percakapan Jennie dengan alat (Fase 3), hanya bila diizinkan (convAi) dan ada model. Keluhan, keringanan, sapaan, ack, STOP,
  // nomor bersama, dan permintaan surat yang ditunggu sudah ditangani sebelum atau di luar ini. Gagal: alur templat di bawah berjalan.
  if (canAnswer && deps.conversation && settings.convAi && CONVERSATION_INTENTS.has(intent) && !(intent === "ask_document" && pendingDeclarations(customer).length)) {
    const done = await converseInbound(store, customer!, msg, now, { shadow: mode === "bayangan", say: docSay }, deps.conversation);
    if (done) return done;
  }
  if (canAnswer) {
    if (intent === "greeting") return say("reply_greeting");
    if (intent === "promise") return say("reply_promise");
    if (intent === "paid_claim") return say("reply_paid_claim");
    if (intent === "ask_document") {
      const d = pendingDeclarations(customer)[0];
      const policy = policies.signature_request;
      if (!d) return say("reply_no_document");
      if (policy.active && policy.autonomy !== "mati") {
        const draft = await draftMessage(store, "sign_request", { nama: firstName(customer!.name), judul: d.template.title });
        await queueMessage(store, { lead_id: leadId, kind: "signature_request", trigger: "Nasabah minta surat", dedupe_key: `${signKey(d)}:resend:${msg.wa_id}`, status: draft.problem ? "ditahan" : policy.autonomy === "usulan" ? "diusulkan" : "disetujui", autonomy: policy.autonomy, reason: draft.problem, body: draft.body, data: { declarationId: d.id, attach: true }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 3 * 86_400_000)) }, now);
        return policy.autonomy === "otomatis" ? ("answered" as const) : say("reply_resend");
      }
    }
    const saving = intent === "ask_progress" ? getSavingsSummary(customer!, wibDate(now)) : null;
    if (saving) return say("answer_progress", { total: rupiah(saving.collected), persen: `${saving.percent}%`, target: rupiah(saving.target), sisa: rupiah(saving.remaining) });
    if (intent === "ask_progress") intent = "ask_tasks";
    // Pesan yang belum dipahami: tanya sekali. Kalau masih belum jelas dalam sehari, serahkan ke admin.
    if (intent === "other" && !(await store.actions()).some((a) => a.lead_id === leadId && a.data.clarify && now.getTime() - Date.parse(a.created_at) < 86_400_000)) {
      await queueReply(store, leadId, isProspek(consent) ? "reply_clarify_prospect" : "reply_clarify", { nama: firstName(customer!.name) }, `clarify:${msg.wa_id}`, now, answer.autonomy === "usulan", { clarify: true });
      return "answered" as const;
    }
  }
  if (canAnswer && intent.startsWith("ask_")) {
    const info = customer ? nextPayment(customer, wibDate(now)) : null;
    if (info && (info.next || intent === "ask_upload")) {
      const next = info.next;
      const template: TemplateCode = intent === "ask_schedule" ? "answer_schedule" : intent === "ask_amount" ? "answer_amount" : intent === "ask_tasks" ? "answer_tasks" : "answer_upload";
      const vars: Vars = {};
      if (next) Object.assign(vars, { tanggal: tanggal(next.due), nominal: rupiah(next.total), berikutnya: `${rupiah(next.total)} pada ${tanggal(next.due)}` });
      Object.assign(vars, { selesai: String(info.done), jumlah: String(info.total), tersisa: String(info.total - info.done) });
      return say(template, vars);
    }
  }
  // Di luar kemampuan agen tetapi bukan keluhan/keringanan (keputusan 10 Des 2026): jawab jujur belum ada info, alihkan ke
  // hal yang bisa dibantu, beri tahu admin, dan agen TIDAK berhenti. Keluhan, keringanan, dan nomor bersama tetap diserahkan.
  if (canAnswer && intent !== "relief" && intent !== "complaint") {
    await escalateToAdmin(store, { lead_id: leadId, key: `unknown:${msg.wa_id}`, reason: "Pertanyaan di luar kemampuan agen; sudah dijawab belum ada info. Tindak lanjuti bila perlu.", trigger: "Pesan masuk", body: await conversationSummary(store, leadId) }, now);
    return say("reply_unknown");
  }
  // Keringanan dalam batas kebijakan (Fase 3D): ditawarkan dulu; di luar batas tetap diserahkan ke admin.
  if (canAnswer && intent === "relief" && customer) {
    const offer = reliefOffer(customer, wibDate(now), policyOf(settings));
    if (offer) {
      await offerRelief(store, customer, offer, msg.wa_id, now);
      return "answered" as const;
    }
  }
  // Keluhan, keringanan, atau nomor bersama: serahkan ke admin dan hentikan agen untuk nasabah ini.
  const reason = intent === "relief" ? "Minta keringanan atau ubah jadwal." : intent === "complaint" ? "Keluhan nasabah." : shared ? "Nomor ini dipakai lebih dari satu nasabah." : "Pesan di luar kemampuan agen.";
  await escalateToAdmin(store, { lead_id: leadId, key: `esc:${msg.wa_id}`, reason, trigger: "Pesan masuk", body: await conversationSummary(store, leadId) }, now);
  await store.saveConsent({ ...consent, paused: true, paused_reason: reason });
  const draft = await draftMessage(store, "escalation_reply", {});
  await queueMessage(store, { lead_id: leadId, kind: "escalation_reply", trigger: "Eskalasi", dedupe_key: `escreply:${msg.wa_id}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: {}, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now);
  return "escalated" as const;
}

/** Permintaan jangan dihubungi, laporan ke OJK, atau tuduhan penipuan tetap menghentikan agen dan diteruskan ke admin. */
const HARD_COMPLAINT = /jangan\s+(hubungi|kirim|ganggu)|ganggu|lapor|\bojk\b|penipu|tipu|spam/i;
const PROMO = /promo|diskon|potongan harga|cashback|voucher|gratis|bonus/i;

/** Pesan agen terakhir ke nasabah (≤ 72 jam) yang meminta jawaban: perpanjangan persetujuan atau tawaran jadwal baru. */
async function lastQuestion(store: AgentStore, leadId: string, now: Date) {
  const actions = await store.actions();
  const last = actions
    .filter((a) => a.lead_id === leadId && a.recipient === "customer" && a.sent_at && now.getTime() - Date.parse(a.sent_at) <= 72 * 3_600_000)
    .sort((a, b) => b.sent_at!.localeCompare(a.sent_at!))[0];
  if (!last || actions.some((a) => a.data.answers === last.id)) return null;
  if (last.kind === "consent_renewal") return { id: last.id, kind: "consent" as const };
  if (last.data.relief_offer) return { id: last.id, kind: "relief" as const, offer: last.data.relief_offer as ReliefOffer };
  if (last.kind === "playbook" && last.data.template === "recovery_offer") return { id: last.id, kind: "recovery" as const };
  return null;
}

const YES = /^(ok(e|ey|ay)?|ya|iya|iyaa+|yup|mau|setuju|boleh|bersedia|siap|lanjut|gas)\b[\s\w,.!]{0,40}$/i;

async function acknowledge(store: AgentStore, customer: Customer, msg: Inbound, now: Date, propose: boolean, yes: boolean) {
  const leadId = customer.lead_id,
    nama = firstName(customer.name);
  let replied = false;
  const asked = yes ? await lastQuestion(store, leadId, now) : null;
  if (asked && asked.kind === "relief") {
    const r = await proposeRelief(store, customer, asked.offer, msg.wa_id, now);
    await queueReply(store, leadId, r === "proposed" ? "reply_relief_yes" : "reply_clarify", { nama }, `yes:${msg.wa_id}`, now, false, { answers: asked.id });
    return "answered" as const;
  }
  if (asked) {
    const yes = asked.kind === "consent"
      ? { template: "reply_consent_yes" as const, admin: "Nasabah setuju perpanjang persetujuan BI Checking lewat WhatsApp. Kirim persetujuan barunya." }
      : { template: "reply_recovery_yes" as const, admin: "Nasabah menerima jadwal baru dari tawaran pemulihan. Konfirmasi rinciannya ke nasabah." };
    await queueReply(store, leadId, yes.template, { nama }, `yes:${msg.wa_id}`, now, propose, { answers: asked.id });
    await escalateToAdmin(store, { lead_id: leadId, key: `yes-admin:${msg.wa_id}`, reason: yes.admin, trigger: "Jawaban nasabah", body: await conversationSummary(store, leadId) }, now);
    replied = true;
  }
  const steps = nextSteps(customer, wibDate(now));
  const recent = (await store.actions()).some((a) => a.lead_id === leadId && a.data.next_steps && now.getTime() - Date.parse(a.created_at) < 86_400_000);
  if (steps.length && !recent) {
    await queueReply(store, leadId, "reply_next_steps", { nama, langkah: numbered(steps) }, `steps:${msg.wa_id}`, now, propose, { next_steps: true });
    replied = true;
  }
  return replied ? ("answered" as const) : ("recorded" as const);
}

/** Ringkasan untuk admin saat percakapan diserahkan: enam pesan terakhir, angka panjang disamarkan. */
async function conversationSummary(store: AgentStore, leadId: string) {
  const last = (await store.messages()).filter((m) => m.lead_id === leadId).slice(-6);
  const who = { customer: "Nasabah", agent: "Agen", admin: "Admin" } as const;
  return last.length ? "Percakapan terakhir:\n" + last.map((m) => `${who[m.author]}: ${maskNumbers(m.body).slice(0, 200)}`).join("\n") : null;
}

async function keepFile(store: AgentStore, leadId: string, msg: Inbound, now: Date) {
  const file = (msg.document ?? msg.image)!;
  const saved = await store.saveFile(leadId, file.bytes, file.mime, msg.document?.name || "foto-whatsapp", "whatsapp-masuk").then(() => true, () => false);
  await escalateToAdmin(store, { lead_id: leadId, key: `esc:${msg.wa_id}`, reason: saved ? "Nasabah mengirim berkas. Cek di Dokumen nasabah, bagian Berkas dari WhatsApp." : "Nasabah mengirim berkas, tetapi gagal disimpan. Minta kirim ulang.", trigger: "Berkas masuk" }, now);
  return "escalated" as const;
}

/** Balasan atas pesan masuk: tidak terkena aturan satu pesan per 24 jam. */
async function queueReply(store: AgentStore, leadId: string, template: TemplateCode, vars: Vars, key: string, now: Date, propose = false, data: Record<string, unknown> = {}) {
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: leadId, kind: "answer_question", trigger: "Pesan masuk", dedupe_key: key, status: draft.problem ? "ditahan" : propose ? "diusulkan" : "disetujui", autonomy: propose ? "usulan" : "otomatis", reason: draft.problem, body: draft.body, data, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now);
}

/* ---------- Tindakan admin ---------- */
async function find(store: AgentStore, id: string) {
  const a = (await store.actions()).find((x) => x.id === id);
  if (!a) throw new Error("Tindakan tidak ditemukan.");
  return a;
}
const corrected = (a: AgentAction, correction: Correction | undefined, now: Date) => (correction ? { ...a.data, correction, corrected_at: now.toISOString() } : a.data);

export async function approve(store: AgentStore, id: string, actor: string, body?: string, correction?: Correction) {
  const a = await find(store, id);
  if (!["diusulkan", "ditahan", "gagal"].includes(a.status)) throw new Error("Tindakan ini sudah diproses.");
  if (a.recipient === "admin" && a.kind !== "admin_digest") return change(store, a, { status: "selesai" }, actor);
  const text = body?.trim() || a.body;
  if (!text) throw new Error("Pesan kosong tidak bisa dikirim.");
  if (hasSensitiveNumber(text)) throw new Error("Pesan memuat deret angka mirip NIK atau nomor rekening.");
  const edited = text !== a.body;
  await change(store, a, { status: "disetujui", body: text, data: { ...corrected(a, edited ? correction : undefined, new Date()), approved: true }, reason: edited && correction ? `Diubah admin: ${correctionReasons[correction]}.` : "Disetujui admin.", attempts: 0, next_attempt_at: null, not_after: null }, actor);
}
export async function reject(store: AgentStore, id: string, actor: string, correction?: Correction) {
  const a = await find(store, id);
  if (!["diusulkan", "ditahan", "gagal", "disetujui"].includes(a.status)) throw new Error("Tindakan ini sudah diproses.");
  await change(store, a, { status: "ditolak", reason: correction ? `Ditolak admin: ${correctionReasons[correction]}.` : "Ditolak admin.", data: corrected(a, correction, new Date()) }, actor);
}
async function setPaused(store: AgentStore, leadId: string, paused: boolean, actor: string, now = new Date()) {
  const consent = await store.consent(leadId);
  if (!consent) throw new Error("Nasabah belum punya nomor WhatsApp tercatat.");
  await store.saveConsent({ ...consent, paused, paused_reason: paused ? TAKEOVER_REASON : null });
  // Diambil alih admin: agen aktif lagi otomatis 1 jam kemudian (keputusan 10 Des 2026). Tabel belum dimigrasi: jeda manual seperti dulu.
  await store.saveConversation(leadId, { resume_at: paused ? new Date(+now + RESUME_MS).toISOString() : null }).catch((e) => { if (!(e instanceof AgentNotMigratedError)) throw e; });
  await store.audit({ actor, lead_id: leadId, action_id: null, kind: "kendali", body: null, reason: null, result: paused ? "diambil alih" : "dikembalikan ke agen" });
}
export const takeover = (store: AgentStore, leadId: string, actor: string, now = new Date()) => setPaused(store, leadId, true, actor, now);
export const release = (store: AgentStore, leadId: string, actor: string) => setPaused(store, leadId, false, actor);

/** Jeda karena admin mengambil alih berakhir 1 jam setelah pesan admin terakhir; jeda keluhan/keringanan/nomor bersama tidak. */
export async function autoResume(store: AgentStore, now: Date, leadId?: string) {
  const due = (await store.conversations()).filter((c) => c.resume_at && Date.parse(c.resume_at) <= now.getTime() && (!leadId || c.lead_id === leadId));
  for (const c of due) {
    const consent = await store.consent(c.lead_id);
    if (consent?.paused && consent.paused_reason === TAKEOVER_REASON) {
      await store.saveConsent({ ...consent, paused: false, paused_reason: null });
      await store.audit({ actor: "agen", lead_id: c.lead_id, action_id: null, kind: "kendali", body: null, reason: "Jeda 1 jam setelah admin selesai", result: "aktif lagi otomatis" });
    }
    await store.saveConversation(c.lead_id, { resume_at: null });
  }
}

export async function optIn(store: AgentStore, leadId: string, rawPhone: string, source: string, actor: string, now: Date) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new Error("Nomor WhatsApp tidak valid.");
  if (!source.trim()) throw new Error("Sumber persetujuan wajib diisi.");
  const previous = await store.consent(leadId);
  const consent: Consent = { lead_id: leadId, phone, phone_hash: store.hashPhone(phone), opted_in_at: now.toISOString(), opted_out_at: null, source: source.trim().slice(0, 200), paused: previous?.paused ?? false, paused_reason: previous?.paused_reason ?? null };
  await store.saveConsent(consent);
  await store.audit({ actor, lead_id: leadId, action_id: null, kind: "opt_in", body: null, reason: consent.source, result: "opt-in dicatat" });
}
export async function optOut(store: AgentStore, leadId: string, actor: string, now: Date) {
  const consent = await store.consent(leadId);
  if (!consent) throw new Error("Nasabah belum punya nomor WhatsApp tercatat.");
  await store.saveConsent({ ...consent, opted_out_at: now.toISOString() });
  for (const a of (await store.actions()).filter((x) => x.lead_id === leadId && x.recipient === "customer" && openStatuses.includes(x.status)))
    await change(store, a, { status: "dibatalkan", reason: "Opt-out dicatat admin." }, actor);
  await store.audit({ actor, lead_id: leadId, action_id: null, kind: "opt_out", body: null, reason: null, result: "opt-out dicatat" });
}

/** Pesan yang diketik admin: agen berhenti otomatis untuk nasabah ini. */
export async function sendManual(store: AgentStore, leadId: string, text: string, actor: string, now: Date) {
  const consent = await store.consent(leadId);
  if (!optedIn(consent)) throw new Error("Nasabah belum opt-in WhatsApp.");
  const body = text.trim();
  if (!body || body.length > 1000) throw new Error("Pesan kosong atau terlalu panjang.");
  if (hasSensitiveNumber(body)) throw new Error("Pesan memuat deret angka mirip NIK atau nomor rekening.");
  // Membalas = mengambil alih; jeda agen diperpanjang 1 jam dari pesan admin ini.
  if (!consent!.paused || consent!.paused_reason !== TAKEOVER_REASON) await takeover(store, leadId, actor, now);
  else await store.saveConversation(leadId, { resume_at: new Date(+now + RESUME_MS).toISOString() }).catch((e) => { if (!(e instanceof AgentNotMigratedError)) throw e; });
  await queueMessage(store, { lead_id: leadId, kind: "manual", trigger: "Pesan admin", dedupe_key: `manual:${leadId}:${now.getTime()}`, status: "disetujui", autonomy: "otomatis", reason: null, body, data: {}, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now, actor);
}
export async function sendTest(store: AgentStore, actor: string, now: Date) {
  const draft = await draftMessage(store, "test", {});
  await queueMessage(store, { lead_id: null, kind: "test", trigger: "Uji", dedupe_key: `test:${now.getTime()}`, status: "disetujui", autonomy: "otomatis", reason: null, body: draft.body, data: {}, recipient: "admin", reply: true, not_after: wibDate(now) }, now, actor);
}
