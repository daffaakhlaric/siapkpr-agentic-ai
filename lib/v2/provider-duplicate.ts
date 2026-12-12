// NIK yang sudah dipakai lead lain di SkorPintar (SkorPintar menolak konfirmasi OCR ulang): cari lead lama di daftar
// SkorPintar lewat nama hasil OCR, lalu pastikan NIK-nya sama lewat OCR lead itu (nama saja tidak cukup).
const clean = (s: unknown) => String(s ?? "").toUpperCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
export const sameName = (a: unknown, b: unknown) => !!clean(a) && clean(a) === clean(b);

/** id lead SkorPintar yang namanya sama dengan nama OCR, selain draf itu sendiri. */
export function providerNameCandidates(rows: { lead_id: unknown; borrower_name?: unknown }[], name: string, selfExternalId: string): string[] {
  if (!clean(name)) return [];
  return rows.filter((r) => String(r.lead_id) !== selfExternalId && sameName(r.borrower_name, name)).map((r) => String(r.lead_id));
}

/** Lead di SkorPintar benar-benar sudah dikonfirmasi OCR-nya. Catatan: `confirmed_ocr` berisi objek { lifecycle_status } meski belum dikonfirmasi, jadi keberadaannya saja tidak cukup. */
export function remoteConfirmed(d: any): boolean {
  const c = d?.confirmed_ocr;
  return Boolean(
    d?.confirmed_ocr_run_id ||
      (c && typeof c === "object" && (c.ocr_run_id || c.confirmed_at)) ||
      ["ocr_confirmed", "bi_completed", "published"].includes(d?.lifecycle_status || ""),
  );
}
