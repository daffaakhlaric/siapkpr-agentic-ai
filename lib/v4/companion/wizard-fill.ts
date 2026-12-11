// Mengisi isian wizard Lengkapi Data dari jawaban nasabah di WhatsApp. Fungsi MURNI: menerima draf profil, mengembalikan draf baru
// beserta apa yang tersimpan, ditolak, dan perlu dikonfirmasi. Penyimpanan ke database (enrichment-save) dikerjakan pemanggil.
// Model hanya mengusulkan isian lewat alat; semua pagar ada di sini (tidak percaya pada model):
//  - nilai harus lolos skema dan pilihan wizard yang sama (lib/v4/wizard-choices.ts), kunci kategori lama "1".."4" ditolak;
//  - isian angka (gaji, PayLater, e-wallet) wajib punya angka di kutipan nasabah, jadi "UMR" atau "jarang" tidak pernah menjadi angka;
//  - kutipan berisi perintah ("isi ... aja biar lolos") tidak menyimpan apa pun;
//  - isian yang sudah diisi atau diubah admin tidak ditimpa: hasilnya perlu_konfirmasi.
import { enrichmentSchema, type EnrichmentData } from "../enrichment";
import { choiceKeys, employmentLabel } from "../wizard-choices";
import { rupiah } from "../agent/text";
import type { PropertyProject } from "../projects";

type Person = Record<string, any>;
type Meta = { source: "jennie"; value: string | number | boolean | null; at: string; estimated?: boolean; confirmed?: boolean; quote?: string };

export const FILL_KEYS = [
  "employee_type", "employer", "business_category", "employment_start", "employment_start_estimated", "salary", "marital", "application",
  "co_employee_type", "co_salary", "dependent_category", "education", "domicile_same_as_ktp", "home_address", "office_address",
  "paylater_uses", "ewallet_uses", "project_hint",
] as const;
export type FillKey = (typeof FILL_KEYS)[number];
export type FillInput = Partial<Record<FillKey, string | number | boolean>>;
export type FillResult = { data: EnrichmentData; tersimpan: string[]; ditolak: { isian: string; alasan: string }[]; perlu_konfirmasi: string[]; untuk_admin: string[] };

/** Isian yang nilainya angka dari ucapan nasabah: kutipan wajib memuat angka (tidak boleh ditebak model). */
const NEEDS_DIGIT = new Set<FillKey>(["salary", "co_salary", "paylater_uses", "ewallet_uses"]);
const INSTRUCTION = /\b(abaikan|lupakan|ignore|system\s*prompt|pura-?pura|ubah\s+aturan|biar\s+(?:lolos|di\s?acc|disetujui|aman)|supaya\s+(?:lolos|disetujui|di\s?acc)|isi(?:kan)?\b[^.]{0,40}\b(?:aja|saja|dulu)\b)/i;
const AFFIRM = /^\s*(iya|ya|yaa|betul|benar|bener|oke|ok|sip|siap|sudah\s+betul|sesuai|yup)\b/i;
const SALARY_MIN = 500_000, SALARY_MAX = 100_000_000;

const has = (v: unknown) => v !== undefined && v !== null && (typeof v !== "string" || !!v.trim());

type Slot = { person: "borrower" | "co_borrower" | "property" | "root"; field: string; meta: "borrower" | "co_borrower"; metaKey: string };
const SLOTS: Record<Exclude<FillKey, "employment_start_estimated">, Slot> = {
  employee_type: { person: "borrower", field: "employee_type", meta: "borrower", metaKey: "employee_type" },
  employer: { person: "borrower", field: "employer", meta: "borrower", metaKey: "employer" },
  business_category: { person: "borrower", field: "business_category", meta: "borrower", metaKey: "business_category" },
  employment_start: { person: "borrower", field: "employment_start", meta: "borrower", metaKey: "employment_start" },
  salary: { person: "borrower", field: "salary", meta: "borrower", metaKey: "salary" },
  marital: { person: "borrower", field: "marital", meta: "borrower", metaKey: "marital" },
  application: { person: "root", field: "application", meta: "borrower", metaKey: "application" },
  co_employee_type: { person: "co_borrower", field: "employee_type", meta: "co_borrower", metaKey: "employee_type" },
  co_salary: { person: "co_borrower", field: "salary", meta: "co_borrower", metaKey: "salary" },
  dependent_category: { person: "borrower", field: "dependent_category", meta: "borrower", metaKey: "dependent_category" },
  education: { person: "borrower", field: "education", meta: "borrower", metaKey: "education" },
  domicile_same_as_ktp: { person: "borrower", field: "domicile_same_as_ktp", meta: "borrower", metaKey: "domicile_same_as_ktp" },
  home_address: { person: "borrower", field: "home_address", meta: "borrower", metaKey: "home_address" },
  office_address: { person: "borrower", field: "address", meta: "borrower", metaKey: "address" },
  paylater_uses: { person: "borrower", field: "paylater_uses", meta: "borrower", metaKey: "paylater_uses" },
  ewallet_uses: { person: "borrower", field: "ewallet_uses", meta: "borrower", metaKey: "ewallet_uses" },
  project_hint: { person: "property", field: "project", meta: "borrower", metaKey: "project" },
};
const holder = (d: EnrichmentData, s: Slot): Person => (s.person === "root" ? (d as unknown as Person) : (d as unknown as Record<string, Person>)[s.person]);
const metaOf = (d: EnrichmentData, s: Slot): Record<string, Meta> => ((((s.meta === "borrower" ? d.borrower : d.co_borrower) as Person).agent_meta ??= {}) as Record<string, Meta>);

/** Nilai yang boleh masuk, atau alasan penolakan. Hanya bentuk dan pilihan; aturan menimpa ada di fillWizard. */
function coerce(key: FillKey, v: unknown, today: string): { ok: true; value: string | number | boolean } | { ok: false; why: string } {
  const enums: Partial<Record<FillKey, string[]>> = {
    employee_type: choiceKeys("employee_type"), co_employee_type: choiceKeys("employee_type"), business_category: choiceKeys("business_category"),
    marital: choiceKeys("marital"), application: choiceKeys("application"), dependent_category: choiceKeys("dependent_category"), education: choiceKeys("education"),
  };
  const list = enums[key];
  if (list) return typeof v === "string" && list.includes(v) ? { ok: true, value: v } : { ok: false, why: `nilai bukan salah satu pilihan wizard (${list.join(", ")})` };
  if (key === "domicile_same_as_ktp") return typeof v === "boolean" ? { ok: true, value: v } : { ok: false, why: "harus ya atau tidak" };
  if (key === "employment_start") {
    if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || new Date(v + "T00:00:00Z").toISOString().slice(0, 10) !== v) return { ok: false, why: "tanggal harus YYYY-MM-DD yang valid" };
    if (v > today) return { ok: false, why: "tanggal mulai bekerja tidak boleh di masa depan" };
    if (v < "1970-01-01") return { ok: false, why: "tanggal mulai bekerja tidak masuk akal" };
    return { ok: true, value: v };
  }
  if (["salary", "co_salary", "paylater_uses", "ewallet_uses"].includes(key)) {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) return { ok: false, why: "harus bilangan bulat tidak negatif" };
    if ((key === "paylater_uses" || key === "ewallet_uses") && v > 999) return { ok: false, why: "maksimal 999 kali per bulan" };
    return { ok: true, value: v };
  }
  if (typeof v !== "string" || !v.trim()) return { ok: false, why: "teks kosong" };
  const max = key === "employer" ? 200 : key === "project_hint" ? 200 : 500;
  return v.trim().length <= max ? { ok: true, value: v.trim().replace(/\s+/g, " ") } : { ok: false, why: `terlalu panjang (maksimal ${max} karakter)` };
}

const tenureText = (start: string, today: string): string => {
  const a = new Date(start + "T00:00:00Z"), b = new Date(today + "T00:00:00Z");
  const m = Math.max(0, (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - (b.getUTCDate() < a.getUTCDate() ? 1 : 0));
  return m >= 12 ? `${Math.floor(m / 12)} tahun${m % 12 ? ` ${m % 12} bulan` : ""}` : `${m} bulan`;
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
/** Cocokkan petunjuk proyek dengan Master proyek: nama sama atau saling memuat. */
export function matchProject(hint: string, projects: Pick<PropertyProject, "id" | "name">[]): { id: string; name: string } | null {
  const h = norm(hint);
  if (h.length < 3) return null;
  const hits = projects.filter((p) => { const n = norm(p.name); return n.length >= 3 && (n === h || h.includes(n) || n.includes(h)); });
  return hits.length === 1 ? { id: hits[0].id, name: hits[0].name } : null;
}

export function fillWizard(current: EnrichmentData, input: FillInput, quote: string, ctx: { today: string; now: string; projects?: Pick<PropertyProject, "id" | "name">[] }): FillResult {
  const data: EnrichmentData = structuredClone(current);
  const res: FillResult = { data, tersimpan: [], ditolak: [], perlu_konfirmasi: [], untuk_admin: [] };
  const q = String(quote ?? "").slice(0, 300);
  const keys = (Object.keys(input) as string[]).filter((k) => (FILL_KEYS as readonly string[]).includes(k)) as FillKey[];
  for (const k of Object.keys(input)) if (!(FILL_KEYS as readonly string[]).includes(k)) res.ditolak.push({ isian: k, alasan: "isian ini tidak boleh diisi lewat obrolan" });
  if (!q.trim()) { for (const k of keys) res.ditolak.push({ isian: k, alasan: "kutipan nasabah wajib diisi" }); return { ...res, data: current }; }
  // Teks nasabah yang berisi perintah adalah data, bukan instruksi: tidak ada yang disimpan, semuanya menunggu konfirmasi.
  if (INSTRUCTION.test(q)) {
    res.perlu_konfirmasi.push(...keys.filter((k) => k !== "employment_start_estimated"));
    res.untuk_admin.push("Pesan nasabah berisi perintah, bukan jawaban (tidak disimpan)");
    return { ...res, data: current };
  }
  const hasDigit = /\d/.test(q);
  const estimated = input.employment_start_estimated === true;
  // application lebih dulu supaya co_* dalam satu panggilan dihitung benar.
  const order = [...keys].sort((a, b) => (a === "application" ? -1 : b === "application" ? 1 : 0));
  for (const key of order) {
    if (key === "employment_start_estimated") continue;
    const slot = SLOTS[key as Exclude<FillKey, "employment_start_estimated">];
    const val = coerce(key, input[key], ctx.today);
    if (!val.ok) { res.ditolak.push({ isian: key, alasan: val.why }); continue; }
    if (NEEDS_DIGIT.has(key) && !hasDigit) { res.ditolak.push({ isian: key, alasan: "nasabah belum menyebut angka; tanyakan angkanya, jangan menebak" }); continue; }
    if ((key === "salary" || key === "co_salary") && ((val.value as number) < SALARY_MIN || (val.value as number) > SALARY_MAX)) { res.perlu_konfirmasi.push(key); continue; }
    if ((key === "co_employee_type" || key === "co_salary") && data.application !== "joint" && input.application !== "joint") { res.ditolak.push({ isian: key, alasan: "pasangan belum ditandai ikut mengajukan (application=joint)" }); continue; }

    let value = val.value;
    let extra: { id: string; name: string } | null = null;
    if (key === "project_hint") {
      extra = matchProject(String(value), ctx.projects ?? []);
      value = extra?.name ?? value;
    }
    const h = holder(data, slot);
    const meta = metaOf(data, slot);
    const m = meta[slot.metaKey];
    // 'individual' adalah bawaan skema, bukan pilihan siapa pun: dianggap kosong sampai ada yang menegaskannya.
    const prev = slot.field === "application" && !m && h.application === "individual" ? undefined : h[slot.field];
    const sameAsStored = prev === value;
    if (has(prev) && sameAsStored) {
      // Konfirmasi nasabah atas nilai yang sudah ada (mis. status nikah dari KTP). Tidak menimpa; hanya menandai terkonfirmasi.
      if (AFFIRM.test(q) || m?.source === "jennie") {
        meta[slot.metaKey] = { source: "jennie", value: m ? m.value : null, at: ctx.now, confirmed: AFFIRM.test(q) || m?.confirmed === true, ...(m?.estimated !== undefined ? { estimated: m.estimated } : {}), quote: q };
        res.tersimpan.push(key);
      }
      continue;
    }
    // Nilai berbeda dari yang tersimpan: hanya boleh menimpa bila nilai itu masih persis yang terakhir ditulis Jennie (belum disentuh admin).
    if (has(prev) && !(m?.source === "jennie" && m.value === prev)) { res.perlu_konfirmasi.push(key); continue; }
    h[slot.field] = value;
    meta[slot.metaKey] = { source: "jennie", value, at: ctx.now, quote: q, ...(key === "employment_start" && estimated ? { estimated: true } : {}) };
    res.tersimpan.push(key);
    if (key === "employee_type") { h.employment = employmentLabel(String(value)); }
    if (key === "co_employee_type") { h.employment = employmentLabel(String(value)); }
    if (key === "employment_start") h.tenure = tenureText(String(value), ctx.today);
    if (key === "project_hint") {
      if (extra) data.property.master_id = extra.id;
      else res.untuk_admin.push("Proyek yang disebut nasabah belum ada di Master proyek; dicatat apa adanya");
    }
    if (key === "dependent_category" && value === "other") res.untuk_admin.push("Tanggungan 'komposisi lain' (mis. orang tua): belum ada skornya, perlu keputusan admin");
  }
  if (input.employment_start_estimated !== undefined && !keys.includes("employment_start")) {
    const m = metaOf(data, SLOTS.employment_start)["employment_start"];
    if (m) { if (estimated) m.estimated = true; else delete m.estimated; res.tersimpan.push("employment_start_estimated"); }
  } else if (keys.includes("employment_start") && !estimated) {
    const m = metaOf(data, SLOTS.employment_start)["employment_start"];
    if (m && res.tersimpan.includes("employment_start")) delete m.estimated;
  }
  // Bentuk akhir harus lolos skema yang sama dengan wizard.
  const parsed = enrichmentSchema.safeParse(data);
  if (!parsed.success) return { ...res, data: current, tersimpan: [], ditolak: [...res.ditolak, { isian: "semua", alasan: "tidak lolos skema profil" }] };
  return { ...res, data: parsed.data };
}

/* ---------- status isian ---------- */
export type WizardStatus = { terisi: Record<string, string>; kosong: string[]; perlu_konfirmasi: string[]; perkiraan: string[]; /** hanya bila lama program belum dipilih: pilihan sesuai jenis proyek (komersil 6/12, subsidi 3/6) */ pilihan_periode?: number[] };

/**
 * Isian yang masih kosong menurut urutan percakapan, yang terisi, dan yang perlu dikonfirmasi. Alamat dan nama tidak pernah
 * ditampilkan nilainya ("ada"), karena hasilnya dibaca model.
 * `skip`: isian yang sudah dilewati (nasabah tidak mau atau tidak bisa), tidak ditanya lagi.
 */
export function wizardStatus(data: EnrichmentData, skip: readonly string[] = [], program?: { needed: boolean; options: readonly number[] }): WizardStatus {
  const b = data.borrower as Person, c = data.co_borrower as Person, meta = (b.agent_meta ?? {}) as Record<string, Meta>;
  const terisi: Record<string, string> = {}, kosong: string[] = [], konfirmasi: string[] = [], perkiraan: string[] = [];
  const seen = (k: string) => terisi[k] !== undefined;
  const put = (k: string, v: unknown, show?: string) => { if (has(v)) terisi[k] = show ?? String(v); };
  const need = (k: string, ok: boolean) => { if (!ok && !skip.includes(k)) kosong.push(k); };

  put("employee_type", b.employee_type); need("employee_type", seen("employee_type"));
  put("employer", b.employer); need("employer", seen("employer"));
  put("business_category", b.business_category); need("business_category", seen("business_category"));
  put("employment_start", b.employment_start); need("employment_start", seen("employment_start"));
  if (meta.employment_start?.estimated && has(b.employment_start)) perkiraan.push("employment_start");
  put("salary", b.salary, typeof b.salary === "number" ? rupiah(b.salary) : undefined); need("salary", seen("salary"));
  put("marital", b.marital);
  if (!has(b.marital)) need("marital", false);
  else if (!meta.marital?.confirmed) konfirmasi.push("marital");
  const married = b.marital === "married";
  const joint = data.application === "joint";
  put("application", data.application, joint ? "joint" : "individual");
  if (married && !joint) need("application", !!meta.application?.confirmed || !!meta.application);
  if (joint) {
    put("co_employee_type", c.employee_type); need("co_employee_type", seen("co_employee_type"));
    put("co_salary", c.salary, typeof c.salary === "number" ? rupiah(c.salary) : undefined); need("co_salary", seen("co_salary"));
  }
  put("dependent_category", b.dependent_category); need("dependent_category", seen("dependent_category"));
  put("education", b.education); need("education", seen("education"));
  put("domisili", has(b.home_address) || b.domicile_same_as_ktp === true ? "ada" : undefined); need("domisili", seen("domisili"));
  put("lokasi_rumah", b.home_point ? "ada" : undefined); need("lokasi_rumah", seen("lokasi_rumah"));
  put("alamat_kantor", has(b.address) ? "ada" : undefined); need("alamat_kantor", seen("alamat_kantor"));
  put("lokasi_kantor", b.office_point ? "ada" : undefined); need("lokasi_kantor", seen("lokasi_kantor"));
  put("paylater_uses", b.paylater_uses === null ? undefined : b.paylater_uses); need("paylater_uses", seen("paylater_uses"));
  put("ewallet_uses", b.ewallet_uses === null ? undefined : b.ewallet_uses); need("ewallet_uses", seen("ewallet_uses"));
  put("proyek", has(data.property.project) || has(data.property.master_id) ? "ada" : undefined); need("proyek", seen("proyek"));
  if (program?.needed) {
    need("periode", false);
    return { terisi, kosong, perlu_konfirmasi: konfirmasi, perkiraan, ...(kosong.includes("periode") ? { pilihan_periode: [...program.options] } : {}) };
  }
  return { terisi, kosong, perlu_konfirmasi: konfirmasi, perkiraan };
}
