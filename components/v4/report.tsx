"use client";
export {V42Report as V4Report} from "./v42-report";
import { useEffect, useState } from "react";
import Link from "next/link";
import { v4Request, status } from "./journey";
import { State, totals, milestones } from "@/lib/v4/engine";
import { rupiah } from "@/lib/utils";
export function LegacyV4Report({ section = "dashboard" }: { section?: string }) {
  const [rows, setRows] = useState<
      { lead_id: string; name: string; state: State }[]
    >([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  async function load() {
    setLoading(true);
    try {
      setRows((await v4Request()).rows);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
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
        "Program aktif",
        "DP terverifikasi",
        "Fee terverifikasi",
        "Utang terverifikasi",
      ],
      ...rows.map((r) => {
        const t = r.state.programs.reduce(
          (a, p) => {
            const v = totals(r.state, p.id);
            return {
              saving: a.saving + v.saving,
              fee: a.fee + v.fee,
              debt: a.debt + v.debt,
            };
          },
          { saving: 0, fee: 0, debt: 0 },
        );
        return [
          r.name,
          r.lead_id,
          r.state.programs.filter((p) => p.status === "active").length,
          t.saving,
          t.fee,
          t.debt,
        ];
      }),
    ]
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(v)
                .replace(/^[=+@-]/, "'")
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
    a.download = "siapkpr-v4-report.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <div className="v4-journey">
      <header className="v4-heading">
        <div>
          <span className="v2-kicker">OPERASIONAL SIAPKPR V4</span>
          <h1>
            {(
              {
                dashboard: "Dashboard",
                saving: "Save to Own",
                debt: "Debt Recovery",
                dbr: "DBR Monitoring",
                milestones: "Milestone",
                reports: "Laporan & Analitik",
                tasks: "Tugas & AI",
                rac: "RAC Scoring",
                settings: "Administrasi & Konfigurasi",
              } as any
            )[section] || "Program Nasabah"}
          </h1>
          <p>
            Ringkasan terhubung ke detail nasabah. Saldo DP, fee, dan pelunasan
            dicatat terpisah.
          </p>
        </div>
        <button className="btn btn-outline" onClick={load}>
          Muat ulang
        </button>
        <button className="btn btn-outline" onClick={csv}>
          Ekspor CSV
        </button>
      </header>
      {loading && <div className="v2-skeleton" />}
      {error && <p role="alert">{error}</p>}
      <div className="v4-kpis">
        {[
          ["Program aktif", sums.active],
          ["DP terverifikasi", rupiah(sums.saving)],
          ["Fee diterima", rupiah(sums.fee)],
          ["Pembayaran utang", rupiah(sums.debt)],
          ["Kredit belum dialokasikan", rupiah(sums.unapplied)],
          ["Menunggu Finance", sums.pending],
        ].map(([k, v]) => (
          <article key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </article>
        ))}
      </div>
      {section === "settings" && (
        <div className="v4-card">
          <h3>Konfigurasi dan peran</h3>
          <p>
            Aturan RAC ditinjau dan diterbitkan pada detail setiap lead; riwayat
            versi dipertahankan. Finance/Admin melakukan rekonsiliasi; auditor
            hanya baca. Pengaturan tenant dan koneksi menggunakan modul yang
            tersedia.
          </p>
          <Link href="/workspace/settings">Pengaturan organisasi</Link> ·{" "}
          <Link href="/workspace/integrations">Integrasi SkorPintar</Link>
        </div>
      )}
      <div className="v4-table">
        <table>
          <thead>
            <tr>
              <th>Nasabah</th>
              <th>Program</th>
              <th>DBR</th>
              <th>RAC</th>
              <th>Tahapan / tugas</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.lead_id}>
                <td>{r.name}</td>
                <td>
                  {r.state.programs
                    .filter(
                      (p) =>
                        !["saving", "debt"].includes(section) ||
                        p.kind === section,
                    )
                    .map((p) => (
                      <p key={p.id}>
                        {p.kind === "saving" ? "Save to Own" : "Recovery"} ·{" "}
                        {status(p.status)}
                      </p>
                    ))}
                </td>
                <td>
                  {r.state.dbr_history.at(-1)?.before?.toFixed(1) ?? "—"}%
                </td>
                <td>{r.state.scores.at(-1)?.score ?? "Belum lengkap"}</td>
                <td>
                  {section === "tasks"
                    ? r.state.tasks.filter(
                        (t) => !["completed", "resolved"].includes(t.status),
                      ).length + " tugas terbuka"
                    : milestones(
                        r.state,
                        new Date().toLocaleDateString("en-CA", {
                          timeZone: "Asia/Jakarta",
                        }),
                      ).find((m) => m.status !== "completed")?.title ||
                      "Belum aktif"}
                </td>
                <td>
                  <Link
                    className="v2-link"
                    href={`/leads/${r.lead_id}?tab=v4&section=${section === "dashboard" || section === "reports" ? "overview" : section === "settings" ? "rules" : section}`}
                  >
                    Buka detail →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && !rows.length && (
          <p>
            Belum ada program V4. Mulai dari{" "}
            <Link href="/leads">Nasabah & Leads</Link> atau{" "}
            <Link href="/demo/v4">demo sintetis</Link>.
          </p>
        )}
      </div>
    </div>
  );
}
