import type { State } from "./engine";
import { initialEnrichment } from "./enrichment";
import {
  defaultDocumentPolicy,
  documentStatus,
  expectedMonths,
} from "./financial-documents";

export const onboardingSteps = [
  "Pilih nasabah",
  "Lengkapi variabel RAC",
  "Upload dokumen",
  "Lihat RAC & pilih program",
  "Simpan program",
];
export const hasValue = (value: unknown) =>
  value !== null &&
  value !== undefined &&
  (typeof value !== "string" || value.trim() !== "");
export function smartEnrichment(state: State, source: any) {
  const data = initialEnrichment(state);
  // Only explicit, recognized source labels are mapped. Unknown categories remain missing.
  const marital = String(
    source?.id_card_extract?.marital_status ||
      source?.id_card_extract?.status_perkawinan ||
      "",
  )
    .toLowerCase()
    .trim();
  const mapping: Record<string, string> = {
    "belum kawin": "single",
    "belum menikah": "single",
    single: "single",
    kawin: "married",
    menikah: "married",
    married: "married",
    "cerai hidup": "widowed",
    "cerai mati": "widowed",
  };
  if (!hasValue(data.borrower.marital) && mapping[marital])
    data.borrower.marital = mapping[marital];
  if (
    !hasValue(data.property.project) &&
    typeof source?.project_name === "string"
  )
    data.property.project = source.project_name;
  return data;
}
export function relevantDocumentKinds(employeeType?: string) {
  return employeeType === "business"
    ? ["nib", "income", "statement"]
    : ["salary", "employment", "statement"];
}
export function statementProgress(state: State, owner: string, today: string) {
  const months = expectedMonths(
    today,
    (state.document_policy || defaultDocumentPolicy).statement_months,
  );
  const docs = (state.financial_documents || []).filter(
    (d) =>
      d.owner === owner &&
      d.kind === "statement" &&
      !["superseded", "expired", "rejected"].includes(documentStatus(d, today)),
  );
  return {
    total: months.length,
    uploaded: months.filter((m) => docs.some((d) => d.periods?.includes(m)||d.month === m)).length,
    verified: months.filter((m) =>
      docs.some((d) => (d.periods?.includes(m)||d.month === m) && d.status === "verified"),
    ).length,
  };
}
