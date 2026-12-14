"use client";
// Dokumen nasabah untuk halaman bank: unggah, hasil baca otomatis (OCR SkorPintar untuk KTP, teks PDF untuk lainnya),
// konfirmasi petugas, ajukan review, verifikasi/tolak. Memakai aksi server yang sama; tampilan memakai design system ./ui.
import { useEffect, useRef, useState } from "react";
import { upload } from "@/lib/v2/client";
import type { State } from "@/lib/v4/engine";
import { coverageChoices, coverageMonths, defaultDocumentPolicy, documentStatus, documentTitles, expectedMonths, type FinancialDocument } from "@/lib/v4/financial-documents";
import { isReadableKind } from "@/lib/v4/document-reading";
import { STATEMENT_PARSER_ID } from "@/lib/v4/statement-parser";
import { ComparePanel } from "./bank-compare";
import { DOCUMENT_EXTRACTOR_REVISION } from "@/lib/v4/document-extract";
import { kindLabels, monthLabel } from "@/lib/v4/companion/document-router";
import { suggestDocument, type DocSuggestion } from "./doc-suggest";
import { Badge, Busy, Button, Card, Dropzone, Empty, Field, Input, Notice, Segmented, Select, type Tone } from "./ui";

type Act = (action: string, data: any) => Promise<unknown>;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const thisMonth = () => today().slice(0, 7);
const statusInfo: Record<string, [string, Tone]> = {
  uploaded: ["Diunggah", "grey"],
  pending: ["Menunggu verifikasi", "amber"],
  verified: ["Terverifikasi", "green"],
  rejected: ["Perlu koreksi", "red"],
  expired: ["Kedaluwarsa", "red"],
  superseded: ["Digantikan", "grey"],
};
const fieldLabel: Record<string, string> = { employee: "Nama", employer: "Pemberi kerja", position: "Jabatan", employee_status: "Status pekerjaan", start_date: "Mulai bekerja", base: "Gaji pokok", allowances: "Tunjangan", bonus: "Bonus", deductions: "Potongan", net: "Gaji bersih", payment_date: "Tanggal dibayar", nik_masked: "NIK (tersamar)", birth_date: "Tanggal lahir", address: "Alamat", family_head: "Kepala keluarga", kk_number_masked: "Nomor KK (tersamar)", member_count: "Jumlah anggota" };


function useRunner() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function run(fn: () => Promise<unknown>, ok?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ tone: "success", text: ok });
      return true;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, msg, run };
}
const accepts = (kind: string) => (kind === "statement" ? "application/pdf,image/jpeg,image/png" : "application/pdf,image/jpeg,image/png");
/** Daftar bulan dari..sampai (inklusif), maks 12. */
export function monthRange(from: string, to: string) {
  if (!/^\d{4}-\d{2}$/.test(from) || !/^\d{4}-\d{2}$/.test(to)) return [];
  let [y, m] = from.split("-").map(Number);
  const end = to.split("-").map(Number);
  const out: string[] = [];
  while ((y < end[0] || (y === end[0] && m <= end[1])) && out.length < 13) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}
const shiftMonth = (ym: string, n: number) => { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
/** Pilihan cakupan: satu bulan per file, atau satu file banyak bulan (rentang). */
function PeriodPicker({ mode, setMode, month, setMonth, from, setFrom, to, setTo }: { mode: "single" | "multi"; setMode: (m: "single" | "multi") => void; month: string; setMonth: (v: string) => void; from: string; setFrom: (v: string) => void; to: string; setTo: (v: string) => void }) {
  const n = monthRange(from, to).length;
  return (
    <>
      <Field label="Cara unggah" full>
        <Segmented block label="Cara unggah" value={mode} onChange={setMode} options={[["single", "Satu file per bulan"], ["multi", "Satu file banyak bulan"]]} />
      </Field>
      {mode === "single" ? (
        <Field label="Bulan cakupan" help="Pilih bulan sebelum mengunggah"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
      ) : (
        <>
          <Field label="Dari bulan"><Input type="month" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Sampai bulan" help={n > 12 ? "Maksimal 12 bulan per file" : n ? `${n} bulan dalam satu file` : "Rentang belum valid"}><Input type="month" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </>
      )}
    </>
  );
}
export function usePeriods() {
  const [mode, setMode] = useState<"single" | "multi">("single");
  const [month, setMonth] = useState(thisMonth());
  const [from, setFrom] = useState(shiftMonth(thisMonth(), -6));
  const [to, setTo] = useState(shiftMonth(thisMonth(), -1));
  const periods = mode === "multi" ? monthRange(from, to) : null;
  const picker = <PeriodPicker mode={mode} setMode={setMode} month={month} setMonth={setMonth} from={from} setFrom={setFrom} to={to} setTo={setTo} />;
  /** Isi bulan dari saran: satu bulan atau rentang. */
  const apply = (ps: string[]) => {
    if (!ps.length) return;
    if (ps.length === 1) { setMode("single"); setMonth(ps[0]); }
    else { setMode("multi"); setFrom(ps[0]); setTo(ps[ps.length - 1]); }
  };
  return { mode, month, setMonth, periods, picker, apply };
}
/** Pilihan kelengkapan dokumen: 3, 6, atau 12 bulan, terpisah untuk rekening koran dan slip gaji. Disimpan sebagai kebijakan dokumen lead. */
export function CoveragePicker({ state, role, act }: { state: State; role: string; act: Act }) {
  const { busy, msg, run } = useRunner();
  const cov = coverageMonths(state);
  const canSet = ["organization_admin", "super_admin", "bank_admin"].includes(role);
  const set = (patch: { statement_months?: number; salary_months?: number }) =>
    run(() => act("document-policy", { ...(state.document_policy || defaultDocumentPolicy), ...patch }));
  const options = coverageChoices.map((n) => [String(n), n + " bulan"] as [string, string]);
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div className="bk-fields">
        <Field label="Kelengkapan rekening koran" help={canSet ? "Bulan terakhir yang wajib terunggah" : "Hanya admin yang bisa mengubah"}>
          <Segmented block label="Kelengkapan rekening koran" value={String(cov.statement)} onChange={(v) => canSet && !busy && set({ statement_months: Number(v) })} options={options} />
        </Field>
        <Field label="Kelengkapan slip gaji" help={canSet ? "Bulan terakhir yang wajib terunggah" : "Hanya admin yang bisa mengubah"}>
          <Segmented block label="Kelengkapan slip gaji" value={String(cov.salary)} onChange={(v) => canSet && !busy && set({ salary_months: Number(v) })} options={options} />
        </Field>
      </div>
      {cov.statement !== 6 && <span className="bk-sub">Skor resmi rekening koran memakai enam bulan penuh terakhir (rumus belum mendukung {cov.statement} bulan). Pilihan ini hanya mengubah syarat kelengkapan dokumen.</span>}
      <Busy on={busy} label="Menyimpan kelengkapan…" />
      {msg?.tone === "error" && <Notice tone="error">{msg.text}</Notice>}
    </div>
  );
}
const coverLabel = (d: FinancialDocument) => !["statement", "salary"].includes(d.kind) ? "-" : (d.periods && d.periods.length > 1 ? `${d.periods[0]} s.d. ${d.periods[d.periods.length - 1]} (${d.periods.length} bulan)` : d.month);
async function uploadAndSave(act: Act, leadId: string, file: File, kind: string, owner: string, month: string, periods?: string[] | null) {
  if (periods) {
    if (!periods.length) throw new Error("Pilih rentang bulan yang valid.");
    if (periods.length > 12) throw new Error("Satu file maksimal mencakup 12 bulan.");
  }
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error("Berkas maksimal 10 MB.");
  if (!["application/pdf", "image/png", "image/jpeg"].includes(file.type)) throw new Error("Gunakan PDF, JPG, atau PNG.");
  if (!periods && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Pilih bulan cakupan dulu.");
  const r = await upload(file, leadId, "financial-" + kind);
  const saved: any = await act("financial-document-save", { kind, owner, month: periods ? periods[periods.length - 1] : month, ...(periods ? { periods } : {}), path: r.path, name: file.name, metadata: {} });
  // Rekening koran PDF: langsung baca mutasinya. Gagal baca tidak membatalkan unggah; pesannya diteruskan ke petugas.
  if (kind === "statement" && file.type === "application/pdf") {
    const doc = (saved?.state?.financial_documents || []).find((d: any) => d.path === r.path);
    if (doc) await readStatement(act, doc.id);
  }
}
/** Baca mutasi rekening koran dari lapisan teks PDF. PDF pindaian atau terkunci menghasilkan pesan jelas. */
async function readStatement(act: Act, id: string) {
  try { await act("statement-extract", { document_id: id }); }
  catch (e) { throw new Error(`Rekening koran tersimpan, tetapi mutasinya belum terbaca: ${e instanceof Error ? e.message : String(e)}`); }
}

/** Ringkasan hasil baca satu dokumen untuk sel tabel. */
function readCell(doc: FinancialDocument, reading: boolean, error: string | null, tx: { rows: number; unrecognized: number } | null): [string, Tone, string?] {
  if (reading) return ["Sedang dibaca…", "blue"];
  if (error) return ["Gagal dibaca", "red", error];
  if (doc.kind === "statement") {
    if (!/\.pdf$/i.test(doc.name)) return ["Tidak bisa dibaca", "grey", "Foto/pindaian: unggah PDF dari internet banking."];
    if (!tx) return ["Menunggu dibaca", "grey"];
    return tx.rows ? [tx.rows + " transaksi", "green", tx.unrecognized ? tx.unrecognized + " baris belum dikenali" : undefined] : ["0 transaksi dikenali", "amber", "Format bank ini belum dikenali."];
  }
  if (!isReadableKind(doc.kind)) return ["Pendukung", "grey"];
  const r = doc.readout;
  if (!r) return [doc.kind === "ktp" || /\.pdf$/i.test(doc.name) ? "Menunggu dibaca" : "Isi manual", "grey"];
  return r.status === "ok" ? ["Terbaca lengkap", "green"] : r.status === "partial" ? ["Terbaca sebagian", "amber", r.missing.length ? "Kurang: " + r.missing.map((m) => fieldLabel[m] || m).join(", ") : undefined] : ["Isi manual", "grey"];
}

/** Baca otomatis dokumen yang belum terbaca, satu per satu, sekali per sesi: rekening koran tanpa hasil (atau 0 transaksi
 * dengan pembaca lama) dan dokumen lain yang hasil bacanya belum lengkap. Pembacaan teks PDF lokal dan gratis. */
export type AutoRead = { errors: Record<string, string>; current: string | null };
export function useAutoRead(state: State, role: string, act: Act, busy: boolean, enabled = true): AutoRead {
  const tried = useRef(new Set<string>());
  const running = useRef(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || role === "auditor" || busy || running.current) return;
    const runs = (state.statement_runs || []) as any[];
    const next = (state.financial_documents || []).find((d) => {
      if (tried.current.has(d.id) || ["superseded", "verified"].includes(d.status)) return false;
      if (d.kind === "statement") {
        if (!/\.pdf$/i.test(d.name)) return false;
        const last = runs.filter((r) => r.document_id === d.id).at(-1);
        // Baca ulang sekali bila pengurai sudah diperbarui dan hasil lama kosong atau belum cocok. Hasil OCR (id berakhiran +ocr) tidak diulang otomatis: lambat.
        const weak = !!last && (!d.metadata.bank || !(last.original || []).length || (last.unrecognized || []).length > 0 || (last.periods || []).some((p: any) => p.reconciled !== true));
        return !last || (weak && String(last.parser).split("+")[0] !== STATEMENT_PARSER_ID && !String(last.parser).includes("+ocr"));
      }
      // Baca ulang tidak boleh mengubah status review: hanya dokumen yang belum diajukan atau dikembalikan.
      if (!isReadableKind(d.kind) || !["uploaded", "rejected"].includes(d.status)) return false;
      if (!d.readout) return d.kind === "ktp" || /\.pdf$/i.test(d.name);
      // Sudah pernah dibaca: ulang sekali saja bila pembaca teks PDF diperbarui sejak itu. Foto/pindaian tidak akan berubah.
      return d.readout.source === "pdf_text" && /\.pdf$/i.test(d.name) && d.readout.at < DOCUMENT_EXTRACTOR_REVISION;
    });
    if (!next) return;
    tried.current.add(next.id);
    running.current = true;
    setCurrent(next.id);
    (next.kind === "statement" ? act("statement-extract", { document_id: next.id }) : act("financial-document-read", { id: next.id }))
      .catch((e) => {
        const text = e instanceof Error ? e.message : String(e);
        // Dokumen yang sudah punya hasil baca dan tidak ada pengurai baru: tidak ada yang perlu dibaca ulang, bukan kegagalan.
        if (/sudah diekstrak/i.test(text) && runs.some((r) => r.document_id === next.id)) return;
        setErrors((x) => ({ ...x, [next.id]: /sudah diekstrak/i.test(text) ? "Isi file sama dengan rekening koran lain yang sudah dibaca; mutasinya memakai hasil dokumen itu." : `Gagal dibaca otomatis: ${text}` }));
      })
      .finally(() => { running.current = false; setCurrent(null); });
  }, [state, role, act, busy, errors, enabled, current]);
  return { errors, current };
}

/** Pengelola dokumen lengkap (tab Dokumen detail lead). */
export function DocumentManager({ leadId, state, role, act, readErrors: shared }: { leadId: string; state: State; role: string; act: Act; readErrors?: AutoRead }) {
  const { busy, msg, run } = useRunner();
  const [kind, setKind] = useState("salary"),
    [owner, setOwner] = useState<"borrower" | "co_borrower">("borrower");
  const per = usePeriods();
  const multiOk = kind === "statement" || kind === "salary";
  /** Berkas yang isinya sudah dibaca: isian terisi dari isi berkas, petugas mengonfirmasi sebelum menyimpan. */
  const [pending, setPending] = useState<{ file: File; s: DocSuggestion } | null>(null);
  const docs = (state.financial_documents || []).filter((d) => d.status !== "superseded").sort((a, b) => b.created_at.localeCompare(a.created_at));
  // Bila halaman induk sudah membaca otomatis (detail lead), jangan jalankan pembaca kedua.
  const own = useAutoRead(state, role, act, busy, !shared);
  const auto = shared || own;
  const readErrors = auto.errors;
  const [compare, setCompare] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  /** Baca ulang semua dokumen yang belum diverifikasi dari file yang sudah diunggah (tanpa unggah ulang): mutasi dengan pengurai dan aturan kategori terbaru. */
  async function rereadAll() {
    const todo = docs.filter((d) => d.status !== "verified" && (d.kind === "statement" ? /\.pdf$/i.test(d.name) : isReadableKind(d.kind) && d.kind !== "ktp"));
    let failed = 0;
    for (let i = 0; i < todo.length; i++) {
      const d = todo[i];
      setProgress(`Membaca ulang ${i + 1} dari ${todo.length}: ${documentTitles[d.kind] || d.kind} ${coverLabel(d)}…`);
      try { await (d.kind === "statement" ? act("statement-extract", { document_id: d.id, reread: true }) : act("financial-document-read", { id: d.id })); } catch { failed++; }
    }
    setProgress("");
    if (failed) throw new Error(`${failed} dari ${todo.length} dokumen gagal dibaca ulang.`);
  }
  const compareDoc = docs.find((d) => d.id === compare) || null;
  return (
    <>
    <Card title="Unggah dokumen" sub="Dokumen dibaca otomatis setelah diunggah. Unggah tidak memotong token.">
      <div className="bk-fields">
        <Field label="Jenis dokumen">
          <Select value={kind} onChange={setKind} placeholder={null} options={Object.entries(documentTitles).filter(([k]) => !["repayment", "kk"].includes(k))} />
        </Field>
        {/* Bulan cakupan hanya untuk rekening koran dan slip gaji; dokumen lain (KTP, SKK, NIB, dll.) tidak punya bulan. */}
        {multiOk && per.picker}
        <Field label="Pemilik">
          <Segmented label="Pemilik dokumen" value={owner} onChange={setOwner} options={[["borrower", "Debitur"], ["co_borrower", "Pasangan"]]} />
        </Field>
      </div>
      {multiOk && <CoveragePicker state={state} role={role} act={act} />}
      <Dropzone title={`Unggah ${documentTitles[kind] || "dokumen"}`} hint="PDF, JPG, atau PNG, maksimal 10 MB. Unggah tidak memotong token." accept={accepts(kind)} disabled={busy || role === "auditor"} onFile={(f) => run(async () => {
        // PDF dibaca isinya dulu (hanya admin SiapKPR; selain itu null dan alurnya tetap seperti semula).
        const s = f.type === "application/pdf" ? await suggestDocument(leadId, f) : null;
        if (s?.kind) {
          setKind(s.kind);
          if (s.owner) setOwner(s.owner);
          per.apply(s.periods);
          setPending({ file: f, s });
          return;
        }
        await uploadAndSave(act, leadId, f, kind, owner, per.month, multiOk ? per.periods : null);
      }, "Dokumen tersimpan dan dibaca otomatis.")} />
      {pending && (
        <Notice tone={pending.s.warning ? "warn" : "info"}>
          <b>Isi berkas terbaca sebagai {pending.s.kind ? kindLabels[pending.s.kind] : "dokumen"}{pending.s.periods.length ? " " + (pending.s.periods.length === 1 ? monthLabel(pending.s.periods[0]) : `${monthLabel(pending.s.periods[0])} sampai ${monthLabel(pending.s.periods[pending.s.periods.length - 1])}`) : ""}</b> (keyakinan {Math.round(pending.s.confidence * 100)}%). Isian di atas sudah disesuaikan; periksa, ubah bila perlu, lalu simpan.
          {pending.s.warning && <> <b>Perhatian:</b> {pending.s.warning}</>}
          <details><summary className="bk-sub">Bukti pembacaan</summary><ul>{pending.s.evidence.map((e) => <li key={e}>{e}</li>)}</ul></details>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <Button size="sm" disabled={busy} onClick={() => run(async () => { const f = pending.file; setPending(null); await uploadAndSave(act, leadId, f, kind, owner, per.month, multiOk ? per.periods : null); }, "Dokumen tersimpan dan dibaca otomatis.")}>Simpan dengan isian ini</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPending(null)}>Batal</Button>
          </div>
        </Notice>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {docs.length > 0 && role !== "auditor" && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <Button variant="secondary" size="sm" disabled={busy || !!progress} onClick={() => run(rereadAll, "Semua dokumen selesai dibaca ulang.")}>Baca ulang semua dokumen</Button>
          <span className="bk-sub">{progress || "Membaca ulang dari file yang sudah diunggah dengan pembaca dan aturan kategori terbaru. Tidak perlu unggah ulang."}</span>
        </div>
      )}
    </Card>
    <Card title="Periksa dokumen" sub="Pilih dokumen di kiri, lalu cocokkan hasil baca dengan dokumen asli di kanan dan verifikasi.">
      {docs.length === 0 ? (
        <Empty title="Belum ada dokumen" />
      ) : (
        <div className={"bk-docsplit" + (compareDoc ? " reviewing" : "")}>
          {compareDoc && (() => { const i = docs.findIndex((d) => d.id === compareDoc.id); return (
            <div className="bk-docsplit-bar">
              <Button size="sm" variant="secondary" onClick={() => setCompare(null)}>← Semua dokumen</Button>
              <Button size="sm" variant="secondary" disabled={i <= 0} onClick={() => setCompare(docs[i - 1].id)}>‹ Sebelumnya</Button>
              <Button size="sm" variant="secondary" disabled={i < 0 || i >= docs.length - 1} onClick={() => setCompare(docs[i + 1].id)}>Berikutnya ›</Button>
              <span className="bk-sub">Dokumen {i + 1} dari {docs.length} · dokumen asli ditampilkan lebar di kiri, hasil baca di kanan</span>
            </div>); })()}
          <div className="bk-docsplit-list bk-table-wrap">
            <table className="bk-table bk-check-table">
              <thead><tr><th>Dokumen</th><th>Hasil baca / status</th><th /></tr></thead>
              <tbody>
                {docs.map((d) => {
                  const r = (state.statement_runs || []).filter((x: any) => x.document_id === d.id).at(-1) as any;
                  const tx = r ? { rows: (r.original || []).length + (r.resolved_rows || []).length, unrecognized: (r.unrecognized || []).length } : null;
                  const [readLabel, readTone, readNote] = readCell(d, auto.current === d.id, readErrors[d.id] || null, tx);
                  const st = documentStatus(d, today());
                  const [label, tone] = statusInfo[st] || [st, "grey"];
                  const open = compare === d.id;
                  const per = coverLabel(d);
                  return (
                    <tr key={d.id} className={open ? "active" : undefined}>
                      <td><b>{documentTitles[d.kind] || d.kind}</b><small>{d.name}</small><small>{d.owner === "borrower" ? "Debitur" : "Pasangan"}{per && per !== "-" ? " · " + per : ""}</small></td>
                      <td><Badge tone={readTone}>{readLabel}</Badge> <Badge tone={tone}>{label}</Badge>{readNote && <small>{readNote}</small>}{d.reason && st === "rejected" && <small>{d.reason}</small>}</td>
                      <td className="num"><Button variant={open ? "primary" : "secondary"} size="sm" onClick={() => setCompare(open ? null : d.id)}>{open ? "Tutup" : "Periksa"}</Button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="bk-docsplit-view">
            {compareDoc ? <ComparePanel key={compareDoc.id} leadId={leadId} doc={compareDoc} state={state} act={act} role={role} onClose={() => setCompare(null)} /> : <div className="bk-docsplit-empty">Pilih dokumen di kiri, lalu klik Periksa untuk membandingkan hasil baca dengan dokumen asli.</div>}
          </div>
        </div>
      )}
    </Card>
    </>
  );
}

/** Langkah 6: unggah rekening koran per pemilik dan bulan. */
export function StatementUploader({ leadId, state, act, owner, onOwner }: { leadId: string; state: State; act: Act; owner: "borrower" | "co_borrower"; onOwner: (o: "borrower" | "co_borrower") => void }) {
  const { busy, msg, run } = useRunner();
  const per = usePeriods();
  const docs = (state.financial_documents || []).filter((d) => d.kind === "statement" && d.owner === owner && d.status !== "superseded").sort((a, b) => b.month.localeCompare(a.month));
  const months = new Set(docs.flatMap((d) => d.periods?.length ? d.periods : [d.month]));
  const verified = docs.filter((d) => documentStatus(d, today()) === "verified").length;
  const need = coverageMonths(state).statement, wanted = expectedMonths(today(), need), lacking = wanted.filter((m) => !months.has(m));
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <CoveragePicker state={state} role="bank_admin" act={act} />
      <div className="bk-fields">
        <Field label="Pemilik rekening">
          <Segmented block label="Pemilik rekening" value={owner} onChange={onOwner} options={[["borrower", "Debitur"], ["co_borrower", "Pasangan"]]} />
        </Field>
        {per.picker}
      </div>
      <Dropzone title={per.mode === "multi" ? `Unggah rekening koran (${per.periods?.length || 0} bulan dalam satu file)` : "Unggah rekening koran"} hint="PDF, JPG, atau PNG, maksimal 10 MB" accept={accepts("statement")} disabled={busy} onFile={(f) => run(() => uploadAndSave(act, leadId, f, "statement", owner, per.month, per.periods), f.type === "application/pdf" ? "Rekening koran tersimpan dan mutasinya dibaca. Cek jumlah transaksi di bawah." : "Rekening koran tersimpan. Foto/pindaian tidak bisa dibaca otomatis; unggah PDF dari internet banking.")} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {docs.length > 0 && (
        <ul className="bk-list">
          {docs.map((d) => {
            const st = documentStatus(d, today());
            return (
              <li key={d.id}>
                <span className={"bk-dot sm " + (st === "verified" ? "ok" : "review")} />
                <span className="grow">{owner === "borrower" ? "Debitur" : "Pasangan"} · <span className="bk-mono">{coverLabel(d)}</span></span>
                <span className="end">{(statusInfo[st] || [st])[0]}</span>
              </li>
            );
          })}
        </ul>
      )}
      <span className="bk-sub">{wanted.length - lacking.length} dari {need} bulan terunggah{lacking.length ? " (kurang: " + lacking.join(", ") + ")" : ""} · {verified} dokumen terverifikasi · pemilik: {owner === "borrower" ? "Debitur" : "Pasangan"}</span>
    </div>
  );
}

/** Dokumen pendukung ringkas (slip gaji, surat keterangan kerja, atau NIB dan bukti penghasilan usaha). */
export function SupportingDocs({ leadId, state, act, business, owner = "borrower" }: { leadId: string; state: State; act: Act; business: boolean; owner?: "borrower" | "co_borrower" }) {
  const { busy, msg, run } = useRunner();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<string | null>(null);
  const per = usePeriods();
  // Slip gaji dan surat keterangan kerja selalu tersedia (kelengkapan slip gaji tetap dihitung). Pemilik usaha menambah NIB dan bukti penghasilan usaha.
  const kinds: [string, string][] = [["salary", "Slip gaji"], ["employment", "Surat keterangan kerja"], ...(business ? ([["nib", "NIB usaha"], ["income", "Bukti penghasilan usaha"]] as [string, string][]) : [])];
  const docs = state.financial_documents || [];
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f && pending) void run(() => uploadAndSave(act, leadId, f, pending, owner, per.month, pending === "salary" ? per.periods : null), "Dokumen tersimpan dan dibaca otomatis."); }} />
      <div className="bk-fields"><span className="bk-sub full">Slip gaji: satu file per bulan boleh diunggah berulang (satu per bulan), atau satu file gabungan banyak bulan.</span>{per.picker}</div>
      <ul className="bk-list">
        {kinds.map(([k, l]) => {
          const list = docs.filter((x) => x.kind === k && x.owner === owner && x.status !== "superseded").sort((x, y) => x.month.localeCompare(y.month));
          const multi = k === "salary" || k === "income";
          const covered = new Set(list.flatMap((d) => d.periods || [d.month]));
          const need = k === "salary" ? coverageMonths(state).salary : 0;
          const lacking = need ? expectedMonths(today(), need).filter((m) => !covered.has(m)) : [];
          return (
            <li key={k} style={{ alignItems: "flex-start" }}>
              <span className={"bk-dot sm " + (list.length && list.every((d) => documentStatus(d, today()) === "verified") && !lacking.length ? "ok" : list.length ? "review" : "")} style={{ marginTop: 6 }} />
              <span className="grow">
                {l}
                {!list.length && <small>belum ada</small>}
                {list.map((d) => <small key={d.id}>{(statusInfo[documentStatus(d, today())] || [d.status])[0]} · {coverLabel(d)} · {d.name}</small>)}
                {need > 0 && <small>{need - lacking.length} dari {need} bulan terunggah{lacking.length ? " (kurang: " + lacking.join(", ") + ")" : ""}</small>}
              </span>
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => { setPending(k); input.current?.click(); }}>{list.length ? (multi ? "Tambah" : "Ganti") : "Unggah"}</Button>
            </li>
          );
        })}
      </ul>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
    </div>
  );
}
