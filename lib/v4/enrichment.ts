import {jakartaDate} from "./birth-date";
import { z } from "zod";
import type { State, Profile } from "./engine";
import { idr } from "./finance";
import { ageOn, employmentYears, type GeolocationInput } from "./simple-rac";
import { geoBasis, runAddressCheck, type AddressCheck } from "./address-verification";
import { documentGaps } from "./financial-documents";
const string = z.string().max(1000),
  amount = idr.nullable().optional();
const person = z.object({
  name: string.optional(),
  identity_reference:string.optional(),birth_date:z.iso.date().optional(),gender:string.optional(),home_address:string.optional(),province:string.optional(),city:string.optional(),district:string.optional(),postal_code:string.optional(),phone:string.optional(),email:z.union([z.email(),z.literal('')]).optional(),
  employee_type:string.optional(),job_title:string.optional(),employment_start:z.iso.date().optional(),stability:string.optional(),
  income_detail:z.record(z.string(),idr.nullable()).optional(),expense_detail:z.record(z.string(),idr.nullable()).optional(),
  manual_birth_date:z.iso.date().optional(),
  // Kategori INDICATOR (gov_edu_bluechip, manufacture_tech, high_risk) dan kunci lama "1".."4" tetap diterima.
  business_category: z.enum(["gov_edu_bluechip","manufacture_tech","high_risk","1","2","3","4"]).optional(),
  distance_minutes: z.number().min(0).max(1440).nullable().optional(),
  project_address: string.optional(),
  address_check: z.custom<AddressCheck>((v) => v === undefined || (typeof v === "object" && v !== null)).optional(),
  dependent_category: z.enum(["none","spouse1","spouse2","spouse3","other"]).optional(),
  // Form bank langkah 3: nomor HP lain (multiplatform) dan alamat domisili sama dengan KTP.
  phone_alt: z.string().max(40).optional(),
  // Titik peta (OpenStreetMap) untuk rumah, kantor, proyek. Dipakai untuk jarak dan verifikasi alamat.
  home_point: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), label: z.string().max(300).optional(), approx: z.boolean().optional() }).nullable().optional(),
  office_point: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), label: z.string().max(300).optional(), approx: z.boolean().optional() }).nullable().optional(),
  project_point: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), label: z.string().max(300).optional(), approx: z.boolean().optional() }).nullable().optional(),
  domicile_same_as_ktp: z.boolean().optional(),
  // Jejak isian yang diisi Jennie dari obrolan WhatsApp (per isian): nilai yang ditulisnya, kapan, perkiraan atau bukan, dan sudah dikonfirmasi nasabah.
  // Dipakai untuk badge "dari Jennie" / "perkiraan" dan agar nilai yang diubah admin tidak pernah ditimpa agen.
  agent_meta: z.record(z.string(), z.object({ source: z.literal("jennie"), value: z.union([z.string(), z.number(), z.boolean()]).nullable(), at: z.string().max(40), estimated: z.boolean().optional(), confirmed: z.boolean().optional(), quote: z.string().max(300).optional() })).optional(),
  digital_footprint: z.enum(["yes","no"]).optional(),
  paylater_uses: z.number().int().min(0).max(999).nullable().optional(),
  ewallet_uses: z.number().int().min(0).max(999).nullable().optional(),
  employment: string.optional(),
  employer: string.optional(),
  industry: string.optional(),
  address: string.optional(),
  tenure: string.optional(),
  salary: amount,
  additional: amount,
  expenses: amount,
  dependents: z.number().int().min(0).max(30).nullable().optional(),
  education: string.optional(),
  marital: string.optional(),
  card_expenses: amount,
  card_minimum: amount,
  bonus_pattern: z.enum(["regular", "irregular", "none"]).optional(),
  history: z.array(idr.nullable()).max(6).optional(),
  savings: z.array(idr.nullable()).max(6).optional(),
  bonuses: z.array(idr.nullable()).max(6).optional(),
});
export const enrichmentSchema = z.object({
  simple_form:z.boolean().optional(),
  review_documents:z.boolean().optional(),
  application: z.enum(["individual", "joint"]).default("individual"),
  borrower: person.default({}),
  co_borrower: person.default({}),
  statements: z
    .array(
      z.object({
        owner: z.enum(["borrower", "co_borrower"]),
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        path: z.string().min(1).max(1000),
      }),
    )
    .max(24)
    .default([]),
  property: z
    .object({
      project: string.optional(),
      /** id master proyek (SiapKPR) */
      master_id: string.optional(),
      name: string.optional(),
  identity_reference:string.optional(),birth_date:z.iso.date().optional(),gender:string.optional(),home_address:string.optional(),province:string.optional(),city:string.optional(),district:string.optional(),postal_code:string.optional(),phone:string.optional(),email:z.union([z.email(),z.literal('')]).optional(),
  employee_type:string.optional(),job_title:string.optional(),employment_start:z.iso.date().optional(),stability:string.optional(),
  income_detail:z.record(z.string(),idr.nullable()).optional(),expense_detail:z.record(z.string(),idr.nullable()).optional(),
      price: amount,
      target: amount,
      timeframe: string.optional(),
      kpr: amount,
      // Form bank langkah 7 (isian bank): tenor, cicilan KPR usulan, skenario pelunasan, ambang referensi internal.
      tenor_years: z.number().int().min(1).max(40).nullable().optional(),
      installment: amount,
      /** Bunga bank (% per tahun) untuk estimasi cicilan; kosong berarti bunga bawaan 7%. */
      rate_pct: z.number().min(0).max(30).nullable().optional(),
      payoff: z.array(z.string().max(200)).max(50).optional(),
      reference_threshold: z.number().min(0).max(100).nullable().optional(),
    })
    .default({}),
  payment_inputs: z.record(z.string(), idr.nullable()).default({}),
});
export type EnrichmentData = z.infer<typeof enrichmentSchema>;
export type Enrichment = {
  data: EnrichmentData;
  status: "draft" | "awaiting_review";
  updated_at: string;
  updated_by: string;
  corrections?: {
    field: string;
    original: string;
    proposed: string;
    reason: string;
    at: string;
    actor: string;
  }[];
};
export function initialEnrichment(s: State): EnrichmentData {
  if (s.enrichment) return structuredClone(s.enrichment.data);
  const data = enrichmentSchema.parse({});
  for (const p of s.profiles) data[p.owner] = { ...p };
  const plan = s.programs.find((p) => p.kind === "saving");
  if (plan)
    data.property = {
      name: plan.terms.property,
      price: plan.terms.price,
      target: plan.terms.target,
    };
  if (s.profiles.some((p) => p.owner === "co_borrower"))
    data.application = "joint";
  return data;
}
const labels: Record<string, string> = {
  employment: "status pekerjaan",
  employer: "perusahaan",
  industry: "industri",
  address: "alamat perusahaan",
  tenure: "masa kerja",
  salary: "gaji bulanan",
  additional: "pendapatan tambahan",
  expenses: "pengeluaran",
  dependents: "tanggungan",
  education: "pendidikan",
  marital: "status perkawinan",
  card_expenses: "belanja kartu",
  card_minimum: "pembayaran minimum kartu",
  bonus_pattern: "keteraturan bonus",
};
/** months: cakupan kelengkapan rekening koran (3, 6, atau 12; bawaan 6). */
export function completeness(data: EnrichmentData, months = 6) {
  const missing: string[] = [];
  let count = 0,
    filled = 0;
  const check = (ok: boolean, label: string) => {
    count++;
    if (ok) filled++;
    else missing.push(label);
  };
  const owners =
    data.application === "joint"
      ? (["borrower", "co_borrower"] as const)
      : (["borrower"] as const);
  for (const owner of owners) {
    const p = data[owner],
      prefix = owner === "borrower" ? "Debitur" : "Pasangan";
    if (owner === "co_borrower") check(!!p.name?.trim(), "Nama pasangan");
    for (const [key, label] of Object.entries(labels)) {
      const v = (p as any)[key];
      check(
        v !== undefined && v !== null && (typeof v !== "string" || !!v.trim()),
        prefix + ": " + label,
      );
    }
    for (const key of ["history", "savings", "bonuses"] as const)
      check(
        (months >= 6 ? p[key]?.length === 6 : (p[key]?.length ?? 0) >= months) && p[key]!.every((v) => v !== null),
        prefix +
          ": " + (months === 6 ? "enam" : months) + " bulan " +
          { history: "pendapatan", savings: "tabungan", bonuses: "bonus" }[key],
      );
    const covered = [
      ...new Set(
        data.statements.filter((d) => d.owner === owner).map((d) => d.month),
      ),
    ].sort();
    const indexes = covered.map(
      (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)),
    );
    check(
      covered.length >= months &&
        indexes.every((n, i) => !i || n === indexes[i - 1] + 1),
      prefix + ": rekening koran " + (months === 6 ? "enam" : months) + " bulan berurutan",
    );
  }
  for (const [key, label] of [
    ["project", "Proyek"],
    ["name", "Properti"],
    ["price", "Harga properti"],
    ["target", "Target DP"],
    ["timeframe", "Rencana pembelian"],
  ] as const) {
    const v = data.property[key];
    check(
      v !== undefined && v !== null && (typeof v !== "string" || !!v.trim()),
      label,
    );
  }
  return {
    percent: Math.round((filled / count) * 100),
    missing,
    filled,
    total: count,
  };
}
export function applyEnrichment(
  s: State,
  action: string,
  b: any,
  actor: string,
  at: string,
) {
  if (action === "enrichment-save" || action === "enrichment-submit") {
    const data = enrichmentSchema.parse(b.data);
    // Verifikasi alamat jalan setiap kali profil disimpan (rumah, kantor, proyek). Mode dummy sampai layanan nyata aktif.
    for (const owner of ["borrower", "co_borrower"] as const) {
      const p: any = data[owner];
      const points: Record<string, { lat: number; lng: number }> = {};
      if (p.home_point) points.home = { lat: p.home_point.lat, lng: p.home_point.lng };
      if (p.office_point) points.office = { lat: p.office_point.lat, lng: p.office_point.lng };
      if (p.project_point) points.project = { lat: p.project_point.lat, lng: p.project_point.lng };
      if (p.home_address || p.address || p.project_address || Object.keys(points).length)
        p.address_check = runAddressCheck({ home_address: p.home_address, office_address: p.address, project_address: p.project_address, points } as any);
      // Titik dari peta (OpenStreetMap) bukan data contoh; tandai dummy hanya bila ada titik hasil tebakan dummy.
      if (p.address_check) p.address_check.dummy = Object.values(p.address_check.places || {}).some((x: any) => x?.source === "dummy");
      else delete p.address_check;
    }
    for(const owner of ["borrower","co_borrower"] as const)if(data[owner].manual_birth_date && data[owner].manual_birth_date! > jakartaDate(new Date(at)))throw new Error("Tanggal lahir manual tidak boleh di masa depan");
    const statementKeys = data.statements.map((d) => d.owner + ":" + d.month);
    if (new Set(statementKeys).size !== statementKeys.length)
      throw new Error("Satu bukti per pemilik dan bulan cakupan");
    data.statements.sort(
      (a, b) =>
        a.owner.localeCompare(b.owner) || a.month.localeCompare(b.month),
    );
    const summary = completeness(data);
    if (action === "enrichment-submit" && summary.missing.length)
      throw new Error("Lengkapi: " + summary.missing.join("; "));
    s.enrichment = {
      data,
      status: action === "enrichment-save" ? "draft" : "awaiting_review",
      updated_at: at,
      updated_by: actor,
      corrections: s.enrichment?.corrections || [],
    };
    if (action === "enrichment-submit") {
      for (const owner of data.application === "joint"
        ? (["borrower", "co_borrower"] as const)
        : (["borrower"] as const)) {
        const p = data[owner];
        const next = {
          ...p,
          owner,
          document_review_required:!!data.review_documents,
          payment_inputs:
            owner === "borrower" ? structuredClone(data.payment_inputs) : {},
          statement_months: structuredClone(
            data.statements.filter((d) => d.owner === owner),
          ),
          statements: data.statements
            .filter((d) => d.owner === owner)
            .map((d) => d.path),
          address_check: runAddressCheck({
            home_address: (p as any).home_address,
            office_address: (p as any).address,
            project_address: (p as any).project_address,
          }),
          verified: false,
        } as Profile;
        const old = s.profiles.find((p) => p.owner === owner);
        if (
          old?.verified &&
          Object.keys(next)
            .filter((k) => k !== "verified")
            .every(
              (k) =>
                JSON.stringify((old as any)[k]) ===
                JSON.stringify((next as any)[k]),
            )
        ) {
          next.verified = true;
          next.verified_by = old.verified_by;
        }
        s.profiles = s.profiles.filter((p) => p.owner !== owner);
        s.profiles.push(next);
      }
    }
    return true;
  }
  if (action === "identity-correction") {
    const v = z
      .object({
        field: z.string().min(1).max(100),
        original: string,
        proposed: z.string().min(1).max(1000),
        reason: z.string().min(5).max(1000),
      })
      .parse(b);
    if (!s.enrichment)
      s.enrichment = {
        data: initialEnrichment(s),
        status: "draft",
        updated_at: at,
        updated_by: actor,
        corrections: [],
      };
    s.enrichment.corrections = [
      ...(s.enrichment.corrections || []),
      { ...v, at, actor },
    ];
    return true;
  }
  return false;
}
/** Prefer km from the address check; fall back to the manual minutes only when no km exists. */
export function geolocationInput(fields: any): GeolocationInput | number | null | undefined {
  const d = (fields?.address_check as AddressCheck | undefined)?.distances;
  const basis = geoBasis();
  const home = d?.home_to_office_km ?? null,
    project = d?.project_to_office_km ?? null;
  const usable = basis === "home_to_office" ? home !== null : basis === "project_to_office" ? project !== null : home !== null && project !== null;
  return usable ? { basis, home_office_km: home, project_office_km: project } : fields?.distance_minutes;
}
/** Jejak digital: pakai frekuensi PayLater/e-wallet bila diisi, jika tidak pakai penanda ada/tidak ada yang lama. */
export function digitalInput(fields: any) {
  const has = (n: unknown) => typeof n === "number";
  return has(fields?.paylater_uses) || has(fields?.ewallet_uses)
    ? { paylater_uses: fields.paylater_uses, ewallet_uses: fields.ewallet_uses }
    : fields?.digital_footprint;
}
export function profileRacInputs(s: State, today = jakartaDate()) {
  const p = s.profiles.find((p) => p.owner === "borrower" && p.verified);
  const input: Record<string, any> = {};
  if (p && (!p.document_review_required || documentGaps(s, "borrower", today).length === 0)) {
    const fields=p as any;
    Object.assign(input,{age:ageOn(fields.birth_date,today),marital:fields.marital,education:fields.education,geolocation:geolocationInput(fields),dependents:fields.dependent_category,digital:digitalInput(fields),dual_income:s.enrichment?.data.application,occupation:{business:fields.business_category,tenure:employmentYears(fields.employment_start,today),employee:fields.employee_type}});
    input.income_consistency = { history: p.history, bonus: p.bonus_pattern };
    input.saving = { history: p.savings };
    if (
      p.payment_inputs &&
      Object.values(p.payment_inputs).some((v) => v !== null)
    )
      input.payment = p.payment_inputs;
  }
  return input;
}

export function statementCoverage(
  data: EnrichmentData,
  owner: "borrower" | "co_borrower",
  paths: string[],
) {
  const rows = data.statements.filter(
    (d) => d.owner === owner && paths.includes(d.path),
  );
  const months = [...new Set(rows.map((r) => r.month))].sort();
  const values = months.map(
    (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)),
  );
  return (
    months.length === 6 && values.every((n, i) => !i || n === values[i - 1] + 1)
  );
}
