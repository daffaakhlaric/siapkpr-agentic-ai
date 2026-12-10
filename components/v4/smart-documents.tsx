"use client";
import { useState } from "react";
import type { State } from "@/lib/v4/engine";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { jakartaDate } from "@/lib/v4/birth-date";
import {
  relevantDocumentKinds,
  statementProgress,
} from "@/lib/v4/smart-onboarding";
import { documentTitles } from "@/lib/v4/financial-documents";
import { FinancialDocuments } from "./financial-documents";
import { BankStatementScoring } from "./bank-statement-scoring";

export function SmartDocuments(props: {
  leadId: string;
  state: State;
  role: string;
  act: (a: string, d: any) => Promise<void>;
  demo?: boolean;
}) {
  const data = initialEnrichment(props.state);
  const [selected, setSelected] = useState<string | null>(null);
  const owners =
    data.application === "joint"
      ? (["borrower", "co_borrower"] as const)
      : (["borrower"] as const);
  return (
    <section aria-label="Dokumen sesuai pekerjaan">
      {owners.map((owner) => {
        const p = data[owner],
          progress = statementProgress(props.state, owner, jakartaDate());
        const employeeType =
          p.employee_type ||
          (/usaha|wiraswasta/i.test(p.employment || "")
            ? "business"
            : undefined);
        return (
          <section key={owner}>
            <h3>
              {owner === "borrower" ? "Dokumen nasabah" : "Dokumen pasangan"}
            </h3>
            {!employeeType && (
              <p className="ws-notice">
                Status pekerjaan belum dilengkapi. Persyaratan karyawan
                ditampilkan sementara; pilih pemilik usaha pada langkah RAC
                untuk persyaratan NIB.
              </p>
            )}
            <p>
              {progress.uploaded} dari {progress.total} bulan rekening koran
              tersedia · {progress.verified} bulan terverifikasi.
            </p>
            <div className="ws-fields">
              {relevantDocumentKinds(employeeType).map((kind) => {
                const key = owner + ":" + kind;
                const docs = (props.state.financial_documents || []).filter(
                  (d) =>
                    d.owner === owner &&
                    d.kind === kind &&
                    d.status !== "superseded",
                );
                return (
                  <article className="ws-panel" key={key}>
                    <h4>{documentTitles[kind]}</h4>
                    <span className="ws-source">Wajib</span>
                    <p>
                      {docs.length
                        ? `${docs.length} berkas tersimpan`
                        : "Belum diunggah"}
                    </p>
                    <small>
                      {kind === "salary"
                        ? "3 bulan terakhir"
                        : kind === "statement"
                          ? "6 bulan terakhir atau sesuai kebijakan lead"
                          : "Bukti sesuai pekerjaan nasabah"}
                    </small>
                    <button
                      className="btn btn-outline"
                      onClick={() => setSelected(selected === key ? null : key)}
                    >
                      {selected === key
                        ? "Tutup"
                        : docs.length
                          ? "Lihat / tambah dokumen"
                          : "Unggah dokumen"}
                    </button>
                  </article>
                );
              })}
            </div>
            {selected?.startsWith(owner + ":") && (
              <FinancialDocuments
                hideStatementScoring
                key={selected}
                {...props}
                only={selected.split(":")[1]}
                ownerOnly={owner}
              />
            )}
          </section>
        );
      })}
      <BankStatementScoring {...props} />
      <p className="ws-muted">
        Satu unggahan dapat digunakan untuk RAC, program dan DBR. Status
        unggahan tidak berarti sudah terverifikasi.
      </p>
      <details>
        <summary>Dokumen lain & pengaturan verifikasi</summary>
        <FinancialDocuments hideStatementScoring {...props} />
      </details>
    </section>
  );
}
