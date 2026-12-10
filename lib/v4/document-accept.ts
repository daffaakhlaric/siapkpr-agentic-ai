// Urutan aksi tombol "Data sesuai" di layar periksa dokumen. Dipisah dari komponen agar bisa diuji dengan engine sungguhan.
import { needsReadoutConfirmation, type FinancialDocument } from "./financial-documents";

type Act = (action: string, data: any) => Promise<unknown>;

/** Simpan koreksi (bila ada), lalu verifikasi (verifikator) atau konfirmasi dan ajukan (petugas lain). */
export async function acceptDocument(doc: FinancialDocument, opts: { keys: string[]; form: Record<string, any>; dirty: boolean; verifier: boolean }, act: Act) {
  let d: FinancialDocument = doc;
  const step = async (action: string, data: any) => {
    const r: any = await act(action, data);
    d = (r?.state?.financial_documents || []).find((x: FinancialDocument) => x.id === doc.id) || d;
  };
  if (opts.dirty) {
    const metadata: Record<string, any> = { ...doc.metadata };
    for (const k of opts.keys) {
      const v = opts.form[k];
      if (v === null || v === undefined || v === "") delete metadata[k];
      else metadata[k] = v;
    }
    await step("financial-document-metadata", { id: doc.id, metadata });
  }
  // Verifikator: satu aksi verifikasi (otomatis mengonfirmasi hasil baca). Petugas lain: konfirmasi lalu ajukan.
  if (opts.verifier) await step("financial-document-verify", { id: doc.id });
  else {
    if (needsReadoutConfirmation(d)) await step("financial-document-confirm-readout", { id: doc.id });
    if (["uploaded", "rejected"].includes(d.status)) await step("financial-document-submit", { id: doc.id });
  }
  return d;
}
