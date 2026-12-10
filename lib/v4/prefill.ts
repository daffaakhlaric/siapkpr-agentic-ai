// Isi otomatis profil dari data yang sudah ada: detail lead SkorPintar, hasil OCR KTP, surat kerja, dan slip gaji.
// Hanya mengisi yang masih kosong. Dipakai form pengajuan dan isian di halaman detail nasabah.
import { normalizeDob } from "./birth-date";
import type { State } from "./engine";
import type { EnrichmentData } from "./enrichment";

type Owner = "borrower" | "co_borrower";
const empty = (v: unknown) => v === undefined || v === null || v === "";
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

export const maritalFrom = (v: unknown) => {
  const t = String(v || "").toLowerCase();
  return /belum/.test(t) ? "single" : /cerai/.test(t) ? "widowed" : /kawin|menikah/.test(t) ? "married" : undefined;
};
export const ktpAddress = (f: any): string => [f?.address, f?.rt_rw && "RT/RW " + f.rt_rw, f?.ward_village, f?.sub_district, f?.city_regency].filter(Boolean).join(", ");
export const ocrFieldsFor = (runs: unknown, owner: Owner): any => {
  const scopes = owner === "borrower" ? ["borrower", "ktp"] : ["co_borrower", "ktp_pasangan"];
  return (Array.isArray(runs) ? runs : []).find((r: any) => scopes.includes(r?.scope) && r?.extracted_fields)?.extracted_fields;
};

/** Data calon debitur yang sudah ada di detail lead SkorPintar; hanya yang bentuknya masuk akal. */
export function fromSkorPintar(d: any) {
  const ktp = d?.id_card_extract || {};
  const email = text(d?.email);
  const income = Number(d?.primary_income_idr);
  return {
    name: text(ktp.full_name) || text(ktp.nama) || text(d?.borrower_name),
    birth_date: normalizeDob(String(ktp.date_of_birth ?? ktp.tanggal_lahir ?? "")) || undefined,
    marital: maritalFrom(ktp.marriage_status ?? ktp.status_perkawinan),
    phone: text(d?.phone)?.slice(0, 40),
    email: email && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) ? email : undefined,
    salary: Number.isFinite(income) && income > 0 ? Math.round(income) : undefined,
  };
}

/** Data tersimpan + hanya kolom yang tampil di kartu isian; nilai lain dari SkorPintar tidak ikut tertulis. */
export function mergeFill(saved: any, value: (owner: string, key: string) => unknown, keys: [string, string][]) {
  const data: any = structuredClone(saved);
  for (const [o, k] of keys) {
    const v = value(o, k);
    data[o] = { ...data[o], [k]: v === "" ? undefined : v };
  }
  return data;
}

export function prefillEnrichment(data: EnrichmentData, from: { ocr?: unknown; source?: any; documents?: State["financial_documents"] }): { data: EnrichmentData; changed: boolean } {
  const next: any = { ...data };
  let changed = false;
  const fill = (owner: Owner, patch: Record<string, unknown>) => {
    const cur: any = next[owner];
    const add = Object.fromEntries(Object.entries(patch).filter(([k, v]) => !empty(v) && empty(cur[k])));
    if (Object.keys(add).length) {
      next[owner] = { ...cur, ...add };
      changed = true;
    }
  };
  const identity = (f: any) => ({ name: f.full_name ? String(f.full_name) : undefined, birth_date: normalizeDob(String(f.date_of_birth ?? "")) || undefined, marital: maritalFrom(f.marriage_status) });
  // Pemohon: OCR KTP dipakai walau langkah 2 dilewati (rescore atau lead yang sudah ada).
  const bo = ocrFieldsFor(from.ocr, "borrower");
  if (bo) fill("borrower", identity(bo));
  if (from.source) fill("borrower", fromSkorPintar(from.source));
  const sp = ocrFieldsFor(from.ocr, "co_borrower");
  if (sp && data.application === "joint") fill("co_borrower", { ...identity(sp), home_address: ktpAddress(sp) || undefined });
  for (const owner of data.application === "joint" ? (["borrower", "co_borrower"] as const) : (["borrower"] as const)) {
    const live = (from.documents || []).filter((d) => d.owner === owner && !["superseded", "rejected"].includes(d.status));
    const emp: any = live.filter((d) => d.kind === "employment").at(-1)?.metadata,
      slip: any = live.filter((d) => d.kind === "salary").at(-1)?.metadata;
    fill(owner, { employment_start: emp?.start_date, employer: emp?.employer || slip?.employer, job_title: emp?.position, salary: typeof slip?.net === "number" ? slip.net : undefined });
  }
  return { data: next, changed };
}
