// Antarmuka penyimpanan agen. MemoryStore untuk tes; versi database di supabase-store.ts.
import { createHash } from "node:crypto";
import type { Fact } from "../companion/memory";
import type { KnowledgeVersion } from "../companion/knowledge";
import type { Prospect } from "../companion/prospect";
import type { PropertyProject } from "../projects";
import { emptyState, transition, type State } from "../engine";
import { defaultSettings } from "./policy";
import type { NewRun, PlaybookRow, Run } from "./playbooks";
import { activeRun } from "./playbooks";
import type { Actor, AgentAction, AuditEntry, Consent, Customer, Message, NewAction, Proof, Settings, ConversationState } from "./types";

/** Satu-satunya aksi mesin V4 yang boleh dijalankan atas nama agen. Review, verifikasi surat, dan aktivasi tetap manusia. */
// Dokumen: agen hanya menyimpan sebagai "uploaded" dan membaca isinya; verifikasi, penolakan, dan penggantian tetap petugas.
export const agentTransactions = ["payment-save", "payment-submit", "payment-verify", "declaration-signed", "financial-document-save", "statement-extracted", "statement-auto-categorize", "enrichment-save", "obligation-save", "sto-save", "declaration-create", "declaration-generated"];

export interface AgentStore {
  /** menyimpan berkas kiriman nasabah ke dokumen nasabah */
  saveFile(leadId: string, bytes: Uint8Array, mime: string, name: string, category: string): Promise<{ path: string }>;
  /** sha256 semua berkas nasabah, untuk mendeteksi kiriman ganda */
  documentHashes(leadId: string): Promise<string[]>;
  /** isi berkas yang tersimpan; null bila tidak ada */
  readFile(path: string): Promise<Uint8Array | null>;
  /** nomor tujuan ringkasan harian dan pesan uji (env WA_ADMIN_NUMBER) */
  adminPhone: string | null;
  hashPhone(phone: string): string;
  settings(): Promise<Settings>;
  policies(): Promise<{ kind: string; active: boolean; autonomy: string }[]>;
  templates(): Promise<Record<string, string>>;
  customers(): Promise<Customer[]>;
  consent(leadId: string): Promise<Consent | null>;
  consents(): Promise<Consent[]>;
  /** petugas (anggota finance/admin) atas nama siapa agen mencatat pembayaran; null = tidak ada validasi otomatis */
  agentActor: Actor | null;
  /** satu aksi mesin V4 yang tersimpan; `id` adalah id kejadian (id pembayaran untuk payment-save) */
  transact(leadId: string, actor: Actor, action: string, data: Record<string, unknown>): Promise<{ state: State; id: string }>;
  proofs(): Promise<Proof[]>;
  insertProof(p: Omit<Proof, "id">): Promise<Proof>;
  updateProof(id: string, patch: Partial<Proof>): Promise<void>;
  consentsByPhone(hash: string): Promise<Consent[]>;
  saveConsent(c: Consent): Promise<void>;
  actions(): Promise<AgentAction[]>;
  /** null bila kunci dedupe sudah ada */
  insertAction(a: NewAction, now: Date): Promise<AgentAction | null>;
  updateAction(id: string, patch: Partial<AgentAction>): Promise<void>;
  /** menandai "mengirim" hanya bila status masih "disetujui"; false bila sudah berubah */
  claim(id: string, patch: Partial<AgentAction>): Promise<boolean>;
  messages(): Promise<Message[]>;
  /** false bila wa_id sudah tercatat */
  insertMessage(m: Omit<Message, "id">): Promise<boolean>;
  updateMessageStatus(waId: string, status: Message["status"]): Promise<void>;
  audit(entry: AuditEntry): Promise<void>;
  saveSettings(patch: Partial<Settings>): Promise<void>;
  actionByKey(key: string): Promise<AgentAction | null>;
  playbooks(): Promise<PlaybookRow[]>;
  savePlaybook(row: PlaybookRow): Promise<void>;
  runs(): Promise<Run[]>;
  /** null bila kunci kejadian sudah dipakai atau nasabah masih punya run aktif dari playbook ini */
  insertRun(run: NewRun): Promise<Run | null>;
  updateRun(id: string, patch: Partial<Run>): Promise<void>;
  /** status inbox per percakapan (label, dibaca, waktu agen aktif lagi); [] bila tabel belum dimigrasi */
  /** versi basis pengetahuan; [] bila tabel belum dimigrasi */
  /** ingatan per nasabah (Fase 3D); kosong bila tabel belum ada */
  memory(leadId: string): Promise<Fact[]>;
  /** dua hasil BI Checking debitur terakhir (terbaru dulu), tanpa kedaluwarsa; kosong bila belum pernah diperiksa */
  slik(leadId: string): Promise<{ at: string; raw: unknown }[]>;
  /** Snapshot SkorPintar terbaru (mis. detail, credits-co_borrower), dibaca saja. */
  snapshot(leadId: string, kind: string): Promise<unknown | null>;
  /** Nomor urut SP per organisasi per tahun. */
  nextSpNumber(year: number): Promise<number>;
  /** waktu semua hasil BI Checking debitur, terlama dulu (tanpa membuka isinya) */
  slikTimes(leadId: string): Promise<string[]>;
  saveMemory(leadId: string, facts: Fact[]): Promise<void>;
  /** master proyek (titik proyek untuk prospek); kosong bila tabel belum ada */
  projects(): Promise<PropertyProject[]>;
  /** prospek terdaftar (Fase 3B); kosong bila tabel belum dimigrasi */
  prospects(): Promise<Prospect[]>;
  saveProspect(p: Prospect): Promise<void>;
  /** lead lokal untuk prospek (draf, belum ada di SkorPintar); mengembalikan lead_id */
  createProspectLead(name: string, fallback?: { project_id: string; company_id: string }): Promise<string>;
  knowledgeVersions(): Promise<KnowledgeVersion[]>;
  saveKnowledgeVersion(v: KnowledgeVersion): Promise<void>;
  deleteKnowledgeVersion(version: number): Promise<void>;
  conversations(): Promise<ConversationState[]>;
  saveConversation(leadId: string, patch: Partial<Omit<ConversationState, "lead_id">>): Promise<void>;
}

export class MemoryStore implements AgentStore {
  adminPhone: string | null = null;
  settingsValue: Settings = { ...defaultSettings };
  policyRows: { kind: string; active: boolean; autonomy: string }[] = [];
  templateRows: Record<string, string> = {};
  consentRows: Consent[] = [];
  actionRows: AgentAction[] = [];
  messageRows: Message[] = [];
  auditRows: AuditEntry[] = [];
  private seq = 0;
  agentActor: Actor | null = null;
  proofRows: Proof[] = [];
  /** jam yang dipakai mesin V4; simulator menggantinya */
  clock = () => new Date();
  files: { leadId: string; path: string; name: string; category: string; bytes?: Uint8Array; hash?: string }[] = [];
  async saveFile(leadId: string, bytes: Uint8Array, _mime: string, name: string, category: string) {
    const path = `memori/${leadId}/${++this.seq}`;
    this.files.push({ leadId, path, name, category, bytes, hash: createHash("sha256").update(bytes).digest("hex") });
    return { path };
  }
  async documentHashes(leadId: string) { return this.files.filter((f) => f.leadId === leadId && f.hash).map((f) => f.hash!); }
  async readFile(path: string) { return this.files.find((f) => f.path === path)?.bytes ?? null; }
  async consents() { return this.consentRows.map((c) => ({ ...c })); }
  async transact(leadId: string, actor: Actor, action: string, data: Record<string, unknown>) {
    if (actor.id === this.agentActor?.id && !agentTransactions.includes(action)) throw new Error("Aksi ini tidak diizinkan untuk agen.");
    const customer = this.customerRows.find((c) => c.lead_id === leadId)!;
    const id = crypto.randomUUID();
    customer.state = transition(customer.state ?? emptyState(), { action, data }, actor.id, actor.role, this.clock().toISOString(), id);
    return { state: customer.state, id };
  }
  async proofs() { return this.proofRows; }
  async insertProof(p: Omit<Proof, "id">) {
    const row = { ...p, id: "b" + ++this.seq };
    this.proofRows.push(row);
    return row;
  }
  async updateProof(id: string, patch: Partial<Proof>) {
    Object.assign(this.proofRows.find((p) => p.id === id)!, patch);
  }
  constructor(public customerRows: Customer[] = []) {}
  hashPhone(phone: string) {
    return "h:" + phone;
  }
  async settings() { return this.settingsValue; }
  async policies() { return this.policyRows; }
  async templates() { return this.templateRows; }
  async customers() { return this.customerRows; }
  async consent(leadId: string) { return this.consentRows.find((c) => c.lead_id === leadId) ?? null; }
  async consentsByPhone(hash: string) { return this.consentRows.filter((c) => c.phone_hash === hash); }
  async saveConsent(c: Consent) {
    const i = this.consentRows.findIndex((x) => x.lead_id === c.lead_id);
    if (i < 0) this.consentRows.push({ ...c });
    else Object.assign(this.consentRows[i], c);
  }
  async actions() { return this.actionRows; }
  async insertAction(a: NewAction, now: Date) {
    if (this.actionRows.some((x) => x.dedupe_key === a.dedupe_key)) return null;
    const row: AgentAction = { ...a, id: "a" + ++this.seq, created_at: now.toISOString(), sent_at: null, attempts: 0, next_attempt_at: null };
    this.actionRows.push(row);
    return row;
  }
  async updateAction(id: string, patch: Partial<AgentAction>) {
    Object.assign(this.actionRows.find((a) => a.id === id)!, patch);
  }
  async claim(id: string, patch: Partial<AgentAction>) {
    const a = this.actionRows.find((x) => x.id === id);
    if (!a || a.status !== "disetujui") return false;
    Object.assign(a, patch);
    return true;
  }
  async messages() { return this.messageRows; }
  async insertMessage(m: Omit<Message, "id">) {
    if (m.wa_id && this.messageRows.some((x) => x.wa_id === m.wa_id)) return false;
    this.messageRows.push({ ...m, id: "m" + ++this.seq });
    return true;
  }
  async updateMessageStatus(waId: string, status: Message["status"]) {
    const m = this.messageRows.find((x) => x.wa_id === waId);
    if (m) m.status = status;
  }
  async audit(entry: AuditEntry) { this.auditRows.push(entry); }
  conversationRows: ConversationState[] = [];
  knowledgeRows: KnowledgeVersion[] = [];
  memoryRows = new Map<string, Fact[]>();
  slikRows = new Map<string, { at: string; raw: unknown }[]>();
  async slikTimes(leadId: string) { return (this.slikRows.get(leadId) ?? []).map((r) => r.at).sort(); }
  snapshotRows = new Map<string, unknown>();
  spSeq = 0;
  async snapshot(leadId: string, kind: string) { return structuredClone(this.snapshotRows.get(`${leadId}:${kind}`) ?? null); }
  async nextSpNumber(_year: number) { return ++this.spSeq; }
  async slik(leadId: string) { return structuredClone(this.slikRows.get(leadId) ?? []).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 2); }
  async memory(leadId: string) { return structuredClone(this.memoryRows.get(leadId) ?? []); }
  async saveMemory(leadId: string, facts: Fact[]) { this.memoryRows.set(leadId, structuredClone(facts)); }
  projectRows: PropertyProject[] = [];
  async projects() { return structuredClone(this.projectRows); }
  prospectRows: Prospect[] = [];
  async prospects() { return structuredClone(this.prospectRows); }
  async saveProspect(p: Prospect) {
    const i = this.prospectRows.findIndex((x) => x.lead_id === p.lead_id);
    if (i < 0) this.prospectRows.push(structuredClone(p)); else this.prospectRows[i] = structuredClone(p);
  }
  async createProspectLead(name: string, _fallback?: { project_id: string; company_id: string }) {
    const lead_id = "p" + ++this.seq;
    this.customerRows.push({ lead_id, name, state: null, accounts: [], bi_consent_expires: null } as never);
    return lead_id;
  }
  async knowledgeVersions() { return structuredClone(this.knowledgeRows); }
  async saveKnowledgeVersion(v: KnowledgeVersion) {
    this.knowledgeRows = [...this.knowledgeRows.filter((x) => x.version !== v.version), structuredClone(v)].sort((a, b) => a.version - b.version);
  }
  async deleteKnowledgeVersion(version: number) { this.knowledgeRows = this.knowledgeRows.filter((x) => x.version !== version); }
  async conversations() { return this.conversationRows.map((c) => ({ ...c, labels: [...c.labels] })); }
  async saveConversation(leadId: string, patch: Partial<Omit<ConversationState, "lead_id">>) {
    const cur = this.conversationRows.find((c) => c.lead_id === leadId);
    if (cur) Object.assign(cur, patch);
    else this.conversationRows.push({ lead_id: leadId, labels: [], read_at: null, resume_at: null, ...patch });
  }
  playbookRows: PlaybookRow[] = [];
  runRows: Run[] = [];
  async saveSettings(patch: Partial<Settings>) { this.settingsValue = { ...this.settingsValue, ...patch }; }
  async actionByKey(key: string) { return this.actionRows.find((a) => a.dedupe_key === key) ?? null; }
  async playbooks() { return this.playbookRows; }
  async savePlaybook(row: PlaybookRow) {
    this.playbookRows = [...this.playbookRows.filter((r) => r.code !== row.code), row];
  }
  async runs() { return this.runRows.map((r) => ({ ...r })); }
  async insertRun(run: NewRun) {
    if (this.runRows.some((r) => r.key === run.key || (r.playbook === run.playbook && r.lead_id === run.lead_id && activeRun(r.status)))) return null;
    const row = { ...run, id: "r" + ++this.seq };
    this.runRows.push(row);
    return { ...row };
  }
  async updateRun(id: string, patch: Partial<Run>) {
    Object.assign(this.runRows.find((r) => r.id === id)!, patch);
  }
}
