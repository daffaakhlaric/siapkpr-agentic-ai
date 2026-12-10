"use client";
import { useMemo, useState } from "react";
import { transactionCategories, type StatementTransaction } from "@/lib/v4/bank-statements";
import { filterMutations, groupMutations, monthLabel, type MutationFilter } from "@/lib/v4/daily-mutations";
import { rupiah } from "@/lib/utils";

/** Mutasi harian per bulan untuk analis KPR. Data dari baris rekening koran yang sudah dibaca. */
export function DailyMutations({ rows }: { rows: StatementTransaction[] }) {
  const [filter, setFilter] = useState<MutationFilter>({ direction: "all", category: "all", query: "" });
  const [picked, setPicked] = useState("");
  const [open, setOpen] = useState<string[]>([]);
  const months = useMemo(() => groupMutations(filterMutations(rows, filter)), [rows, filter]);
  const month = months.find((m) => m.month === picked) || months.at(-1);
  const peak = Math.max(1, ...(month?.days.map((d) => Math.max(d.credit, d.debit)) || [0]));
  if (!rows.some((r) => !r.excluded))
    return (
      <section className="ws-panel mut-panel" aria-label="Mutasi harian">
        <h3>Mutasi harian</h3>
        <p className="ws-muted">Belum ada transaksi rekening koran yang terbaca. Unggah dan baca dokumen terlebih dahulu.</p>
      </section>
    );
  return (
    <section className="ws-panel mut-panel" aria-label="Mutasi harian">
      <h3>Mutasi harian</h3>
      <p className="ws-muted">Transaksi per hari dalam satu bulan. Pilih bulan untuk melihat rincian harian dan transaksinya.</p>
      <div className="mut-filters">
        <label>
          Arah
          <select value={filter.direction} onChange={(e) => setFilter({ ...filter, direction: e.target.value as MutationFilter["direction"] })}>
            <option value="all">Semua</option>
            <option value="credit">Uang masuk</option>
            <option value="debit">Uang keluar</option>
          </select>
        </label>
        <label>
          Kategori
          <select value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value })}>
            <option value="all">Semua</option>
            {Object.entries(transactionCategories).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </label>
        <label className="mut-search">
          Cari uraian atau referensi
          <input value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} maxLength={100} />
        </label>
      </div>
      {months.length === 0 ? (
        <p className="ws-muted" role="status">Tidak ada transaksi yang cocok dengan filter.</p>
      ) : (
        <>
          <div className="mut-months" role="tablist" aria-label="Pilih bulan">
            {months.map((m) => (
              <button key={m.month} role="tab" aria-selected={month?.month === m.month} className={month?.month === m.month ? "selected" : ""} onClick={() => { setPicked(m.month); setOpen([]); }}>
                <b>{monthLabel(m.month)}</b>
                <span>Masuk {rupiah(m.credit)}</span>
                <span>Keluar {rupiah(m.debit)}</span>
                <small>{m.count} transaksi{m.closing !== null ? ` · saldo akhir ${rupiah(m.closing)}` : ""}</small>
              </button>
            ))}
          </div>
          {month && (
            <div className="v4-table">
              <table>
                <thead>
                  <tr><th>Tanggal</th><th>Masuk</th><th>Keluar</th><th>Saldo akhir hari</th><th>Arus harian</th><th><span className="sr-only">Rincian</span></th></tr>
                </thead>
                <tbody>
                  {month.days.map((d) => {
                    const expanded = open.includes(d.date);
                    return [
                      <tr key={d.date}>
                        <td>{d.date.slice(8)} {monthLabel(month.month).split(" ")[0]}</td>
                        <td>{d.credit ? rupiah(d.credit) : "—"}</td>
                        <td>{d.debit ? rupiah(d.debit) : "—"}</td>
                        <td>{d.closing !== null ? rupiah(d.closing) : "—"}</td>
                        <td>
                          <span className="mut-bar" aria-hidden="true">
                            <i className="in" style={{ width: `${(d.credit / peak) * 100}%` }} />
                            <i className="out" style={{ width: `${(d.debit / peak) * 100}%` }} />
                          </span>
                        </td>
                        <td>
                          <button className="btn btn-outline" aria-expanded={expanded} onClick={() => setOpen(expanded ? open.filter((x) => x !== d.date) : [...open, d.date])}>
                            {expanded ? "Tutup" : `${d.rows.length} transaksi`}
                          </button>
                        </td>
                      </tr>,
                      expanded && (
                        <tr key={d.date + "-rows"} className="mut-detail">
                          <td colSpan={6}>
                            <ul>
                              {d.rows.map((r) => (
                                <li key={r.id}>
                                  <span>{r.description || "(tanpa uraian)"}<small>{transactionCategories[r.category]}{r.reference ? ` · ${r.reference}` : ""} · hal. {r.page}</small></span>
                                  <b className={r.direction}>{r.direction === "credit" ? "+" : "−"}{rupiah(r.amount)}</b>
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ),
                    ];
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
