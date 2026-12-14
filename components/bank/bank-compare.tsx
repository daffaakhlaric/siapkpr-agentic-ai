"use client";
// Layar periksa dokumen yang sederhana: dokumen asli di kiri, satu tabel hasil baca di kanan, satu keputusan di bawah.
// "Data sesuai" menjalankan urutan aksi engine yang sudah ada: simpan koreksi (bila ada), konfirmasi hasil baca,
// ajukan, lalu verifikasi (bila peran verifikator). Semua langkah tetap tercatat di riwayat dokumen.
import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, Maximize2, X } from "lucide-react";
import { api } from "@/lib/v2/client";
import type { State } from "@/lib/v4/engine";
import { bankStatementAssessment, statementRows, transactionCategories } from "@/lib/v4/bank-statements";
import { smartCategories } from "@/lib/v4/category-suggest";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { documentStatus, documentTitles, type FinancialDocument } from "@/lib/v4/financial-documents";
import { acceptDocument } from "@/lib/v4/document-accept";
import { Badge, Busy, Button, Card, Check, Empty, Input, MoneyInput, Notice, Select, fmtDate, fmtRp } from "./ui";

type Act = (action: string, data: any) => Promise<unknown>;
type Run = (fn: () => Promise<unknown>, ok: string) => Promise<void>;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const verifierRoles = ["organization_admin", "super_admin", "finance", "bank_admin"];
const cats = Object.entries(transactionCategories).filter(([k]) => k !== "unknown") as [string, string][];
const fieldLabel: Record<string, string> = { employee: "Nama", employer: "Pemberi kerja", position: "Jabatan", employee_status: "Status pekerjaan", start_date: "Mulai bekerja", base: "Gaji pokok", allowances: "Tunjangan", bonus: "Bonus", deductions: "Potongan", net: "Gaji bersih", payment_date: "Tanggal dibayar", bank: "Bank", account_last4: "4 digit rekening", opening: "Saldo awal", closing: "Saldo akhir", incoming: "Total masuk", outgoing: "Total keluar", nik_masked: "NIK (tersamar)", birth_date: "Tanggal lahir", address: "Alamat", family_head: "Kepala keluarga", kk_number_masked: "Nomor KK (tersamar)", member_count: "Jumlah anggota" };
const moneyKeys = new Set(["base", "allowances", "bonus", "deductions", "net", "opening", "closing", "incoming", "outgoing"]);
const dateKeys = new Set(["start_date", "payment_date", "birth_date"]);
const editable: Record<string, string[]> = {
  salary: ["employee", "employer", "base", "allowances", "deductions", "net", "payment_date"],
  employment: ["employee", "employer", "position", "employee_status", "start_date"],
  statement: ["bank", "employee", "account_last4", "opening", "closing", "incoming", "outgoing"],
};
/** Isian wajib sebelum verifikasi (sama dengan syarat engine). */
const required: Record<string, string[]> = { salary: ["employee", "employer", "net", "payment_date"], statement: ["bank", "employee", "opening", "closing", "incoming", "outgoing"] };
const empty = (v: unknown) => v === null || v === undefined || v === "";
/** Hasil baca otomatis per isian. Rekening koran: total dari ringkasan periode hasil baca mutasi terakhir. */
function autoValues(doc: FinancialDocument, state: State): Record<string, unknown> {
  const out: Record<string, unknown> = doc.kind === "statement" ? {} : { ...(doc.readout?.fields || {}) };
  if (doc.kind === "statement") {
    const run = (state.statement_runs || []).filter((r: any) => r.document_id === doc.id).at(-1) as any;
    const p: any[] = run?.periods || [];
    if (p.length) Object.assign(out, { opening: p[0].opening, closing: p.at(-1).closing, incoming: p.reduce((n, x) => n + x.credit, 0), outgoing: p.reduce((n, x) => n + x.debit, 0) });
  }
  if (doc.kind === "statement") for (const k of ["bank", "employee", "account_last4"] as const) if (doc.metadata[k]) out[k] = doc.metadata[k];
  return out;
}
const statusText: Record<string, [string, "grey" | "amber" | "green" | "red"]> = {
  uploaded: ["Belum diperiksa", "grey"], pending: ["Menunggu verifikator", "amber"], verified: ["Terverifikasi", "green"], rejected: ["Dikembalikan", "red"], expired: ["Kedaluwarsa", "red"], superseded: ["Digantikan", "grey"],
};
const show = (k: string, v: unknown) => (v === null || v === undefined || v === "" ? "—" : moneyKeys.has(k) && typeof v === "number" ? fmtRp(v) : dateKeys.has(k) ? fmtDate(String(v)) : String(v));

export function ComparePanel({ leadId, doc, state, act, role, onClose }: { leadId: string; doc: FinancialDocument; state: State; act: Act; role: string; onClose: () => void }) {
  const url = useQuery({ queryKey: ["v2", "document-url", doc.path], queryFn: () => api<{ url: string }>({ action: "document-url", lead_id: leadId, path: doc.path }, "POST"), staleTime: 240_000 });
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const run: Run = async (fn, ok) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ tone: "success", text: ok }); } catch (e) { setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) }); } finally { setBusy(false); }
  };
  const keys = editable[doc.kind] || [];
  const auto = autoValues(doc, state);
  const [form, setForm] = useState<Record<string, any>>(() => Object.fromEntries(keys.map((k) => [k, (doc.metadata as any)[k] ?? auto[k] ?? (k === "employee" && doc.kind === "statement" ? ((initialEnrichment(state) as any)[doc.owner]?.name || null) : null)])));
  const missing = (required[doc.kind] || []).filter((k) => empty(form[k]));
  const dirty = keys.some((k) => (form[k] ?? null) !== ((doc.metadata as any)[k] ?? null));
  const st = documentStatus(doc, today());
  const canWrite = role !== "auditor" && !["verified", "superseded"].includes(st);
  const viewer = useRef<HTMLDivElement>(null);
  const isImage = /\.(png|jpe?g)$/i.test(doc.name);
  const [label, tone] = statusText[st] || [st, "grey"];
  return (
    <Card title={`Periksa ${documentTitles[doc.kind] || doc.kind}`} sub={`${doc.owner === "borrower" ? "Debitur" : "Pasangan"} · ${doc.name}`} action={<span style={{ display: "flex", gap: 8, alignItems: "center" }}><Badge tone={tone}>{label}</Badge><Button variant="ghost" size="sm" onClick={onClose}><X size={14} /> Tutup</Button></span>}>
      <div className="bk-compare">
        <div className="bk-compare-doc" ref={viewer}>
          {url.data?.url ? (
            <>
              {isImage ? <img src={url.data.url} alt={`Dokumen asli ${doc.name}`} /> : <iframe src={url.data.url} title={`Dokumen asli ${doc.name}`} />}
              <a className="bk-sub" href={url.data.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={12} /> Buka di tab baru</a>
              <button type="button" className="bk-sub" onClick={() => viewer.current?.requestFullscreen?.().catch(() => null)} style={{ background: "none", border: 0, padding: 0, cursor: "pointer", display: "inline-flex", gap: 4, alignItems: "center", color: "inherit", font: "inherit" }}><Maximize2 size={12} /> Layar penuh</button>
            </>
          ) : url.isError ? <Notice tone="error">Dokumen asli gagal dibuka.</Notice> : <span className="bk-sub">Memuat dokumen asli…</span>}
        </div>
        <div className="bk-compare-data">
          <FieldTable doc={doc} keys={keys} auto={auto} form={form} setForm={setForm} canWrite={canWrite} />
          {doc.kind === "statement" && <StatementTable doc={doc} state={state} act={act} canWrite={canWrite} busy={busy} run={run} />}
        </div>
      </div>
      <Busy on={busy} label="Memproses dokumen, mohon tunggu…" />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Decision doc={doc} keys={keys} form={form} dirty={dirty} missing={missing} act={act} role={role} busy={busy} run={run} />
      {doc.kind === "statement" && verifierRoles.includes(role) && <StatementReview key={(state.statement_revisions || []).length} doc={doc} state={state} act={act} busy={busy} run={run} />}
    </Card>
  );
}

/** Satu tabel: data, hasil baca otomatis, nilai yang dipakai (bisa dikoreksi langsung di sel). */
function FieldTable({ doc, keys, auto: read, form, setForm, canWrite }: { doc: FinancialDocument; keys: string[]; auto: Record<string, unknown>; form: Record<string, any>; setForm: (f: Record<string, any>) => void; canWrite: boolean }) {
  const need = required[doc.kind] || [];
  // Isian hasil baca yang tidak disimpan ulang dari layar ini (mis. KTP dari OCR): tampil saja.
  const info = Object.keys(read).filter((k) => !keys.includes(k));
  if (!keys.length && !info.length) return <Empty title="Tidak ada isian untuk dicocokkan">Dokumen ini disimpan sebagai pendukung.</Empty>;
  return (
    <div className="bk-table-wrap">
      <table className="bk-table bk-check-table">
        <thead><tr><th>Data</th><th>Hasil baca</th><th>Dipakai</th></tr></thead>
        <tbody>
          {keys.map((k) => {
            const auto = read[k];
            const changed = auto !== undefined && auto !== null && (form[k] ?? null) !== auto;
            const lack = need.includes(k) && empty(form[k]);
            return (
              <tr key={k} className={lack ? "warn" : undefined}>
                <td><b>{fieldLabel[k] || k}</b>{need.includes(k) && <small>wajib</small>}</td>
                <td className="bk-muted">{show(k, auto)}</td>
                <td>
                  {!canWrite ? show(k, form[k]) : moneyKeys.has(k) ? <MoneyInput value={form[k]} onChange={(v) => setForm({ ...form, [k]: v })} />
                    : <Input type={dateKeys.has(k) ? "date" : "text"} value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value || null })} />}
                  {changed && <small>dikoreksi petugas</small>}
                </td>
              </tr>
            );
          })}
          {info.map((k) => (
            <tr key={k}><td><b>{fieldLabel[k] || k}</b></td><td className="bk-muted">{show(k, read[k])}</td><td>{show(k, read[k])}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Mutasi rekening koran: satu tabel, kategori bisa dipilih per baris. */
function StatementTable({ doc, state, act, canWrite, busy, run }: { doc: FinancialDocument; state: State; act: Act; canWrite: boolean; busy: boolean; run: Run }) {
  const rows = useMemo(() => statementRows(state, doc.owner).filter((r) => r.run.document_id === doc.id).sort((a, b) => a.value.date.localeCompare(b.value.date) || a.value.page - b.value.page || a.value.line - b.value.line), [state, doc]);
  const holder = String((doc.metadata as any).employee || (initialEnrichment(state) as any)[doc.owner]?.name || "");
  const smart = useMemo(() => smartCategories(statementRows(state, doc.owner).map((x) => ({ key: x.run.id + "|" + x.value.id, ...x.value })), holder), [state, doc.owner, holder]);
  const unknown = rows.filter((r) => r.value.category === "unknown").length;
  if (!rows.length) return <div style={{ marginTop: 14 }}><Empty title="Mutasi belum terbaca">Mutasi dibaca otomatis dari PDF. Foto atau pindaian tidak bisa dibaca; unggah PDF dari internet banking.</Empty></div>;
  return (
    <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <b>Mutasi ({rows.length})</b>
        {unknown ? <Badge tone="amber">{unknown} tanpa kategori</Badge> : <Badge tone="green">Semua berkategori</Badge>}
        {canWrite && unknown > 0 && <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => act("statement-accept-suggestions", { document_id: doc.id }), `${unknown} kategori saran diterima dan tercatat atas nama Anda.`)} style={{ marginLeft: "auto" }}>Pakai semua saran kategori</Button>}
      </div>
      <div className="bk-table-wrap" style={{ maxHeight: 460, overflow: "auto" }}>
        <table className="bk-table bk-check-table">
          <thead><tr><th>Tanggal</th><th>Keterangan</th><th className="num">Masuk</th><th className="num">Keluar</th><th>Kategori</th></tr></thead>
          <tbody>
            {rows.map((r) => {
              const t = r.value, sug = t.category === "unknown" ? smart.get(r.run.id + "|" + t.id) || "other" : null;
              return (
                <tr key={r.run.id + t.id} className={sug ? "warn" : undefined}>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDate(t.date)}</td>
                  <td style={{ maxWidth: 240 }}>{t.description}</td>
                  <td className="num">{t.direction === "credit" ? fmtRp(t.amount) : ""}</td>
                  <td className="num">{t.direction === "debit" ? fmtRp(t.amount) : ""}</td>
                  <td style={{ minWidth: 170 }}>
                    {canWrite ? (
                      <Select value={t.category === "unknown" ? "" : t.category} placeholder={sug ? `Saran: ${(transactionCategories as any)[sug]}` : "Pilih"} options={cats} disabled={busy}
                        onChange={(v) => v && run(() => act("statement-correct", { run_id: r.run.id, transaction_id: t.id, value: { ...t, category: v }, reason: "Dikoreksi petugas saat memeriksa dokumen" }), "Kategori disimpan.")} />
                    ) : <span>{(transactionCategories as any)[t.category]}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Satu keputusan: "Data sesuai" (simpan koreksi, konfirmasi, ajukan, verifikasi bila berwenang) atau "Tidak sesuai" (kembalikan). */
function Decision({ doc, keys, form, dirty, missing, act, role, busy, run }: { doc: FinancialDocument; keys: string[]; form: Record<string, any>; dirty: boolean; missing: string[]; act: Act; role: string; busy: boolean; run: Run }) {
  const st = documentStatus(doc, today());
  const verifier = verifierRoles.includes(role);
  const [rejecting, setRejecting] = useState(false), [reason, setReason] = useState("");
  if (role === "auditor" || ["verified", "superseded", "expired"].includes(st)) return null;
  if (st === "pending" && !verifier) return <div className="bk-decision"><span className="bk-sub grow">Sudah diajukan. Menunggu verifikator.</span></div>;
  const accept = () => acceptDocument(doc, { keys, form, dirty, verifier }, act);
  async function reject() {
    if (doc.status !== "pending") await act("financial-document-submit", { id: doc.id });
    await act("financial-document-reject", { id: doc.id, reason });
  }
  return (
    <div className="bk-decision">
      {doc.reason && st === "rejected" && <span className="bk-sub" style={{ color: "var(--bk-red-700)" }}>Dikembalikan: {doc.reason}</span>}
      {missing.length ? <span className="bk-sub grow">Belum terisi: {missing.map((k) => fieldLabel[k] || k).join(", ")}. Boleh dilengkapi dari dokumen asli, tidak menghalangi verifikasi.</span> : <span className="bk-sub grow">Cocokkan tabel dengan dokumen asli, koreksi sel yang salah, lalu pilih.</span>}
      {rejecting ? (
        <>
          <div style={{ width: 260 }}><Input autoFocus placeholder="Alasan (min. 5 huruf)" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setRejecting(false)}>Batal</Button>
          <Button variant="danger" size="sm" disabled={busy || reason.trim().length < 5} onClick={() => run(reject, "Dokumen dikembalikan untuk koreksi.")}>Kembalikan</Button>
        </>
      ) : (
        <>
          {verifier && st !== "rejected" && <Button variant="secondary" size="sm" disabled={busy} onClick={() => setRejecting(true)}>Tidak sesuai</Button>}
          <Button size="sm" disabled={busy} onClick={() => run(accept, verifier ? "Data sesuai. Dokumen terverifikasi." : "Data sesuai. Dokumen diajukan ke verifikator.")}>{verifier ? "Data sesuai, verifikasi" : "Data sesuai, ajukan"}</Button>
        </>
      )}
    </div>
  );
}

/** Review rekening koran untuk skor resmi (aksi statement-score). Dilipat agar layar periksa tetap ringkas. */
function StatementReview({ doc, state, act, busy, run }: { doc: FinancialDocument; state: State; act: Act; busy: boolean; run: Run }) {
  const rows = statementRows(state, doc.owner).filter((r) => r.run.document_id === doc.id);
  const unknown = rows.filter((r) => r.value.category === "unknown").length;
  const income = rows.filter((r) => r.value.direction === "credit" && r.value.category === "income").reduce((n, r) => n + r.value.amount, 0);
  const months = new Set(rows.map((r) => r.value.date.slice(0, 7))).size || 1;
  const last = [...(state.statement_reviews || [])].reverse().find((r) => r.owner === doc.owner);
  const a = bankStatementAssessment(state, doc.owner, today());
  const stale = !!last && (last.revision_count !== a.revisionCount || JSON.stringify([...last.run_ids].sort()) !== JSON.stringify(a.runIds));
  const [bonus, setBonus] = useState<string>(last?.bonus || "none");
  const [base, setBase] = useState<number | null>(last?.annual_base ?? (income ? Math.round((income / months) * 12) : null));
  const [annualBonus, setAnnualBonus] = useState<number | null>(last?.annual_bonus ?? 0);
  const [coverage, setCoverage] = useState(!!last?.coverage_confirmed);
  const [savings, setSavings] = useState(last?.savings_evidence || "");
  if (!rows.length) return null;
  return (
    <details className="bk-review" open={stale}>
      <summary>
        Review untuk skor resmi rekening koran{" "}
        {stale ? <Badge tone="amber">Perlu disimpan ulang</Badge> : last ? <Badge tone="green">Tersimpan {fmtDate(last.at)}</Badge> : <Badge tone="grey">Belum</Badge>}
      </summary>
      <div className="bk-table-wrap">
        <table className="bk-table bk-check-table">
          <tbody>
            <tr><td><b>Pola bonus</b></td><td><Select value={bonus} onChange={setBonus} placeholder={null} options={[["regular", "Rutin"], ["irregular", "Tidak rutin"], ["none", "Tidak ada bonus"]]} /></td></tr>
            <tr><td><b>Penghasilan dasar per tahun</b><small>awal: gaji terbaca × 12</small></td><td><MoneyInput value={base} onChange={setBase} /></td></tr>
            <tr><td><b>Bonus per tahun</b></td><td><MoneyInput value={annualBonus} onChange={setAnnualBonus} /></td></tr>
            <tr><td><b>Bukti tujuan tabungan</b><small>boleh kosong</small></td><td><Input value={savings} onChange={(e) => setSavings(e.target.value)} /></td></tr>
          </tbody>
        </table>
      </div>
      <Check checked={coverage} onChange={setCoverage}>Mutasi enam bulan lengkap dan sudah saya cocokkan dengan dokumen asli.</Check>
      {unknown > 0 && <Notice tone="warn">Masih ada {unknown} transaksi tanpa kategori. Skor resmi butuh semua transaksi berkategori.</Notice>}
      <div><Button size="sm" disabled={busy || !coverage} onClick={() => run(() => act("statement-score", { owner: doc.owner, bonus, annual_base: base, annual_bonus: annualBonus ?? 0, savings_evidence: savings, coverage_confirmed: coverage, evidence: "Mutasi dicocokkan petugas dengan dokumen asli di layar periksa dokumen." }), "Review rekening koran disimpan.")}>Simpan review</Button></div>
    </details>
  );
}
