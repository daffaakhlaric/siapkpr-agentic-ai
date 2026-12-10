import { z } from "zod";
import type { State, Program } from "./engine";
import { STO_SP_TITLE, stoTemplate } from "./sto-sp";
export const declarationTypes = [
  "accuracy",
  "processing",
  "credit",
  "saving",
  "recovery",
  "joint",
  "sto",
] as const;
export type DeclarationType = (typeof declarationTypes)[number];
export const declarationTitles: Record<DeclarationType, string> = {
  accuracy: "Pernyataan Kebenaran Informasi",
  processing: "Persetujuan Pemrosesan Data Pribadi",
  credit: "Persetujuan Pemeriksaan Informasi Kredit",
  saving: "Pernyataan Program Save to Own",
  recovery: "Pernyataan Rencana Debt Recovery",
  joint: "Persetujuan Pengajuan Bersama & Pasangan",
  sto: STO_SP_TITLE,
};
export type Template = {
  id: string;
  type: DeclarationType;
  version: string;
  title: string;
  body: string;
  legal_approved: boolean;
  review_reference?: string;
  reviewer?: string;
  at?: string;
};
export const draftTemplates = (): Template[] =>
  declarationTypes.map((type) => type === "sto" ? stoTemplate() : ({
    id: "draft-" + type,
    type,
    version: "4.2-draft-1",
    title: declarationTitles[type],
    legal_approved: false,
    body:
      type === "accuracy"
        ? "Saya menyatakan bahwa seluruh informasi identitas, pekerjaan, penghasilan, kewajiban keuangan, dan dokumen yang saya sampaikan adalah benar sesuai pengetahuan saya. Saya memahami bahwa informasi tersebut digunakan untuk proses analisis kesiapan pembiayaan sesuai persetujuan yang saya berikan."
        : (
            {
              processing:
                "Saya meninjau tujuan pemrosesan, jenis data, masa retensi, hak subjek data, dan pihak penerima data yang dicantumkan di bawah sebelum memberikan persetujuan.",
              credit:
                "Persetujuan ini ditujukan hanya untuk pemeriksaan kredit baru sesuai tujuan, pihak yang diperiksa dan periode berlaku yang tercantum.",
              saving:
                "Saya telah meninjau target DP, tabungan awal, biaya platform, jadwal setoran, serta ketentuan program Save to Own yang dilampirkan.",
              recovery:
                "Saya telah meninjau fasilitas kredit, quote pelunasan, jadwal pembayaran dan kebutuhan bukti penutupan kreditur pada rencana recovery yang dilampirkan.",
              joint:
                "Kami meninjau pengajuan bersama, penggunaan data masing-masing pihak, kewajiban bersama dan cakupan persetujuan pasangan yang dicantumkan.",
            } as any
          )[type],
  }));
export type Declaration = {
  source_snapshot?: {lead_id:string;source_versions:Record<string,unknown>;variables:Record<string,string>;schedule:unknown[];obligations:unknown[];created_by:string;created_at:string};
  id: string;
  type: DeclarationType;
  program?: string;
  program_snapshot?: Program;
  template: Template;
  fields: Record<string, string>;
  status:
    | "draft"
    | "generated"
    | "awaiting_signature"
    | "signed"
    | "verified"
    | "rejected"
    | "superseded";
  created_at: string;
  generated_path?: string;
  generated_hash?: string;
  signed_path?: string;
  signed_hash?: string;
  signer?: string;
  signed_date?: string;
  verified_by?: string;
  verified_at?: string;
  content_reviewed_by?:string;
  content_reviewed_at?:string;
  rejection?: string;
  history: { action: string; at: string; actor: string }[];
};
export function requiredDeclarations(s: State, kind?: string) {
  return [
    "accuracy",
    "processing",
    ...(s.enrichment?.data.application === "joint" ? ["joint"] : []),
    ...(kind === "saving" ? ["saving"] : kind === "debt" ? ["recovery"] : kind === "sto" ? ["sto"] : []),
  ] as DeclarationType[];
}
export function declarationGaps(
  s: State,
  kind?: string,
  program?: string,
  today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }),
) {
  return requiredDeclarations(s, kind).filter(
    (type) =>
      !s.declarations?.some(
        (d) =>
          d.type === type &&
          d.status === "verified" &&
          d.template.legal_approved &&
          (!["processing", "joint", "credit"].includes(type) ||
            (!!d.fields.expires &&
              d.fields.expires >= today &&
              d.fields.date <= today)) &&
          (!["saving", "recovery", "sto"].includes(type) || d.program === program),
      ),
  );
}
export function applyDeclaration(
  s: State,
  action: string,
  b: any,
  actor: string,
  role: string,
  at: string,
  id: string,
) {
  if (!action.startsWith("declaration-") && !action.startsWith("template-"))
    return false;
  const admin = ["organization_admin", "super_admin", "bank_admin"].includes(role),
    reviewer = admin || role === "finance";
  s.declarations ??= [];
  s.templates ??= draftTemplates();
  if (action === "template-load") {
    if (!admin) throw new Error("Template memerlukan administrator");
    if (!Array.isArray(b.templates))
      throw new Error("Template organisasi belum tersedia");
    s.templates = b.templates;
    return true;
  }
  if (action === "template-save") {
    if (!admin) throw new Error("Template memerlukan administrator");
    const v = z
      .object({
        type: z.enum(declarationTypes),
        version: z.string().min(1).max(100),
        title: z.string().min(1).max(200),
        body: z.string().min(20).max(15000),
        legal_approved: z.boolean(),
        review_reference: z.string().max(1000),
      })
      .parse(b);
    if (v.legal_approved && v.review_reference.trim().length < 5)
      throw new Error("Referensi persetujuan legal/compliance wajib diisi");
    if (s.templates.some((t) => t.type === v.type && t.version === v.version))
      throw new Error("Versi template sudah ada; gunakan nomor versi baru");
    s.templates.push({ ...v, id, reviewer: actor, at });
    return true;
  }
  if (action === "declaration-policy") {
    if (!admin) throw new Error("Kebijakan memerlukan administrator");
    s.declaration_policy = z
      .object({ required_on_activation: z.boolean() })
      .parse(b);
    return true;
  }
  if (action === "declaration-create") {
    const v = z
      .object({
        type: z.enum(declarationTypes),
        program: z.string().optional(),
        fields: z.record(z.string(), z.string().max(2000)),
        new_inquiry: z.boolean().default(false),
      })
      .parse(b);
    if (v.type === "sto" && !["organization_admin", "super_admin"].includes(role))
      throw new Error("Program Save to Own hanya untuk admin SiapKPR");
    if (v.type === "credit" && !v.new_inquiry)
      throw new Error(
        "Persetujuan kredit baru hanya dibuat bila pemeriksaan baru dibutuhkan",
      );
    if (
      ["saving", "recovery", "sto"].includes(v.type) &&
      !s.programs.some(
        (p) =>
          p.id === v.program &&
          p.kind === (v.type === "saving" ? "saving" : v.type === "sto" ? "sto" : "debt"),
      )
    )
      throw new Error("Pilih program terkait");
    z.iso.date().parse(v.fields.date);
    if (["processing", "credit", "joint"].includes(v.type))
      z.iso.date().parse(v.fields.expires);
    // Template organisasi lama belum punya SP Save to Own: pakai naskah bawaan.
    const template = [...s.templates].reverse().find((t) => t.type === v.type) ?? (v.type === "sto" ? stoTemplate() : undefined);
    if (!template) throw new Error("Template belum tersedia");
    for (const key of ["name", "identity_reference", "purpose", "city", "date"])
      if (!v.fields[key]?.trim()) throw new Error("Lengkapi variabel: " + key);
    if (
      ["processing", "credit", "joint"].includes(v.type) &&
      (!v.fields.retention || !v.fields.recipients || !v.fields.expires)
    )
      throw new Error(
        "Isi retensi, penerima data, dan tanggal berakhir persetujuan",
      );
    if (v.type === "joint" && !v.fields.spouse_name)
      throw new Error("Identitas pasangan wajib");
    for (const m of template.body.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g))
      if (!v.fields[m[1]]?.trim())
        throw new Error("Lengkapi variabel template: " + m[1]);
    if (v.fields.expires && v.fields.expires < v.fields.date)
      throw new Error(
        "Persetujuan tidak boleh berakhir sebelum tanggal dokumen",
      );
    s.declarations.push({
      id,
      type: v.type,
      program: v.program,
      program_snapshot: v.program
        ? structuredClone(s.programs.find((p) => p.id === v.program))
        : undefined,
      template: structuredClone(template),
      fields: v.fields,
      status: "draft",
      created_at: at,
      history: [{ action, actor, at }],
    });
    return true;
  }
  const d = s.declarations.find((d) => d.id === b.id);
  if (!d) throw new Error("Dokumen tidak ditemukan");
  if (d.status === "superseded") throw new Error("Dokumen sudah digantikan");
  if (action === "declaration-generated") {
    if (d.status !== "draft") throw new Error("Buat versi baru untuk revisi");
    d.generated_path = z.string().min(1).parse(b.path);
    d.generated_hash = z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .parse(b.hash);
    d.status = "generated";
  } else if(action==='declaration-review'){
    if(!reviewer)throw new Error('Review dokumen memerlukan Finance/Admin');
    if(d.status!=='generated'||!d.template.legal_approved)throw new Error('PDF dan template yang disetujui diperlukan');
    d.content_reviewed_by=actor;d.content_reviewed_at=at;
  } else if (action === "declaration-request-signature") {
    if (d.status !== "generated") throw new Error("Buat PDF terlebih dahulu");
    if(!d.template.legal_approved)throw new Error('Template belum disetujui legal; buat versi baru setelah review');
    if(!d.content_reviewed_by)throw new Error('Isi dokumen belum direview Finance/Admin');
    d.status = "awaiting_signature";
  } else if (action === "declaration-signed") {
    if(!d.template.legal_approved)throw new Error('Template belum disetujui legal');
    if(!d.content_reviewed_by)throw new Error('Isi dokumen belum direview Finance/Admin');
    if (!["generated", "awaiting_signature", "rejected"].includes(d.status))
      throw new Error("Status dokumen tidak menerima berkas tanda tangan");
    d.signed_path = z.string().min(1).parse(b.path);
    d.signed_hash = z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .parse(b.hash);
    d.signer = z.string().min(1).max(200).parse(b.signer);
    d.signed_date = z.iso.date().parse(b.signed_date);
    d.status = "signed";
  } else if (action === "declaration-verify") {
    if (!reviewer) throw new Error("Verifikasi memerlukan Finance/Admin");
    if (d.status !== "signed" || !d.signed_hash)
      throw new Error("Unggah berkas bertanda tangan terlebih dahulu");
    d.status = "verified";
    d.verified_by = actor;
    d.verified_at = at;
  } else if (action === "declaration-reject") {
    if (!reviewer) throw new Error("Review memerlukan Finance/Admin");
    if (!["signed", "generated", "awaiting_signature"].includes(d.status))
      throw new Error("Status tidak dapat ditolak");
    d.rejection = z.string().min(5).max(1000).parse(b.reason);
    d.status = "rejected";
  } else if (action === "declaration-supersede") {
    if (!reviewer) throw new Error("Penggantian memerlukan Finance/Admin");
    d.status = "superseded";
  } else throw new Error("Aksi dokumen tidak dikenal");
  d.history.push({ action, actor, at });
  return true;
}
