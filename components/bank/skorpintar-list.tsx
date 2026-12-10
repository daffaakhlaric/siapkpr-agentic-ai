"use client";
// Nasabah yang sudah ada di SkorPintar (admin SiapKPR). "Lanjutkan data" menyalin nasabah beserta hasil OCR KTP dan
// BI Checking yang sudah ada, lalu membuka form pengajuan supaya tinggal melengkapi nomor HP, rekening koran, dst.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Search } from "lucide-react";
import { api } from "@/lib/v2/client";
import { wizardHref } from "@/lib/v4/navigation";
import { Avatar, Badge, Button, Empty, Notice, Progress, QueryState, type Tone } from "./ui";

const cols = "minmax(220px,1.6fr) minmax(140px,1fr) 70px minmax(150px,.9fr) 280px";
const programName: Record<string, string> = { debt: "Pelunasan utang", saving: "Save to Own" };
const nameOf = (r: any) => r.borrower_name || r.customer_name || "Nama belum tersedia";
const kolOf = (r: any) => Number(String(r.kolektibilitas ?? "").replace(/^kol\s*/i, "")) || null;
const statusOf: Record<string, [string, Tone]> = {
  new: ["Baru", "grey"],
  bi_checking: ["BI Checking", "blue"],
  approved: ["Disetujui", "green"],
  rejected: ["Ditolak", "red"],
};

export function SkorPintarList() {
  const router = useRouter();
  const qc = useQueryClient();
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [busy, setBusy] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["v2", "provider-leads", page, false], queryFn: () => api<any>({ resource: "provider-leads", page: String(page), bi: "false" }) });
  const all: any[] = Array.isArray(q.data?.data) ? q.data.data : [];
  const term = search.trim().toLowerCase();
  const rows = all.filter((r) => !term || nameOf(r).toLowerCase().includes(term));
  const total: number | null = q.data?.pagination?.total ?? null;

  /** Salin nasabah beserta data yang sudah ada di SkorPintar, lalu buka detailnya atau wizard. */
  async function open(r: any, to: "detail" | "wizard") {
    setBusy(r.lead_id);
    setError(null);
    try {
      const { id, lifecycle_status } = await api<{ id: string; lifecycle_status: string | null }>({ action: "import-provider-lead", external_id: String(r.lead_id) }, "POST");
      const status = lifecycle_status || "";
      const checked = ["bi_completed", "published"].includes(status);
      // Data yang sudah ada di SkorPintar ikut disalin; kalau salah satu gagal, form tetap bisa diisi manual.
      await api({ action: "ocr-runs", lead_id: id }, "POST").catch(() => null);
      if (checked) await api({ action: "fetch-results", lead_id: id }, "POST").catch(() => null);
      await qc.invalidateQueries({ queryKey: ["v2"] });
      router.push(to === "detail" ? `/leads/${id}?tab=bi` : wizardHref(id, status));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  }

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <label className="bk-input" style={{ display: "flex", alignItems: "center", gap: 8, maxWidth: 320 }}>
          <Search size={15} />
          <input aria-label="Cari nama di halaman ini" placeholder="Cari nama di halaman ini" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} style={{ border: 0, outline: 0, flex: 1, font: "inherit", background: "none" }} />
        </label>
        <Button variant="secondary" size="sm" disabled={q.isFetching} onClick={() => void q.refetch()}><RefreshCw size={14} /> Muat ulang</Button>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      <QueryState q={q} />
      {q.data && !rows.length && <Empty title="Tidak ada nasabah">{term ? "Ubah pencarian atau pindah halaman." : "Akun SkorPintar belum punya nasabah."}</Empty>}
      {rows.length > 0 && (
        <div className="bk-table-wrap">
          <div style={{ minWidth: 820, display: "grid", gap: 10 }}>
            <div className="bk-rows-head" style={{ gridTemplateColumns: cols }}>
              <span>Nasabah</span><span>Status di SkorPintar</span><span>KOL</span><span>Data di SiapKPR</span><span />
            </div>
            <div className="bk-rows">
              {rows.map((r) => {
                const local: string | undefined = r.internal?.id;
                const percent: number = local ? r.internal.completeness ?? 0 : 0;
                const status = String(r.status || "");
                const [label, tone] = statusOf[status] ?? [status || "Belum diketahui", "grey" as Tone];
                const scored = !!local && !!r.internal.scored;
                const programs: string = (local && r.internal.program) || "";
                const program = programs.split(", ").filter(Boolean).map((p) => programName[p.split(":")[0]] ?? p.split(":")[0]).join(", ");
                return (
                  <div key={r.lead_id} className="bk-row" style={{ gridTemplateColumns: cols, cursor: "default" }}>
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      <Avatar text={nameOf(r).slice(0, 2).toUpperCase()} />
                      <div style={{ minWidth: 0 }}>
                        {local ? <Link href={`/leads/${local}?tab=bi`}><b>{nameOf(r)}</b></Link> : <b>{nameOf(r)}</b>}
                        <small>{r.sales_name || r.assigned_sales_name || "Belum ada PIC"}</small>
                      </div>
                    </div>
                    <div><Badge tone={tone}>{label}</Badge></div>
                    <div><b className="bk-mono">{kolOf(r) ?? "—"}</b></div>
                    <div>
                      {local ? (
                        <>
                          <Progress value={percent} />
                          <small>{program || `${percent}% terisi`}</small>
                        </>
                      ) : (
                        <small>Belum disalin</small>
                      )}
                    </div>
                    <div style={{ textAlign: "right" }}>
                      {program ? (
                        <Button size="sm" variant="secondary" href={`/leads/${local}?tab=${programs.startsWith("saving") ? "menabung" : "cicilan"}`}>Buka program</Button>
                      ) : scored ? (
                        <div style={{ display: "grid", gap: 6, justifyItems: "end" }}>
                          <Button size="sm" href={`/leads/${local}?tab=cicilan`}>Program pelunasan</Button>
                          <Button size="sm" variant="secondary" href={`/leads/${local}?tab=menabung`}>Save to Own</Button>
                        </div>
                      ) : (
                        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
                          {local ? (
                            <>
                              <Button size="sm" variant="secondary" href={`/leads/${local}?tab=bi`}>Lihat detail</Button>
                              <Button size="sm" href={wizardHref(local, r.internal.intake_status)}>Lanjutkan proses</Button>
                            </>
                          ) : (
                            <>
                              <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => open(r, "detail")}>Lihat detail</Button>
                              <Button size="sm" disabled={busy !== null} onClick={() => open(r, "wizard")}>{busy === r.lead_id ? "Mengambil data…" : "Lanjutkan proses"}</Button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <span className="bk-sub">Halaman {page}{total != null ? ` · ${total} nasabah di SkorPintar` : ""}</span>
        <div style={{ display: "flex", gap: 8 }}>
          <Button size="sm" variant="secondary" disabled={page === 1 || q.isFetching} onClick={() => setPage((p) => p - 1)}>Sebelumnya</Button>
          <Button size="sm" variant="secondary" disabled={q.isFetching || total == null || page * 10 >= total} onClick={() => setPage((p) => p + 1)}>Berikutnya</Button>
        </div>
      </div>
    </>
  );
}
