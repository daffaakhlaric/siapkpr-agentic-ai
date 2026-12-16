// Berkas WhatsApp dari nasabah (Fase 2): dibaca isinya, lalu dipetakan otomatis, ditanyakan, masuk antrean admin, atau ditolak dengan jawaban.
// Verifikasi tetap petugas: dokumen hanya disimpan sebagai "uploaded". Aksi tulis agen dibatasi di agentTransactions.
import { extractDocumentPdf } from "../document-pdf";
import { fromPdfText, imageReadout, isReadableKind } from "../document-reading";
import { statementRows } from "../bank-statements";
import { smartCategories } from "../category-suggest";
import { maskTx, type AiTx } from "./statement-ai";
import { extractStatementPdf } from "../statement-pdf";
import { documentList, missingDocuments } from "../agent/playbook-engine";
import { wibDate } from "../agent/policy";
import type { AgentStore } from "../agent/store";
import type { TemplateCode } from "../agent/text";
import type { Inbound } from "../agent/transport";
import type { Actor, AgentAction, Customer } from "../agent/types";
import { firstName } from "../agent/tools";
import { addToWave, ackWave } from "./doc-wave";
import { buildSlots, missingSlotGaps } from "./doc-slots";
import { extractPages, mixedParts } from "./doc-split";
import { readEvidence } from "./document-evidence";
import { captionMonths, classifyDocument, decideRoute, kindLabels, maskForModel, monthLabel, type Candidate, type DocKind, type Evidence, type RouteResult } from "./document-router";

export type DocumentDeps = {
  /** Membaca isi berkas. Bawaan: teks PDF tanpa OCR; worker memasang OCR. */
  evidence?: (bytes: Uint8Array, mime: string, name: string) => Promise<Evidence>;
  /** Dugaan jenis dari model untuk teks yang SUDAH disamarkan; hanya dipanggil bila isi tidak memberi jawaban. */
  llmKind?: (maskedText: string) => Promise<DocKind | null>;
  /** Usulan kategori transaksi rekening koran (keterangan sudah disamarkan). Hanya dipakai bila docAi menyala. */
  categorize?: (rows: AiTx[], holder: string) => Promise<Map<number, string>>;
};
export type Say = (template: TemplateCode, vars: Record<string, string>, key: string) => Promise<unknown>;
export type IntakeOutcome = "mapped" | "asked" | "queued" | "rejected" | "skipped";

/** Struk transfer: bukan dokumen pengajuan walau memuat kata "saldo". */
const PROOF_WORDS = /transfer berhasil|bukti transfer|rekening tujuan|no\.? ?ref|nomor referensi|biaya admin|penerima|berhasil dikirim/i;
const KNOWN_KINDS = ["statement", "salary", "employment", "ktp", "kk", "nib", "npwp", "buku_nikah", "other"] as const;
const DAY = 86_400_000;
const ASK_TTL = 3 * DAY;
/** Pertanyaan "ini dokumen apa?" hanya berlaku sebentar supaya angka balasan tidak salah dibaca untuk pertanyaan lain. */
const KIND_TTL = 30 * 60_000;
const KIND_CHOICES: DocKind[] = ["statement", "salary", "employment", "ktp", "other"];

const periodText = (periods: string[]) => (!periods.length ? "" : periods.length === 1 ? ` ${monthLabel(periods[0])}` : ` ${monthLabel(periods[0])} sampai ${monthLabel(periods.at(-1)!)}`);
const dokumenText = (kind: DocKind, periods: string[]) => `${kindLabels[kind]}${kind === "statement" || kind === "salary" ? periodText(periods) : ""}`;

/** Sisa dokumen yang masih diminta, sebagai kalimat. extended: ikut KTP pasangan, KK, buku nikah, NPWP (daftar slot WhatsApp). */
function remaining(c: Customer | undefined, today: string, extended = false, traces: AgentAction[] = []) {
  let gaps = c ? missingDocuments(c, today, true) : [];
  if (c && extended) gaps = [...gaps, ...missingSlotGaps(buildSlots(c, today, traces)).filter((g) => !/\d{4}-\d{2}$/.test(g) && !/^(Slip gaji|Rekening koran|Surat keterangan kerja)/i.test(g) && !gaps.includes(g))];
  return { gaps, list: gaps.length ? documentList(gaps) : "" };
}

async function trace(store: AgentStore, leadId: string, waId: string, now: Date, status: AgentAction["status"], trigger: string, r: RouteResult, data: Record<string, unknown>) {
  return store.insertAction({
    lead_id: leadId,
    kind: "doc_route",
    trigger,
    dedupe_key: `docroute:${waId}`,
    status,
    autonomy: "otomatis",
    reason: r.evidence.join("; ").slice(0, 900),
    body: null,
    data: { kind: r.kind, owner: r.owner, periods: r.periods, confidence: r.confidence, flags: r.flags, evidence: r.evidence, candidates: r.candidates, meta: r.meta, problem: r.problem?.code ?? null, ...data },
    recipient: "admin",
    reply: false,
    not_after: null,
  }, now);
}

type MapInput = { /** usulan kategori dari model untuk baris yang aturan kata kunci tidak yakin */ categorize?: DocumentDeps["categorize"]; leadId: string; path: string; bytes: Uint8Array; mime: string; name: string; kind: DocKind; owner: "borrower" | "co_borrower"; periods: string[]; meta: RouteResult["meta"]; note: string };

/** Simpan lewat jalur yang sama dengan tab Dokumen, lalu baca isinya. Mengembalikan id dokumen, atau null bila tidak bisa. */
/** Kategori transaksi otomatis (aturan, lalu model untuk yang tidak jelas). Gagal tidak menggagalkan penyimpanan dokumen. */
async function autoCategorize(store: AgentStore, leadId: string, docId: string, actor: Actor, categorize: DocumentDeps["categorize"]) {
  try {
    const state = (await store.customers()).find((c) => c.lead_id === leadId)?.state;
    const doc = state?.financial_documents?.find((d) => d.id === docId);
    if (!state || !doc) return;
    const holder = String(doc.metadata?.employee || (state.enrichment?.data as any)?.[doc.owner]?.name || "");
    const rows = statementRows(state, doc.owner).filter((r) => r.run.document_id === docId && r.value.category === "unknown");
    const smart = smartCategories(rows.map((x) => ({ key: x.run.id + "|" + x.value.id, ...x.value })), holder);
    const unsure = rows.map((r, n) => ({ r, n, key: r.run.id + "|" + r.value.id })).filter((x) => (smart.get(x.key) ?? "other") === "other");
    const overrides: Record<string, string> = {};
    if (categorize && unsure.length) {
      const got = await categorize(unsure.map((x) => ({ i: x.n, direction: x.r.value.direction, text: maskTx(String(x.r.value.description), holder) })), holder).catch(() => new Map<number, string>());
      for (const x of unsure) { const c = got.get(x.n); if (c) overrides[x.key] = c; }
    }
    await store.transact(leadId, actor, "statement-auto-categorize", { document_id: docId, overrides });
  } catch {
    /* kategori bisa diisi petugas lewat "Terima saran kategori" */
  }
}

export async function mapDocument(store: AgentStore, input: MapInput, now: Date, by: Actor | null = store.agentActor): Promise<string | null> {
  const actor = by;
  if (!actor) return null;
  const { kind, bytes } = input;
  const iso = now.toISOString();
  const metadata: Record<string, unknown> = {};
  // NPWP dan buku nikah tidak ada di skema dokumen keuangan V4: disimpan sebagai "other" dengan jenis di metadata (aturan V4 tidak berubah).
  const storedKind = kind === "npwp" || kind === "buku_nikah" ? "other" : kind;
  if (storedKind !== kind) metadata.doc_type = kind;
  if (kind === "statement") {
    if (input.meta.bank) metadata.bank = input.meta.bank;
    if (input.meta.account_last4) metadata.account_last4 = input.meta.account_last4;
  }
  if (kind === "salary" || kind === "employment") {
    if (input.meta.employee) metadata.employee = input.meta.employee;
    if (input.meta.employer) metadata.employer = input.meta.employer;
  }
  let readout: unknown;
  const pdf = bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  if (isReadableKind(kind) && kind !== "ktp") {
    try {
      readout = pdf ? fromPdfText(kind, await extractDocumentPdf(kind, bytes), iso, actor.id) : imageReadout(kind, iso, actor.id);
    } catch {
      readout = undefined; // gagal membaca tidak menggagalkan penyimpanan; petugas bisa membaca ulang
    }
  }
  let saved: { state: { financial_documents?: { id: string }[] }; id: string };
  try {
    saved = await store.transact(input.leadId, actor, "financial-document-save", {
      kind: storedKind, owner: input.owner, month: input.periods.at(-1) ?? wibDate(now).slice(0, 7), ...(input.periods.length ? { periods: input.periods } : {}),
      path: input.path, name: input.name.slice(0, 200), metadata, ...(readout ? { readout } : {}), auto_note: input.note,
    });
  } catch {
    return null;
  }
  const docId = saved.state.financial_documents?.at(-1)?.id ?? saved.id;
  if (kind === "statement" && pdf) {
    try {
      const extracted = await extractStatementPdf(bytes);
      await store.transact(input.leadId, actor, "statement-extracted", { document_id: docId, reread: false, ...extracted });
      await autoCategorize(store, input.leadId, docId, actor, input.categorize);
    } catch {
      /* rekening koran tersimpan; petugas dapat membaca ulang dari tab Dokumen */
    }
  }
  return docId;
}

async function replyMapped(store: AgentStore, leadId: string, kind: DocKind, periods: string[], flagged: boolean, say: Say, key: string, now: Date) {
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  const left = remaining(c, wibDate(now));
  const dokumen = dokumenText(kind, periods);
  if (!left.gaps.length) return say("reply_docs_complete", {}, key);
  return say(flagged ? "reply_doc_recorded_as" : "reply_doc_received", { dokumen, sisa: left.list }, key);
}

export type IntakeOptions = {
  /** agen aktif, tidak dijeda, mode normal: router boleh menyimpan dan membalas */
  live: boolean;
  /** mode bayangan: hanya mencatat jawaban router, tidak menyimpan atau membalas */
  shadow: boolean;
  /** surat pernyataan sedang ditunggu: PDF tanpa isi dokumen yang jelas dianggap surat */
  waiting: boolean;
  say: Say;
  /** jendela tunggu gelombang kiriman (detik); bawaan 20 */
  waveSec?: number;
};

/**
 * Router untuk satu berkas masuk. "skipped" berarti bukan urusan router (bukti bayar, surat bertanda tangan,
 * atau berkas yang tidak jelas saat surat ditunggu) dan alur lama dilanjutkan.
 */
export async function routeInboundFile(store: AgentStore, customer: Customer, msg: Inbound, now: Date, opts: IntakeOptions, deps: DocumentDeps = {}): Promise<IntakeOutcome> {
  const file = (msg.document ?? msg.image)!;
  const isImage = !!msg.image && !msg.document;
  const name = msg.document?.name || "foto-whatsapp";
  const today = wibDate(now);
  const leadId = customer.lead_id;

  const settings = await store.settings();
  // Ack singkat dulu (satu per gelombang), supaya nasabah tahu berkasnya diterima selagi dibaca.
  // PDF langsung; foto setelah dipastikan bukan bukti bayar (foto bisa struk transfer, yang punya alur sendiri).
  if (opts.live && !isImage && !opts.waiting) await ackWave(store, leadId, now).catch(() => {});
  const ev = await (deps.evidence ?? ((b, m, n) => readEvidence(b, m, n)))(file.bytes, file.mime, name).catch(() => null);
  if (!ev) return "skipped";
  // PDF campuran (mis. KK + buku nikah + NPWP): tiap bagian dipetakan sebagai berkas sendiri, ringkasannya tetap satu.
  const parts = file === msg.document && opts.live ? mixedParts(ev) : null;
  if (parts) {
    const outcomes: IntakeOutcome[] = [];
    for (const [i, p] of parts.entries()) {
      const bytes = await extractPages(file.bytes, p.pages).catch(() => null);
      if (!bytes) return "skipped";
      outcomes.push(await routeInboundFile(store, customer, { ...msg, wa_id: `${msg.wa_id}#${i + 1}`, document: { bytes, mime: "application/pdf", name: `${name.replace(/\.pdf$/i, "")}-bagian-${i + 1}.pdf` } }, now, opts, deps));
    }
    return outcomes.find((o) => o === "mapped") ?? outcomes.find((o) => o !== "skipped") ?? "skipped";
  }
  const spouse: string = (customer.state as any)?.enrichment?.data?.co_borrower?.name ?? "";
  const known = await store.documentHashes(leadId).catch(() => [] as string[]);
  const wanted = remaining(customer, today).gaps;
  const base = { caption: msg.text ?? "", customer, today, existingHashes: new Set(known), wanted };
  let r = classifyDocument(ev, base);
  // Model hanya bila diizinkan (docAi), hanya melihat teks yang disamarkan, dan jawabannya harus salah satu jenis yang dikenal.
  if (!r.kind && settings.docAi && deps.llmKind && ev.text.trim().length >= 40) {
    const kind = await deps.llmKind(maskForModel(ev.text, [customer.name, spouse])).catch(() => null);
    if (kind && (KNOWN_KINDS as readonly string[]).includes(kind)) r = classifyDocument(ev, { ...base, hint: { kind } });
  }

  // Bukan urusan router: struk transfer, atau surat yang sedang ditunggu.
  const contentKnown = r.source === "isi" || r.source === "model";
  if (isImage && ((!contentKnown && r.source !== "keterangan") || (PROOF_WORDS.test(ev.text) && r.source !== "keterangan"))) return "skipped";
  if (!isImage && opts.waiting && !contentKnown) return "skipped";

  if (opts.live && isImage) await ackWave(store, leadId, now).catch(() => {});
  const decision = decideRoute(r, { auto: settings.docAuto / 100, ask: settings.docAsk / 100 });
  if (opts.shadow) {
    await trace(store, leadId, msg.wa_id, now, "selesai", "Berkas WhatsApp (bayangan)", r, { state: "bayangan", shadow: true, decision });
    return "skipped";
  }
  if (!opts.live) return "skipped";

  const dup = r.problem?.code === "duplikat";
  const saved = dup ? null : await store.saveFile(leadId, file.bytes, file.mime, name, "whatsapp-masuk").catch(() => null);
  const path = saved?.path ?? null;
  const key = `doc:${msg.wa_id}`;
  // Beberapa berkas sekaligus: satu balasan "menunggu admin" per 10 menit, bukan satu per berkas.
  const burst = `doc-q:${leadId}:${Math.floor(now.getTime() / 600_000)}`;
  const queued = async (reason: string) => {
    await trace(store, leadId, msg.wa_id, now, "ditahan", "Berkas WhatsApp menunggu admin", r, { state: "antrean", path, name, decision, note: reason });
    const tpl = r.problem?.code === "bukan_milik_nasabah" ? "reply_doc_not_yours" : "reply_doc_queued";
    await opts.say(tpl, {}, `${burst}:${tpl}`);
    return "queued" as const;
  };

  if (decision === "simpan" && r.kind && r.owner && path) {
    const docId = await mapDocument(store, { leadId, path, bytes: file.bytes, mime: file.mime, name, kind: r.kind, owner: r.owner, periods: r.periods, meta: r.meta, note: r.evidence.join("; "), categorize: settings.docAi ? deps.categorize : undefined }, now);
    if (!docId) return queued("Pemetaan otomatis gagal disimpan.");
    await trace(store, leadId, msg.wa_id, now, "selesai", "Berkas WhatsApp dipetakan", r, { state: "dipetakan", path, doc_id: docId, name, decision });
    const left = remaining((await store.customers()).find((x) => x.lead_id === leadId), today, settings.docSlotsExtended);
    await addToWave(store, leadId, { ok: true, text: `${dokumenText(r.kind, r.periods)} sudah masuk${r.flags.includes("keterangan_bertentangan") ? " (dicatat sesuai isi berkasnya, bukan keterangan yang ditulis)" : ""}` }, firstName(customer.name), left.list, now, opts.waveSec ?? settings.docWaveSec);
    return "mapped";
  }
  if (decision === "tanya" && r.kind && path) {
    await trace(store, leadId, msg.wa_id, now, "ditahan", "Berkas WhatsApp menunggu jawaban nasabah", r, { state: "menunggu_jawaban", path, name, decision });
    await opts.say("reply_doc_ask_period", { dokumen: kindLabels[r.kind].toLowerCase(), pilihan: r.candidates.map((c) => `${c.key} untuk ${c.label}`).join(", ") }, key);
    return "asked";
  }
  if (decision === "tolak") {
    const left = remaining(customer, today, settings.docSlotsExtended);
    const kind = r.kind ?? "statement";
    await trace(store, leadId, msg.wa_id, now, "selesai", "Berkas WhatsApp ditolak", r, { state: "ditolak", path, name, decision });
    const code = r.problem!.code;
    const lines: Record<string, string> = {
      duplikat: "Berkas ini sudah pernah masuk, tidak perlu dikirim lagi",
      pdf_sandi: "PDF-nya dikunci sandi sehingga belum bisa saya buka; mohon kirim versi tanpa sandi atau unduh ulang dari aplikasi bank",
      rekening_koran_foto: "Rekening koran perlu berupa file PDF resmi dari bank, bukan foto atau tangkapan layar",
      halaman_terpotong: "Saldo rekening koran tidak nyambung antar halaman, mungkin ada halaman yang terpotong; mohon kirim PDF lengkap dari bank",
    };
    const wanted = documentList(left.gaps.filter((g) => (kind === "salary" ? /slip gaji/i : /rekening koran/i).test(g))) || kindLabels[kind].toLowerCase();
    await addToWave(store, leadId, { ok: false, text: lines[code] ?? `Periode di berkas ini bukan yang dibutuhkan. Yang diperlukan: ${wanted}` }, firstName(customer.name), left.list, now, opts.waveSec ?? settings.docWaveSec);
    return "rejected";
  }
  // Jenis tidak dikenali dari isi maupun keterangan: tanya nasabah, jangan "cek dulu".
  if (!r.kind && !r.problem && path) {
    await trace(store, leadId, msg.wa_id, now, "ditahan", "Berkas WhatsApp menunggu jenisnya dari nasabah", r, { state: "menunggu_jenis", path, name, decision });
    await opts.say("reply_doc_ask_kind", { pilihan: KIND_CHOICES.map((k, i) => `${i + 1}. ${kindLabels[k]}`).join("\n") }, key);
    return "asked";
  }
  return queued(decision === "simpan" ? "Berkas belum bisa disimpan otomatis." : "Keyakinan di bawah ambang; admin memilih jenis dan periode.");
}

/**
 * Jawaban nasabah atas pertanyaan periode ("1 untuk Juni, 2 untuk Juli"). null bila pesan bukan jawaban
 * atau tidak ada pertanyaan terbuka (kurang dari 72 jam).
 */
export async function answerDocQuestion(store: AgentStore, customer: Customer, msg: Inbound, now: Date, say: Say): Promise<IntakeOutcome | null> {
  const leadId = customer.lead_id;
  const open = (await store.actions())
    .filter((a) => a.lead_id === leadId && a.kind === ("doc_route" as AgentAction["kind"]) && a.status === "ditahan" && a.data.state === "menunggu_jawaban" && now.getTime() - Date.parse(a.created_at) < ASK_TTL)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!open) return answerKindQuestion(store, customer, msg, now, say);
  const text = msg.text.trim();
  const candidates = (open.data.candidates ?? []) as Candidate[];
  const num = /^(\d)\b/.exec(text)?.[1];
  const choice = candidates.find((c) => c.key === num) ?? candidates.find((c) => captionMonths(text, wibDate(now)).some((m) => c.periods.includes(m)));
  if (!choice) return null;
  const path = String(open.data.path ?? "");
  const bytes = path ? await store.readFile(path) : null;
  const kind = open.data.kind as DocKind;
  const owner = (open.data.owner as "borrower" | "co_borrower" | null) ?? "borrower";
  if (!bytes || !kind) return null;
  const docId = await mapDocument(store, { leadId, path, bytes, mime: "application/octet-stream", name: String(open.data.name ?? "berkas"), kind, owner, periods: choice.periods, meta: (open.data.meta ?? {}) as RouteResult["meta"], note: `Periode dipilih nasabah (${choice.label}); ${(open.data.evidence as string[] | undefined)?.join("; ") ?? ""}` }, now);
  if (!docId) return null;
  await store.updateAction(open.id, { status: "selesai", data: { ...open.data, state: "dipetakan", doc_id: docId, answer: choice.label, answered_at: now.toISOString() } });
  await replyMapped(store, leadId, kind, choice.periods, false, say, `doc:${msg.wa_id}`, now);
  return "mapped";
}

/** Jawaban angka atas "ini dokumen apa?". Jenis yang bergantung bulan (rekening koran, slip gaji) tetap dicocokkan admin periodenya. */
async function answerKindQuestion(store: AgentStore, customer: Customer, msg: Inbound, now: Date, say: Say): Promise<IntakeOutcome | null> {
  const leadId = customer.lead_id;
  const open = (await store.actions())
    .filter((a) => a.lead_id === leadId && a.kind === ("doc_route" as AgentAction["kind"]) && a.status === "ditahan" && a.data.state === "menunggu_jenis" && now.getTime() - Date.parse(a.created_at) < KIND_TTL)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!open) return null;
  const num = /^\s*([1-5])\s*[.)]?\s*$/.exec(msg.text)?.[1];
  if (!num) return null;
  const kind = KIND_CHOICES[Number(num) - 1];
  const path = String(open.data.path ?? "");
  const key = `doc:${msg.wa_id}`;
  if (kind === "statement" || kind === "salary") {
    await store.updateAction(open.id, { data: { ...open.data, state: "antrean", kind, answer: kindLabels[kind], answered_at: now.toISOString() } });
    await say("reply_doc_queued", {}, key);
    return "queued";
  }
  const bytes = path ? await store.readFile(path) : null;
  if (!bytes) return null;
  const docId = await mapDocument(store, { leadId, path, bytes, mime: "application/octet-stream", name: String(open.data.name ?? "berkas"), kind, owner: "borrower", periods: [], meta: {} as RouteResult["meta"], note: "Jenis dipilih nasabah lewat WhatsApp." }, now);
  if (!docId) return null;
  await store.updateAction(open.id, { status: "selesai", data: { ...open.data, state: "dipetakan", doc_id: docId, kind, answer: kindLabels[kind], answered_at: now.toISOString() } });
  await replyMapped(store, leadId, kind, [], false, say, key, now);
  return "mapped";
}

/** Admin memilih jenis, pemilik, dan periode untuk berkas di antrean Dokumen masuk. Pilihan yang berbeda dari dugaan dicatat sebagai koreksi. */
export async function adminMapDocument(store: AgentStore, id: string, actor: Actor, choice: { kind: DocKind; owner: "borrower" | "co_borrower"; periods: string[] }, now: Date): Promise<string> {
  const a = (await store.actions()).find((x) => x.id === id && x.kind === ("doc_route" as AgentAction["kind"]));
  if (!a || !a.lead_id) throw new Error("Berkas tidak ditemukan.");
  if (a.status !== "ditahan") throw new Error("Berkas ini sudah ditangani.");
  const path = String(a.data.path ?? "");
  const bytes = path ? await store.readFile(path) : null;
  if (!bytes) throw new Error("Isi berkas tidak ditemukan. Petakan dari tab Dokumen nasabah.");
  const periods = [...choice.periods].sort();
  const docId = await mapDocument(store, { leadId: a.lead_id, path, bytes, mime: "application/octet-stream", name: String(a.data.name ?? "berkas"), kind: choice.kind, owner: choice.owner, periods, meta: (a.data.meta ?? {}) as RouteResult["meta"], note: "Dipilih admin dari antrean Dokumen masuk" }, now, actor);
  if (!docId) throw new Error("Berkas gagal disimpan sebagai dokumen.");
  const guessed = (a.data.periods as string[] | undefined) ?? [];
  const accepted = a.data.kind === choice.kind && (a.data.owner ?? "borrower") === choice.owner && guessed.join() === periods.join();
  await store.updateAction(id, { status: "selesai", data: { ...a.data, state: "dipetakan", doc_id: docId, admin: { kind: choice.kind, owner: choice.owner, periods, by: actor.id, at: now.toISOString() }, admin_accepted: accepted } });
  return docId;
}

/** Admin mengabaikan berkas di antrean (bukan dokumen pengajuan). */
export async function dismissDocRoute(store: AgentStore, id: string, by: string, now: Date) {
  const a = (await store.actions()).find((x) => x.id === id && x.kind === ("doc_route" as AgentAction["kind"]));
  if (!a) throw new Error("Berkas tidak ditemukan.");
  if (a.status !== "ditahan") throw new Error("Berkas ini sudah ditangani.");
  await store.updateAction(id, { status: "selesai", data: { ...a.data, state: "diabaikan", dismissed_by: by, dismissed_at: now.toISOString() } });
}
