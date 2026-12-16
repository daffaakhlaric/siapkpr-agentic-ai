"use client";
// Dokumen masuk (Agen pendamping): berkas WhatsApp yang menunggu admin, dengan dugaan agen dan buktinya.
// Tiga panel: daftar berkas | pratinjau | bacaan Jennie. Admin memilih dengan satu klik ("Terima dugaan") atau mengubah
// jenis, pemilik, dan periode dulu. Verifikasi dokumen tetap di tab Dokumen nasabah.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { agentApi } from "@/lib/v4/agent/client";
import { kindLabels, monthLabel, type DocKind } from "@/lib/v4/companion/document-router";
import { useAgent } from "./agent-pages";
import { openLeadFile } from "./wa-files";
import { Badge, Button, Card, Empty, Field, Fields, Input, Notice, QueryState, Select, TextLink, fmtWhen } from "./ui";

const KINDS = ["statement", "salary", "employment", "ktp", "kk", "nib", "npwp", "buku_nikah", "other"] as const;
const needsPeriod = (k: string) => k === "statement" || k === "salary";
const ext = (name: string) => (name.split(".").pop() ?? "").toLowerCase();
const isImage = (n: string) => ["jpg", "jpeg", "png", "webp"].includes(ext(n));
const isPdf = (n: string) => ext(n) === "pdf";
const score = (v: number) => v.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function monthsBetween(from: string, to: string): string[] {
  if (!/^\d{4}-\d{2}$/.test(from)) return [];
  const end = /^\d{4}-\d{2}$/.test(to) ? to : from;
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number);
  for (let i = 0; i < 12; i++) {
    const cur = `${y}-${String(m).padStart(2, "0")}`;
    out.push(cur);
    if (cur >= end) break;
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

export function DocQueueItem({ it, onDone }: { it: any; onDone: () => void }) {
  const [kind, setKind] = useState<string>(it.kind ?? "statement");
  const [owner, setOwner] = useState<string>(it.owner ?? "borrower");
  const [from, setFrom] = useState<string>(it.periods?.[0] ?? "");
  const [to, setTo] = useState<string>(it.periods?.length > 1 ? it.periods.at(-1) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const periods = needsPeriod(kind) ? monthsBetween(from, to) : [];
  const run = async (input: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await agentApi(input, "POST");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const suggestion = it.kind ? `${kindLabels[it.kind as DocKind]}${it.periods?.length ? " " + it.periods.map(monthLabel).join(", ") : ""}` : null;
  const waiting = it.state === "menunggu_jawaban";
  const conf = it.confidence ?? 0;
  return (
    <li className="bk-doc-item">
      <div className="bk-dq-reading">
        <span className="bk-dq-eyebrow">Jennie membaca</span>
        <h2>{suggestion ? `${suggestion}?` : "Jenis berkas belum diketahui"}</h2>
        <small>{it.name}</small>
        <table className="bk-dq-fields">
          <thead><tr><th>Isian</th><th>Dugaan</th></tr></thead>
          <tbody>
            <tr><td>Jenis</td><td><b>{it.kind ? kindLabels[it.kind as DocKind] : "—"}</b></td></tr>
            <tr><td>Pemilik</td><td><b>{it.owner === "co_borrower" ? "Pasangan" : it.owner ? "Pemohon" : "—"}</b></td></tr>
            {needsPeriod(it.kind ?? "") && <tr><td>Periode</td><td><b>{it.periods?.length ? it.periods.map(monthLabel).join(", ") : "Belum terbaca"}</b></td></tr>}
            <tr><td>Keyakinan</td><td><b className={"bk-mono " + (conf >= 0.85 ? "ok" : "low")}>{score(conf)}</b></td></tr>
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <TextLink href={`/leads/${it.lead_id}?tab=documents`}>{it.name}</TextLink>
        <span className="bk-sub">{fmtWhen(it.created_at)} · {it.file}</span>
        <Badge tone={waiting ? "blue" : "amber"}>{waiting ? "Menunggu jawaban nasabah" : "Perlu dipilih admin"}</Badge>
        {it.problem === "bukan_milik_nasabah" && <Badge tone="red">Nama tidak cocok</Badge>}
        {it.flags?.includes("keterangan_bertentangan") && <Badge tone="grey">Keterangan bertentangan dengan isi</Badge>}
      </div>
      <p className="bk-sub">
        {suggestion ? <>Dugaan agen: <b>{suggestion}</b> (keyakinan {Math.round(conf * 100)}%).</> : "Agen belum bisa menduga jenis berkas ini."}
        {waiting && " Nasabah sudah ditanya bulannya; bila tidak menjawab, pilih di bawah."}
      </p>
      <details open>
        <summary className="bk-sub">Bukti ({it.evidence?.length ?? 0})</summary>
        <ul className="bk-doc-evidence">{(it.evidence ?? []).map((e: string) => <li key={e}>{e}</li>)}</ul>
      </details>
      <Fields>
        <Field label="Jenis"><Select value={kind} placeholder={null as any} onChange={setKind} options={KINDS.map((k) => [k, kindLabels[k]] as [string, string])} /></Field>
        <Field label="Pemilik"><Select value={owner} placeholder={null as any} onChange={setOwner} options={[["borrower", "Pemohon"], ["co_borrower", "Pasangan"]]} /></Field>
        {needsPeriod(kind) && <Field label="Dari bulan"><Input type="month" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>}
        {needsPeriod(kind) && <Field label="Sampai bulan" help="Kosong = satu bulan"><Input type="month" value={to} onChange={(e) => setTo(e.target.value)} /></Field>}
      </Fields>
      {error && <Notice tone="error">{error}</Notice>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {it.kind && (!needsPeriod(it.kind) || it.periods?.length > 0) && it.has_file && (
          <Button size="sm" disabled={busy} onClick={() => run({ action: "doc-map", id: it.id, kind: it.kind, owner: it.owner ?? "borrower", periods: it.periods ?? [] })}>Terima dugaan</Button>
        )}
        <Button size="sm" variant="secondary" disabled={busy || !it.has_file || (needsPeriod(kind) && !periods.length)} onClick={() => run({ action: "doc-map", id: it.id, kind, owner, periods })}>Petakan sesuai pilihan</Button>
        {it.path && <Button size="sm" variant="ghost" onClick={() => openLeadFile(it.lead_id, it.path).catch((e) => alert(e.message))}>Lihat berkas</Button>}
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => run({ action: "doc-dismiss", id: it.id })}>Abaikan</Button>
      </div>
    </li>
  );
}

/** Pratinjau berkas lewat tautan sementara (akses tercatat di audit); hanya PDF dan gambar yang ditanam. */
function DocPreview({ it }: { it: any }) {
  const file: string = it.file ?? "";
  const embeddable = !!it.path && (isPdf(file) || isImage(file));
  const url = useQuery({ queryKey: ["doc-preview", it.lead_id, it.path], queryFn: () => api<{ url: string }>({ action: "document-url", lead_id: it.lead_id, path: it.path }, "POST"), enabled: embeddable, staleTime: 45_000, retry: false });
  return (
    <section className="bk-dq-preview" aria-label="Pratinjau berkas">
      <div className="bk-dq-previewhead">
        <span>Berkas dari WhatsApp · {file || "tanpa nama"}</span>
        {it.path && <Button size="sm" variant="ghost" onClick={() => openLeadFile(it.lead_id, it.path).catch((e) => alert(e.message))}>Buka di tab baru</Button>}
      </div>
      <div className="bk-dq-canvas">
        {!it.path ? <Empty title="Berkas belum tersimpan">Nasabah belum mengirim berkasnya sebagai lampiran.</Empty>
          : !embeddable ? <Empty title="Pratinjau tidak tersedia">Jenis berkas ini dibuka di tab baru.</Empty>
          : url.isLoading ? <span className="bk-sub">Menyiapkan pratinjau…</span>
          : url.error || !url.data ? <Empty title="Pratinjau gagal dimuat">Coba Buka di tab baru.</Empty>
          : isImage(file) ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={url.data.url} alt={file} />
          : <iframe src={url.data.url} title={file} />}
      </div>
    </section>
  );
}

const chipOf = (it: any): [string, "red" | "amber" | "blue" | "grey"] =>
  it.problem === "bukan_milik_nasabah" ? ["Pemilik tidak cocok", "red"]
  : it.state === "menunggu_jawaban" ? ["Menunggu jawaban", "blue"]
  : it.kind && needsPeriod(it.kind) && !it.periods?.length ? ["Bulan ragu", "amber"]
  : it.kind ? [`Keyakinan ${score(it.confidence ?? 0)}`, "amber"]
  : ["Jenis belum diketahui", "grey"];

export function DocQueue() {
  const q = useAgent({ resource: "docs" }, { refetchInterval: 30_000 });
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ["agent"] });
  const items: any[] = q.data?.items ?? [];
  const [sel, setSel] = useState<string | null>(null);
  // Setelah satu berkas selesai, berkas pertama yang tersisa terpilih.
  const current = items.find((x) => x.id === sel) ?? items[0] ?? null;
  useEffect(() => { if (current && current.id !== sel) setSel(current.id); }, [current, sel]);
  return (
    <div className="bk-dq">
      <QueryState q={q} />
      {q.data && !items.length && <Card title="Dokumen masuk"><Empty title="Tidak ada berkas yang menunggu">Berkas yang jenis dan periodenya jelas dipetakan otomatis dan langsung muncul di tab Dokumen nasabah.</Empty></Card>}
      {items.length > 0 && current && (
        <div className="bk-dq-grid">
          <aside className="bk-dq-list" aria-label="Berkas yang menunggu">
            <h2>Dokumen masuk</h2>
            <p className="bk-sub">{items.length} perlu Anda. Dokumen yang sudah dipetakan tetap diverifikasi petugas di tab Dokumen nasabah.</p>
            <ul>
              {items.map((it) => {
                const [chip, tone] = chipOf(it);
                const sug = it.kind ? `${kindLabels[it.kind as DocKind]}${it.periods?.length ? " · " + it.periods.map(monthLabel).join(", ") : needsPeriod(it.kind) ? " · bulan?" : ""}` : "Jenis belum diketahui";
                return (
                  <li key={it.id}>
                    <button type="button" className={"bk-dq-row" + (it.id === current.id ? " on" : "")} aria-current={it.id === current.id ? "true" : undefined} onClick={() => setSel(it.id)}>
                      <span className="bk-dq-ext">{(ext(it.file ?? "") || "file").toUpperCase().slice(0, 4)}</span>
                      <span className="bk-dq-main">
                        <span className="bk-dq-top"><b>{it.name}</b><small>{fmtWhen(it.created_at)}</small></span>
                        <span className="bk-dq-sug">{sug}</span>
                        <Badge tone={tone}>{chip}</Badge>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>
          <DocPreview it={current} />
          <aside className="bk-dq-panel" aria-label="Bacaan Jennie"><ul className="bk-doc-list"><DocQueueItem key={current.id} it={current} onDone={refresh} /></ul></aside>
        </div>
      )}
    </div>
  );
}
