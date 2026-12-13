"use client";
// Nasabah yang sudah ada di SkorPintar (admin SiapKPR). "Lanjutkan data" menyalin nasabah beserta hasil OCR KTP dan
// BI Checking yang sudah ada, lalu membuka form pengajuan supaya tinggal melengkapi nomor HP, rekening koran, dst.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, RefreshCw, Search } from "lucide-react";
import { api } from "@/lib/v2/client";
import { wizardHref } from "@/lib/v4/navigation";
import { Avatar, Badge, Button, Empty, Notice, Progress, QueryState, type Tone } from "./ui";

const cols = "minmax(220px,1.6fr) minmax(140px,1fr) 70px minmax(150px,.9fr) 110px";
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

  /** Klik baris: langsung ke detail (disalin dulu bila belum ada di SiapKPR). Tab mengikuti program yang sedang berjalan. */
  const go = (r: any, local: string | undefined, programs: string) => () => {
    if (busy !== null) return;
    if (!local) return void open(r, "detail");
    router.push(`/leads/${local}?tab=${programs ? (programs.startsWith("saving") ? "menabung" : "cicilan") : "bi"}`);
  };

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
                const programs: string = (local && r.internal.program) || "";
                const program = programs.split(", ").filter(Boolean).map((p) => programName[p.split(":")[0]] ?? p.split(":")[0]).join(", ");
                return (
                  <div key={r.lead_id} className="bk-row" style={{ gridTemplateColumns: cols, cursor: busy ? "progress" : "pointer" }} role="link" tabIndex={0} aria-label={`Buka detail ${nameOf(r)}`} onClick={go(r, local, programs)} onKeyDown={(e) => { if (e.key === "Enter") go(r, local, programs)(); }}>
                    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                      <Avatar text={nameOf(r).slice(0, 2).toUpperCase()} />
                      <div style={{ minWidth: 0 }}>
                        <b>{nameOf(r)}</b>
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
                    <div style={{ textAlign: "right", color: "var(--bk-muted)" }} aria-hidden="true">{busy === r.lead_id ? <small>Mengambil data…</small> : <ChevronRight size={18} />}</div>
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
