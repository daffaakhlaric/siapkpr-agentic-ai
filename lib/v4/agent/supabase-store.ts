// AgentStore di atas database (service role). Dipakai API admin dan worker. Nomor, isi pesan, dan audit dienkripsi di sini.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { decrypt, encrypt } from "../../v2/crypto";
import type { Fact } from "../companion/memory";
import { emptyState, transition, type State } from "../engine";
import { upgradeRules } from "../rac";
import { findProject, type PropertyProject } from "../projects";
import type { KnowledgeVersion } from "../companion/knowledge";
import type { Prospect } from "../companion/prospect";
import { normalizePhone } from "./inbound";
import { defaultSettings } from "./policy";
import { agentTransactions, type AgentStore } from "./store";
import type { NewRun, PlaybookRow, Run } from "./playbooks";
import type { Actor, AgentAction, AuditEntry, Consent, Customer, Message, NewAction, Proof, Settings, TransportName, ConversationState } from "./types";

import { AgentNotMigratedError } from "./errors";
export { AgentNotMigratedError };
/** Tabel basis pengetahuan punya migrasi sendiri; pesannya harus menyebut yang benar. */
const checkKnowledge = (error: any) => {
  if (!error) return;
  if (["42P01", "PGRST205"].includes(error.code)) throw new AgentNotMigratedError("Tabel basis pengetahuan belum ada. Terapkan migrasi 202612140001_agent_knowledge.sql.");
  throw new Error("Data basis pengetahuan gagal diproses.");
};
const check = (error: any, what: string) => {
  if (!error) return;
  if (["42P01", "PGRST205"].includes(error.code)) throw new AgentNotMigratedError();
  throw new Error(`Data agen gagal diproses (${what}).`);
};
/** Sama dengan pemuat di app/api/v4. */
const openState = (cipher: string): State => {
  const s = decrypt(cipher) as State;
  return { ...s, rules: upgradeRules(s.rules) };
};
const open = (cipher: string | null) => (cipher ? decrypt<string>(cipher) : null);
const seal = (v: string | null | undefined) => (v ? encrypt(v) : null);

export class SupabaseStore implements AgentStore {
  adminPhone: string | null;
  agentActor: Actor | null = null;
  constructor(private db: any, private org: string, env: Record<string, string | undefined> = process.env) {
    this.adminPhone = normalizePhone(env.WA_ADMIN_NUMBER || "");
  }
  /** Petugas atas nama siapa worker mencatat pembayaran: harus anggota finance/admin organisasi ini. */
  async loadAgentActor(userId: string | undefined) {
    this.agentActor = null;
    if (!userId) return;
    const { data } = await this.db.from("organization_members").select("role").eq("organization_id", this.org).eq("user_id", userId).maybeSingle();
    if (data && ["super_admin", "organization_admin", "finance"].includes(data.role)) this.agentActor = { id: userId, role: data.role };
  }
  /** Sama dengan app/api/v4: mesin transition lalu v4_commit (versi, idempotensi, referensi unik, ledger). */
  async transact(leadId: string, actor: Actor, action: string, data: Record<string, unknown>) {
    if (actor.id === this.agentActor?.id && !agentTransactions.includes(action)) throw new Error("Aksi ini tidak diizinkan untuk agen.");
    const [{ data: lead }, { data: row, error }] = await Promise.all([
      this.db.from("leads").select("intake_status").eq("organization_id", this.org).eq("id", leadId).maybeSingle(),
      this.db.from("v4_journeys").select("ciphertext").eq("organization_id", this.org).eq("lead_id", leadId).maybeSingle(),
    ]);
    check(error, "v4_journeys");
    if (!lead) throw new Error("Nasabah tidak ditemukan.");
    const state: State = row ? openState(row.ciphertext) : emptyState();
    const expected = state.version, id = randomUUID();
    Object.assign(state, { onboarding_complete: lead.intake_status === "published" });
    const next = transition(state, { action, data }, actor.id, actor.role, new Date().toISOString(), id);
    const hash = (v: string) => createHash("sha256").update(v.trim().toLowerCase()).digest("hex");
    const posted = action === "payment-verify" ? next.payments.find((p) => p.id === data.id) : null;
    const { error: commitError } = await this.db.rpc("v4_commit", {
      p_org: this.org, p_lead: leadId, p_user: actor.id, p_expected: expected, p_id: id, p_action: action, p_cipher: encrypt(next),
      p_reference_hash: action === "payment-save" ? hash(String(data.reference)) : action === "payment-reverse" ? String(data.id) : null,
      p_posting: posted ? { payment_id: posted.id, ...posted.allocation, amount: posted.amount, reconciliation_hash: hash(posted.reconciliation!) } : null,
    });
    if (commitError) throw new Error("Perubahan gagal disimpan (data berubah atau referensi sudah dipakai).");
    return { state: next, id };
  }
  private toProof = ({ data_cipher, organization_id, ...r }: any): Proof => ({ ...r, amount: null, date: null, account: null, sender: null, reference: null, path: null, ...decrypt<object>(data_cipher), confidence: r.confidence === null ? null : Number(r.confidence) });
  async proofs() {
    const { data, error } = await this.db.from("agent_proof").select("*").eq("organization_id", this.org).order("received_at", { ascending: false }).limit(2000);
    check(error, "agent_proof");
    return (data || []).map(this.toProof).reverse() as Proof[];
  }
  private proofRow({ amount, date, account, sender, reference, path, ...rest }: Omit<Proof, "id">) {
    return { ...rest, data_cipher: encrypt({ amount, date, account, sender, reference, path }) };
  }
  async insertProof(p: Omit<Proof, "id">) {
    const { data, error } = await this.db.from("agent_proof").insert({ ...this.proofRow(p), organization_id: this.org }).select("*").single();
    check(error, "agent_proof");
    return this.toProof(data);
  }
  async updateProof(id: string, patch: Partial<Proof>) {
    const current = (await this.proofs()).find((p) => p.id === id);
    if (!current) throw new Error("Bukti tidak ditemukan.");
    const { id: _, ...next } = { ...current, ...patch };
    const { error } = await this.db.from("agent_proof").update(this.proofRow(next)).eq("organization_id", this.org).eq("id", id);
    check(error, "agent_proof");
  }
  async saveFile(leadId: string, bytes: Uint8Array, mime: string, name: string, category: string) {
    const path = `${this.org}/${leadId}/${randomUUID()}`;
    const up = await this.db.storage.from("lead-documents").upload(path, bytes, { contentType: mime });
    if (up.error) throw new Error("Berkas gagal disimpan.");
    const doc = await this.db.from("v2_documents").insert({ organization_id: this.org, lead_id: leadId, path, name: name.slice(0, 200), mime, size: bytes.length, category, sha256: createHash("sha256").update(bytes).digest("hex") });
    if (doc.error) {
      await this.db.storage.from("lead-documents").remove([path]);
      throw new Error("Berkas gagal didaftarkan.");
    }
    return { path };
  }
  async documentHashes(leadId: string) {
    const { data, error } = await this.db.from("v2_documents").select("sha256").eq("organization_id", this.org).eq("lead_id", leadId);
    check(error, "v2_documents");
    return (data ?? []).map((d: { sha256: string | null }) => d.sha256).filter((h: string | null): h is string => !!h);
  }
  async readFile(path: string) {
    const { data, error } = await this.db.storage.from("lead-documents").download(path);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  }
  hashPhone(phone: string) {
    const key = process.env.INTEGRATION_ENCRYPTION_KEY;
    if (!key) throw new Error("Kunci enkripsi integrasi belum tersedia.");
    return createHmac("sha256", key).update("wa:" + phone).digest("hex");
  }
  private async all(table: string, columns: string, tune: (q: any) => any = (q) => q) {
    const out: any[] = [];
    for (let from = 0; from < 5000; from += 1000) {
      const { data, error } = await tune(this.db.from(table).select(columns).eq("organization_id", this.org)).range(from, from + 999);
      check(error, table);
      out.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return out;
  }
  async settings(): Promise<Settings> {
    const { data, error } = await this.db.from("agent_policy").select("settings").eq("organization_id", this.org).eq("kind", "_settings").maybeSingle();
    check(error, "agent_policy");
    const env = process.env.WA_TRANSPORT as TransportName | undefined;
    return { ...defaultSettings, ...(env && ["mock", "baileys", "cloud-api"].includes(env) ? { transport: env } : {}), ...(data?.settings || {}) };
  }
  async saveSettings(patch: Partial<Settings>) {
    const next = { ...(await this.settings()), ...patch };
    const { error } = await this.db.from("agent_policy").upsert({ organization_id: this.org, kind: "_settings", settings: next }, { onConflict: "organization_id,kind" });
    check(error, "agent_policy");
  }
  async policies() {
    return (await this.all("agent_policy", "kind,active,autonomy")).filter((r) => !r.kind.startsWith("_"));
  }
  async savePolicy(kind: string, active: boolean, autonomy: string) {
    const { error } = await this.db.from("agent_policy").upsert({ organization_id: this.org, kind, active, autonomy }, { onConflict: "organization_id,kind" });
    check(error, "agent_policy");
  }
  /** Konfigurasi lain disimpan sebagai baris berawalan "_" di agent_policy (tanpa tabel baru). */
  async config<T>(kind: `_${string}`): Promise<T | null> {
    const { data, error } = await this.db.from("agent_policy").select("settings").eq("organization_id", this.org).eq("kind", kind).maybeSingle();
    check(error, "agent_policy");
    return (data?.settings as T) ?? null;
  }
  async saveConfig(kind: `_${string}`, settings: unknown) {
    const { error } = await this.db.from("agent_policy").upsert({ organization_id: this.org, kind, settings }, { onConflict: "organization_id,kind" });
    check(error, "agent_policy");
  }
  /** Log agen dalam satu rentang untuk laporan: tanpa isi pesan, tanpa batas 1000 baris. */
  async impactLog(from: string, to: string) {
    const start = new Date(from + "T00:00:00+07:00").toISOString(), end = new Date(to + "T23:59:59.999+07:00").toISOString();
    const [actions, messages, proofs, first] = await Promise.all([
      this.all("agent_action", "lead_id,kind,status,recipient,sent_at,data", (q) => q.gte("sent_at", start).lte("sent_at", end).order("sent_at")),
      this.all("wa_message", "lead_id,direction,at", (q) => q.gte("at", start).order("at")),
      this.all("agent_proof", "lead_id,status,received_at", (q) => q.gte("received_at", start).lte("received_at", end).order("received_at")),
      this.db.from("agent_action").select("sent_at").eq("organization_id", this.org).eq("recipient", "customer").not("sent_at", "is", null).order("sent_at").limit(1),
    ]);
    check(first.error, "agent_action");
    return { actions: actions.map(({ data, ...a }: any) => ({ ...a, approved: data?.approved === true })), messages, proofs, firstSentAt: (first.data?.[0]?.sent_at as string | undefined) ?? null };
  }
  async actionByKey(key: string) {
    const { data, error } = await this.db.from("agent_action").select("*").eq("organization_id", this.org).eq("dedupe_key", key).maybeSingle();
    check(error, "agent_action");
    return data ? this.toAction(data) : null;
  }
  async playbooks() {
    return (await this.all("playbooks", "code,name,trigger,stop_on,steps,autonomy,active,version,rules", (q) => q.order("code"))) as PlaybookRow[];
  }
  async savePlaybook(row: PlaybookRow) {
    const { error } = await this.db.from("playbooks").upsert({ ...row, organization_id: this.org }, { onConflict: "organization_id,code" });
    check(error, "playbooks");
  }
  async runs() {
    // Semua run aktif harus terbawa; run lama cukup 5000 terbaru untuk mencegah pemicu terulang.
    return (await this.all("playbook_runs", "id,playbook,lead_id,key,status,step,next_at,result,data,created_at", (q) => q.order("created_at", { ascending: false }))) as Run[];
  }
  async insertRun(run: NewRun) {
    const { data, error } = await this.db.from("playbook_runs").insert({ ...run, organization_id: this.org }).select("id,playbook,lead_id,key,status,step,next_at,result,data,created_at").single();
    if (error?.code === "23505") return null;
    check(error, "playbook_runs");
    return data as Run;
  }
  async updateRun(id: string, patch: Partial<Run>) {
    const { error } = await this.db.from("playbook_runs").update(patch).eq("organization_id", this.org).eq("id", id);
    check(error, "playbook_runs");
  }
  async templates() {
    return Object.fromEntries((await this.all("agent_template", "code,body,language")).filter((r) => r.language === "id").map((r) => [r.code, r.body]));
  }
  async projects(): Promise<PropertyProject[]> {
    const columns = "id,name,developer,location,bank_name,account_number,account_holder,units,active";
    // Kolom titik peta dan jenis proyek baru ada setelah migrasi 202612170001 dan 202612180001; sebelum itu dibaca tanpa kolom tersebut.
    const tries = [columns + ",point,kind", columns + ",point", columns];
    for (const [i, cols] of tries.entries()) {
      try {
        return (await this.all("property_project", cols, (q) => q.order("name"))).map((r: any) => ({ kind: "commercial", ...r })) as PropertyProject[];
      } catch (e) {
        if (i === tries.length - 1) throw e;
      }
    }
    return [];
  }
  async saveProject({ id, ...v }: Omit<PropertyProject, "id"> & { id?: string }) {
    const write = (row: Record<string, unknown>) => (id ? this.db.from("property_project").update(row).eq("organization_id", this.org).eq("id", id) : this.db.from("property_project").insert({ ...row, organization_id: this.org }));
    let { error } = await write(v);
    // Sebelum migrasi jenis proyek dijalankan, kolom kind belum ada: simpan tanpa kolom itu (komersil adalah bawaan).
    if (error && (error.code === "42703" || error.code === "PGRST204") && /kind/.test(error.message || "")) ({ error } = await write(Object.fromEntries(Object.entries(v).filter(([k]) => k !== "kind"))));
    if (error?.code === "23505") throw new Error("Nama proyek sudah dipakai.");
    check(error, "property_project");
  }
  async slikTimes(leadId: string) {
    const { data, error } = await this.db.from("provider_snapshots").select("created_at").eq("organization_id", this.org).eq("lead_id", leadId).eq("kind", "credits-borrower").order("created_at", { ascending: true }).limit(200);
    check(error, "provider_snapshots");
    return (data || []).map((r: { created_at: string }) => r.created_at);
  }
  async snapshot(leadId: string, kind: string) {
    const { data, error } = await this.db.from("provider_snapshots").select("ciphertext").eq("organization_id", this.org).eq("lead_id", leadId).eq("kind", kind).order("created_at", { ascending: false }).limit(1);
    check(error, "provider_snapshots");
    try { return data?.[0] ? decrypt<unknown>(data[0].ciphertext) : null; } catch { return null; }
  }
  async nextSpNumber(year: number) {
    const { data, error } = await this.db.rpc("next_sp_number", { p_org: this.org, p_year: year });
    if (error || typeof data !== "number") throw new Error("Nomor surat belum bisa dibuat. Pastikan migrasi nomor SP sudah dijalankan.");
    return data;
  }
  async slik(leadId: string) {
    const { data, error } = await this.db.from("provider_snapshots").select("ciphertext,created_at").eq("organization_id", this.org).eq("lead_id", leadId).eq("kind", "credits-borrower").order("created_at", { ascending: false }).limit(2);
    check(error, "provider_snapshots");
    return (data || []).flatMap((r: { ciphertext: string; created_at: string }) => { try { return [{ at: r.created_at, raw: decrypt<unknown>(r.ciphertext) }]; } catch { return []; } });
  }
  async memory(leadId: string): Promise<Fact[]> {
    const { data, error } = await this.db.from("agent_memory").select("data").eq("organization_id", this.org).eq("lead_id", leadId).maybeSingle();
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code)) return []; // ingatan mati sampai migrasi dijalankan
      throw new Error("Data ingatan gagal dibaca.");
    }
    if (!data) return [];
    try { return decrypt<Fact[]>(String((data as { data: string }).data)); } catch { return []; }
  }
  async saveMemory(leadId: string, facts: Fact[]) {
    const { error } = await this.db.from("agent_memory").upsert({ organization_id: this.org, lead_id: leadId, data: encrypt(facts), updated_at: new Date().toISOString() }, { onConflict: "organization_id,lead_id" });
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code)) throw new AgentNotMigratedError("Tabel ingatan belum ada. Terapkan migrasi 202612150001_agent_memory.sql.");
      throw new Error("Data ingatan gagal disimpan.");
    }
  }
  async prospects(): Promise<Prospect[]> {
    try {
      return (await this.all("agent_prospect", "lead_id,data")).flatMap((r: any) => { try { return [{ ...decrypt<Prospect>(String(r.data)), lead_id: r.lead_id as string }]; } catch { return []; } });
    } catch (e) {
      if (e instanceof AgentNotMigratedError) return []; // menu Prospek mati sampai migrasi dijalankan
      throw e;
    }
  }
  async saveProspect(p: Prospect) {
    const { error } = await this.db.from("agent_prospect").upsert({ organization_id: this.org, lead_id: p.lead_id, data: encrypt(p), updated_at: new Date().toISOString() }, { onConflict: "organization_id,lead_id" });
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code)) throw new AgentNotMigratedError("Tabel prospek belum ada. Terapkan migrasi 202612160001_agent_prospect.sql.");
      throw new Error("Data prospek gagal disimpan.");
    }
  }
  /** Draf lead lokal memakai proyek dan perusahaan dari lead terbaru organisasi; belum ada panggilan ke SkorPintar. */
  async createProspectLead(name: string, fallback?: { project_id: string; company_id: string }): Promise<string> {
    const { data: ref, error: e1 } = await this.db.from("leads").select("project_id,company_id").eq("organization_id", this.org).order("created_at", { ascending: false }).limit(1).maybeSingle();
    check(e1, "leads");
    if (!ref && !fallback) throw new Error("Belum ada lead di organisasi ini sebagai acuan proyek. Buat satu draf lead dulu.");
    const from = ref ?? fallback!;
    const { data, error } = await this.db.from("leads").insert({ organization_id: this.org, name, project_id: from.project_id, company_id: from.company_id }).select("id").single();
    check(error, "leads");
    return String((data as { id: string }).id);
  }
  async knowledgeVersions(): Promise<KnowledgeVersion[]> {
    try {
      return (await this.all("agent_knowledge", "version,status,items,source,created_by,created_at,approved_by,approved_at")).map((r: any) => ({ ...r, approved_by: r.approved_by ?? undefined, approved_at: r.approved_at ?? undefined })) as KnowledgeVersion[];
    } catch (e) {
      if (e instanceof AgentNotMigratedError) return []; // agen memakai templat tanpa basis pengetahuan sampai migrasi dijalankan
      throw e;
    }
  }
  async saveKnowledgeVersion(v: KnowledgeVersion) {
    const { error } = await this.db.from("agent_knowledge").upsert({ organization_id: this.org, version: v.version, status: v.status, items: v.items, source: v.source, created_by: v.created_by, created_at: v.created_at, approved_by: v.approved_by ?? null, approved_at: v.approved_at ?? null }, { onConflict: "organization_id,version" });
    checkKnowledge(error);
  }
  async deleteKnowledgeVersion(version: number) {
    const { error } = await this.db.from("agent_knowledge").delete().eq("organization_id", this.org).eq("version", version);
    checkKnowledge(error);
  }
  async conversations(): Promise<ConversationState[]> {
    try {
      return (await this.all("wa_conversation", "lead_id,labels,read_at,resume_at")) as ConversationState[];
    } catch (e) {
      if (e instanceof AgentNotMigratedError) return []; // inbox tetap tampil tanpa label/dibaca sampai migrasi dijalankan
      throw e;
    }
  }
  async saveConversation(leadId: string, patch: Partial<Omit<ConversationState, "lead_id">>) {
    const { error } = await this.db.from("wa_conversation").upsert({ ...patch, organization_id: this.org, lead_id: leadId, updated_at: new Date().toISOString() }, { onConflict: "organization_id,lead_id" });
    check(error, "wa_conversation");
  }
  async customers(): Promise<Customer[]> {
    // Tanpa tabel master proyek, tidak ada rekening program: semua bukti masuk antrean admin.
    const projects = await this.projects().catch((e) => {
      if (e instanceof AgentNotMigratedError) return [] as PropertyProject[];
      throw e;
    });
    const [leads, journeys, consents] = await Promise.all([
      this.all("leads", "id,name,created_at"),
      this.all("v4_journeys", "lead_id,ciphertext"),
      this.all("customer_consents", "lead_id,subject_type,credit_check,revoked_at,expires_at"),
    ]);
    const states = new Map<string, State | null>();
    for (const j of journeys) try { states.set(j.lead_id, openState(j.ciphertext)); } catch { states.set(j.lead_id, null); }
    return leads.map((l) => ({
      lead_id: l.id,
      name: l.name,
      created_at: l.created_at,
      state: states.get(l.id) ?? null,
      accounts: [findProject(states.get(l.id) ?? null, projects)?.account_number].filter((a): a is string => !!a),
      bi_consent_expires: consents.filter((c) => c.lead_id === l.id && c.subject_type === "borrower" && c.credit_check && !c.revoked_at).map((c) => String(c.expires_at)).sort().at(-1) ?? null,
    }));
  }
  private toConsent = (r: any): Consent => ({ lead_id: r.lead_id, phone: decrypt<string>(r.phone_cipher), phone_hash: r.phone_hash, opted_in_at: r.opted_in_at, opted_out_at: r.opted_out_at, source: r.source, paused: r.paused, paused_reason: r.paused_reason });
  async consents() {
    return (await this.all("wa_consent", "lead_id,phone_cipher,phone_hash,opted_in_at,opted_out_at,source,paused,paused_reason")).map(this.toConsent);
  }
  async consent(leadId: string) {
    const { data, error } = await this.db.from("wa_consent").select("*").eq("organization_id", this.org).eq("lead_id", leadId).maybeSingle();
    check(error, "wa_consent");
    return data ? this.toConsent(data) : null;
  }
  async consentsByPhone(hash: string) {
    const { data, error } = await this.db.from("wa_consent").select("*").eq("organization_id", this.org).eq("phone_hash", hash);
    check(error, "wa_consent");
    return (data || []).map(this.toConsent);
  }
  async saveConsent(c: Consent) {
    const { phone, ...rest } = c;
    const { error } = await this.db.from("wa_consent").upsert({ ...rest, organization_id: this.org, phone_cipher: encrypt(phone) }, { onConflict: "organization_id,lead_id" });
    check(error, "wa_consent");
  }
  private toAction = ({ body_cipher, organization_id, updated_at, ...r }: any): AgentAction => ({ ...r, body: open(body_cipher) });
  private row({ body, ...rest }: Partial<AgentAction>) {
    return body === undefined ? rest : { ...rest, body_cipher: seal(body) };
  }
  async actions() {
    const { data, error } = await this.db.from("agent_action").select("*").eq("organization_id", this.org).order("created_at", { ascending: false }).limit(1000);
    check(error, "agent_action");
    return (data || []).map(this.toAction).reverse() as AgentAction[];
  }
  async insertAction(a: NewAction, now: Date) {
    const { data, error } = await this.db.from("agent_action").insert({ ...this.row(a), organization_id: this.org, created_at: now.toISOString() }).select("*").single();
    if (error?.code === "23505") return null;
    check(error, "agent_action");
    return this.toAction(data);
  }
  async updateAction(id: string, patch: Partial<AgentAction>) {
    const { error } = await this.db.from("agent_action").update(this.row(patch)).eq("organization_id", this.org).eq("id", id);
    check(error, "agent_action");
  }
  async claim(id: string, patch: Partial<AgentAction>) {
    const { data, error } = await this.db.from("agent_action").update(this.row(patch)).eq("organization_id", this.org).eq("id", id).eq("status", "disetujui").select("id");
    check(error, "agent_action");
    return !!data?.length;
  }
  async messages(leadId?: string) {
    let q = this.db.from("wa_message").select("id,lead_id,direction,author,body_cipher,status,wa_id,action_id,at").eq("organization_id", this.org);
    if (leadId) q = q.eq("lead_id", leadId);
    const { data, error } = await q.order("at", { ascending: false }).limit(2000);
    check(error, "wa_message");
    return (data || []).map(({ body_cipher, ...r }: any) => ({ ...r, body: open(body_cipher) || "" })).reverse() as Message[];
  }
  async insertMessage({ body, ...m }: Omit<Message, "id">) {
    const { error } = await this.db.from("wa_message").insert({ ...m, organization_id: this.org, body_cipher: encrypt(body) });
    if (error?.code === "23505") return false;
    check(error, "wa_message");
    return true;
  }
  async updateMessageStatus(waId: string, status: Message["status"]) {
    const { error } = await this.db.from("wa_message").update({ status }).eq("organization_id", this.org).eq("wa_id", waId).eq("direction", "out");
    check(error, "wa_message");
  }
  async audit({ body, ...entry }: AuditEntry) {
    const { error } = await this.db.from("agent_audit").insert({ ...entry, organization_id: this.org, body_cipher: seal(body) });
    check(error, "agent_audit");
  }
}
