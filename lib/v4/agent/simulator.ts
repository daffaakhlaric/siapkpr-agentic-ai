// Simulasi percakapan: mesin agen yang sama (plan, dispatch, handleInbound) di atas penyimpanan memori dan
// transport tiruan. Tidak menyentuh database, WhatsApp, atau data nasabah. Nasabah dan angkanya karangan.
import { z } from "zod";
import { emptyState } from "../engine";
import { programView } from "../program-summary";
import { documentGaps } from "../financial-documents";
import { docItems, matchDocument, type DocItem } from "./doc-intake";
import { approve, dispatch, handleInbound, optIn, plan, reject, release, type InboundDeps } from "./engine";
import { draftMessage, queueMessage } from "./queue";
import type { TemplateCode, Vars } from "./text";
import { firstName } from "./tools";
import { classify } from "./inbound";
import { DOC_WORDS, numbered } from "./next-steps";
import { declarationCopy } from "./journey";
import { wibDate } from "./policy";
import { openRows } from "./proof";
import { MemoryStore } from "./store";
import { MockTransport, type Inbound, type WhatsAppTransport } from "./transport";
import { validateProof } from "./validation";
import type { Customer } from "./types";

export type SimKind = "saving" | "debt";
const phone = "6281200000000";
const lead = "sim-lead";
const account = "1234567890";
const admin = { id: "sim-admin", role: "organization_admin" };
const addDays = (date: string, n: number) => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10);

export const simCommand = z.discriminatedUnion("type", [
  z.object({ type: z.literal("next_day"), days: z.number().int().min(1).max(60) }),
  z.object({ type: z.literal("next_due") }),
  z.object({ type: z.literal("say"), text: z.string().min(1).max(500) }),
  z.object({ type: z.literal("send_proof"), correct: z.boolean(), caption: z.string().max(100).optional() }),
  z.object({ type: z.literal("send_signed"), format: z.enum(["pdf", "photo"]), caption: z.string().max(100).optional() }),
  z.object({ type: z.literal("admin_request_signature") }),
  z.object({ type: z.literal("admin_verify_signature") }),
  z.object({ type: z.literal("admin_reject_signature") }),
  z.object({ type: z.literal("admin_close_facility") }),
  z.object({ type: z.literal("approve"), id: z.string() }),
  z.object({ type: z.literal("reject"), id: z.string() }),
  z.object({ type: z.literal("validate_proof"), id: z.string() }),
  z.object({ type: z.literal("release") }),
  z.object({ type: z.literal("activate_program") }),
]);

/** Kanal WhatsApp: nomor admin sebagai nasabah, transport sungguhan, jam asli. pickDocument: AI memilih jenis berkas (label slug). */
export type SimOptions = { phone?: string; stage?: "onboarding" | "program"; transport?: WhatsAppTransport; deps?: InboundDeps; pickDocument?: (caption: string, labels: string[]) => Promise<string | null>; ocrProof?: (image: { bytes: Uint8Array; mime: string }) => Promise<{ amount?: number | null; date?: string | null } | null>; realClock?: boolean };
const slug = (key: string) => key.replace(/[^a-z]+/g, "_");
export type SimCommand = z.infer<typeof simCommand>;

function customer(kind: SimKind, start: string): Customer {
  const s = emptyState() as any;
  const dues = kind === "saving" ? [3, 34, 65] : [3, 34];
  const nominal = kind === "saving" ? 5_000_000 : 4_000_000;
  s.programs = [{
    id: "sim-program", kind, status: "active", created_at: start + "T00:00:00Z",
    terms: kind === "saving"
      ? { start, property: "Rumah contoh", price: 300_000_000, target: nominal * dues.length, calculation: { fee: 0, initial: 0 } }
      : { start, facilities: [{ id: "f1", owner: "borrower", lender: "Kreditur Contoh", kol: 2, outstanding: nominal * 2, settlement: nominal * 2, charges: 0, quote: "contoh", quote_verified: true, quote_date: start, quote_expires: addDays(start, 60), target: addDays(start, 34) }] },
    schedule: dues.map((n, i) => ({ month: i + 1, due: addDays(start, n), saving: kind === "saving" ? nominal : 0, debt: kind === "debt" ? nominal : 0, fee: 0, total: nominal, ...(kind === "debt" ? { facility: "borrower:f1" } : {}) })),
  }];
  if (kind === "debt") s.obligations = [{ id: "f1", owner: "borrower", lender: "Kreditur Contoh", kol: 2, outstanding: nominal * 2, closed: false }];
  return { lead_id: lead, name: "Budi Contoh", state: s, bi_consent_expires: null, accounts: [account] };
}

export class Simulator {
  store: MemoryStore;
  /** catatan kirim tiruan (dipakai tes); out = transport yang benar-benar dipakai dispatch */
  wa = new MockTransport();
  private out: WhatsAppTransport;
  private now: Date;
  private seq = 0;
  readonly phone: string;
  stage: "onboarding" | "program";
  private remaining: DocItem[] = [];
  private received: string[] = [];
  private lastDocAsk: string | null = null;
  private held: { programs: unknown; obligations: unknown } | null = null;
  private offset = 0;
  private constructor(public kind: SimKind, start: string, private opts: SimOptions = {}) {
    const c = customer(kind, start);
    this.stage = opts.stage ?? "program";
    this.phone = opts.phone ?? phone;
    if (this.stage === "onboarding") {
      // Baru bergabung: program belum aktif, profil karyawan supaya daftar berkas sesuai kebijakan dokumen.
      const st = c.state as any;
      this.held = { programs: st.programs, obligations: st.obligations };
      st.programs = [];
      delete st.obligations;
      st.profiles = [{ owner: "borrower", employment: "karyawan tetap" }];
    }
    this.store = new MemoryStore([c]);
    this.out = opts.transport ?? this.wa;
    this.now = opts.realClock ? new Date() : new Date(start + "T10:00:00+07:00");
  }

  static async create(kind: SimKind, start = wibDate(new Date()), opts: SimOptions = {}) {
    const s = new Simulator(kind, start, opts);
    s.store.clock = () => s.now;
    // Simulasi: tanpa jam tenang dan batas laju; waktu dikendalikan tombol.
    s.store.settingsValue = { ...s.store.settingsValue, enabled: true, perMinute: 1000, coldPerDay: 1000, perDay: 100000, quietStart: "00:00", quietEnd: "00:00" } as typeof s.store.settingsValue;
    s.store.agentActor = { id: "sim-agent", role: "finance" };
    await optIn(s.store, lead, s.phone, "Simulasi", admin.id, s.now);
    await s.wa.connect();
    if (s.stage === "onboarding") {
      s.remaining = docItems(documentGaps(s.state, "borrower", s.today, true));
      await s.askDocs("onboarding_docs");
    }
    await s.tick();
    return s;
  }

  /** Jam asli (kanal WhatsApp): maju sesuai waktu nyata ditambah hari yang dimajukan. */
  private clock() {
    if (this.opts.realClock) this.now = new Date(Math.max(+this.now, Date.now() + this.offset));
  }
  private async queue(template: TemplateCode, vars: Vars, key: string, reply: boolean, trigger: string) {
    const draft = await draftMessage(this.store, template, { nama: firstName(this.customer.name), ...vars });
    await queueMessage(this.store, { lead_id: lead, kind: reply ? "answer_question" : "playbook", trigger, dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { template }, recipient: "customer", reply, not_after: null }, this.now);
  }
  private async askDocs(template: "onboarding_docs" | "docs_followup") {
    await this.queue(template, { dokumen: this.remaining.map((r) => r.label).join(", ") }, `sim-docs:${template}:${+this.now}`, false, "Simulasi: minta berkas");
    this.lastDocAsk = this.today;
  }
  /** Berkas pengajuan yang masuk saat tahap onboarding: kenali jenisnya, sebutkan sisa, atau tanyakan. */
  private async intake(msg: Inbound) {
    const text = msg.text?.trim() ?? "";
    const body = (msg.document ? `[berkas] ${msg.document.name}` : "[foto]") + (text ? " " + text : "");
    if (!(await this.store.insertMessage({ lead_id: lead, direction: "in", author: "customer", body, status: "diterima", wa_id: msg.wa_id, action_id: null, at: this.now.toISOString() }))) return;
    let item = matchDocument(text, this.remaining);
    if (!item && this.opts.pickDocument) {
      const labels = this.remaining.map((r) => slug(r.key));
      try {
        const picked = await this.opts.pickDocument(text, labels);
        item = picked ? this.remaining[labels.indexOf(picked)] ?? null : null;
      } catch {
        item = null;
      }
    }
    const key = `sim-doc:${msg.wa_id}`;
    if (!item) return this.queue("reply_doc_which", { contoh: this.remaining.slice(0, 3).map((r) => r.key).join(", ") }, key, true, "Berkas masuk");
    this.remaining = this.remaining.filter((r) => r !== item);
    this.received.push(item.label);
    if (this.remaining.length) return this.queue("reply_doc_received", { dokumen: item.label, sisa: this.remaining.map((r) => r.label).join(", ") }, key, true, "Berkas masuk");
    return this.queue("reply_docs_complete", {}, key, true, "Berkas masuk");
  }

  private async talksDocs(text: string) {
    if (DOC_WORDS.test(text)) return true;
    if (classify(text) !== "other" || !this.opts.deps?.llm) return false;
    return (await this.opts.deps.llm(text).catch(() => "other" as const)) === "ask_document";
  }
  private async onboardingDocs(msg: Inbound) {
    if (!(await this.store.insertMessage({ lead_id: lead, direction: "in", author: "customer", body: msg.text, status: "diterima", wa_id: msg.wa_id, action_id: null, at: this.now.toISOString() }))) return;
    const key = `sim-docq:${msg.wa_id}`;
    if (!this.remaining.length) return this.queue("reply_docs_complete", {}, key, true, "Pesan masuk");
    return this.queue("reply_docs_partial", { dokumen: this.remaining.map((r) => r.label).join(", ") }, key, true, "Pesan masuk");
  }
  private async onboardingAck(msg: Inbound) {
    if (!(await this.store.insertMessage({ lead_id: lead, direction: "in", author: "customer", body: msg.text, status: "diterima", wa_id: msg.wa_id, action_id: null, at: this.now.toISOString() }))) return;
    const key = `sim-ack:${msg.wa_id}`;
    if (!this.remaining.length) return this.queue("reply_docs_complete", {}, key, true, "Pesan masuk");
    return this.queue("reply_next_steps", { langkah: numbered([`kirim berkas yang masih kurang: ${this.remaining.map((r) => r.label).join(", ")}`]) }, key, true, "Pesan masuk");
  }

  /** Pesan masuk dari kanal sungguhan (WhatsApp nomor admin). */
  async receive(msg: Inbound) {
    this.clock();
    this.now = new Date(+this.now + 1000);
    if (this.stage === "onboarding" && (msg.image || msg.document)) await this.intake(msg);
    // "ok/siap" saat onboarding: langkah berikutnya dari daftar berkas simulasi (database tidak tahu berkas yang dikirim lewat sini).
    else if (this.stage === "onboarding" && msg.text && classify(msg.text) === "ack") await this.onboardingAck(msg);
    // Kabar/pertanyaan soal berkas saat onboarding: jawab dari daftar berkas simulasi.
    else if (this.stage === "onboarding" && msg.text && (await this.talksDocs(msg.text))) await this.onboardingDocs(msg);
    // Bukti bayar simulasi: dibaca tanpa disimpan ke mana pun (bukan readProof produksi yang mengunggah berkas).
    else await handleInbound(this.store, { ...msg, from: this.phone }, this.now, { ...this.opts.deps, readProof: (image) => this.simProof(image, msg.text ?? "") });
    await this.tick();
    return this.view();
  }

  /** Nominal dari OCR; tidak terbaca = nominal jatuh tempo; keterangan "kurang" = kurang Rp100.000 (uji ketidakcocokan). */
  private async simProof(image: { bytes: Uint8Array; mime: string }, text: string) {
    const row = openRows(this.customer, this.today).rows[0];
    const due = row ? row.total - row.paid : 0;
    let ocr: { amount?: number | null; date?: string | null } | null = null;
    try {
      ocr = (await this.opts.ocrProof?.(image)) ?? null;
    } catch {
      ocr = null;
    }
    const n = ++this.seq;
    const amount = /kurang/i.test(text) ? due - 100_000 : ocr?.amount ?? due;
    return { amount, date: ocr?.date ?? this.today, account, sender: this.customer.name, reference: `SIM${n}`, confidence: 96, path: `memori/${lead}/bukti-${n}` };
  }


  private get today() { return wibDate(this.now); }
  private get customer() { return this.store.customerRows[0]; }
  private get state() { return this.customer.state!; }

  /** Satu putaran worker: rencanakan lalu kirim semua yang boleh dikirim sekarang. */
  private async tick() {
    await plan(this.store, this.now);
    for (let i = 0; i < 20 && (await dispatch(this.store, this.out, this.now)); i++) this.now = new Date(+this.now + 1000);
  }
  private async day() {
    // Lewat 24 jam penuh dari jam sebelumnya, supaya batas satu pesan per hari berlaku seperti worker yang terus jalan.
    this.now = new Date(Math.max(Date.parse(addDays(this.today, 1) + "T10:00:00+07:00"), +this.now + 86_460_000));
    if (this.opts.realClock) this.offset = +this.now - Date.now();
    // Tahap onboarding: berkas belum lengkap 2 hari setelah diminta, tagih lagi (daftar dari simulasi, bukan database).
    if (this.stage === "onboarding" && this.remaining.length && this.lastDocAsk && this.today >= addDays(this.lastDocAsk, 2)) await this.askDocs("docs_followup");
    await this.tick();
  }
  private act(action: string, data: Record<string, unknown>) {
    return this.store.transact(lead, admin, action, data);
  }
  private latest(status: string[]) {
    const d = [...(this.state.declarations ?? [])].reverse().find((x) => status.includes(x.status));
    if (!d) throw new Error(status.includes("signed") ? "Belum ada surat bertanda tangan yang masuk." : "Belum ada surat yang diminta.");
    return d;
  }
  private inbound(msg: { text?: string; image?: { bytes: Uint8Array; mime: string }; document?: { bytes: Uint8Array; mime: string; name: string } }, readProof?: Parameters<typeof handleInbound>[3]) {
    return handleInbound(this.store, { from: this.phone, text: msg.text ?? "", image: msg.image, document: msg.document, wa_id: `sim-in-${++this.seq}` }, this.now, { ...this.opts.deps, ...readProof });
  }

  async run(command: SimCommand) {
    this.clock();
    if (command.type === "activate_program") {
      if (this.stage !== "onboarding") throw new Error("Program sudah aktif.");
      if (this.remaining.length) throw new Error("Berkas belum lengkap.");
      Object.assign(this.state, { programs: this.held?.programs, ...(this.held?.obligations ? { obligations: this.held.obligations } : {}) });
      this.stage = "program";
      // Diaktifkan admin: sambutan program dianggap disetujui admin (tidak menunggu batas satu pesan otomatis per 24 jam).
      await plan(this.store, this.now);
      for (const x of this.store.actionRows) if (x.kind === "program_update" && x.status === "disetujui" && !x.sent_at) x.data = { ...x.data, approved: true };
      await this.tick();
      return this.view();
    }
    if (command.type === "next_day") {
      for (let i = 0; i < command.days; i++) await this.day();
      return this.view();
    }
    if (command.type === "next_due") {
      const next = openRows(this.customer, this.today).rows[0];
      do await this.day();
      while (next && this.today < next.due);
      return this.view();
    }
    this.now = new Date(+this.now + 60_000);
    if (command.type === "say") await this.inbound({ text: command.text });
    else if (command.type === "send_proof") {
      const row = openRows(this.customer, this.today).rows[0];
      if (!row) return this.view();
      const n = ++this.seq;
      const reading = { amount: command.correct ? row.total - row.paid : row.total - row.paid - 100_000, date: this.today, account, sender: "Budi Contoh", reference: `SIM${n}`, confidence: 96, path: `memori/${lead}/bukti-${n}` };
      await this.inbound({ text: command.caption ?? "", image: { bytes: new Uint8Array([0xff, 0xd8, 0xff, n]), mime: "image/jpeg" } }, { readProof: async () => reading });
    } else if (command.type === "send_signed") {
      const bytes = command.format === "pdf" ? new TextEncoder().encode(`%PDF-1.4 simulasi ${++this.seq}`) : new Uint8Array([0xff, 0xd8, 0xff, ++this.seq]);
      await this.inbound(command.format === "pdf" ? { text: command.caption, document: { bytes, mime: "application/pdf", name: "surat-ttd.pdf" } } : { text: command.caption, image: { bytes, mime: "image/jpeg" } });
    } else if (command.type === "admin_request_signature") await this.requestSignature();
    else if (command.type === "admin_verify_signature") await this.act("declaration-verify", { id: this.latest(["signed"]).id });
    else if (command.type === "admin_reject_signature") await this.act("declaration-reject", { id: this.latest(["signed", "awaiting_signature"]).id, reason: "Simulasi: tanda tangan tidak terlihat" });
    else if (command.type === "admin_close_facility") (this.state.obligations ?? []).forEach((o) => (o.closed = true));
    else if (command.type === "approve") await approve(this.store, command.id, admin.id);
    else if (command.type === "reject") await reject(this.store, command.id, admin.id);
    else if (command.type === "validate_proof") {
      const p = this.store.proofRows.find((x) => x.id === command.id);
      if (!p) throw new Error("Bukti tidak ditemukan.");
      await validateProof(this.store, p.id, { amount: p.amount!, date: p.date! }, admin, this.now);
    } else if (command.type === "release") await release(this.store, lead, admin.id);
    await this.tick();
    return this.view();
  }

  /** Mewakili langkah admin di tab Pernyataan: buat, review, lalu Minta tanda tangan (lewat mesin V4 yang sama). */
  private async requestSignature() {
    if (this.state.declarations?.some((d) => ["awaiting_signature", "signed"].includes(d.status))) throw new Error("Masih ada surat yang berjalan.");
    const type = this.kind === "saving" ? "saving" : "recovery";
    const version = `simulasi-${++this.seq}`;
    await this.act("template-save", { type, version, title: type === "saving" ? "Pernyataan Program Save to Own" : "Pernyataan Rencana Debt Recovery", body: "Contoh naskah simulasi: saya sudah membaca ketentuan dan jadwal program yang dilampirkan.", legal_approved: true, review_reference: "SIMULASI" });
    const { id } = await this.act("declaration-create", { type, program: "sim-program", fields: { name: "Budi Contoh", identity_reference: "3175000000000001", purpose: "Mengikuti program", city: "Jakarta", date: this.today } });
    await this.act("declaration-generated", { id, path: `memori/${lead}/surat`, hash: "a".repeat(64) });
    await this.act("declaration-review", { id });
    await this.act("declaration-request-signature", { id });
  }

  async attachment(declarationId: string) {
    return declarationCopy(this.customer, declarationId);
  }

  view() {
    // Tahap onboarding belum punya program: progres kosong.
    const v = programView(this.state, this.kind, this.today) ?? { complete: false, paidRows: 0, rows: [] as unknown[], collected: 0, target: 0, next: null as { due: string } | null };
    const actions = this.store.actionRows;
    return {
      kind: this.kind,
      stage: this.stage,
      docs: { received: [...this.received], remaining: this.remaining.map((r) => r.label) },
      date: this.today,
      complete: v.complete,
      paused: !!this.store.consentRows[0]?.paused,
      progress: { paid: v.paidRows, total: v.rows.length, collected: v.collected, target: v.target, nextDue: v.next?.due ?? null },
      declarations: (this.state.declarations ?? []).map((d) => ({ id: d.id, title: d.template.title, status: d.status })),
      transcript: this.store.messageRows.map((m) => ({ id: m.id, from: m.direction === "in" ? "nasabah" : "agen", body: m.body, at: m.at })),
      approvals: actions.filter((a) => a.status === "diusulkan").map((a) => ({ id: a.id, trigger: a.trigger, body: a.body, attachment: a.data.attach ? String(a.data.declarationId) : null })),
      escalations: actions.filter((a) => a.kind === "escalation" && a.status === "ditahan").map((a) => ({ id: a.id, reason: a.reason })),
      proofs: this.store.proofRows.map((p) => ({ id: p.id, status: p.status, amount: p.amount, reason: p.reason })),
    };
  }
}
export type SimView = ReturnType<Simulator["view"]>;
