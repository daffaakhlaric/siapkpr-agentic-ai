// Melengkapi profil prospek lewat obrolan (Fase 3B langkah 6). Satu pertanyaan per pesan, jawaban dipetakan deterministik ke nilai
// yang diterima skema profil (kategori INDICATOR yang sama dengan wizard), disimpan sebagai DRAF lewat enrichment-save.
// Hanya mengisi isian yang masih kosong; tidak pernah menimpa isian yang sudah ada, dan tidak menyentuh profil yang sudah diajukan.
import { enrichmentSchema, initialEnrichment } from "../enrichment";
import { inConversation } from "./window";
import { geocode, type GeoHit } from "../geocode";
import { jakartaDate } from "../birth-date";
import { wibDate } from "../agent/policy";
import { draftMessage, escalateToAdmin, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import type { TemplateCode, Vars } from "../agent/text";
import { firstName, optedIn } from "../agent/tools";
import type { Inbound } from "../agent/transport";
import type { AgentAction, Customer, NewAction } from "../agent/types";
import type { Prospect } from "./prospect";
import { wizardInbound, type WizardAi } from "./wizard-chat";
import { wizardStatus } from "./wizard-fill";
import { periodsFor, type ProjectKind } from "../dp-program";

const DAY = 86_400_000;
/** Pembuka bila Jennie mengisi profil lewat obrolan model (convAi menyala): pertanyaan terbuka, bukan pilihan bernomor. */
export const WIZARD_OPENING = "supaya rencana programnya pas, saya perlu kenal sedikit soal pekerjaan Kakak. Sekarang kerja di mana, Kak?";
export const PORTAL_OPENING = "Saya mulai dari pekerjaan Kakak ya. Sekarang Kakak bekerja di mana, dan statusnya karyawan tetap, kontrak, atau punya usaha sendiri?";
const MAX_TRIES = 3;
type Person = Record<string, any>;
type Patch = Record<string, unknown>;

const numbered = (opts: string[]) => opts.map((o, i) => `${i + 1}. ${o}`).join("\n");
const pick = (text: string, n: number): number | null => {
  const m = text.trim().match(/^(?:pilihan\s*)?([1-9])\s*[.)]?$/i);
  return m && +m[1] >= 1 && +m[1] <= n ? +m[1] - 1 : null;
};
const has = (v: unknown) => v !== undefined && v !== null && (typeof v !== "string" || !!v.trim());

/** Rupiah dari tulisan bebas: "8 juta", "8,5jt", "8.500.000", "Rp 8500000". null bila tidak masuk akal. */
export function parseRupiah(text: string): number | null {
  const t = text.toLowerCase().replace(/rp\.?/g, " ").trim();
  const m = t.match(/(\d+(?:[.,]\d+)*)\s*(juta|jt|ribu|rb|k)?/);
  if (!m) return null;
  const unit = m[2];
  let n: number;
  if (unit) n = parseFloat(m[1].replace(/\./g, "").replace(",", ".")) * (/^(juta|jt)$/.test(unit) ? 1_000_000 : 1_000);
  else n = parseInt(m[1].replace(/[.,]/g, ""), 10);
  n = Math.round(n);
  return Number.isFinite(n) && n >= 500_000 && n <= 500_000_000 ? n : null;
}

/** Lama bekerja dalam bulan: "3 tahun", "2,5 tahun", "8 bulan", "1 tahun 6 bulan", "baru mulai". null bila tidak terbaca. */
export function parseTenureMonths(text: string): number | null {
  const t = text.toLowerCase();
  if (/baru\s+(mulai|masuk|bergabung)|kurang\s+dari\s+(sebulan|1\s*bulan)/.test(t)) return 0;
  const y = t.match(/(\d+(?:[.,]\d+)?)\s*(?:tahun|thn|th)\b/), mo = t.match(/(\d+)\s*(?:bulan|bln)\b/);
  if (!y && !mo) return null;
  const months = Math.round((y ? parseFloat(y[1].replace(",", ".")) * 12 : 0) + (mo ? +mo[1] : 0));
  return months >= 0 && months <= 12 * 50 ? months : null;
}
const startDate = (months: number, today: string) => {
  const d = new Date(today + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
};

type Ctx = { kind: ProjectKind; /** harga unit dari master proyek bila prospek sudah dipasangkan ke satu unit */ unitPrice: number | null; prop: Person; prospect: Prospect | undefined; /** proyek incaran ada di master proyek lengkap dengan bank dan developer */ known: boolean };
type Field = { key: string; ask: string; scope?: "property" | "prospect"; blank: (p: Person, x: Ctx) => boolean; parse: (text: string, today: string, x?: Ctx) => Patch | "unknown" | null; /** isian titik peta: dijawab dengan berbagi lokasi atau alamat teks */ point?: "home_point" | "office_point" };
export const EDU = ["S2 atau S3", "S1 atau D4", "SMA, SMK, atau D3", "SMP atau SD"], EDU_V = ["postgraduate", "bachelor", "highschool", "basic"];
export const MAR = ["Belum menikah", "Menikah", "Cerai atau janda/duda"], MAR_V = ["single", "married", "widowed"];
export const DEP = ["Tidak ada", "Pasangan + 1 anak", "Pasangan + 2 anak", "Pasangan + 3 anak", "Komposisi lain"], DEP_V = ["none", "spouse1", "spouse2", "spouse3", "other"], DEP_N = [0, 2, 3, 4, null];
export const EMP = ["Karyawan tetap", "Karyawan kontrak", "Pemilik usaha"], EMP_V = ["permanent", "contract", "business"], EMP_T = ["Karyawan Tetap", "Karyawan Kontrak", "Wiraswasta"];
export const BIZ = ["Pemerintahan, pendidikan, atau perusahaan besar yang dikenal", "Manufaktur atau teknologi", "Start-up, pertambangan, pelayaran, atau bidang berisiko tinggi", "Tidak ada yang cocok"], BIZ_V = ["gov_edu_bluechip", "manufacture_tech", "high_risk"];

/** Nilai besar (harga rumah, DP): "600 juta", "1,2 miliar", "600jt", "600.000.000". null bila tidak masuk akal. */
export function parseBesar(text: string, min: number, max: number): number | null {
  const t = text.toLowerCase().replace(/rp\.?/g, " ").trim();
  const m = t.match(/(\d+(?:[.,]\d+)*)\s*(miliar|milyar|m\b|juta|jt|ribu|rb)?/);
  if (!m) return null;
  const unit = m[2];
  const n = Math.round(unit ? parseFloat(m[1].replace(/\./g, "").replace(",", ".")) * (/^(miliar|milyar|m)$/.test(unit) ? 1e9 : /^(juta|jt)$/.test(unit) ? 1e6 : 1e3) : parseInt(m[1].replace(/[.,]/g, ""), 10));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}
const PERIODS = [3, 6, 12] as const;
/** Pertanyaan lama program menurut jenis proyek: komersil 6 atau 12 bulan, subsidi 3 atau 6 bulan. */
export const periodQuestion = (kind: ProjectKind) => {
  const opts = periodsFor(kind);
  return `Program menabung untuk proyek ini bisa diikuti selama ${opts.slice(0, -1).join(", ")} atau ${opts.at(-1)} bulan. Kakak pilih yang mana?\n` + numbered(opts.map((n) => `${n} bulan`)) + "\nBalas dengan nomornya.";
};

/** Urutan tanya: yang dibutuhkan skor profil lebih dulu, lalu data pekerjaan. */
export const FIELDS: Field[] = [
  { key: "employee_type", ask: "Status pekerjaan Kakak?\n" + numbered(EMP) + "\nBalas dengan nomornya.", blank: (p) => !has(p.employee_type), parse: (t) => {
    let i = pick(t, 3);
    const s = t.toLowerCase();
    if (i === null) i = /kontrak|\bpkwt\b/.test(s) ? 1 : /tetap|\bpkwtt\b|permanen/.test(s) ? 0 : /usaha|wiraswasta|pengusaha|bisnis/.test(s) ? 2 : null;
    return i === null ? null : { employee_type: EMP_V[i], employment: EMP_T[i] };
  } },
  { key: "business_category", ask: "Perusahaan atau usaha Kakak bergerak di bidang apa?\n" + numbered(BIZ) + "\nBalas dengan nomornya.", blank: (p) => !has(p.business_category), parse: (t) => {
    const i = pick(t, 4);
    if (i === null) return null;
    return i === 3 ? "unknown" : { business_category: BIZ_V[i] };
  } },
  { key: "tenure", ask: "Sudah berapa lama Kakak bekerja di tempat sekarang? Misalnya 3 tahun atau 8 bulan.", blank: (p) => !has(p.employment_start) || !has(p.tenure), parse: (t, today) => {
    const m = parseTenureMonths(t);
    return m === null ? null : { employment_start: startDate(m, today), tenure: m >= 12 ? `${Math.floor(m / 12)} tahun${m % 12 ? ` ${m % 12} bulan` : ""}` : `${m} bulan` };
  } },
  { key: "employer", ask: "Apa nama perusahaan atau usaha tempat Kakak bekerja?", blank: (p) => !has(p.employer), parse: (t) => {
    const v = t.trim().replace(/\s+/g, " ");
    return v.length >= 2 && v.length <= 80 && /[a-z]/i.test(v) && !/\?$/.test(v) ? { employer: v } : null;
  } },
  { key: "address", ask: "Di mana alamat kantor atau usahanya? Tuliskan jalan, kelurahan, dan kotanya.", blank: (p) => !has(p.address), parse: (t) => {
    const v = t.trim().replace(/\s+/g, " ");
    return v.length >= 12 && v.length <= 300 && /[a-z]/i.test(v) ? { address: v } : null;
  } },
  { key: "salary", ask: "Berapa kira-kira gaji atau penghasilan bulanan Kakak? Misalnya 8 juta.", blank: (p) => !has(p.salary), parse: (t) => {
    const n = parseRupiah(t);
    return n === null ? null : { salary: n };
  } },
  { key: "expenses", ask: "Berapa kira-kira pengeluaran rutin bulanan Kakak di luar cicilan? Misalnya 3 juta.", blank: (p) => !has(p.expenses), parse: (t) => {
    const n = parseRupiah(t);
    return n === null ? null : { expenses: n };
  } },
  { key: "marital", ask: "Status pernikahan Kakak?\n" + numbered(MAR) + "\nBalas dengan nomornya.", blank: (p) => !has(p.marital), parse: (t) => {
    const i = pick(t, 3);
    if (i !== null) return { marital: MAR_V[i] };
    const s = t.toLowerCase();
    if (/belum\s+(menikah|nikah|kawin)|lajang|\bsingle\b/.test(s)) return { marital: "single" };
    if (/cerai|janda|duda/.test(s)) return { marital: "widowed" };
    if (/menikah|sudah\s+nikah|kawin/.test(s)) return { marital: "married" };
    return null;
  } },
  { key: "dependents", ask: "Berapa tanggungan Kakak?\n" + numbered(DEP) + "\nBalas dengan nomornya.", blank: (p) => !has(p.dependent_category), parse: (t) => {
    const i = pick(t, 5);
    if (i === null) {
      if (/^\s*(tidak\s+ada|nol|belum\s+ada)\s*$/i.test(t) || /(tidak|belum|nggak|gak)\s+(ada|punya)\s+(anak|tanggungan)|tanpa\s+(anak|tanggungan)/i.test(t)) return { dependent_category: "none", dependents: 0 };
      const n = t.match(/(\d+)\s*anak|anak\s*(\d+)/i);
      if (!n) return null;
      const k = +(n[1] ?? n[2]);
      if (k < 1 || k > 10) return null;
      return k <= 3 ? { dependent_category: DEP_V[k], dependents: DEP_N[k] } : { dependent_category: "other" };
    }
    return { dependent_category: DEP_V[i], ...(DEP_N[i] === null ? {} : { dependents: DEP_N[i] }) };
  } },
  { key: "education", ask: "Pendidikan terakhir Kakak yang mana?\n" + numbered(EDU) + "\nBalas dengan nomornya.", blank: (p) => !has(p.education), parse: (t) => {
    const i = pick(t, 4);
    if (i !== null) return { education: EDU_V[i] };
    const s = t.toLowerCase();
    if (/\bs[23]\b|magister|doktor|pascasarjana/.test(s)) return { education: "postgraduate" };
    if (/\bs1\b|\bd4\b|sarjana/.test(s)) return { education: "bachelor" };
    if (/\bsma\b|\bsmk\b|\bsltas?\b|\bd3\b|diploma|\bma\b/.test(s)) return { education: "highschool" };
    if (/\bsmp\b|\bsd\b|\bslta?p\b|tidak\s+sekolah/.test(s)) return { education: "basic" };
    return null;
  } },
  { key: "home_point", point: "home_point", ask: "Untuk memverifikasi alamat, mohon kirim lokasi rumah Kakak lewat WhatsApp saat Kakak sedang di rumah (ikon klip, lalu Lokasi, lalu Kirim lokasi saat ini). Kalau tidak bisa, tuliskan alamat lengkap rumah, atau balas SAMA kalau sama dengan alamat KTP.", blank: (p) => !p.home_point, parse: () => null },
  { key: "office_point", point: "office_point", ask: "Kalau Kakak sedang di kantor atau tempat usaha, kirim lokasinya lewat WhatsApp. Kalau tidak, balas CARI dan saya carikan dari alamat kantor tadi. Pekerjaan keliling atau lokasi kerja tidak tetap? Balas KELILING.", blank: (p) => !p.office_point, parse: () => null },
  { key: "developer", scope: "prospect", ask: "Perumahan atau proyek mana yang Kakak incar? Tulis nama perumahannya saja.", blank: (_p, x) => !x.known && !has(x.prop.project) && !has(x.prospect?.project) && !has(x.prospect?.program?.developer), parse: (t) => {
    const v = t.trim().replace(/\s+/g, " ");
    return v.length >= 3 && v.length <= 120 && /[a-z]/i.test(v) ? { developer: v } : null;
  } },
  { key: "period", scope: "prospect", ask: periodQuestion("commercial"), blank: (_p, x) => !x.prospect?.program?.period, parse: (t, _today, x) => {
    const opts = periodsFor(x?.kind);
    const i = pick(t, opts.length);
    if (i !== null) return { period: opts[i] };
    const m = t.match(/\b(3|6|12)\s*(?:bulan|bln)?\b/i);
    return m && (opts as readonly number[]).includes(+m[1]) ? { period: +m[1] } : null;
  } },
  { key: "price", scope: "property", ask: "Berapa kira-kira harga rumah yang Kakak incar? Misalnya 600 juta.", blank: (_p, x) => !has(x.prop.price) && !x.unitPrice, parse: (t) => {
    const n = parseBesar(t, 50_000_000, 20_000_000_000);
    return n === null ? null : { price: n };
  } },
  { key: "target", scope: "property", ask: "Berapa dana uang muka (DP) yang ingin Kakak siapkan? Misalnya 60 juta.", blank: (_p, x) => !has(x.prop.target) && x.kind !== "subsidy" && !x.unitPrice, parse: (t) => {
    const n = parseBesar(t, 1_000_000, 5_000_000_000);
    return n === null ? null : { target: n };
  } },
];

type Confirm = { key: "home_point" | "office_point"; lat: number; lng: number; label: string; approx: boolean; address?: string };
type AskRow = { confirm?: Confirm | null; field: string; tries: number; asked_at: string; deferred_until: string | null; nudged_at: string | null; skipped: string[]; done: boolean; stalled?: boolean };
const rowKey = (lead: string) => `profile-ask:${lead}`;
export const askRow = async (store: AgentStore, lead: string) => (await store.actions()).find((a) => a.dedupe_key === rowKey(lead) && a.kind === ("profile_ask" as AgentAction["kind"])) ?? null;
export const data = (a: AgentAction) => a.data as unknown as AskRow;
export const setRow = (store: AgentStore, a: AgentAction, patch: Partial<AskRow>) => store.updateAction(a.id, { data: { ...a.data, ...patch } as never });

// Prospek portal KPR: rumah, harga, dan uang muka sudah diketahui dari katalog; tidak menanyakan proyek/periode program.
const nextField = (p: Person, skipped: string[], x: Ctx) => FIELDS.find((f) => f.blank(p, x) && !skipped.includes(f.key) && !(x.prospect?.portal && f.scope)) ?? null;
async function ctxFor(store: AgentStore, c: Customer): Promise<Ctx> {
  const fresh = (await store.customers()).find((x) => x.lead_id === c.lead_id) ?? c;
  let prop: Person = {};
  try { prop = fresh.state ? (initialEnrichment(fresh.state).property as Person) : {}; } catch { prop = {}; }
  const prospect = (await store.prospects()).find((x) => x.lead_id === c.lead_id);
  const want = String(prop.project || prospect?.project || "").trim().toLowerCase();
  const found = (await store.projects().catch(() => [])).find((x) => x.id === prospect?.master_id || x.id === prop.master_id || (want && x.name.trim().toLowerCase() === want));
  const unitPrice = found?.units.find((u) => u.type === prospect?.unit)?.price ?? null;
  return { kind: found?.kind ?? "commercial", unitPrice, prop, prospect, known: !!(found?.bank_name?.trim() && found?.developer?.trim()) };
}
const today = (now: Date) => jakartaDate(now);

async function say(store: AgentStore, lead: string, template: TemplateCode, vars: Vars, key: string, now: Date, reply: boolean) {
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: lead, kind: "answer_question", trigger: "Melengkapi profil", dedupe_key: key, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { prospect: true, profile: true }, recipient: "customer", reply, not_after: wibDate(new Date(now.getTime() + (reply ? DAY : 3 * DAY))) }, now);
}

const borrowerOf = (c: Customer): Person => (c.state ? initialEnrichment(c.state).borrower : {}) as Person;
export const editable = (c: Customer) => !c.state?.enrichment || c.state.enrichment.status === "draft";

/** Menyimpan jawaban ke draf profil lewat enrichment-save. Hanya mengisi isian kosong. false bila gagal. */
async function saveAnswer(store: AgentStore, c: Customer, patch: Patch, scope: "borrower" | "property" | "prospect" = "borrower"): Promise<boolean> {
  if (scope === "prospect") {
    const p = (await store.prospects()).find((x) => x.lead_id === c.lead_id);
    if (!p) return false;
    await store.saveProspect({ ...p, program: { ...p.program, ...patch } });
    return true;
  }
  if (!store.agentActor || !editable(c)) return false;
  const fresh = (await store.customers()).find((x) => x.lead_id === c.lead_id) ?? c;
  if (!editable(fresh)) return false;
  const base = fresh.state ? initialEnrichment(fresh.state) : enrichmentSchema.parse({});
  const borrower: Person = { ...base.borrower }, property: Person = { ...base.property };
  const target = scope === "property" ? property : borrower;
  for (const [k, v] of Object.entries(patch)) if (!has(target[k])) target[k] = v;
  try {
    await store.transact(c.lead_id, store.agentActor, "enrichment-save", { data: { ...base, borrower, property } });
    return true;
  } catch {
    return false;
  }
}

async function ask(store: AgentStore, c: Customer, row: AgentAction, f: Field, now: Date, how: "reply" | "start" | "nudge", noted = "", question?: string) {
  question ??= await askText(store, c, f);
  await setRow(store, row, { field: f.key, tries: 0, asked_at: now.toISOString() });
  const nama = firstName(c.name) || "Kak";
  const key = `profile-q:${c.lead_id}:${f.key}:${how}`;
  if (how === "reply" && noted) await say(store, c.lead_id, "reply_profile_noted", { rangkuman: noted, pertanyaan: question }, key, now, true);
  else if (how === "reply") await say(store, c.lead_id, "reply_profile_question", { pertanyaan: question }, key, now, true);
  else await say(store, c.lead_id, "profile_start", { nama, pertanyaan: question }, key, now, await inConversation(store, c.lead_id, now));
}

export async function finish(store: AgentStore, c: Customer, row: AgentAction, now: Date, how: "reply" | "none") {
  await fillProjectPoint(store, c).catch(() => false);
  await setRow(store, row, { done: true });
  const p = (await store.prospects()).find((x) => x.lead_id === c.lead_id);
  if (p && !p.funnel.data_at) await store.saveProspect({ ...p, funnel: { ...p.funnel, data_at: now.toISOString() } });
  if (how === "reply") await say(store, c.lead_id, "reply_profile_done", {}, `profile-done:${c.lead_id}`, now, true);
  await escalateToAdmin(store, { lead_id: c.lead_id, key: `profile-done-admin:${c.lead_id}`, reason: "Isian profil dari obrolan sudah terkumpul (tersimpan sebagai draf). Periksa di detail lead, lalu lengkapi dokumen, lokasi, dan data lain yang belum ada.", trigger: "Profil prospek lengkap" }, now);
}

type GeoFn = (q: string) => Promise<GeoHit[]>;
/** Jenis tempat peta yang hanya setingkat wilayah: titiknya perkiraan. */
const COARSE = new Set(["suburb", "village", "neighbourhood", "quarter", "city_district", "district", "municipality", "city", "town", "county", "state", "region", "administrative", "hamlet", "residential"]);
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = (x: number) => (x * Math.PI) / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};
const shortPlace = (label: string) => label.split(",").slice(0, 3).map((x) => x.trim()).join(", ").slice(0, 120);
const SAME = /^\s*sama(\s+(dengan|seperti)\s+ktp)?\s*$|sama\s+(dengan|seperti)\s+(yang\s+di\s+)?ktp/i;
const WANDER = /keliling|lapangan|tidak\s+tetap|berpindah|berpindah-pindah|mobile|freelance/i;
const YESNO = { yes: /^\s*(ya|iya|y|benar|betul|sesuai|ok|oke)\b/i, no: /^\s*(tidak|bukan|salah|nggak|enggak|gak|ga)\b/i };

export const YESNO_RE = { yes: /^\s*(ya|iya|y|benar|betul|sesuai|ok|oke)\b/i };
export const shortPlaceOf = (label: string) => label.split(",").slice(0, 3).map((x) => x.trim()).join(", ").slice(0, 120);
export const geoFlags = (best: GeoHit, hits: GeoHit[]) => (!!best.kind && COARSE.has(best.kind)) || hits.some((h) => km(best, h) > 5);
export const savePointFor = (store: AgentStore, c: Customer, key: "home_point" | "office_point", pt: { lat: number; lng: number; label?: string; approx?: boolean }) => savePoint(store, c, key, pt as never);
async function savePoint(store: AgentStore, c: Customer, key: "home_point" | "office_point", pt: { lat: number; lng: number; label?: string }, extra: Patch = {}): Promise<boolean> {
  return saveAnswer(store, c, { [key]: pt, ...extra });
}
/** Titik proyek dari master proyek (tidak ditanyakan ke nasabah). Hanya bila prospek menyebut proyek yang cocok dan titiknya sudah diisi admin. */
export async function fillProjectPoint(store: AgentStore, c: Customer): Promise<boolean> {
  const p = (await store.prospects()).find((x) => x.lead_id === c.lead_id);
  const name = p?.project?.trim().toLowerCase();
  if (!name) return false;
  const fresh = (await store.customers()).find((x) => x.lead_id === c.lead_id) ?? c;
  if (has(borrowerOf(fresh).project_point)) return false;
  const project = (await store.projects().catch(() => [])).find((x) => x.name.trim().toLowerCase() === name && x.point);
  if (!project?.point) return false;
  return saveAnswer(store, fresh, { project_point: project.point });
}

async function propose(store: AgentStore, c: Customer, a: AgentAction, key: "home_point" | "office_point", query: string, now: Date, geo: GeoFn, extra?: { address?: string }): Promise<boolean> {
  const hits = await geo(query).catch(() => [] as GeoHit[]);
  if (!hits.length) return false;
  const best = hits[0];
  const approx = (!!best.kind && COARSE.has(best.kind)) || hits.some((h) => km(best, h) > 5);
  await setRow(store, a, { confirm: { key, lat: best.lat, lng: best.lng, label: best.label.slice(0, 300), approx, ...(extra?.address ? { address: extra.address } : {}) } });
  await say(store, c.lead_id, "reply_profile_confirm", { tempat: shortPlace(best.label) }, `profile-confirm:${c.lead_id}:${key}:${now.getTime()}`, now, true);
  return true;
}

async function handlePoint(store: AgentStore, c: Customer, a: AgentAction, f: Field, msg: Inbound, now: Date, live: boolean, geo: GeoFn): Promise<"answered" | null> {
  const row = data(a);
  const key = (row.confirm?.key ?? f.point)!;
  const bump = async (why: string) => {
    const tries = row.tries + 1;
    if (tries >= MAX_TRIES) {
      await setRow(store, a, { skipped: [...row.skipped, key], tries: 0, confirm: null });
      await escalateToAdmin(store, { lead_id: c.lead_id, key: `profile-skip:${c.lead_id}:${key}`, reason: `Titik "${key}" prospek belum didapat setelah ${MAX_TRIES} kali (${why}). Isi titiknya di peta pada detail lead.`, trigger: "Titik lokasi perlu admin" }, now);
      return next(store, c, a, now, live);
    }
    await setRow(store, a, { tries, confirm: null });
    if (live) await say(store, c.lead_id, "reply_profile_retry", { pertanyaan: FIELDS.find((x) => x.key === key)!.ask }, `profile-retry:${msg.wa_id}`, now, true);
    return "answered" as const;
  };
  // Menjawab konfirmasi titik hasil geokode.
  if (row.confirm) {
    const cf = row.confirm;
    if (msg.location) await setRow(store, a, { confirm: null }); // memilih berbagi lokasi saja: dipakai di bawah
    else if (YESNO.yes.test(msg.text)) {
      const ok = await savePoint(store, c, cf.key, { lat: cf.lat, lng: cf.lng, label: cf.label, ...(cf.approx ? { approx: true } : {}) } as never, cf.address ? { home_address: cf.address } : {});
      await setRow(store, a, { confirm: null, tries: 0 });
      if (cf.approx)
        await escalateToAdmin(store, { lead_id: c.lead_id, key: `point-approx:${c.lead_id}:${cf.key}`, reason: `Titik ${cf.key === "home_point" ? "rumah" : "kantor"} prospek hanya perkiraan (alamat kurang rinci). Geser titiknya di peta pada detail lead.`, trigger: "Titik lokasi perkiraan" }, now);
      if (!ok) {
        await escalateToAdmin(store, { lead_id: c.lead_id, key: `profile-save:${msg.wa_id}`, reason: "Titik lokasi prospek tidak bisa disimpan otomatis. Isi manual di detail lead.", trigger: "Jawaban profil gagal disimpan" }, now);
        await setRow(store, a, { skipped: [...row.skipped, cf.key] });
      }
      await fillProjectPoint(store, c).catch(() => false);
      return next(store, c, a, now, live);
    } else if (YESNO.no.test(msg.text)) return bump("lokasi hasil pencarian bukan yang dimaksud");
    else if (msg.text) { await setRow(store, a, { confirm: null }); } // jawaban lain: dianggap alamat baru di bawah
  }
  if (!f.point) return null;
  // Berbagi lokasi WhatsApp: titik akurat dari nasabah, tidak perlu dikonfirmasi.
  if (msg.location) {
    const label = [msg.location.name, msg.location.address].filter(Boolean).join(", ").slice(0, 300) || undefined;
    const ok = await savePoint(store, c, f.point, { lat: msg.location.lat, lng: msg.location.lng, ...(label ? { label } : {}) });
    if (!ok) {
      await escalateToAdmin(store, { lead_id: c.lead_id, key: `profile-save:${msg.wa_id}`, reason: "Lokasi prospek tidak bisa disimpan otomatis. Isi manual di detail lead.", trigger: "Jawaban profil gagal disimpan" }, now);
      await setRow(store, a, { skipped: [...row.skipped, f.point] });
    }
    return next(store, c, a, now, live);
  }
  const text = msg.text.trim();
  if (f.point === "office_point") {
    if (WANDER.test(text)) {
      await setRow(store, a, { skipped: [...row.skipped, f.point] });
      await escalateToAdmin(store, { lead_id: c.lead_id, key: `profile-wander:${c.lead_id}`, reason: "Prospek menyatakan lokasi kerja tidak tetap (keliling). Titik kantor tidak diisi; tentukan cara skor geolokasi memperlakukannya.", trigger: "Lokasi kerja tidak tetap" }, now);
      return next(store, c, a, now, live);
    }
    if (/^\s*cari\b/i.test(text)) {
      const addr = String(borrowerOf((await store.customers()).find((x) => x.lead_id === c.lead_id) ?? c).address ?? "");
      if (addr && (await propose(store, c, a, "office_point", addr, now, geo))) return "answered";
      return bump("alamat kantor tidak ditemukan di peta");
    }
  }
  if (f.point === "home_point") {
    const b = borrowerOf((await store.customers()).find((x) => x.lead_id === c.lead_id) ?? c);
    if (SAME.test(text)) {
      const ktp = String(b.home_address ?? "");
      if (!ktp) return bump("alamat KTP belum tercatat; minta alamat lengkap");
      if (await propose(store, c, a, "home_point", ktp, now, geo)) return "answered";
      return bump("alamat KTP tidak ditemukan di peta");
    }
    if (text.length >= 12 && /[a-z]/i.test(text) && !/\?$/.test(text)) {
      if (await propose(store, c, a, "home_point", text, now, geo, { address: text })) return "answered";
      return bump("alamat tidak ditemukan di peta");
    }
  }
  if (f.point === "office_point" && text.length >= 12 && /[a-z]/i.test(text) && !/\?$/.test(text) && !/\?/.test(text)) {
    if (await propose(store, c, a, "office_point", text, now, geo)) return "answered";
    return bump("alamat tidak ditemukan di peta");
  }
  return /\?/.test(text) ? null : bump("jawaban tidak terbaca");
}

const DEFER = /^\s*(nanti|besok|nanti\s+dulu|sebentar|bentar|lain\s+kali|belum\s+bisa|nanti\s+ya)\b/i;

/**
 * Pesan masuk dari prospek yang sedang ditanyai. "answered" bila ditangani; null bila bukan jawaban (pertanyaan, berkas, dll.)
 * sehingga jalur lain tetap bisa menjawab sementara pertanyaan profil menunggu.
 */
export async function handleProfileAnswer(store: AgentStore, c: Customer, msg: Inbound, now: Date, live: boolean, geo: GeoFn = geocode, ai?: WizardAi): Promise<"answered" | null> {
  if ((!msg.text && !msg.location) || msg.image || msg.document || msg.audio) return null;
  const a = await askRow(store, c.lead_id);
  if (!a || data(a).done) return null;
  const row = data(a);
  const f = FIELDS.find((x) => x.key === row.field);
  if (!f) return null;
  // Jennie mengisi profil lewat obrolan model (convAi); bila model gagal, alur bernomor di bawah tetap berjalan.
  if (ai && live) {
    const viaModel = await wizardInbound(store, c, msg, now, ai);
    if (viaModel) return viaModel;
  }
  if (f.point || row.confirm) {
    const done = await handlePoint(store, c, a, f, msg, now, live, geo);
    if (done) return done;
  }
  if (!msg.text) return null;
  if (DEFER.test(msg.text)) {
    await setRow(store, a, { deferred_until: new Date(now.getTime() + 2 * DAY).toISOString(), nudged_at: null });
    if (live) await say(store, c.lead_id, "reply_profile_later", {}, `profile-later:${msg.wa_id}`, now, true);
    return "answered";
  }
  const parsed = f.parse(msg.text, today(now), await ctxFor(store, c));
  if (parsed === null) {
    if (/\?/.test(msg.text)) return null; // pertanyaan: dijawab jalur percakapan, pertanyaan profil tetap menunggu
    const tries = row.tries + 1;
    if (tries >= MAX_TRIES) {
      await setRow(store, a, { skipped: [...row.skipped, f.key], tries: 0 });
      await escalateToAdmin(store, { lead_id: c.lead_id, key: `profile-skip:${c.lead_id}:${f.key}`, reason: `Prospek tidak menjawab pertanyaan "${f.key}" setelah ${MAX_TRIES} kali. Isi manual di detail lead.`, trigger: "Pertanyaan profil dilewati" }, now);
      return next(store, c, a, now, live);
    }
    await setRow(store, a, { tries });
    if (live) await say(store, c.lead_id, "reply_profile_retry", { pertanyaan: await askText(store, c, f) }, `profile-retry:${msg.wa_id}`, now, true);
    return "answered";
  }
  if (parsed === "unknown") {
    await setRow(store, a, { skipped: [...row.skipped, f.key], tries: 0 });
    await escalateToAdmin(store, { lead_id: c.lead_id, key: `profile-unknown:${c.lead_id}:${f.key}`, reason: `Jawaban prospek untuk "${f.key}" tidak masuk pilihan yang ada. Tentukan manual di detail lead.`, trigger: "Jawaban profil perlu admin" }, now);
    return next(store, c, a, now, live);
  }
  if (!(await saveAnswer(store, c, parsed, f.scope ?? "borrower"))) {
    await escalateToAdmin(store, { lead_id: c.lead_id, key: `profile-save:${msg.wa_id}`, reason: `Jawaban prospek untuk "${f.key}" tidak bisa disimpan otomatis (profil sudah diajukan atau agen tidak punya akses). Isi manual di detail lead.`, trigger: "Jawaban profil gagal disimpan" }, now);
    await setRow(store, a, { skipped: [...row.skipped, f.key], tries: 0 });
    return next(store, c, a, now, live);
  }
  const noted = await captureExtras(store, c, f, parsed, msg.text, now);
  return next(store, c, a, now, live, noted);
}

/** Jawaban bebas ("karyawan kontrak, 3 tahun, menikah anak 2") boleh mengisi beberapa isian sekaligus. Mengembalikan rangkuman untuk dikonfirmasi, atau "" bila hanya satu isian. */
const GATES: Record<string, RegExp> = {
  employee_type: /karyawan|pns|asn|bumn|kontrak|\btetap\b|wiraswasta|pengusaha|usaha\s+sendiri/i,
  tenure: /\d+\s*(tahun|thn|bulan|bln)/i,
  marital: /nikah|menikah|kawin|lajang|\bsingle\b|cerai|janda|duda/i,
  dependents: /\banak\b|tanggungan/i,
  education: /\b(sd|smp|sma|smk|s1|s2|s3|d3|d4|sarjana|diploma|magister)\b/i,
};
const label = (k: string, patch: Patch): string => {
  if (k === "employee_type") return EMP[EMP_V.indexOf(String(patch.employee_type))]?.toLowerCase() ?? "";
  if (k === "marital") return MAR[MAR_V.indexOf(String(patch.marital))]?.toLowerCase() ?? "";
  if (k === "dependents") return DEP[DEP_V.indexOf(String(patch.dependent_category))]?.toLowerCase() ?? "";
  if (k === "education") return "pendidikan " + (EDU[EDU_V.indexOf(String(patch.education))] ?? "");
  if (k === "tenure") return String(patch.tenure ?? "");
  return "";
};
async function captureExtras(store: AgentStore, c: Customer, current: Field, currentPatch: Patch, text: string, now: Date): Promise<string> {
  if (/^\s*\d+\s*$/.test(text) || text.trim().length < 6) return "";
  const fresh = (await store.customers()).find((x) => x.lead_id === c.lead_id) ?? c;
  const person = borrowerOf(fresh), ctx = await ctxFor(store, fresh);
  const done: string[] = [label(current.key, currentPatch)].filter(Boolean);
  let extra = 0;
  for (const f of FIELDS) {
    const gate = GATES[f.key];
    if (!gate || f.key === current.key || f.scope || !f.blank(person, ctx) || !gate.test(text)) continue;
    const patch = f.parse(text, today(now));
    if (!patch || patch === "unknown") continue;
    if (!(await saveAnswer(store, c, patch, "borrower"))) continue;
    const l = label(f.key, patch);
    if (l) { done.push(l); extra++; }
  }
  return extra ? done.join(", ") : "";
}

async function next(store: AgentStore, c: Customer, a: AgentAction, now: Date, live: boolean, noted = ""): Promise<"answered"> {
  const fresh = (await store.customers()).find((x) => x.lead_id === c.lead_id) ?? c;
  const row = data((await askRow(store, c.lead_id)) ?? a);
  const f = nextField(borrowerOf(fresh), row.skipped, await ctxFor(store, fresh));
  const cur = (await askRow(store, c.lead_id)) ?? a;
  if (f) { if (live) await ask(store, fresh, cur, f, now, "reply", noted); }
  else await finish(store, fresh, cur, now, live ? "reply" : "none");
  return "answered";
}

/**
 * Dari plan(): memulai pertanyaan profil untuk prospek yang SLIK-nya sudah selesai, mengingatkan sekali setelah "nanti" (H+2),
 * lalu berhenti dan menyerahkan ke admin (Hari ini).
 */
/** Teks pertanyaan; pertanyaan periode mengikuti jenis proyek (komersil 6/12, subsidi 3/6). */
async function askText(store: AgentStore, c: Customer, f: Field): Promise<string> {
  return f.key === "period" ? periodQuestion((await ctxFor(store, c)).kind) : f.ask;
}

export async function profileCycle(store: AgentStore, now: Date) {
  const s = await store.settings();
  if (!s.enabled) return 0;
  const [prospects, customers, actions] = await Promise.all([store.prospects(), store.customers(), store.actions()]);
  let n = 0;
  for (const p of prospects.filter((x) => x.status === "aktif" && !!x.funnel.slik_at && !!x.agreed_at)) {
    const c = customers.find((x) => x.lead_id === p.lead_id);
    const consent = await store.consent(p.lead_id);
    if (!c || !optedIn(consent) || consent!.paused || !editable(c)) continue;
    if (actions.some((a) => a.kind === ("ktp_job" as AgentAction["kind"]) && a.lead_id === p.lead_id && ["received", "awaiting_confirm", "confirmed"].includes(String(a.data.step)))) continue;
    // Prospek portal: resume dan PDF SLIK terkirim lebih dulu, baru pertanyaan profil (urutan pesan di chat).
    if (p.portal && actions.some((x) => x.lead_id === p.lead_id && /^(prospect-slik|slik-pdf):/.test(x.dedupe_key) && ["disetujui", "mengirim"].includes(x.status))) continue;
    let a = await askRow(store, p.lead_id);
    if (!a) {
      // Obrolan model memakai daftar isian wizard; bila semuanya sudah diisi admin, tidak ada yang ditanyakan.
      const f = s.convAi && c.state && !wizardStatus(initialEnrichment(c.state)).kosong.length ? null : nextField(borrowerOf(c), [], await ctxFor(store, c));
      const inserted = await store.insertAction({ lead_id: p.lead_id, kind: "profile_ask" as NewAction["kind"], trigger: "Pertanyaan profil prospek", dedupe_key: rowKey(p.lead_id), status: "selesai", autonomy: "otomatis", reason: null, body: null, data: { field: f?.key ?? "", tries: 0, asked_at: now.toISOString(), deferred_until: null, nudged_at: null, skipped: [], done: !f } as never, recipient: "admin", reply: false, not_after: null }, now);
      a = inserted;
      if (a && f) { await ask(store, c, a, f, now, "start", "", s.convAi ? (p.portal ? PORTAL_OPENING : WIZARD_OPENING) : undefined); n++; }
      else if (a) await finish(store, c, a, now, "none");
      continue;
    }
    const row = data(a);
    if (row.done) continue;
    const f = FIELDS.find((x) => x.key === row.field);
    if (row.deferred_until && Date.parse(row.deferred_until) <= now.getTime() && !row.nudged_at && f) {
      await setRow(store, a, { nudged_at: now.toISOString() });
      await say(store, c.lead_id, "profile_start", { nama: firstName(c.name) || "Kak", pertanyaan: await askText(store, c, f) }, `profile-nudge:${c.lead_id}:${f.key}`, now, false);
      n++;
    } else if (row.nudged_at && !row.stalled && now.getTime() - Date.parse(row.nudged_at) >= 2 * DAY) {
      await setRow(store, a, { stalled: true });
      await escalateToAdmin(store, { lead_id: c.lead_id, key: `profile-stalled:${c.lead_id}`, reason: "Prospek belum melanjutkan pertanyaan profil setelah diingatkan. Hubungi langsung atau isi manual di detail lead.", trigger: "Profil prospek tertunda" }, now);
      n++;
    }
  }
  return n;
}
