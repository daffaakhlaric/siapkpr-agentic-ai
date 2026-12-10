"use client";
// Berkas yang dikirim nasabah lewat WhatsApp (admin SiapKPR). Berkas sudah tersimpan di storage + v2_documents;
// di sini bisa diunduh dan dipetakan menjadi dokumen keuangan: jenis dan bulan (satu bulan atau rentang) dipastikan admin.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { agentApi } from "@/lib/v4/agent/client";
import type { State } from "@/lib/v4/engine";
import { documentKinds, documentTitles } from "@/lib/v4/financial-documents";
import { usePeriods } from "./bank-documents";
import { Badge, Button, Card, Field, Input, Notice, Select, fmtWhen } from "./ui";

type WaFile = { id: string; path: string; name: string; mime: string; size: number; category: string; created_at: string };
type Act = (action: string, body?: Record<string, unknown>) => Promise<unknown>;

/** Buka berkas lewat tautan sementara (60 detik), akses tercatat di audit. */
export async function openLeadFile(leadId: string, path: string) {
  const { url } = await api<{ url: string }>({ action: "document-url", lead_id: leadId, path }, "POST");
  window.open(url, "_blank", "noopener");
}

const size = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const monthName = (ym: string) => new Date(ym + "-01T00:00:00Z").toLocaleDateString("id-ID", { month: "short", year: "numeric", timeZone: "UTC" });
/** "Slip Gaji · Jun 2026" atau "Rekening Koran · Jun 2026 – Agu 2026 (3 bulan)". */
export function mappingLabel(d: { kind: string; month: string; periods?: string[] }) {
  const p = d.periods && d.periods.length > 1 ? d.periods : null;
  return `${documentTitles[d.kind] || d.kind} · ${p ? `${monthName(p[0])} – ${monthName(p[p.length - 1])} (${p.length} bulan)` : monthName(d.month)}`;
}
/** Jenis yang boleh satu file banyak bulan (sama dengan form unggah dokumen). */
const multiKinds = ["statement", "salary"];

export function WhatsAppFiles({ leadId, state, act, canWrite }: { leadId: string; state: State; act: Act; canWrite: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["agent", { resource: "files", lead_id: leadId }], queryFn: () => agentApi<{ files: WaFile[] }>({ resource: "files", lead_id: leadId }), retry: false });
  const [open, setOpen] = useState<string | null>(null);
  const [kind, setKind] = useState<string>("salary");
  const per = usePeriods();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  // Tabel agen belum ada (portal lain / belum migrasi): bagian ini tidak ditampilkan.
  if (q.isError || !q.data) return null;
  const files = q.data.files;
  const mapped = new Map((state.financial_documents || []).filter((d) => d.status !== "superseded").map((d) => [d.path, d] as const));
  const multi = multiKinds.includes(kind) && per.mode === "multi";

  async function register(f: WaFile) {
    setBusy(true);
    setMsg(null);
    try {
      const periods = multi ? per.periods ?? [] : null;
      if (periods && (!periods.length || periods.length > 12)) throw new Error("Pilih rentang bulan yang valid (maksimal 12 bulan).");
      const month = periods ? periods[periods.length - 1] : per.month;
      if (!MONTH.test(month)) throw new Error("Pilih bulan cakupan dulu.");
      if (kind === "statement" && f.mime !== "application/pdf") throw new Error("Rekening koran harus berupa PDF. Berkas ini foto/gambar: minta nasabah mengirim PDF dari internet banking, atau simpan sebagai jenis lain.");
      const saved: any = await act("financial-document-save", { kind, owner: "borrower", month, ...(periods ? { periods } : {}), path: f.path, name: f.name.slice(0, 200), metadata: {} });
      // Rekening koran PDF langsung dibaca mutasinya, sama seperti unggah lewat form.
      const doc = (saved?.state?.financial_documents || []).find((d: any) => d.path === f.path);
      if (kind === "statement" && f.mime === "application/pdf" && doc) await act("statement-extract", { document_id: doc.id }).catch(() => null);
      setMsg({ tone: "success", text: `${f.name} disimpan sebagai ${mappingLabel({ kind, month, ...(periods ? { periods } : {}) })}.` });
      setOpen(null);
      await qc.invalidateQueries({ queryKey: ["agent", { resource: "files", lead_id: leadId }] });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }
  async function download(path: string) {
    try {
      await openLeadFile(leadId, path);
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <Card title="Berkas dari WhatsApp" sub="Dikirim nasabah lewat chat. Unduh untuk diperiksa, lalu petakan jenis dan bulannya supaya dihitung di kelengkapan berkas.">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {!files.length ? (
        <span className="bk-sub">Belum ada berkas dari WhatsApp.</span>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table">
            <thead><tr><th>Berkas</th><th>Masuk</th><th>Dipetakan sebagai</th><th /></tr></thead>
            <tbody>
              {files.map((f) => {
                const doc = mapped.get(f.path);
                return (
                  <tr key={f.id}>
                    <td>{f.name}<small>{f.category === "payment_proof" ? "Bukti bayar" : "Berkas"} · {f.mime.replace("application/", "").replace("image/", "")} · {size(f.size)}</small></td>
                    <td>{fmtWhen(f.created_at)}</td>
                    <td>{doc ? <Badge tone="green">{mappingLabel(doc)}</Badge> : <Badge tone="grey">Belum dipetakan</Badge>}</td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <Button size="sm" variant="secondary" onClick={() => download(f.path)}>Unduh</Button>{" "}
                      {canWrite && !doc && f.category !== "payment_proof" && (
                        <Button size="sm" variant="ghost" onClick={() => setOpen(open === f.id ? null : f.id)}>Petakan dokumen</Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {open && (() => {
        const f = files.find((x) => x.id === open)!;
        return (
          <div className="bk-confirm">
            <b>{f.name}</b>
            <div className="bk-fields">
              <Field label="Jenis dokumen" help="Slip gaji, rekening koran, atau dokumen pendukung (surat keterangan kerja, KTP, NIB, dan lainnya)">
                <Select value={kind} onChange={setKind} placeholder={null} options={documentKinds.map((k) => [k, documentTitles[k] || k] as [string, string])} />
              </Field>
              {!multiKinds.includes(kind) && (
                <Field label="Bulan dokumen" help="Bulan terbit atau bulan yang dicakup dokumen">
                  <Input type="month" value={per.month} onChange={(e) => per.setMonth(e.target.value)} />
                </Field>
              )}
            </div>
            {/* Slip gaji dan rekening koran: satu bulan (mis. Juni) atau satu file banyak bulan (mis. Juni–Agustus). */}
            {multiKinds.includes(kind) && <div className="bk-fields">{per.picker}</div>}
            {kind === "statement" && f.mime !== "application/pdf" && (
              <Notice tone="warn">Rekening koran harus PDF agar mutasinya bisa dibaca. Berkas ini {f.mime.replace("image/", "").toUpperCase()}: minta nasabah mengirim PDF dari internet banking, atau simpan sebagai jenis lain.</Notice>
            )}
            <div style={{ display: "flex", gap: 8 }}>
              <Button size="sm" disabled={busy} onClick={() => register(f)}>{busy ? "Menyimpan…" : "Simpan pemetaan"}</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(null)}>Batal</Button>
            </div>
          </div>
        );
      })()}
    </Card>
  );
}
