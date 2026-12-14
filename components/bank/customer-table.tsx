"use client";
// Tabel Nasabah sesuai desain: tahap, SLIK, kelengkapan, penghasilan, penanganan, dan langkah berikutnya.
// Hanya tampilan: data dari resource agen "customer-table" (hanya baca) dan antrean bank yang sudah dipakai halaman ini.
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { agentApi } from "@/lib/v4/agent/client";
import type { CustomerTableRow } from "@/lib/v4/companion/customer-table";
import { useBankQueue } from "./bank-sidebar";
import { useBri } from "./bri-context";
import { inAnalisQueue } from "@/lib/v4/bri-ui";
import { StageTag } from "./inbox-page";
import { Avatar, Badge, Empty, Progress, QueryState, type Tone } from "./ui";

const PAGE = 25;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "N";
const jt = (v: number) => `Rp ${(Math.round(v / 1e5) / 10).toLocaleString("id-ID")} jt`;
type Filter = "all" | "attention" | "agent" | "nophone" | "kol";
const handlerChip = (h: CustomerTableRow["handler"]): [string, Tone] | null => (h === "agent" ? ["Jennie", "amber"] : h === "escalated" ? ["Perlu Anda", "red"] : h === "admin" ? ["Admin", "blue"] : null);

export function filterCustomers(rows: (CustomerTableRow & { kol: number | null })[], filter: Filter, term: string) {
  const t = term.trim().toLowerCase();
  return rows.filter((r) =>
    (filter === "all" || (filter === "attention" && r.handler === "escalated") || (filter === "agent" && r.handler === "agent") || (filter === "nophone" && !r.phone) || (filter === "kol" && (r.kol ?? 0) >= 3)) &&
    (!t || r.name.toLowerCase().includes(t) || (r.phone ?? "").includes(t) || (r.kpr?.app_no ?? "").toLowerCase().includes(t)));
}

export function CustomerTable({ externalCount }: { externalCount?: number }) {
  const router = useRouter();
  const table = useQuery({ queryKey: ["agent", { resource: "customer-table" }], queryFn: () => agentApi<{ rows: CustomerTableRow[] }>({ resource: "customer-table" }), refetchInterval: 60_000 });
  const queue = useBankQueue();
  const [filter, setFilter] = useState<Filter>("all"), [term, setTerm] = useState(""), [limit, setLimit] = useState(PAGE);
  const byId = useMemo(() => new Map((queue.data?.rows ?? []).map((r: any) => [r.id as string, r])), [queue.data]);
  const bri = useBri();
  // BRI: pengajuan portal yang belum disetujui ada di Meja Analis; setelah disetujui masuk ke sini.
  const all = useMemo(() => (table.data?.rows ?? []).filter((r) => !(bri && inAnalisQueue(r.kpr))).map((r) => ({ ...r, kol: (byId.get(r.lead_id)?.program?.kol ?? null) as number | null })), [table.data, byId, bri]);
  const count = (f: Filter) => filterCustomers(all, f, "").length;
  const shown = filterCustomers(all, filter, term);
  const filters: [Filter, string][] = [["all", "Semua"], ["attention", "Perlu Anda"], ["agent", "Ditangani Jennie"], ["nophone", "Belum ada nomor"], ["kol", "Kol 3-5"]];
  return (
    <div className="bk-ntable-wrap">
      {externalCount !== undefined && <span className="bk-sub">{all.length + externalCount} nasabah · {externalCount} dari SkorPintar, {all.length} di SiapKPR</span>}
      <div className="bk-ntable-tools">
        <div className="bk-ntable-filters" role="tablist" aria-label="Saring nasabah">
          {filters.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? "on" : ""} onClick={() => { setFilter(k); setLimit(PAGE); }}>{l} <span>{count(k)}</span></button>)}
        </div>
        <label className="bk-inbox-search"><Search size={16} aria-hidden="true" /><input aria-label="Cari nama atau 4 digit nomor" placeholder="Cari nama, nomor, NIK 4 digit, no. aplikasi" value={term} onChange={(e) => { setTerm(e.target.value); setLimit(PAGE); }} /></label>
      </div>
      <QueryState q={table} />
      {table.data && (!shown.length ? (
        <Empty title={all.length ? "Tidak ada nasabah yang cocok" : "Belum ada nasabah"}>{all.length ? "Ubah saringan atau pencarian." : "Ambil dari tab Dari SkorPintar atau buat pengajuan baru."}</Empty>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-ntable">
            <thead><tr><th>Nasabah</th><th>Tahap</th><th>SLIK</th><th>Kelengkapan</th><th>Penghasilan</th><th>Ditangani</th><th>Langkah berikutnya</th></tr></thead>
            <tbody>
              {shown.slice(0, limit).map((r) => {
                const q = byId.get(r.lead_id) as any, chip = handlerChip(r.handler);
                const href = q?.program?.reasonKind === "payment" ? `/leads/${r.lead_id}?tab=pembayaran` : q?.stage === "draft" ? `/leads/${r.lead_id}?tab=bi` : `/leads/${r.lead_id}`;
                const pct: number | null = q?.docs?.total ? q.docs.pct : null;
                return (
                  <tr key={r.lead_id} tabIndex={0} role="link" onClick={() => router.push(href)} onKeyDown={(e) => { if (e.key === "Enter") router.push(href); }}>
                    <td><span className="bk-ntable-who"><Avatar text={initials(r.name)} size="sm" /><span><b>{r.name}</b><small className={r.phone ? "bk-mono" : "none"}>{r.phone ?? "Belum ada nomor"}</small>{r.kpr && <small className="bk-mono">{r.kpr.app_no}{r.kpr.house ? ` · ${r.kpr.house}` : ""}</small>}</span></span></td>
                    <td><StageTag stage={r.stage} /></td>
                    <td>{r.kol === null ? <span className="bk-sub">—</span> : <Badge tone={r.kol >= 3 ? "red" : r.kol === 2 ? "amber" : "green"}>Kol {r.kol}</Badge>}</td>
                    <td>{pct === null ? <small className="bk-sub">{r.gaps ? `${r.gaps} berkas kurang` : "—"}</small> : <span className="bk-ntable-prog"><Progress value={pct} tone={pct >= 100 ? "green" : undefined} /><small>{q.docs.done} dari {q.docs.total} berkas</small></span>}</td>
                    <td>{r.salary === null ? <small className="bk-sub">Belum ada data</small> : <span className="bk-ntable-inc"><b className="bk-mono">{jt(r.salary)}</b><small>{r.salary_verified ? "terverifikasi" : "belum diverifikasi"}</small></span>}</td>
                    <td>{chip ? <Badge tone={chip[1]}>{chip[0]}</Badge> : <span className="bk-sub">—</span>}</td>
                    <td className="bk-ntable-next">{r.next ?? <span className="bk-sub">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
      {table.data && shown.length > 0 && (
        <div className="bk-ntable-foot">
          <span className="bk-sub">Menampilkan {Math.min(limit, shown.length)} dari {shown.length}</span>
          {shown.length > limit && <button type="button" className="bk-btn ghost sm" onClick={() => setLimit((n) => n + PAGE)}>Tampilkan {Math.min(PAGE, shown.length - limit)} lagi</button>}
        </div>
      )}
    </div>
  );
}
