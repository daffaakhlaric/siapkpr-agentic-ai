"use client";
import { useState } from "react";
import { State } from "@/lib/v4/engine";
import {
  declarationTitles,
  declarationTypes,
  DeclarationType,
  draftTemplates,
  requiredDeclarations,
} from "@/lib/v4/declarations";
import { api, upload } from "@/lib/v2/client";
import { v4Request } from "./journey";
import {SmartDocumentGenerator} from './smart-document-generator';
export function DeclarationPanel({
  leadId,
  name,
  state,
  role,
  reload,
  demo = false,
  actDemo,
}: {
  leadId: string;
  name: string;
  state: State;
  role: string;
  reload: () => void;
  demo?: boolean;
  actDemo?: (action: string, data: any) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [message, msg] = useState(""),
    [type, setType] = useState<DeclarationType>("accuracy"),
    [program, setProgram] = useState(""),
    [newInquiry, setNewInquiry] = useState(false),
    [fields, setFields] = useState<Record<string, string>>({
      name,
      identity_reference: "",
      purpose: "",
      city: "",
      date: new Date().toLocaleDateString("en-CA", {
        timeZone: "Asia/Jakarta",
      }),
      spouse_name: state.enrichment?.data.co_borrower.name || "",
      retention: "",
      recipients: "",
      expires: "",
      notes: "",
    }),
    [signer, setSigner] = useState(""),
    [signedDate, setSignedDate] = useState(""),
    [reason, setReason] = useState(""),
    [edit, setEdit] = useState(false),
    [template, setTemplate] = useState(draftTemplates()[0]);
  const admin = ["organization_admin", "super_admin"].includes(role),
    reviewer = admin || role === "finance",
    canWrite = role !== "auditor";
  async function act(action: string, data: any) {
    setBusy(true);
    try {
      if (demo) {
        await actDemo?.(action, data);
      } else
        await v4Request(leadId, {
          lead_id: leadId,
          expected: state.version,
          id: crypto.randomUUID(),
          action,
          data,
        });
      msg("Perubahan dokumen tersimpan.");
      reload();
    } catch (e) {
      msg(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function open(path: string, download = false) {
    setBusy(true);
    try {
      if (demo) {
        window.open(
          "/demo/bukti-sintetis.pdf",
          "_blank",
          "noopener,noreferrer",
        );
        return;
      }
      const r = await api(
        { action: "document-url", lead_id: leadId, path },
        "POST",
      );
      if (download) {
        const file = await fetch(r.url);
        if (!file.ok) throw new Error("Dokumen gagal diunduh");
        const url = URL.createObjectURL(await file.blob()),
          a = document.createElement("a");
        a.href = url;
        a.download = "Pernyataan-SiapKPR.pdf";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else window.open(r.url, "_blank", "noopener,noreferrer");
    } catch (e) {
      msg(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function signed(id: string, file: File) {
    if (!signer.trim() || !signedDate) {
      msg("Isi nama penanda tangan dan tanggal penandatanganan");
      return;
    }
    setBusy(true);
    try {
      const result = demo
        ? { path: "demo:signed-" + id }
        : await upload(file, leadId, "declaration-signed");
      await act("declaration-signed", {
        id,
        path: result.path,
        signer,
        signed_date: signedDate,
        hash: demo ? "a".repeat(64) : undefined,
      });
    } catch (e) {
      msg(String(e));
    } finally {
      setBusy(false);
    }
  }
  const statusNames: Record<string, string> = {
    draft: "Draf",
    generated: "PDF dibuat",
    awaiting_signature: "Menunggu tanda tangan",
    signed: "Berkas tanda tangan diterima",
    verified: "Terverifikasi manual",
    rejected: "Perlu revisi",
    superseded: "Digantikan",
  };
  return (
    <section className="v4-journey">
      <h2>Dokumen & Pernyataan Nasabah</h2>
      <p>
        Naskah bawaan adalah draf untuk review legal/compliance. Nama yang
        diketik atau checkbox bukan tanda tangan digital. Unggah dokumen yang
        benar-benar ditandatangani untuk proses manual.
      </p>
      {message && <p role="status">{message}</p>}
      <p>
        Dokumen dasar:{" "}
        {requiredDeclarations(state)
          .map((t) => declarationTitles[t])
          .join(" · ")}
      </p>
      <SmartDocumentGenerator leadId={leadId} name={name} state={state} role={role} reload={reload} demo={demo} actDemo={actDemo}/>
      <details><summary>Dokumen khusus / form manual lama</summary><div className="v4-card">
        <h3>Buat dokumen baru</h3>
        <div className="sp-grid">
          <label>
            Jenis dokumen
            <select
              value={type}
              onChange={(e) => setType(e.target.value as DeclarationType)}
            >
              {declarationTypes.map((t) => (
                <option key={t} value={t}>
                  {declarationTitles[t]}
                </option>
              ))}
            </select>
          </label>
          {["saving", "recovery"].includes(type) && (
            <label>
              Program terkait
              <select
                value={program}
                onChange={(e) => setProgram(e.target.value)}
              >
                <option value="">Pilih program</option>
                {state.programs
                  .filter(
                    (p) => p.kind === (type === "saving" ? "saving" : "debt"),
                  )
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.kind === "saving" ? p.terms.property : "Recovery"} ·{" "}
                      {p.id.slice(0, 8)} · {p.status}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {[
            ["name", "Nama nasabah"],
            ["identity_reference", "Referensi identitas / NIK"],
            ["purpose", "Tujuan & cakupan"],
            ["city", "Kota"],
            ["date", "Tanggal dokumen"],
            ...(type === "joint" ? [["spouse_name", "Nama pasangan"]] : []),
            ...(["processing", "credit", "joint"].includes(type)
              ? [
                  ["retention", "Ketentuan retensi yang ditinjau"],
                  ["recipients", "Penerima data yang diizinkan"],
                  ["expires", "Persetujuan berlaku sampai"],
                ]
              : []),
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type={["date", "expires"].includes(key) ? "date" : "text"}
                value={fields[key] || ""}
                onChange={(e) =>
                  setFields({ ...fields, [key]: e.target.value })
                }
              />
            </label>
          ))}
        </div>
        {type === "joint" && (
          <label>
            <input
              type="checkbox"
              checked={fields.credit_access === "true"}
              onChange={(e) =>
                setFields({
                  ...fields,
                  credit_access: String(e.target.checked),
                })
              }
            />
            Cakupan dokumen mencakup akses riwayat kredit pasangan yang sudah
            tersedia.
          </label>
        )}
        {type === "credit" && (
          <label>
            <input
              type="checkbox"
              checked={newInquiry}
              onChange={(e) => setNewInquiry(e.target.checked)}
            />
            Dokumen ini diperlukan untuk pemeriksaan kredit baru. Tidak
            menjalankan BI otomatis.
          </label>
        )}
        <button
          className="btn btn-primary"
          disabled={busy || !canWrite}
          onClick={() =>
            act("declaration-create", {
              type,
              program: program || undefined,
              fields,
              new_inquiry: newInquiry,
            })
          }
        >
          Simpan draf dokumen
        </button>
      </div>
      </details><div className="sp-grid">
        {state.declarations?.map((d) => (
          <article className="v4-card" key={d.id}>
            <span className="v2-kicker">{declarationTitles[d.type]}</span>
            <h3>{d.template.title}</h3>
            <p>
              {d.template.version} ·{" "}
              {new Date(d.created_at).toLocaleDateString("id-ID")}
            </p>
            <b>{statusNames[d.status]}</b>
            {d.status==='generated'&&<p>{d.content_reviewed_by?'Isi dokumen direview — siap diminta tanda tangan':'Siap untuk review isi dokumen'}</p>}
            <p>
              {d.template.legal_approved
                ? "Template direview: " + d.template.review_reference
                : "Template belum disetujui legal"}
            </p>
            {d.program && <small>Program {d.program}</small>}
            <div className="v2-button-row">
              {d.status==='generated'&&d.template.legal_approved&&!d.content_reviewed_by&&<button className="btn btn-outline" disabled={busy||!reviewer} onClick={()=>act('declaration-review',{id:d.id})}>Setujui isi dokumen</button>}
              {d.status === "draft" && (
                <button
                  className="btn btn-primary"
                  disabled={busy || !canWrite}
                  onClick={() =>
                    act(
                      demo ? "declaration-generated" : "declaration-generate",
                      demo
                        ? {
                            id: d.id,
                            path: "demo:generated-" + d.id,
                            hash: "b".repeat(64),
                          }
                        : { id: d.id },
                    )
                  }
                >
                  Buat PDF
                </button>
              )}
              {d.generated_path && (
                <>
                  <button
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => open(d.generated_path!)}
                  >
                    Pratinjau
                  </button>
                  <button
                    className="btn btn-outline"
                    disabled={busy}
                    onClick={() => open(d.generated_path!, true)}
                  >
                    Unduh PDF
                  </button>
                </>
              )}
              {d.status === "generated" && (
                <button
                  className="btn btn-outline"
                  disabled={busy || !canWrite}
                  onClick={() =>
                    act("declaration-request-signature", { id: d.id })
                  }
                >
                  Minta tanda tangan (catat internal)
                </button>
              )}
            </div>
            {["generated", "awaiting_signature", "rejected"].includes(
              d.status,
            ) && (
              <fieldset disabled={busy || !canWrite}>
                <legend>Dokumen bertanda tangan manual</legend>
                <label>
                  Nama penanda tangan
                  <input
                    value={signer}
                    onChange={(e) => setSigner(e.target.value)}
                  />
                </label>
                <label>
                  Tanggal penandatanganan
                  <input
                    type="date"
                    value={signedDate}
                    onChange={(e) => setSignedDate(e.target.value)}
                  />
                </label>
                <label>
                  Unggah berkas ditandatangani
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    onChange={(e) => {
                      if (e.target.files?.[0])
                        void signed(d.id, e.target.files[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
              </fieldset>
            )}
            {d.signed_path && (
              <>
                <button
                  className="v2-link"
                  onClick={() => open(d.signed_path!)}
                >
                  Buka berkas tanda tangan
                </button>
                <p>
                  Penanda tangan: {d.signer} · {d.signed_date}
                </p>
              </>
            )}
            {d.status === "signed" && reviewer && (
              <>
                <button
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => act("declaration-verify", { id: d.id })}
                >
                  Verifikasi berkas & penanda tangan
                </button>
                <label>
                  Alasan permintaan revisi
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
                <button
                  className="btn btn-outline"
                  disabled={busy || reason.length < 5}
                  onClick={() =>
                    act("declaration-reject", { id: d.id, reason })
                  }
                >
                  Minta revisi
                </button>
              </>
            )}
            {d.status !== "superseded" && reviewer && (
              <button
                className="v2-link"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Tandai dokumen ini digantikan? Riwayat dan berkas tetap disimpan.",
                    )
                  )
                    void act("declaration-supersede", { id: d.id });
                }}
              >
                Tandai digantikan
              </button>
            )}
            {d.rejection && <p>{d.rejection}</p>}
            <details>
              <summary>Hash & riwayat versi</summary>
              <code className="declaration-hash">
                PDF: {d.generated_hash || "Belum dibuat"}
                <br />
                Tanda tangan: {d.signed_hash || "Belum diunggah"}
              </code>
              {d.history.map((h, i) => (
                <p key={i}>
                  {h.at} · {h.action} · {h.actor}
                </p>
              ))}
            </details>
          </article>
        ))}
      </div>
      {admin && (
        <details
          className="v4-card"
          open={edit}
          onToggle={(e) => setEdit(e.currentTarget.open)}
        >
          <summary>Konfigurasi template & prasyarat aktivasi</summary>
          <p>
            Persetujuan template hanya boleh dicatat berdasarkan review
            legal/compliance yang nyata. Versi lama tidak diubah.
          </p>
          <label>
            Template
            <select
              value={template.type}
              onChange={(e) => {
                const type = e.target.value as DeclarationType;
                setTemplate(
                  [...(state.templates || draftTemplates())]
                    .reverse()
                    .find((t) => t.type === type)!,
                );
              }}
            >
              {declarationTypes.map((t) => (
                <option key={t} value={t}>
                  {declarationTitles[t]}
                </option>
              ))}
            </select>
          </label>
          <div className="sp-grid">
            <label>
              Versi baru
              <input
                value={template.version}
                onChange={(e) =>
                  setTemplate({ ...template, version: e.target.value })
                }
              />
            </label>
            <label>
              Judul
              <input
                value={template.title}
                onChange={(e) =>
                  setTemplate({ ...template, title: e.target.value })
                }
              />
            </label>
          </div>
          <label>
            Naskah (variabel tersedia: {"{{name}}, {{purpose}}, {{date}}"})
            <textarea
              rows={8}
              value={template.body}
              onChange={(e) =>
                setTemplate({ ...template, body: e.target.value })
              }
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={template.legal_approved}
              onChange={(e) =>
                setTemplate({ ...template, legal_approved: e.target.checked })
              }
            />
            Persetujuan legal/compliance telah diperoleh
          </label>
          <label>
            Referensi review legal/compliance
            <input
              value={template.review_reference || ""}
              onChange={(e) =>
                setTemplate({ ...template, review_reference: e.target.value })
              }
            />
          </label>
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              act("template-save", {
                ...template,
                review_reference: template.review_reference || "",
              })
            }
          >
            Simpan versi template
          </button>
          <button
            className="btn btn-outline"
            disabled={busy || demo}
            onClick={() => act("template-load", {})}
          >
            Muat template organisasi
          </button>
          <label>
            <input
              type="checkbox"
              checked={!!state.declaration_policy?.required_on_activation}
              onChange={(e) =>
                act("declaration-policy", {
                  required_on_activation: e.target.checked,
                })
              }
            />
            Wajibkan deklarasi terverifikasi dari template legal sebelum
            aktivasi program
          </label>
          <p>
            Jika kebijakan belum diaktifkan, persetujuan dokumen tidak
            diasumsikan ada. Kebijakan produksi harus ditinjau sebelum dipakai.
          </p>
        </details>
      )}
    </section>
  );
}
