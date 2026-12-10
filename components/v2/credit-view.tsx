"use client";
import { useState } from "react";
import { rupiah } from "@/lib/utils";
import {KolBadge} from './kol-badge';
const money = (v: unknown) =>
  v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))
    ? rupiah(Number(v))
    : "Belum tersedia";
export function LegacyCreditView({
  credits,
  dbr = {},
  summary = {},
}: {
  credits: Record<string, any>[];
  dbr?: Record<string, any>;
  summary?: Record<string, any>;
}) {
  const [income, setIncome] = useState(""),
    [percent, setPercent] = useState("100"),
    [spouse, setSpouse] = useState(""),
    [spousePercent, setSpousePercent] = useState("100"),
    [extra, setExtra] = useState(""),
    [extraPercent, setExtraPercent] = useState("100"),
    [kpr, setKpr] = useState(""),
    [existing, setExisting] = useState("");
  const recognized =
    (Number(income) * Number(percent)) / 100 +
    (Number(spouse) * Number(spousePercent)) / 100 +
    (Number(extra) * Number(extraPercent)) / 100;
  const ratio =
    income !== "" && existing !== "" && kpr !== "" && recognized > 0
      ? ((Number(existing) + Number(kpr)) / recognized) * 100
      : null;
  const [filter, setFilter] = useState("all");
  const visible = credits.filter(
    (c) => filter === "all" || String(c.status) === filter,
  );
  return (
    <>
      <section className="credit-analysis" aria-labelledby="credit-analysis-title">
        <h2 id="credit-analysis-title">Ringkasan Analisis Kredit</h2>
        <p>Indikator sesuai ringkasan provider dan pemohon yang dipilih.</p>
        <div className="credit-analysis-grid">
          <div><span>Kolektibilitas saat ini</span><strong><KolBadge value={summary.kolektabilitas}/></strong></div>
          <div><span>Total pinjaman aktif</span><strong>{money(summary.total_pinjaman_aktif)}</strong></div>
          <div><span>Estimasi cicilan berjalan</span><strong>{money(summary.estimasi_cicilan_berjalan)}</strong></div>
          <div><span>DBR (estimasi)</span><strong>{(dbr.dbr_percent??dbr.calculated_dbr_percent)!=null?String(dbr.dbr_percent??dbr.calculated_dbr_percent)+'%':'—'}</strong></div>
          <div><span>Kolektibilitas terburuk</span><strong><KolBadge value={summary.historical_worst_kol}/></strong></div>
          <div><span>Nilai Kol 5 hapus buku</span><strong>{money(summary.total_bad_debt_idr)}</strong></div>
          <div><span>Nilai Kol 5 aktif + hapus buku</span><strong>{money(summary.total_kol5_exposure_idr)}</strong></div>
        </div>
      </section>
      <section className="credit-facilities">
        <div className="v2-section-head">
          <div>
            <h2>
              Daftar fasilitas kredit{" "}
              <span className="credit-count">{visible.length}</span>
            </h2>
            <p>Ringkasan setiap pinjaman sesuai data pemeriksaan.</p>
          </div>
          <label className="credit-filter">
            Status fasilitas
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="all">Semua status</option>
              {[
                ...new Set(
                  credits.map((c) => String(c.status || "Belum tersedia")),
                ),
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        {!visible.length && (
          <div className="v2-panel v2-pad">
            Tidak ada fasilitas untuk status ini.
          </div>
        )}
        {visible.map((c, i) => (
          <article className="credit-facility" key={String(c.credit_id || i)}>
            <header>
              <div className="credit-institution">
                <span className="credit-institution-icon" aria-hidden="true">
                  {String(c.organisasi || "K").slice(0, 1)}
                </span>
                <div>
                  <h3>{c.organisasi || "Institusi belum tersedia"}</h3>
                  <p>{c.jenis_kredit || c.sektor || "Fasilitas kredit"}</p>
                </div>
              </div>
              <span className="credit-status">
                {c.status || "Status belum tersedia"}
              </span>
            </header>
            <dl className="credit-field-grid">
              <div>
                <dt>Waktu pinjam</dt>
                <dd>
                  {typeof c.waktu_pinjam === "string"
                    ? c.waktu_pinjam
                    : "Belum tersedia"}
                </dd>
              </div>
              <div>
                <dt>Plafon awal</dt>
                <dd>{money(c.plafon_awal)}</dd>
              </div>
              <div>
                <dt>Baki debit</dt>
                <dd>{money(c.baki_debit)}</dd>
              </div>
              <div>
                <dt>Estimasi cicilan</dt>
                <dd>{money(c.estimasi_cicilan)}</dd>
              </div>
              <div>
                <dt>Kolektibilitas saat ini</dt>
                <dd>{c.kolektabilitas ?? "Belum tersedia"}</dd>
              </div>
              <div>
                <dt>Kolektibilitas terburuk</dt>
                <dd>{c.kol_terburuk ?? "Belum tersedia"}</dd>
              </div>
            </dl>
            <details>
              <summary>Lihat rincian fasilitas</summary>
              <dl className="credit-field-grid">
                {[
                  ["Tunggakan bunga", money(c.tunggakan_bunga)],
                  ["Denda", money(c.denda)],
                  ["Total outstanding", money(c.total_outstanding)],
                  ["Hari tunggakan maksimum", c.hari_tunggakan_max],
                  ["Tanggal kol terburuk", c.tgl_kol_terburuk],
                  ["Referensi fasilitas", c.credit_id],
                ].map(([k, v]) => (
                  <div key={String(k)}>
                    <dt>{k}</dt>
                    <dd>{v ?? "Belum tersedia"}</dd>
                  </div>
                ))}
              </dl>
            </details>
          </article>
        ))}
      </section>
      <section className="v2-panel v2-pad">
        <h3>Simulasi DBR internal</h3>
        <p>
          Simulasi ini tidak mengubah hasil SkorPintar. Masukkan pendapatan,
          persentase pengakuan bank, dan cicilan sesuai dokumen.
        </p>
        <div className="v2-form-grid">
          {[
            ["Pendapatan utama", income, setIncome],
            ["Diakui bank (%)", percent, setPercent],
            ["Pendapatan pasangan", spouse, setSpouse],
            ["Pendapatan pasangan diakui (%)", spousePercent, setSpousePercent],
            ["Pendapatan tambahan", extra, setExtra],
            ["Pendapatan tambahan diakui (%)", extraPercent, setExtraPercent],
            ["Cicilan berjalan", existing, setExisting],
            ["Estimasi cicilan KPR", kpr, setKpr],
          ].map(([label, value, set]) => (
            <label key={label as string}>
              {label as string}
              <input
                type="number"
                min="0"
                max={String(label).includes("%") ? 100 : undefined}
                value={value as string}
                onChange={(e) => (set as (s: string) => void)(e.target.value)}
              />
            </label>
          ))}
        </div>
        <p>
          Pendapatan diakui: {rupiah(recognized)} · DBR simulasi:{" "}
          <strong>
            {ratio === null
              ? "Lengkapi pendapatan dan cicilan"
              : `${ratio.toFixed(1)}%`}
          </strong>
        </p>
      </section>
    </>
  );
}

export {CreditAnalysis as CreditView} from "@/components/v4/credit-analysis";
