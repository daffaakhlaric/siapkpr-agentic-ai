// Saran isian untuk petugas yang mengunggah dokumen: memakai router yang sama dengan agen, tetapi hanya menyarankan.
// Petugas selalu mengonfirmasi sebelum menyimpan. Murni: dipakai endpoint /api/agent/doc-suggest dan dites langsung.
import { classifyDocument, type DocKind, type Evidence, type Owner, type RouteContext } from "./document-router";

/** Jenis yang tersedia di pilihan formulir Dokumen nasabah (KK dan Loan Repayment Plan tidak ada di sana). */
const FORM_KINDS = new Set<DocKind>(["statement", "salary", "employment", "ktp", "nib", "other"]);

export type DocSuggestion = {
  kind: DocKind | null;
  owner: Owner | null;
  periods: string[];
  confidence: number;
  evidence: string[];
  /** peringatan untuk petugas (ganda, sandi, nama tidak cocok, dan sebagainya) */
  warning: string | null;
};

export function suggestFromEvidence(ev: Evidence, ctx: Omit<RouteContext, "caption">): DocSuggestion {
  const r = classifyDocument(ev, { ...ctx, caption: "" });
  const usable = !!r.kind && FORM_KINDS.has(r.kind) && r.confidence >= 0.6 && r.problem?.code !== "pdf_sandi";
  return {
    kind: usable ? r.kind : null,
    owner: usable ? r.owner : null,
    periods: usable ? r.periods : [],
    confidence: usable ? r.confidence : 0,
    evidence: usable ? r.evidence : [],
    warning: r.problem?.text ?? null,
  };
}
