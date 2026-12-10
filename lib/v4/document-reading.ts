// Pembacaan dokumen otomatis setelah unggah.
// Aturan: KTP memakai hasil OCR SkorPintar yang sudah ada (tidak memanggil OCR berbayar lagi).
// KK, surat keterangan kerja, dan slip gaji dibaca dari lapisan teks PDF (tanpa OCR).
// Bila hasil PDF kosong (foto/pindaian) atau sebagian, OCR SkorPintar ditawarkan hanya untuk jenis yang didukung
// (saat ini hanya KTP). Selain itu petugas mengisi manual. Foto tanpa teks tidak pernah ditebak.
import type { ExtractKind, ExtractResult } from "./document-extract";
import { normalizeDob } from "./birth-date";

export type ReadSource = "pdf_text" | "ocr" | "manual";
export type Readout = {
  status: "ok" | "partial" | "needs_ocr" | "manual";
  source: ReadSource;
  fields: Record<string, string | number>;
  missing: string[];
  /** 0 sampai 1. Dari provider bila tersedia; bila tidak, porsi isian wajib yang terbaca. */
  confidence: number | null;
  confidence_basis: "provider" | "coverage" | null;
  note: string;
  at: string;
  actor: string;
};

export const readableKinds = ["ktp", "kk", "employment", "salary"] as const;
export type ReadableKind = (typeof readableKinds)[number];
export const isReadableKind = (k: string): k is ReadableKind => (readableKinds as readonly string[]).includes(k);
/** Jenis dokumen yang didukung OCR SkorPintar. Hanya KTP (endpoint upload-ktp dan ocr-runs). */
export const ocrSupported = (k: string) => k === "ktp";

const KTP_REQUIRED = ["employee", "nik_masked", "birth_date", "address"];
export const maskNik = (n: string) => (n.length >= 6 ? n.slice(0, 2) + "•".repeat(n.length - 6) + n.slice(-4) : n);
const firstString = (o: Record<string, unknown>, keys: string[]) => {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
};

/** Ubah hasil OCR KTP SkorPintar menjadi metadata dokumen. NIK hanya disimpan tersamar. */
export function ktpFromOcr(extract: unknown, at: string, actor: string, today?: string): Readout {
  const o = extract && typeof extract === "object" && !Array.isArray(extract) ? (extract as Record<string, unknown>) : {};
  const fields: Record<string, string> = {};
  const name = firstString(o, ["name", "nama", "full_name", "borrower_name"]);
  if (name) fields.employee = name.slice(0, 200);
  const nik = firstString(o, ["nik", "id_number", "identity_number"])?.replace(/\D/g, "");
  if (nik && nik.length === 16) fields.nik_masked = maskNik(nik);
  for (const key of ["date_of_birth", "tanggal_lahir", "birth_date"]) {
    const d = normalizeDob(o[key], today);
    if (d) {
      fields.birth_date = d;
      break;
    }
  }
  const address = firstString(o, ["address", "alamat"]);
  if (address) fields.address = address.slice(0, 500);
  const missing = KTP_REQUIRED.filter((k) => !(k in fields));
  if (!Object.keys(fields).length)
    return { status: "needs_ocr", source: "ocr", fields: {}, missing, confidence: null, confidence_basis: null, note: "Hasil OCR KTP SkorPintar belum tersedia untuk pihak ini. Jalankan OCR KTP dari wizard pengajuan atau isi manual.", at, actor };
  const raw = typeof o.confidence === "number" ? o.confidence : typeof o.score === "number" ? o.score : null;
  const provider = raw === null || !Number.isFinite(raw) ? null : raw > 1 ? raw / 100 : raw;
  const coverage = Math.round(((KTP_REQUIRED.length - missing.length) / KTP_REQUIRED.length) * 100) / 100;
  return {
    status: missing.length ? "partial" : "ok",
    source: "ocr",
    fields,
    missing,
    confidence: provider !== null && provider >= 0 && provider <= 1 ? provider : coverage,
    confidence_basis: provider !== null && provider >= 0 && provider <= 1 ? "provider" : "coverage",
    note: "Diisi dari hasil OCR KTP SkorPintar. Cocokkan dengan foto KTP sebelum dikonfirmasi.",
    at,
    actor,
  };
}

/** Bungkus hasil baca teks PDF. needs_ocr/partial menawarkan OCR hanya bila jenisnya didukung. */
export function fromPdfText(kind: ExtractKind, r: ExtractResult, at: string, actor: string): Readout {
  const base = { fields: r.fields, missing: r.missing, at, actor };
  if (r.status === "needs_ocr")
    return {
      ...base,
      status: "needs_ocr",
      source: "manual",
      fields: {},
      confidence: null,
      confidence_basis: null,
      note: ocrSupported(kind) ? "PDF tidak punya lapisan teks. Gunakan OCR KTP SkorPintar atau isi manual." : "PDF tidak punya lapisan teks (foto atau pindaian). OCR SkorPintar belum mendukung jenis ini, jadi isi manual.",
    };
  return {
    ...base,
    status: r.status,
    source: "pdf_text",
    confidence: r.confidence,
    confidence_basis: "coverage",
    note:
      r.status === "ok"
        ? "Dibaca dari teks PDF. Periksa terhadap dokumen asli sebelum dikonfirmasi."
        : `Sebagian terbaca dari teks PDF. Lengkapi manual: ${r.missing.join(", ")}.${ocrSupported(kind) ? " OCR KTP SkorPintar juga bisa dipakai." : ""}`,
  };
}

/** Gambar (JPG/PNG) untuk jenis selain KTP: tidak ada teks untuk dibaca dan tidak ada OCR yang didukung. */
export function imageReadout(kind: ReadableKind, at: string, actor: string): Readout {
  return { status: "manual", source: "manual", fields: {}, missing: [], confidence: null, confidence_basis: null, note: ocrSupported(kind) ? "Gambar KTP dibaca lewat OCR SkorPintar." : "Berkas gambar tidak punya lapisan teks dan OCR SkorPintar belum mendukung jenis ini. Isi data manual.", at, actor };
}

/** Isi metadata dari hasil baca tanpa menimpa isian yang sudah diketik petugas. */
export function mergeReadout(metadata: Record<string, unknown>, r: Readout) {
  const out: Record<string, unknown> = { ...metadata };
  for (const [k, v] of Object.entries(r.fields)) if (out[k] === undefined || out[k] === null || out[k] === "") out[k] = v;
  out.ocr_source = Object.keys(r.fields).length ? r.source : "manual";
  if (r.confidence !== null && Object.keys(r.fields).length) out.ocr_confidence = r.confidence;
  else delete out.ocr_confidence;
  return out;
}

/** Hitung tanggungan dari KK: anggota selain kepala keluarga. Dipakai untuk cocok silang, bukan skor. */
export function kkDependents(memberCount: unknown) {
  return typeof memberCount === "number" && Number.isInteger(memberCount) && memberCount >= 1 ? memberCount - 1 : null;
}
/** Jumlah tanggungan dari kategori profil (istri + n anak = n + 1, tanpa tanggungan = 0). "other" tidak bisa dibandingkan. */
export function profileDependents(category: unknown) {
  return ({ none: 0, spouse1: 2, spouse2: 3, spouse3: 4 } as Record<string, number>)[String(category)] ?? null;
}
