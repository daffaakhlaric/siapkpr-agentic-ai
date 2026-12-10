"use client";
// Panel hasil baca otomatis untuk satu dokumen. Petugas meninjau lalu mengonfirmasi sebelum dokumen bisa diverifikasi.
import { useState } from "react";
import type { FinancialDocument } from "@/lib/v4/financial-documents";
import { needsReadoutConfirmation } from "@/lib/v4/financial-documents";
import { isReadableKind, ocrSupported } from "@/lib/v4/document-reading";

const fieldLabel: Record<string, string> = {
  employee: "Nama",
  employer: "Pemberi kerja",
  position: "Jabatan",
  employee_status: "Status pekerjaan",
  start_date: "Mulai bekerja",
  base: "Gaji pokok",
  allowances: "Tunjangan",
  bonus: "Bonus",
  deductions: "Potongan",
  net: "Gaji bersih",
  nik_masked: "NIK (tersamar)",
  birth_date: "Tanggal lahir",
  address: "Alamat",
  family_head: "Kepala keluarga",
  kk_number_masked: "Nomor KK (tersamar)",
  member_count: "Jumlah anggota",
};
const sourceLabel = { ocr: "OCR KTP SkorPintar", pdf_text: "Teks PDF (tanpa OCR)", manual: "Isi manual" } as const;
const statusLabel = { ok: "Terbaca lengkap", partial: "Terbaca sebagian", needs_ocr: "Tidak ada teks", manual: "Isi manual" } as const;

export function ReadoutPanel({ doc, canWrite, busy, run, demo = false }: { doc: FinancialDocument; canWrite: boolean; busy: boolean; run: (action: string, data: any) => Promise<void>; demo?: boolean }) {
  const [open, setOpen] = useState(true);
  if (!isReadableKind(doc.kind)) return null;
  const r = doc.readout;
  const confirmNeeded = needsReadoutConfirmation(doc);
  const locked = doc.status === "verified" || doc.status === "superseded";
  return (
    <details className="doc-readout" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        Hasil baca otomatis{" "}
        {r ? <span className={"doc-readout-tag " + r.status}>{statusLabel[r.status]}</span> : <span className="doc-readout-tag manual">Belum dibaca</span>}
        {doc.readout_confirmed_at && <span className="doc-readout-tag ok">Dikonfirmasi petugas</span>}
      </summary>
      {r ? (
        <>
          <p className="v2-small">
            Sumber: <b>{sourceLabel[r.source]}</b>
            {r.confidence !== null && (
              <>
                {" "}· {r.confidence_basis === "provider" ? "Keyakinan OCR" : "Isian wajib terbaca"} <b>{Math.round(r.confidence * 100)}%</b>
              </>
            )}
          </p>
          <p className="v2-small">{r.note}</p>
          {Object.keys(r.fields).length > 0 && (
            <dl className="ws-summary-list">
              {Object.entries(r.fields).map(([k, v]) => (
                <div key={k}>
                  <dt>{fieldLabel[k] || k}</dt>
                  <dd>{String(v)}</dd>
                </div>
              ))}
            </dl>
          )}
          {r.missing.length > 0 && r.status !== "needs_ocr" && <p className="v2-small">Belum terbaca: {r.missing.map((k) => fieldLabel[k] || k).join(", ")}. Lengkapi lewat "Ganti / koreksi".</p>}
        </>
      ) : (
        <p className="v2-small">Dokumen ini belum dibaca otomatis.{ocrSupported(doc.kind) ? " KTP dibaca dari hasil OCR SkorPintar yang sudah ada." : " Hanya PDF digital yang bisa dibaca; foto atau pindaian diisi manual."}</p>
      )}
      {canWrite && !locked && (
        <div className="v2-button-row">
          {demo ? (
            <span className="v2-small">Demo: pembacaan otomatis hanya berjalan di server aplikasi utama.</span>
          ) : (
            <button className="btn btn-outline" disabled={busy} onClick={() => run("financial-document-read", { id: doc.id })}>
              {r ? "Baca ulang" : "Baca otomatis"}
            </button>
          )}
          {confirmNeeded && (
            <button className="btn btn-primary" disabled={busy} onClick={() => run("financial-document-confirm-readout", { id: doc.id })}>
              Saya sudah mencocokkan dengan dokumen asli
            </button>
          )}
        </div>
      )}
      {confirmNeeded && <p className="v2-small">Hasil baca wajib dikonfirmasi petugas sebelum dokumen bisa diverifikasi.</p>}
    </details>
  );
}
