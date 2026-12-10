"use client";
import { useState } from "react";
import Link from "next/link";
import {
  Plus,
  Search,
  RefreshCw,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
} from "lucide-react";
import { api, useRows } from "@/lib/v2/client";
import { Title, Status, Empty, useAction, Feedback } from "./common";
import { ProviderLeads } from "./provider-leads";
import { IntakeModal } from "./intake-modal";
import { PackageTag, useTokens } from "@/components/v4/check-package";
import { useQuery } from "@tanstack/react-query";
import { BankQueue } from "@/components/bank/bank-queue";
import { ProgramList } from "@/components/bank/program-pages";
import { BankApplicationForm } from "@/components/bank/bank-form";
import { isInternal, usesBankUi } from "@/lib/v2/portal";
import { Suspense } from "react";
import { packageCatalog, packageKeys } from "@/lib/v4/check-packages";
export function LeadList({initialAdd=false}:{initialAdd?:boolean} = {}) {
  const [internal, setInternal] = useState(false);
  const [adding,setAdding]=useState(initialAdd);
  const workspace = useQuery({ queryKey: ["v2", "workspace"], queryFn: () => api({ resource: "workspace" }) });
  // Peran Bank BTN memakai antrean pengajuan sesuai mockup.
  if (usesBankUi(workspace.data?.role))
    return initialAdd ? (
      <Suspense fallback={<div className="v2-skeleton" />}>
        <BankApplicationForm />
      </Suspense>
    ) : (
      isInternal(workspace.data?.role) ? <ProgramList /> : <BankQueue />
    );
  return (
    <>
      <div className="v2-button-row">
        <button
          className="btn btn-outline"
          onClick={() => setInternal(false)}
          aria-pressed={!internal}
        >
          Nasabah SkorPintar
        </button>
        <button
          className="btn btn-outline"
          onClick={() => setInternal(true)}
          aria-pressed={internal}
        >
          Draft & pembinaan internal
        </button>
      </div>
      <TokenStrip />
      {internal ? <InternalLeadList onAdd={()=>setAdding(true)} /> : <ProviderLeads onAdd={()=>setAdding(true)} />}
      {adding&&<IntakeModal onClose={()=>setAdding(false)}/>}
    </>
  );
}
/** Ringkasan saldo token di antrean (hanya organisasi bertoken). */
function TokenStrip() {
  const t = useTokens();
  if (!t.data?.metered) return null;
  return (
    <div className="pkg-balance" role="status">
      <span>SALDO TOKEN</span>
      <b>{t.data.balance.toLocaleString("id-ID")}</b>
      <span>dari {t.data.quota.toLocaleString("id-ID")} · terpakai {t.data.usage.used.toLocaleString("id-ID")} token · {t.data.label}</span>
      <span className="v2-small">{packageKeys.map((k) => `${packageCatalog[k].label} ${packageCatalog[k].tokens}`).join(" · ")} token. Satu paket per pengajuan, dipotong di awal.</span>
      <Link href="/operations/tokens" className="btn btn-outline">Lihat pemakaian</Link>
    </div>
  );
}
function InternalLeadList({onAdd}:{onAdd:()=>void}) {
  const [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [sales, setSales] = useState(""),
    [project, setProject] = useState(""),
    [page, setPage] = useState(1),
    [selection, setSelection] = useState<string[]>([]);
  const a = useAction(),
    projects = useRows("projects");
  const q = useRows("leads", undefined, {
    page: String(page),
    limit: "25",
    search,
    ...(status ? { intake_status: status } : {}),
    ...(project ? { project_id: project } : {}),
    ...(sales ? { assigned_sales: sales } : {}),
  });
  const rows = q.data?.rows || [];
  function exportSelected() {
    const selected = rows.filter((r) => selection.includes(r.id));
    const csv =
      "\uFEFF" +
      [
        "Nama,ID,Intake,Program,Journey",
        ...selected.map((r) =>
          [r.name, r.id, r.intake_status, r.program_status, r.journey_status]
            .map(
              (v) =>
                '"' +
                String(v)
                  .replace(/^[=+@-]/, "'")
                  .replaceAll('"', '""') +
                '"',
            )
            .join(","),
        ),
      ].join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = "siapkpr-leads.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }
  return (
    <>
      <Title
        title="Nasabah & Leads"
        description="Kelola intake, pembinaan finansial, dan langkah menuju kepemilikan rumah."
      >
        <button
          className="btn btn-outline"
          disabled={a.busy}
          onClick={() =>
            a.run(
              () => api({ action: "sync-leads" }, "POST"),
              "Sinkronisasi selesai; periksa jumlah dan kelengkapan data.",
            )
          }
        >
          <RefreshCw size={15} />
          Sinkronkan
        </button>
        <button className="btn btn-primary" onClick={onAdd}>
          <Plus size={16} />
          Tambah Lead
        </button>
      </Title>
      <Feedback a={a} />
      <section className="v2-panel">
        <div className="v2-toolbar">
          <div className="v2-search">
            <Search size={16} />
            <input
              aria-label="Cari lead"
              placeholder="Cari nama nasabah…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            aria-label="Status intake"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Semua status intake</option>
            {[
              "draft",
              "ocr_review",
              "ocr_confirmed",
              "bi_completed",
              "published",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select
            aria-label="Proyek"
            value={project}
            onChange={(e) => {
              setProject(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Semua proyek</option>
            {projects.data?.rows.map((p) => (
              <option key={p.id} value={p.external_id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            aria-label="Sales"
            placeholder="Nama sales"
            value={sales}
            onChange={(e) => {
              setSales(e.target.value);
              setPage(1);
            }}
          />
          {selection.length > 0 && (
            <button className="btn btn-outline" onClick={exportSelected}>
              <Download size={14} />
              Ekspor {selection.length} pilihan
            </button>
          )}
        </div>
        {q.error ? (
          <div className="v2-error">{q.error.message}</div>
        ) : q.isLoading ? (
          <div className="v2-skeleton" />
        ) : (
          <div className="v2-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Pilih halaman ini"
                      checked={
                        !!rows.length &&
                        rows.every((r) => selection.includes(r.id))
                      }
                      onChange={(e) =>
                        setSelection(
                          e.target.checked ? rows.map((r) => r.id) : [],
                        )
                      }
                    />
                  </th>
                  <th>Nasabah</th>
                  <th>Intake</th>
                  <th>Program</th>
                  <th>RAC</th>
                  <th>Paket</th>
                  <th>Kesiapan</th>
                  <th>Sales</th>
                  <th>Pemeriksaan terakhir</th>
                  <th>Aktivitas terakhir</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Pilih ${l.name}`}
                        checked={selection.includes(l.id)}
                        onChange={(e) =>
                          setSelection((s) =>
                            e.target.checked
                              ? [...s, l.id]
                              : s.filter((id) => id !== l.id),
                          )
                        }
                      />
                    </td>
                    <td>
                      <Link className="v2-person" href={`/leads/${l.id}`}>
                        <span>{l.name.slice(0, 2).toUpperCase()}</span>
                        <div>
                          <b>{l.name}</b>
                          <small>
                            {projects.data?.rows.find(
                              (p) => p.external_id === l.project_id,
                            )?.name || l.project_id}
                          </small>
                        </div>
                      </Link>
                    </td>
                    <td>
                      <Status value={l.intake_status} />
                    </td>
                    <td>
                      <Status value={l.program_status} />
                    </td>
                    <td>{l.rac_score ?? "Belum dinilai"}</td>
                    <td><PackageTag value={l.check_package} /></td>
                    <td>
                      {l.readiness === null
                        ? "Belum dinilai"
                        : `${l.readiness}%`}
                    </td>
                    <td>{l.assigned_sales || "Belum ditugaskan"}</td>
                    <td>
                      {l.last_checked_at
                        ? new Date(l.last_checked_at).toLocaleDateString(
                            "id-ID",
                          )
                        : "Belum diperiksa"}
                    </td>
                    <td>
                      {new Date(l.updated_at).toLocaleDateString("id-ID")}
                    </td>
                    <td>
                      <Link
                        className="v2-link"
                        href={`/leads/${l.id}${l.intake_status === "published" ? "" : "?intake=1"}`}
                      >
                        {l.intake_status === "published"
                          ? "Detail"
                          : "Lanjutkan draft"}
                        <ArrowUpRight size={13} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <Empty text="Belum ada lead pada filter ini. Tambahkan lead atau sinkronkan SkorPintar." />
            )}
          </div>
        )}
        <div className="v2-pagination">
          <span>
            {q.data?.total || 0} lead · halaman {page}
          </span>
          <button
            disabled={page === 1}
            onClick={() => {
              setPage((p) => p - 1);
              setSelection([]);
            }}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            disabled={page * 25 >= (q.data?.total || 0)}
            onClick={() => {
              setPage((p) => p + 1);
              setSelection([]);
            }}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </section>
    </>
  );
}
