"use client";
// Dokumen dari WhatsApp (admin SiapKPR): semua berkas yang dikirim nasabah lewat WhatsApp, lintas nasabah.
// Hanya melihat dan membuka. Memetakan berkas tetap lewat alur yang sama di detail nasabah (tab Dokumen).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { agentApi } from "@/lib/v4/agent/client";
import { mappingLabel, openLeadFile } from "./wa-files";
import { ProofPage } from "./proof-page";
import { DocQueue } from "./doc-queue";
import { Badge, Button, Empty, Input, PageHeader, QueryState, Tabs, TextLink, fmtWhen } from "./ui";

export type WaFileRow = {
  id: string;
  lead_id: string;
  customer: string;
  path: string;
  name: string;
  mime: string;
  size: number;
  category: string;
  created_at: string;
  mapped: { kind: string; month: string; periods?: string[] } | null;
};
const tabs = [["perlu", "Perlu dipetakan"], ["semua", "Semua berkas"], ["belum", "Belum dipetakan"], ["bukti", "Bukti bayar"]] as const;
type Tab = (typeof tabs)[number][0];
const sizeText = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toLocaleString("id-ID", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const kindText = (m: string) => m.replace("application/", "").replace("image/", "").toUpperCase();

/** Berkas yang tampil di tab tertentu. Murni agar bisa dites. */
export function filterFiles(rows: WaFileRow[], tab: "semua" | "belum", term: string, from: string, to: string): WaFileRow[] {
  const t = term.trim().toLowerCase();
  return rows.filter((r) =>
    (tab === "semua" || (!r.mapped && r.category !== "payment_proof")) &&
    (!t || r.customer.toLowerCase().includes(t) || r.name.toLowerCase().includes(t)) &&
    (!from || r.created_at.slice(0, 10) >= from) &&
    (!to || r.created_at.slice(0, 10) <= to));
}

export function DocumentsPage() {
  const path = usePathname() || "";
  const router = useRouter();
  const params = useSearchParams();
  const fromQuery = params?.get("tab");
  const tab: Tab = (tabs.find((t) => t[0] === fromQuery)?.[0] as Tab | undefined) ?? (path.startsWith("/operations/proofs") ? "bukti" : "perlu");
  const [term, setTerm] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["agent", { resource: "files-all" }], queryFn: () => agentApi<{ files: WaFileRow[] }>({ resource: "files-all" }), enabled: tab === "semua" || tab === "belum", refetchInterval: 30_000 });
  const rows = q.data?.files ?? [];
  const shown = tab === "semua" || tab === "belum" ? filterFiles(rows, tab, term, from, to) : [];
  const queue = useQuery({ queryKey: ["agent", { resource: "docs" }], queryFn: () => agentApi<{ items: unknown[] }>({ resource: "docs" }), refetchInterval: 30_000 });
  const waiting = queue.data?.items?.length ?? 0;
  const unmapped = rows.filter((r) => !r.mapped && r.category !== "payment_proof").length;
  return (
    <div className="bk-page">
      <PageHeader title="Dokumen dari WhatsApp" desc="Semua berkas yang dikirim nasabah lewat WhatsApp. Buka untuk memeriksa; pemetaan jenis dan bulan dilakukan di tab Dokumen nasabah." />
      <Tabs items={tabs.map(([k, l]) => [k, k === "belum" && unmapped ? `${l} ${unmapped}` : k === "perlu" && waiting ? `${l} ${waiting}` : l] as const)} value={tab} onChange={(v) => router.replace(v === "perlu" ? "/operations/documents" : `/operations/documents?tab=${v}`)} />
      {tab === "perlu" ? (
        <DocQueue />
      ) : tab === "bukti" ? (
        <ProofPage />
      ) : (
        <>
          <div className="bk-doc-filters">
            <Input aria-label="Cari nasabah atau nama berkas" placeholder="Cari nasabah atau nama berkas" value={term} onChange={(e) => setTerm(e.target.value)} />
            <label>Dari <Input type="date" aria-label="Dari tanggal" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label>Sampai <Input type="date" aria-label="Sampai tanggal" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          {error && <p role="alert" className="bk-sub">{error}</p>}
          {!q.data ? (
            <QueryState q={q} />
          ) : !shown.length ? (
            <Empty title={rows.length ? "Tidak ada berkas yang cocok" : "Belum ada berkas"}>{rows.length ? "Ubah pencarian atau tanggal." : "Berkas muncul setelah nasabah mengirimnya lewat WhatsApp."}</Empty>
          ) : (
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>Nasabah</th><th>Berkas</th><th>Diterima</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.id}>
                      <td><TextLink href={`/leads/${r.lead_id}?tab=documents`}>{r.customer}</TextLink></td>
                      <td>{r.name}<small>{r.category === "payment_proof" ? "Bukti bayar" : "Berkas"} · {kindText(r.mime)} · {sizeText(r.size)}</small></td>
                      <td>{fmtWhen(r.created_at)}</td>
                      <td>{r.mapped ? <Badge tone="green">{mappingLabel(r.mapped)}</Badge> : r.category === "payment_proof" ? <Badge tone="blue">Bukti bayar</Badge> : <Badge tone="amber">Belum dipetakan</Badge>}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <Button size="sm" variant="secondary" onClick={() => openLeadFile(r.lead_id, r.path).catch((e) => setError(e instanceof Error ? e.message : String(e)))}>Buka</Button>{" "}
                        {!r.mapped && r.category !== "payment_proof" && <Button size="sm" variant="ghost" href={`/leads/${r.lead_id}?tab=documents`}>Petakan</Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
