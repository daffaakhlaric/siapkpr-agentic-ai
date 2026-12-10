"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { v4Request, status } from "./journey";
import { totals, milestones } from "@/lib/v4/engine";
import { rupiah } from "@/lib/utils";
import { filterReport, ReportRow, ReportFilter } from "@/lib/v4/reporting";
import { leadHref } from "@/lib/v4/navigation";
export function V42Report({ section = "dashboard" }: { section?: string }) {
  const query = useSearchParams(),
    [source, setRows] = useState<ReportRow[]>([]),
    [role, setRole] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [queue, setQueue] = useState(query.get("queue") === "pending"),
    [f, setFilter] = useState<ReportFilter>({
      lead: "",
      project: "",
      program: ["saving", "debt"].includes(section) ? section : "",
      status: "",
      from: "",
      to: "",
    });
  async function load() {
    setLoading(true);
    setError("");
    try {
      const r = await v4Request();
      setRows(r.rows);
      setRole(r.role);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const rows = filterReport(source, f),
    finance = ["finance", "organization_admin", "super_admin"].includes(role);
  const sums = rows.reduce(
    (s, r) => {
      for (const p of r.state.programs) {
        const t = totals(r.state, p.id);
        s.saving += t.saving;
        s.fee += t.fee;
        s.debt += t.debt;
        s.unapplied += t.unapplied;
        if (p.status === "active") s.active++;
      }
      s.pending += r.state.payments.filter(
        (p) => p.status === "pending",
      ).length;
      return s;
    },
    { saving: 0, fee: 0, debt: 0, unapplied: 0, active: 0, pending: 0 },
  );
  function csv() {
    const data = [
      [
        "Nasabah",
        "Lead ID",
        "Proyek",
        "Program aktif",
        "Setoran DP",
        "Fee",
        "Pembayaran utang",
      ],
      ...rows.map((r) => {
        const sum = r.state.programs.reduce(
          (s, p) => {
            const t = totals(r.state, p.id);
            return {
              saving: s.saving + t.saving,
              fee: s.fee + t.fee,
              debt: s.debt + t.debt,
            };
          },
          { saving: 0, fee: 0, debt: 0 },
        );
        return [
          r.name,
          r.lead_id,
          r.project_id || "",
          r.state.programs.filter((p) => p.status === "active").length,
          sum.saving,
          sum.fee,
          sum.debt,
        ];
      }),
    ]
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(v)
                .replace(/^[=+@-]/, "'$&")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
        new Blob(["\ufeff" + data], { type: "text/csv" }),
      ),
      a = document.createElement("a");
    a.href = url;
    a.download = "SiapKPR-laporan.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  const title =
    (
      {
        dashboard: "Dashboard",
        reports: "Laporan & Analitik",
        tasks: "Tugas & AI",
        settings: "Pengaturan",
      } as any
    )[section] || "Pilih nasabah untuk membuka modul";
  return (
    <div className="v4-journey">
      <header className="v4-heading">
        <div>
          <span className="v2-kicker">OPERASIONAL SIAPKPR</span>
          <h1>{title}</h1>
          <p>
            Ringkasan lintas nasabah; pengelolaan program dilakukan di detail
            lead.
          </p>
        </div>
        <div className="v2-button-row">
          <button className="btn btn-outline" disabled={loading} onClick={load}>
            Muat ulang
          </button>
          <button
            className="btn btn-outline"
            disabled={loading || !!error}
            onClick={csv}
          >
            Ekspor CSV
          </button>
          {finance && section === "dashboard" && (
            <button
              className="btn btn-primary"
              onClick={() => setQueue(!queue)}
            >
              {queue ? "Tutup antrean Finance" : "Antrean verifikasi Finance"}
            </button>
          )}
        </div>
      </header>
      {loading ? (
        <div className="v2-skeleton" />
      ) : error ? (
        <section className="v2-error" role="alert">
          <h3>Data tidak dapat dimuat</h3>
          <p>{error}</p>
          <p>KPI tidak ditampilkan karena data belum dapat dimuat.</p>
          <button className="btn btn-outline" onClick={load}>
            Coba lagi
          </button>
        </section>
      ) : (
        <>
          <div className="report-filters">
            <label>
              Nasabah / ID
              <input
                value={f.lead}
                onChange={(e) => setFilter({ ...f, lead: e.target.value })}
              />
            </label>
            <label>
              Proyek
              <select
                value={f.project}
                onChange={(e) => setFilter({ ...f, project: e.target.value })}
              >
                <option value="">Semua proyek</option>
                {[
                  ...new Set(
                    source
                      .map(
                        (r) =>
                          r.state.enrichment?.data.property.project ||
                          r.project_id,
                      )
                      .filter(Boolean),
                  ),
                ].map((p) => (
                  <option key={p} value={p}>
                    {p === "unmapped" ? "Belum dipetakan" : p}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Program
              <select
                value={f.program}
                onChange={(e) => setFilter({ ...f, program: e.target.value })}
              >
                <option value="">Semua program</option>
                <option value="saving">Save to Own</option>
                <option value="debt">Debt Recovery</option>
              </select>
            </label>
            <label>
              Status program
              <select
                value={f.status}
                onChange={(e) => setFilter({ ...f, status: e.target.value })}
              >
                <option value="">Semua status</option>
                {["draft", "active", "completed"].map((s) => (
                  <option key={s} value={s}>
                    {status(s)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Transaksi dari
              <input
                type="date"
                value={f.from}
                onChange={(e) => setFilter({ ...f, from: e.target.value })}
              />
            </label>
            <label>
              Sampai
              <input
                type="date"
                min={f.from}
                value={f.to}
                onChange={(e) => setFilter({ ...f, to: e.target.value })}
              />
            </label>
          </div>
          <div className="v4-kpis">
            {[
              ["Program aktif", sums.active],
              ["Setoran DP terverifikasi", rupiah(sums.saving)],
              ["Fee terverifikasi", rupiah(sums.fee)],
              ["Pembayaran utang", rupiah(sums.debt)],
              ["Kredit belum dialokasikan", rupiah(sums.unapplied)],
              ["Menunggu verifikasi", sums.pending],
            ].map(([k, v]) => (
              <article key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </article>
            ))}
          </div>
          <p>
            Nominal transaksi mengikuti rentang tanggal; tabungan awal
            ditampilkan terpisah pada detail program.
          </p>
          {queue && finance && (
            <section className="v4-card">
              <h2>Antrean pembayaran menunggu verifikasi</h2>
              {rows.flatMap((r) =>
                r.state.payments
                  .filter((p) => p.status === "pending")
                  .map((p) => (
                    <p key={p.id}>
                      <Link href={leadHref(r.lead_id, "payments")}>
                        {r.name} · {p.reference} · {rupiah(p.amount)} → Review
                        di detail nasabah
                      </Link>
                    </p>
                  )),
              )}
              {sums.pending === 0 && (
                <p>Tidak ada transaksi pending pada filter ini.</p>
              )}
            </section>
          )}
          {section === "settings" && (
            <section className="v4-card">
              <h3>Organisasi & konfigurasi</h3>
              <p>
                Aturan RAC dan template deklarasi ditinjau dari ruang kerja
                nasabah.
              </p>
              <div className="v2-button-row">
                <Link href="/workspace/settings">Pengaturan organisasi</Link>
                <Link href="/workspace/integrations">Integrasi SkorPintar</Link>
                <Link href="/demo/v42">Demo V4.2</Link>
              </div>
            </section>
          )}
          <div className="v4-table">
            <table>
              <thead>
                <tr>
                  <th>Nasabah</th>
                  <th>Proyek</th>
                  <th>Program</th>
                  <th>RAC</th>
                  <th>
                    {section === "tasks"
                      ? "Tugas terbuka"
                      : "Milestone berikutnya"}
                  </th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.lead_id}>
                    <td>{r.name}</td>
                    <td>
                      {r.state.enrichment?.data.property.project ||
                        r.project_id ||
                        "Belum tersedia"}
                    </td>
                    <td>
                      {r.state.programs.length
                        ? r.state.programs.map((p) => (
                            <p key={p.id}>
                              {p.kind === "saving"
                                ? "Save to Own"
                                : "Debt Recovery"}{" "}
                              · {status(p.status)}
                            </p>
                          ))
                        : "Belum ada program"}
                    </td>
                    <td>{r.state.scores.at(-1)?.score ?? "Belum lengkap"}</td>
                    <td>
                      {section === "tasks"
                        ? r.state.tasks
                            .filter(
                              (t) =>
                                !["completed", "resolved"].includes(t.status),
                            )
                            .map((t) => (
                              <p key={t.id}>
                                {t.title} · {t.assignee || "Belum ditugaskan"}
                              </p>
                            ))
                        : milestones(
                            source.find((s) => s.lead_id === r.lead_id)!.state,
                            new Date().toLocaleDateString("en-CA", {
                              timeZone: "Asia/Jakarta",
                            }),
                          ).find((m) => m.status !== "completed")?.title ||
                          "Belum aktif"}
                    </td>
                    <td>
                      <Link
                        className="v2-link"
                        href={leadHref(
                          r.lead_id,
                          ["dashboard", "reports", "settings"].includes(section)
                            ? "overview"
                            : section,
                        )}
                      >
                        Buka detail →
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && (
              <p>
                Tidak ada nasabah yang sesuai filter. Mulai dari{" "}
                <Link href="/leads">Nasabah & Leads</Link>.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
