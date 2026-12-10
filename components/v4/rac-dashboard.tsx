"use client";
import { useEffect, useRef, useState } from "react";
import {
  ChartNoAxesCombined,
  WalletCards,
  CalendarCheck,
  Scale,
  X,
  History,
  RefreshCw,
} from "lucide-react";
import type { State } from "@/lib/v4/engine";
import { racDashboard } from "@/lib/v4/rac-dashboard";
import { jakartaDate } from "@/lib/v4/birth-date";
import { statementIndicators } from "@/lib/v4/bank-statements";
import { BankStatementScoring } from "./bank-statement-scoring";
const format = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString("id-ID", { maximumFractionDigits: 2 });
const date = (v?: string) =>
  v
    ? new Date(v).toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
    : "Belum dihitung";
const explanations: Record<string, string> = {
  income_consistency:
    "100 − CV × 50 + rata-rata pertumbuhan × 15 − deviasi pertumbuhan × 15 + prediktabilitas bonus × 20",
  saving:
    "40 × MSR/MSR maksimum + 20 × BSR/BSR maksimum + 40 × konsistensi/100",
  payment:
    "Poin ketepatan utang + non-utang − penggunaan kartu − pembayaran minimum",
  dti: "DTI pendek dan panjang berbobot 60/40, penalti porsi pendek, normalisasi sesuai aturan yang ditinjau. DTI bukan DBR.",
  slik: "Sumber independen SkorPintar. Skor asli penyedia tidak otomatis dikonversi menjadi skor RAC.",
};
const inputLabels: Record<string, string> = {
  history: "Riwayat bulanan",
  bonus: "Keteraturan bonus",
  monthly_rate: "Rasio tabungan bulanan",
  bonus_rate: "Rasio tabungan bonus",
  debt_ontime: "Pembayaran utang tepat waktu",
  debt_total: "Total pembayaran utang",
  other_ontime: "Pembayaran non-utang tepat waktu",
  other_total: "Total pembayaran non-utang",
  card_expenses: "Belanja harian kartu",
  expenses: "Total belanja harian",
  minimum_card: "Pembayaran kartu minimum",
  card_total: "Total pembayaran kartu",
  monthly_short: "Cicilan pendek per bulan",
  monthly_income: "Penghasilan per bulan",
  annual_long: "Cicilan panjang setahun",
  annual_base: "Penghasilan pokok setahun",
  annual_bonus: "Bonus setahun",
};
export function RacDashboard({
  state,
  source = {},
  act,
  go,
  role = "auditor",
  demo = false,
}: {
  state: State;
  source?: any;
  act: (a: string, d: any) => Promise<void>;
  go: (section: string) => void;
  role?: string;
  demo?: boolean;
}) {
  const [tab, setTab] = useState("summary"),
    [expanded, setExpanded] = useState(false),
    [selected, setSelected] = useState<string | null>(null),
    [historyIndex, setHistoryIndex] = useState<number | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    m = racDashboard(state, source, jakartaDate(), historyIndex ?? undefined),
    score = m.snapshot?.score ?? null,
    detail = m.rows.find((r) => r.key === selected),
    previousComplete = state.scores.findLastIndex((s) => s.score != null);
  useEffect(() => {
    if (selected) dialog.current?.showModal();
    else dialog.current?.close();
  }, [selected]);
  async function recalculate() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await act("rac-from-profile", {});
      setHistoryIndex(null);
      setMessage(
        "Snapshot baru tersimpan. Hasil yang belum lengkap tetap ditandai; riwayat sebelumnya dipertahankan.",
      );
    } catch {
      setError(
        "Perhitungan gagal. Hasil tersimpan tetap tersedia. Coba Hitung Ulang kembali.",
      );
    } finally {
      setBusy(false);
    }
  }
  const docs = (state.financial_documents || []).filter(
      (d) =>
        d.owner === "borrower" &&
        d.kind !== "statement" &&
        d.status !== "superseded",
    ),
    biAvailable =
      source?.borrower_bi_state?.status === "completed" ||
      source?.last_bi_checked_at ||
      m.providerScore !== null;
  const groups = [
    ["Rekening koran (4 indikator)", m.weights.bank, "var(--action-primary)"],
    ["SLIK SkorPintar", m.weights.slik, "#063e43"],
    ["Sembilan indikator lainnya", m.weights.other, "#b6c9ca"],
  ] as const;
  return (
    <section className="rac-dashboard" aria-label="Dashboard RAC nasabah">
      {m.stale&&<p className="ws-notice">Perhitungan perlu diperbarui: sumber atau status review berubah setelah snapshot ini. Gunakan Hitung Ulang; hasil lama tetap tersimpan.</p>}
      <header className="rac-heading">
        <div>
          <h2>RAC Scoring</h2>
          <p>
            Analisis profil dan kesiapan finansial nasabah berdasarkan 14
            indikator.
          </p>
          <small>
            SkorPintar · Rekening Koran · Internal |{" "}
            {date(m.snapshot?.calculated_at)} |{" "}
            {m.snapshot?.version || "Belum ada snapshot"}
          </small>
        </div>
        <div className="v2-button-row">
          <button className="btn btn-outline" onClick={() => go("profile")}>
            Lengkapi Data
          </button>
          <button
            className="btn btn-primary"
            disabled={busy || role === "auditor"}
            onClick={() => void recalculate()}
          >
            <RefreshCw size={14} /> {busy ? "Menghitung…" : "Hitung Ulang"}
          </button>
        </div>
      </header>
      {error && (
        <p role="alert" className="v2-error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="ws-notice">
          {message}
        </p>
      )}
      {!state.scores.length && (
        <div className="ws-notice">
          <b>Scoring belum tersedia</b>
          <p>
            Lengkapi data profil dan unggah rekening koran untuk mulai
            menghitung RAC.
          </p>
          <button className="btn btn-outline" onClick={() => go("profile")}>
            Lengkapi Data RAC
          </button>
        </div>
      )}
      {historyIndex !== null && (
        <p className="ws-notice">
          Melihat snapshot historis. Kelengkapan dokumen di samping menunjukkan
          kondisi saat ini.{" "}
          <button className="v2-link" onClick={() => setHistoryIndex(null)}>
            Kembali ke hasil terkini
          </button>
        </p>
      )}
      {score === null && previousComplete >= 0 && historyIndex === null && (
        <p className="ws-notice">
          Perhitungan terkini belum lengkap. Skor final sebelumnya tetap
          tersimpan.{" "}
          <button
            className="v2-link"
            onClick={() => setHistoryIndex(previousComplete)}
          >
            Lihat hasil final sebelumnya
          </button>
        </p>
      )}
      <div className="rac-hero-grid">
        <article className="ws-panel rac-hero">
          <div className="rac-gauge">
            <svg
              viewBox="0 0 240 145"
              role="img"
              aria-label={
                score === null
                  ? "Skor belum dapat dihitung"
                  : `Skor RAC ${format(score)} dari 100`
              }
            >
              <path
                d="M 20 120 A 100 100 0 0 1 220 120"
                fill="none"
                stroke="var(--border)"
                strokeWidth="17"
                strokeLinecap="round"
              />
              {score !== null && score > 0 && (
                <path
                  d="M 20 120 A 100 100 0 0 1 220 120"
                  fill="none"
                  stroke="var(--action-primary)"
                  strokeWidth="17"
                  strokeLinecap="round"
                  pathLength="100"
                  strokeDasharray={`${score === null ? 0 : Math.max(0, Math.min(100, score))} 100`}
                />
              )}
            </svg>
            <div>
              <small>Skor RAC</small>
              <strong>
                {score === null ? "—" : format(score)}
                {score !== null && <span>/100</span>}
              </strong>
              <small>
                {score === null
                  ? "Belum dapat dihitung"
                  : "Hasil perhitungan tersimpan"}
              </small>
            </div>
          </div>
          <div className="rac-readiness">
            <h3>
              {score === null
                ? "Penilaian belum lengkap"
                : "Penilaian internal tersedia"}
            </h3>
            <p>
              Pendukung analisis finansial, bukan keputusan atau persetujuan
              kredit bank.
            </p>
            <dl>
              <div>
                <dt>Indikator terhitung</dt>
                <dd>{m.calculated} / 14</dd>
              </div>
              <div>
                <dt>Memerlukan data / review</dt>
                <dd>{m.review}</dd>
              </div>
              <div>
                <dt>Input memenuhi syarat pada snapshot</dt>
                <dd>
                  {m.snapshot?.data_coverage == null
                    ? "Belum tersedia"
                    : format(m.snapshot.data_coverage) + "%"}
                </dd>
              </div>
            </dl>
          </div>
        </article>
        <article className="ws-panel">
          <h3>
            Kelengkapan Data{" "}
            <span className="rac-right">{m.profile.percent}%</span>
          </h3>
          <progress
            max={100}
            value={m.profile.percent}
            aria-label="Kelengkapan data onboarding"
          />
          <small>Kelengkapan onboarding, bukan nilai RAC.</small>
          <ul className="rac-checklist">
            <li>
              Profil & pekerjaan{" "}
              <b>{m.profile.missing.length ? "Belum lengkap" : "Lengkap"}</b>
            </li>
            <li>
              Dokumen pendukung{" "}
              <b>
                {!docs.length
                  ? "Belum tersedia"
                  : docs.every((d) => d.status === "verified")
                    ? "Berkas terverifikasi"
                    : "Perlu review"}
              </b>
            </li>
            <li>
              Rekening koran{" "}
              <b>{m.statements.verified} / 6 bulan terverifikasi</b>
            </li>
            <li>
              BI Checking SkorPintar{" "}
              <b>{biAvailable ? "Tersedia" : "Belum tersedia"}</b>
            </li>
          </ul>
          <details>
              <summary>Lihat Data yang Kurang</summary>
              <p>Input saat ini: {m.diagnostics.eligible}/{m.diagnostics.total} ({m.diagnostics.percent}%). Data tersimpan belum otomatis terverifikasi. Persetujuan formula dinilai terpisah.</p>
              <ul>{m.diagnostics.rows.map(row=><li key={row.key}><b>{row.label}</b> · {row.source} · {row.eligible?'Input memenuhi syarat':row.saved?'Draft tersimpan':'Belum memenuhi syarat'}<p>{row.reasons.join('; ')||'Tidak ada penghalang input atau review yang terdeteksi'}</p></li>)}</ul>
            <ul>
              {m.profile.missing.map((v) => (
                <li key={v}>{v}</li>
              ))}
            </ul>
            <button className="v2-link" onClick={() => go("profile")}>
              Lengkapi profil
            </button>{" "}
            ·{" "}
            <button className="v2-link" onClick={() => go("documents")}>
              Lihat dokumen
            </button>
          </details>
        </article>
      </div>
      <nav className="rac-subnav" aria-label="Bagian RAC">
        {[
          ["summary", "Ringkasan Skor"],
          ["indicators", "Detail Indikator (14)"],
          ["bank", "Analisis Rekening Koran"],
          ["history", "Riwayat Perhitungan"],
        ].map(([key, label]) => (
          <button
            key={key}
            className={tab === key ? "selected" : ""}
            aria-pressed={tab === key}
            onClick={() => {
              setTab(key);
              if (key === "indicators") setExpanded(true);
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {(tab === "summary" || tab === "indicators") && (
        <>
          <section className="ws-panel">
            <h3>
              Empat Indikator Rekening Koran · Bobot {format(m.weights.bank)}%
            </h3>
            <div className="rac-bank-cards">
              {statementIndicators.map(([key, label], i) => {
                const r = m.rows.find((r) => r.key === key)!,
                  Icon = [
                    ChartNoAxesCombined,
                    WalletCards,
                    CalendarCheck,
                    Scale,
                  ][i];
                return (
                  <button
                    key={key}
                    className={
                      "rac-bank-card " + (r.score === null ? "pending" : "")
                    }
                    onClick={() => setSelected(key)}
                  >
                    <header>
                      <Icon size={20} />
                      <b>{label}</b>
                      <span>{format(r.weight)}%</span>
                    </header>
                    <strong>
                      {r.score === null ? "Belum tersedia" : format(r.score)}
                      {r.score !== null && <small>/100</small>}
                    </strong>
                    <progress
                      max={100}
                      value={r.score ?? 0}
                      aria-label={
                        r.score === null
                          ? label + " belum tersedia"
                          : label + " skor"
                      }
                    />
                    <small>
                      Kontribusi {format(r.contribution)} poin ·{" "}
                      {r.score === null ? "Perlu data / review" : "Terhitung"}
                    </small>
                  </button>
                );
              })}
            </div>
          </section>
          <div className="rac-lower-grid">
            <section className="ws-panel">
              <h3>Rincian 14 Indikator RAC</h3>
              <div className="rac-table-scroll rac-indicator-table">
                <table>
                  <thead>
                    <tr>
                      {[
                        "No.",
                        "Indikator",
                        "Bobot",
                        "Skor",
                        "Kontribusi",
                        "Status",
                        "Aksi",
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {m.rows.slice(0, expanded ? 14 : 7).map((r, i) => (
                      <tr key={r.key} onClick={() => setSelected(r.key)}>
                        <td data-label="No.">{i + 1}</td>
                        <th scope="row">{r.label}</th>
                        <td data-label="Bobot">{format(r.weight)}%</td>
                        <td data-label="Skor">{format(r.score)}</td>
                        <td data-label="Kontribusi">
                          {format(r.contribution)}
                        </td>
                        <td data-label="Status">
                          {r.score === null ? "Perlu review" : "Terhitung"}
                        </td>
                        <td>
                          <button
                            className="v2-link"
                            aria-label={"Detail " + r.label}
                            onClick={() => setSelected(r.key)}
                          >
                            Detail
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                className="v2-link"
                onClick={() => setExpanded(!expanded)}
              >
                {expanded
                  ? "Ringkas ke 7 indikator"
                  : "Lihat Semua 14 Indikator"}
              </button>
            </section>
            <aside>
              <section className="ws-panel">
                <h3>Distribusi Bobot</h3>
                <div className="rac-distribution">
                  <div
                    className="rac-donut"
                    role="img"
                    aria-label={`Total bobot ${m.totalWeight}%`}
                    style={{
                      background: `conic-gradient(var(--action-primary) 0 ${(m.weights.bank / m.totalWeight) * 100}%, #063e43 ${(m.weights.bank / m.totalWeight) * 100}% ${((m.weights.bank + m.weights.slik) / m.totalWeight) * 100}%, #b6c9ca 0)`,
                    }}
                  >
                    <b>
                      {format(m.totalWeight)}%<small>Total bobot</small>
                    </b>
                  </div>
                  <ul>
                    {groups.map(([label, weight, color]) => (
                      <li key={label}>
                        <i style={{ background: color }} />
                        {label}
                        <b>{format(weight)}%</b>
                      </li>
                    ))}
                  </ul>
                </div>
                <p>
                  Bobot konfigurasi, bukan kontribusi skor. Kontribusi tersedia
                  pada tabel indikator.
                </p>
              </section>
              <section className="ws-panel">
                <h3>Insight Utama</h3>
                <ul>
                  {m.rows
                    .filter((r) =>
                      statementIndicators.some(([k]) => k === r.key),
                    )
                    .map((r) => (
                      <li key={r.key}>
                        {r.label}:{" "}
                        {r.score === null
                          ? r.reason
                          : `skor ${format(r.score)}, kontribusi ${format(r.contribution)} poin.`}
                      </li>
                    ))}
                </ul>
              </section>
            </aside>
          </div>
          <section className="ws-panel">
            <h3>
              SLIK · Sumber Independen SkorPintar · Bobot{" "}
              {format(m.weights.slik)}%
            </h3>
            <div className="rac-provider">
              <p>
                Skor asli penyedia <b>{format(m.providerScore)}</b>
              </p>
              <p>
                KOL saat ini{" "}
                <b>
                  {source?.visible_summary?.kolektabilitas ?? "Belum tersedia"}
                </b>
              </p>
              <p>
                KOL terburuk{" "}
                <b>
                  {source?.visible_summary?.historical_worst_kol ??
                    "Belum tersedia"}
                </b>
              </p>
              <p>
                Pemeriksaan terakhir <b>{date(source?.last_bi_checked_at)}</b>
              </p>
            </div>
            <p>
              Hasil BI terbaru, terpisah dari snapshot RAC yang dipilih. Skala
              skor penyedia dipertahankan; kontribusi RAC mengikuti aturan model
              yang disetujui.
            </p>
            <button className="btn btn-outline" onClick={() => go("bi")}>
              Lihat BI Checking & fasilitas kredit
            </button>
          </section>
        </>
      )}
      {tab === "bank" && (
        <BankStatementScoring state={state} role={role} act={act} demo={demo} />
      )}
      {tab === "history" && (
        <section className="ws-panel">
          <h3>
            <History size={17} /> Riwayat Perhitungan
          </h3>
          {!state.scores.length ? (
            <p>Belum ada riwayat perhitungan.</p>
          ) : (
            <div className="rac-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Versi</th>
                    <th>Skor</th>
                    <th>Kelengkapan</th>
                    <th>Status</th>
                    <th>Petugas</th>
                    <th>Perubahan</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {state.scores.map((s, i) => (
                    <tr key={i}>
                      <td>{date(s.calculated_at)}</td>
                      <td>{s.version}</td>
                      <td>{format(s.score)}</td>
                      <td>{format(s.data_coverage)}%</td>
                      <td>{s.score == null ? "Belum lengkap" : "Tersimpan"}</td>
                      <td>{s.reviewer || "Belum tercatat"}</td>
                      <td>
                        {s.score != null && state.scores[i - 1]?.score != null
                          ? format(s.score - state.scores[i - 1].score)
                          : "Tidak dapat dibandingkan"}
                      </td>
                      <td>
                        <button
                          className="v2-link"
                          onClick={() => {
                            setHistoryIndex(i);
                            setTab("summary");
                          }}
                        >
                          Lihat snapshot {i + 1}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <dialog
        ref={dialog}
        className="rac-dialog"
        onCancel={() => setSelected(null)}
        onClose={() => setSelected(null)}
      >
        {detail && (
          <>
            <header>
              <h2>{detail.label}</h2>
              <button
                className="btn btn-outline"
                aria-label="Tutup detail indikator"
                onClick={() => setSelected(null)}
              >
                <X size={18} />
              </button>
            </header>
            <p className="rac-detail-score">
              {detail.score === null
                ? "Belum dapat dihitung"
                : format(detail.score) + " / 100"}
            </p>
            <p>
              Bobot {format(detail.weight)}% · Kontribusi{" "}
              {format(detail.contribution)} poin
            </p>
            <p>{detail.reason}</p>
            <dl className="ws-summary-list">
              <div>
                <dt>Sumber</dt>
                <dd>{detail.source}</dd>
              </div>
              <div>
                <dt>Versi</dt>
                <dd>{detail.version}</dd>
              </div>
              <div>
                <dt>Dihitung</dt>
                <dd>{date(m.snapshot?.calculated_at)}</dd>
              </div>
            </dl>
            <h3>Penjelasan rumus</h3>
            <p>
              {explanations[detail.key] ||
                "Mengikuti kategori, rentang dan versi aturan yang tersimpan."}
            </p>
            {detail.breakdown && (
              <>
                <h3>Rincian perhitungan tersimpan</h3>
                <dl className="ws-summary-list">
                  {Object.entries(
                    detail.breakdown as Record<string, number>,
                  ).map(([key, value]) => (
                    <div key={key}>
                      <dt>
                        {(
                          {
                            average: "Rata-rata bulanan (Rp)",
                            cv: "Variasi pendapatan (rasio)",
                            growth: "Pertumbuhan rata-rata (rasio)",
                            growth_deviation: "Deviasi pertumbuhan",
                            bonus_predictability: "Prediktabilitas bonus",
                            consistency: "Konsistensi tabungan",
                            msr_max: "Batas rasio tabungan bulanan",
                            bsr_max: "Batas rasio tabungan bonus",
                            debt_points: "Poin ketepatan utang",
                            non_debt_points: "Poin ketepatan non-utang",
                            card_penalty: "Pengurang belanja kartu",
                            minimum_penalty: "Pengurang pembayaran minimum",
                            short_ratio: "DTI pendek (rasio)",
                            long_ratio: "DTI panjang (rasio)",
                            weighted_ratio: "DTI berbobot (rasio)",
                            short_share: "Porsi utang pendek (rasio)",
                            penalty: "Penalti tambahan",
                            normalization: "Penyebut normalisasi",
                          } as Record<string, string>
                        )[key] || key}
                      </dt>
                      <dd>
                        {value.toLocaleString("id-ID", {
                          maximumFractionDigits: 4,
                        })}
                      </dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
            <h3>Input perhitungan</h3>
            {detail.key === "age" && (
              <p>
                Usia dari KTP:{" "}
                {m.age === null
                  ? "Tanggal lahir belum tersedia"
                  : m.age + " tahun"}
                . Input snapshot di bawah tetap dipertahankan.
              </p>
            )}
            {detail.raw == null ? (
              <p>Input terverifikasi belum tersedia.</p>
            ) : typeof detail.raw === "object" ? (
              <dl className="ws-summary-list">
                {Object.entries(detail.raw)
                  .filter(([k]) => inputLabels[k])
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt>{inputLabels[k]}</dt>
                      <dd>
                        {Array.isArray(v)
                          ? v.map((x) => format(x)).join(" · ")
                          : typeof v === "number"
                            ? format(v)
                            : String(v) === "none"
                              ? "Tidak ada bonus"
                              : String(v) === "regular"
                                ? "Teratur"
                                : String(v) === "irregular"
                                  ? "Tidak teratur"
                                  : "Perlu review"}
                      </dd>
                    </div>
                  ))}
              </dl>
            ) : (
              <p>{String(detail.raw)}</p>
            )}
            {Array.isArray(detail.raw?.history) && (
              <section className="rac-monthly-trend">
                <h3>Tren enam bulan pada snapshot</h3>
                {detail.raw.history.map((value: number, i: number) => (
                  <div key={i}>
                    <span>Bulan {i + 1}</span>
                    <progress
                      aria-label={"Nilai bulan " + (i + 1)}
                      max={Math.max(...detail.raw.history, 1)}
                      value={value}
                    />
                    <b>{format(value)}</b>
                  </div>
                ))}
              </section>
            )}
            <p>
              Dokumen dan transaksi rinci tersedia melalui sumber yang
              berwenang; data rekening tidak ditampilkan otomatis di panel ini.
            </p>
            <div className="v2-button-row">
              <button
                className="btn btn-outline"
                onClick={() => {
                  setSelected(null);
                  if (statementIndicators.some(([k]) => k === detail.key))
                    setTab("bank");
                  else go(detail.key === "slik" ? "bi" : "profile");
                }}
              >
                {statementIndicators.some(([k]) => k === detail.key)
                  ? "Tinjau Transaksi"
                  : "Lihat Data Sumber"}
              </button>
              <button
                className="btn btn-outline"
                disabled={busy || role === "auditor"}
                onClick={() => void recalculate()}
              >
                Hitung Ulang
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
