"use client";
// Dokumen masuk (Agen pendamping): berkas WhatsApp yang menunggu admin, dengan dugaan agen dan buktinya.
// Admin memilih dengan satu klik ("Terima dugaan") atau mengubah jenis, pemilik, dan periode dulu. Verifikasi dokumen tetap di tab Dokumen nasabah.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { agentApi } from "@/lib/v4/agent/client";
import { kindLabels, monthLabel, type DocKind } from "@/lib/v4/companion/document-router";
import { useAgent } from "./agent-pages";
import { openLeadFile } from "./wa-files";
import { Badge, Button, Card, Empty, Field, Fields, Input, Notice, QueryState, Select, TextLink, fmtWhen } from "./ui";

const KINDS = ["statement", "salary", "employment", "ktp", "kk", "nib", "other"] as const;
const needsPeriod = (k: string) => k === "statement" || k === "salary";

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
  return (
    <li className="bk-doc-item">
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <TextLink href={`/leads/${it.lead_id}?tab=documents`}>{it.name}</TextLink>
        <span className="bk-sub">{fmtWhen(it.created_at)} · {it.file}</span>
        <Badge tone={waiting ? "blue" : "amber"}>{waiting ? "Menunggu jawaban nasabah" : "Perlu dipilih admin"}</Badge>
        {it.problem === "bukan_milik_nasabah" && <Badge tone="red">Nama tidak cocok</Badge>}
        {it.flags?.includes("keterangan_bertentangan") && <Badge tone="grey">Keterangan bertentangan dengan isi</Badge>}
      </div>
      <p className="bk-sub">
        {suggestion ? <>Dugaan agen: <b>{suggestion}</b> (keyakinan {Math.round((it.confidence ?? 0) * 100)}%).</> : "Agen belum bisa menduga jenis berkas ini."}
        {waiting && " Nasabah sudah ditanya bulannya; bila tidak menjawab, pilih di bawah."}
      </p>
      <details>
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

export function DocQueue() {
  const q = useAgent({ resource: "docs" }, { refetchInterval: 30_000 });
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: ["agent"] });
  const items: any[] = q.data?.items ?? [];
  return (
    <Card title="Dokumen masuk" sub="Berkas dari WhatsApp yang belum bisa dipetakan otomatis. Dokumen yang sudah dipetakan tetap harus diverifikasi petugas di tab Dokumen nasabah.">
      <QueryState q={q} />
      {q.data && !items.length && <Empty title="Tidak ada berkas yang menunggu">Berkas yang jenis dan periodenya jelas dipetakan otomatis dan langsung muncul di tab Dokumen nasabah.</Empty>}
      {items.length > 0 && <ul className="bk-doc-list">{items.map((it) => <DocQueueItem key={it.id} it={it} onDone={refresh} />)}</ul>}
    </Card>
  );
}
