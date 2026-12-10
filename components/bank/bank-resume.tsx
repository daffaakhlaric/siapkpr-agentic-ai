"use client";
// Resume KPR untuk dicetak, mengikuti mockup "resume KPR fixed income" (PDF 8 halaman):
// 1 Ringkasan & kelayakan, 2 Skor kredit SLIK 5 tahun, 3 Arus kas, 4 Hasil verifikasi, 5 Lokasi rumah & kantor, 6 Properti, 7 Rekomendasi.
// Dirender lewat portal ke <body> hanya saat mencetak; di layar tidak tampil. Angka dari data nyata; yang belum ada tampil "—" atau "Belum tersambung".
import { useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import type { State } from "@/lib/v4/engine";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { cashMonths, cashSummary, slikView, type affordability } from "@/lib/v4/bank-detail";
import { reference } from "@/lib/v4/bank-queue";
import { statementRows } from "@/lib/v4/bank-statements";
import { salaryRows, statementSummaries } from "@/lib/v4/document-readout";
import { bandVerdict, distanceBands } from "@/lib/v4/vendor/address";
import { useVendorChecks } from "./bank-verify";
import { Bars, PairBars } from "./charts";
import { fmtDate, fmtJt, fmtRp } from "./ui";
import { yearsText } from "@/lib/v4/vendor/phone-text";
import { ReadinessCard } from "./readiness-card";
import { characterInfo, slikCharacter } from "@/lib/v4/slik-character";
import { readinessSummary } from "@/lib/v4/readiness";
import { racTotal, racTotalRows } from "@/lib/v4/rac-total";

const TEAL = "#136f6a", TEAL2 = "#4fa79f", TEAL3 = "#93cdc4", ORANGE = "#f4a259";
const MN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const longDate = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });
const pctTxt = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v.toLocaleString("id-ID", { maximumFractionDigits: 1 }) + "%");
const live = (s: State) => (s.financial_documents || []).filter((d) => d.status !== "superseded");
const phoneTxt = (p?: string | null) => (p ? p.replace(/^\+?62/, "0").replace(/(\d{4})(\d{4})(\d+)/, "$1–$2–$3") : "—");

/** Jenis kelamin dan tanggal lahir dari 16 digit NIK (digit 7–12 = DDMMYY, tanggal +40 untuk perempuan). */
export function fromNik(nik: string | null | undefined, todayIso: string) {
  if (!nik || !/^\d{16}$/.test(nik)) return null;
  let d = Number(nik.slice(6, 8));
  const m = Number(nik.slice(8, 10)), yy = Number(nik.slice(10, 12));
  const female = d > 40;
  if (female) d -= 40;
  if (d < 1 || d > 31 || m < 1 || m > 12) return null;
  const nowYY = Number(todayIso.slice(2, 4));
  const y = (yy > nowYY ? 1900 : 2000) + yy;
  const dob = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return { gender: female ? "Perempuan" : "Laki-laki", dob };
}
const ageOf = (dob: string, t: string) => { const a = Number(t.slice(0, 4)) - Number(dob.slice(0, 4)); return t.slice(5) < dob.slice(5) ? a - 1 : a; };
const marital: Record<string, string> = { married: "Menikah", single: "Belum menikah", widowed: "Cerai" };

type Advice = { headline: string; summary: string; good: string[]; risk: string[]; need: string[] };
type Props = {
  id: string; lead: any; state: State; source: any; aff: ReturnType<typeof affordability>; projectName?: string | null;
  nikRaw: string | null; nikMasked: string | null; maxTenor: number | null; maxAge: number; advice: Advice; onDone: () => void;
};

/** Komponen cetak: menunggu data selesai dimuat, memanggil dialog cetak, lalu menutup diri. */
export function ResumePrint(p: Props) {
  const credits = useQuery({ queryKey: ["v2", "snapshot", p.id, "credits-borrower"], queryFn: () => api<any>({ resource: "snapshot", lead_id: p.id, kind: "credits-borrower" }) });
  const vq = useVendorChecks(p.id);
  const ready = !credits.isLoading && !vq.isLoading;
  const { onDone } = p;
  useEffect(() => {
    if (!ready) return;
    const done = () => onDone();
    window.addEventListener("afterprint", done, { once: true });
    const t = window.setTimeout(() => window.print(), 300);
    return () => { window.clearTimeout(t); window.removeEventListener("afterprint", done); };
  }, [ready, onDone]);
  if (typeof document === "undefined") return null;
  return createPortal(<ResumeDocument {...p} credits={credits.data?.value || null} services={vq.data?.services || []} />, document.body);
}

export function ResumeDocument({ id, lead, state, source, aff, projectName, nikRaw, nikMasked, maxTenor, maxAge, advice, credits, services }: Props & { credits: any; services: any[] }) {
  const t = today();
  const e = initialEnrichment(state);
  const b: any = e.borrower, s: any = e.co_borrower, prop: any = e.property;
  const joint = e.application === "joint";
  const idn = fromNik(nikRaw, t);
  const dob = b.birth_date || b.manual_birth_date || idn?.dob || null;
  const docs = live(state);
  const pays = salaryRows(docs, "borrower").map((r) => r.payment_date).filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d));
  const payday = pays.length ? Number(pays.at(-1)!.slice(8, 10)) : null;
  const summary = credits?.visible_summary || source?.visible_summary || {};
  const v = useMemo(() => slikView(credits?.credits || [], summary, t), [credits, summary, t]);
  const totalRows = useMemo(() => racTotalRows(state, source, credits?.credits || [], t), [state, source, credits, t]);
  const tot = useMemo(() => racTotal(totalRows), [totalRows]);
  const readiness = readinessSummary({ score1000: tot.score1000, provisional: tot.provisional, coverage: tot.coverage, rows: totalRows, rpc: aff.dti, limit: aff.limit, overLimit: aff.overLimit, kolNow: v.kolNow ?? null, income: aff.combined, existing: v.installments ?? aff.current, maxTenor: maxTenor ?? null });
  const months = cashMonths(statementRows(state, "borrower").map((r) => r.value) as any, statementSummaries(docs, "borrower") as any).slice(-12);
  const cash = cashSummary(months);
  const svc = (k: string) => services.find((x) => x.key === k);
  const addr: any = svc("address");
  const resumeAt = state.scores.at(-1)?.calculated_at || lead.last_checked_at || new Date().toISOString();
  const worst = v.worstFacility;
  const kolColor = (k: number | null) => (k === null ? undefined : k === 1 ? "#1f8a4c" : k === 2 ? "#b7791f" : "#c2410c");

  return (
    <div className="bk-resume" aria-hidden="true">
      <header className="rs-top">
        <div className="rs-logo"><span className="rs-mark" />SiapKPR</div>
        <div className="rs-ref">No. Ref: {reference(id)}<br />Tanggal: {longDate(resumeAt)}</div>
      </header>
      <h1>Resume KPR — {lead.name}</h1>

      {/* 1 */}
      <h2>1 · Ringkasan &amp; kelayakan</h2>
      <div style={{ marginBottom: 10 }}><ReadinessCard sum={readiness} compact /></div>
      <div className="rs-kv c3">
        {([
          ["Nama Pemohon", lead.name], ["NIK", nikMasked || "—"], ["Telepon", phoneTxt(b.phone)],
          ["Pekerjaan", [b.employment, b.employer].filter(Boolean).join(" — ") || "—"], ["Tipe Penghasilan", b.employment || "—"], ["Status Pernikahan", marital[b.marital || (state.scores.at(-1) as any)?.inputs?.marital] || b.marital || "—"],
          ["Jenis Kelamin (dari NIK)", b.gender || idn?.gender || "—"], ["Tanggal Lahir · Usia", dob ? `${fmtDate(dob)} · ${ageOf(dob, t)} tahun` : "—"], ["Tenor Maks. KPR", maxTenor === null ? "—" : `${maxTenor} tahun (s.d. usia ${maxAge}, sementara)`],
          ["Tanggal Gajian", payday ? `Setiap tanggal ${payday}` : "—"],
        ] as [string, string][]).map(([k, x]) => <div key={k}><small>{k}</small><b>{x}</b></div>)}
      </div>
      {joint && (
        <div className="rs-box">
          <div className="rs-boxhead"><span>Data pasangan</span><em>Penghasilan gabungan</em></div>
          <div className="rs-kv c3">
            <div><small>Nama</small><b>{s.name || "—"}</b></div>
            <div><small>Pekerjaan</small><b>{[s.employment, s.employer].filter(Boolean).join(" — ") || "—"}</b></div>
            <div><small>Penghasilan</small><b>{fmtJt(aff.spouse)}{aff.spouse !== null ? "/bln" : ""}</b></div>
          </div>
          <p className="rs-note">Penghasilan pasangan digabung dalam perhitungan kemampuan bayar (joint income).</p>
        </div>
      )}
      <div className="rs-tiles c3">
        <Tile k="Pendapatan utama" v={fmtRp(aff.applicant)} s={`pemohon${b.employment ? ` — ${b.employment.toLowerCase()}` : ""}`} />
        <Tile k="Pendapatan pasangan" v={joint ? fmtRp(aff.spouse) : "—"} s={joint ? s.name || "pasangan" : "pengajuan individual"} />
        <Tile k="Estimasi cicilan KPR bulanan" v={fmtRp(aff.kpr ?? prop.installment ?? null)} s="KPR yang diajukan" />
        <Tile k="Total pinjaman aktif" v={fmtRp(v.activeTotal)} s={`${v.activeCount} fasilitas · ${v.lenders} lender`} />
        <Tile k="Estimasi cicilan bulanan berjalan" v={fmtRp(v.installments ?? aff.current)} s="di luar KPR yang diajukan" />
        <Tile k="RPC" v={pctTxt(aff.dti)} s={`termasuk KPR baru${aff.limit !== null ? ` · batas bank ${aff.limit}%` : ""}`} color={aff.overLimit ? "#c2410c" : aff.dti !== null ? "#1f8a4c" : undefined} />
      </div>
      <div className="rs-tiles c2">
        <Tile k="Kolektibilitas saat ini" v={v.kolNow ? `Kol ${v.kolNow}` : "—"} s={v.kolNow === 1 ? "lancar — seluruh fasilitas" : v.kolNow ? "ada tunggakan" : "belum ada data SLIK"} color={kolColor(v.kolNow)} big />
        <Tile k="Kolektibilitas terburuk" v={v.kolWorst ? `Kol ${v.kolWorst}` : "—"} s={worst ? `${worst.type} ${worst.org}${worst.worstDate ? `, ${worst.worstDate.slice(0, 4)}` : ""}${worst.active ? "" : " — lunas"}` : "riwayat 5 tahun"} color={kolColor(v.kolWorst)} big />
        <Tile k="Total kol 5 hapus buku" v={v.badDebt ? fmtRp(v.badDebt) : "—"} s={v.badDebt ? "write-off tercatat" : "tidak ada write-off"} />
        <Tile k="Total kol 5 aktif + hapus buku" v={summary.total_kol5_exposure_idr ? fmtRp(Number(summary.total_kol5_exposure_idr)) : "—"} s={summary.total_kol5_exposure_idr ? "tunggakan macet berjalan" : "tidak ada tunggakan macet berjalan"} />
      </div>
      <div className="rs-box plain">
        <div className="rs-boxhead"><span>Cara membaca angka di atas</span></div>
        <div className="rs-read">
          <p><b>RPC</b> (setara DTI/DBR) — total seluruh cicilan per bulan, termasuk KPR yang diajukan, dibagi penghasilan bulanan{aff.combined ? ` (${fmtJt(aff.combined)}${joint ? " gabungan" : ""})` : ""}. Makin rendah makin aman.</p>
          <p><b>Kolektibilitas</b> — kualitas pembayaran menurut SLIK OJK: Kol 1 lancar, Kol 2 dalam perhatian khusus, Kol 3–4 kurang lancar/diragukan, Kol 5 macet.</p>
          <p><b>Kolektibilitas Terburuk</b> — status terburuk yang pernah tercatat dalam 5 tahun terakhir, meski sudah diselesaikan.</p>
          <p><b>Hapus Buku</b> (write-off) — pinjaman macet yang telah dihapusbukukan oleh pemberi kredit. Tanda “—” berarti tidak ada catatan.</p>
        </div>
      </div>

      {/* 2 */}
      <h2>2 · Skor kredit — riwayat 5 tahun (SLIK)</h2>
      {(() => { const ch = slikCharacter(credits?.credits || [], t, aff.combined); return ch.level === null ? null : <p style={{ margin: "0 0 8px" }}><b>Karakter debitur (analisis SLIK): </b><b style={{ color: characterInfo[ch.level].color, background: characterInfo[ch.level].bg, padding: "1px 8px", borderRadius: 99 }}>{ch.label}</b> — {ch.summary} <em>(analisis sementara, ambang belum ditetapkan BTN)</em></p>; })()}
      <div className="rs-card" style={{ marginBottom: 10 }}>
        <h3>Skor total (skala 1–1.000)</h3>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <b style={{ fontSize: "30pt", lineHeight: 1 }}>{tot.score1000 === null ? "—" : tot.score1000.toLocaleString("id-ID")}</b>
          <span>dari 1.000{tot.score100 !== null ? " · rata-rata tertimbang " + tot.score100.toLocaleString("id-ID") + " dari 100" : ""}</span>
        </div>
        <p className="rs-note">{[100, 75, 50, 25].map((x) => tot.counts[x as 100 | 75 | 50 | 25] + " indikator skor " + x).join(" · ")} · {tot.counts.none} belum ada skor · {tot.scoredCount} dari {tot.total} indikator terhitung ({tot.coverage}% bobot).{tot.provisional ? " Sebagian skor masih pratinjau dari profil atau sementara (rumus belum final); bukan skor resmi." : ""}</p>
        <table className="rs-table tight">
          <thead><tr><th>Indikator</th><th>Skor</th><th>Bobot</th><th>Poin</th><th>Sumber</th></tr></thead>
          <tbody>{totalRows.map((r) => <tr key={r.key}><td>{r.label}</td><td>{r.score === null ? "—" : r.score.toLocaleString("id-ID")}</td><td>{r.weight.toLocaleString("id-ID")}%</td><td>{r.score === null ? "—" : ((r.score * r.weight) / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })}</td><td>{r.source ?? "belum ada"}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="rs-tiles c4">
        <Tile k="Kolektibilitas" v={v.kolNow ? `Kol ${v.kolNow}` : "—"} color={kolColor(v.kolNow)} />
        <Tile k="Pinjaman aktif" v={fmtRp(v.activeTotal)} s={`${v.activeCount} fasilitas · ${v.lenders} lender`} />
        <Tile k="Cicilan berjalan" v={fmtRp(v.installments)} s="per bulan" />
        <Tile k="NPL berjalan" v={v.npl === null ? "—" : fmtRp(v.npl)} s={v.npl ? "baki fasilitas Kol 3–5" : v.npl === 0 ? "tidak ada" : "belum ada data"} color={v.npl ? "#c2410c" : v.npl === 0 ? "#1f8a4c" : undefined} />
      </div>
      {!v.list.length ? <p className="rs-note">Data fasilitas SLIK belum tersedia untuk lead ini. Jalankan atau sinkronkan BI Checking di tab SLIK.</p> : (
        <>
          <div className="rs-grid2">
            <div className="rs-card"><h3>Jumlah pinjaman berjalan</h3><Bars labels={v.years.map(String)} values={v.perYear.map((y) => y.active)} color={TEAL} height={90} /></div>
            <div className="rs-card"><h3>Jumlah lender (unik)</h3><Bars labels={v.years.map(String)} values={v.perYear.map((y) => y.lenders)} color={TEAL2} height={90} /><p className="rs-note">Lender unik — satu lender dapat memiliki lebih dari satu fasilitas berjalan.</p></div>
            <div className="rs-card"><h3>Pinjaman baru (Rp jt)</h3><Bars labels={v.years.map(String)} values={v.perYear.map((y) => y.newJt)} color={TEAL3} height={90} /></div>
            <div className="rs-card">
              <h3>Kol terburuk per pinjaman (1 = lancar)</h3>
              <table className="rs-table tight">
                <thead><tr><th>Pinjaman</th>{v.years.map((y) => <th key={y} className="c">{y}</th>)}</tr></thead>
                <tbody>{v.list.map((f, i) => <tr key={f.id}><td><b>{i + 1} · {f.type}</b><br /><small>{f.org}</small></td>{v.years.map((y) => { const c = v.cell(f, y); return <td key={y} className="c">{c === null ? <small>—</small> : c === "unknown" ? <span className="rs-kol na">?</span> : <span className={"rs-kol k" + c}>{c}</span>}</td>; })}</tr>)}</tbody>
              </table>
              <p className="rs-note">Kol terburuk yang tercatat pada tahun berjalan per fasilitas. — = fasilitas belum / tidak lagi berjalan. ? = berjalan, kol tahun itu tidak diberikan sumber.</p>
            </div>
          </div>
          <div className="rs-card">
            <div className="rs-boxhead"><h3>Kolektibilitas per bulan (5 tahun)</h3><span className="rs-legend">{[1, 2, 3, 4, 5].map((k) => <span key={k}><i className={"k" + k} />Kol {k}</span>)}<span><i className="na" />tidak diketahui</span></span></div>
            <table className="rs-kolgrid">
              <thead><tr><th />{MN.map((m) => <th key={m}>{m}</th>)}</tr></thead>
              <tbody>{v.grid.map((row, yi) => <tr key={v.years[yi]}><th>{v.years[yi]}</th>{row.map((c, mi) => <td key={mi}><i className={c === null ? "none" : c === "unknown" ? "na" : "k" + c} /></td>)}</tr>)}</tbody>
            </table>
            <p className="rs-note">Sumber SLIK hanya memberi kol saat ini dan kol terburuk beserta tanggalnya. Bulan lain ditandai abu-abu (tidak diketahui), tidak dianggap lancar.</p>
          </div>
        </>
      )}
      <div className="rs-box warm">
        <div className="rs-boxhead"><span>Temuan — riwayat skor kredit (SLIK)</span></div>
        <p>{!v.list.length ? "Belum ada data SLIK untuk ditelaah." : worst ? `Terdapat riwayat Kol ${worst.kolWorst}${worst.worstDate ? ` pada ${worst.worstDate.slice(0, 4)}` : ""} (${worst.type} — ${worst.org}${worst.plafon ? `, plafon ${fmtJt(worst.plafon)}` : ""}). ${worst.active ? `Fasilitas masih berjalan dengan kol saat ini ${worst.kolNow ? `Kol ${worst.kolNow}` : "tidak diketahui"}.` : "Fasilitas tersebut sudah tidak berjalan."}${v.kolNow === 1 ? " Kolektibilitas saat ini Kol 1 untuk seluruh fasilitas." : ""}` : `Tidak ada riwayat kol di atas 1 pada ${v.list.length} fasilitas yang tercatat.`}</p>
        {(state.notes || []).length > 0 && (
          <>
            <div className="rs-boxhead" style={{ marginTop: 10 }}><span>Catatan lead</span></div>
            {(state.notes || []).slice(-2).map((n) => <blockquote key={n.id}>{n.text}<small> — dicatat {fmtDate(n.at)}</small></blockquote>)}
          </>
        )}
      </div>

      {/* 3 */}
      <h2>3 · Arus kas — mutasi rekening 12 bulan</h2>
      <div className="rs-boxhead"><b>Rekening pemohon</b><small>{lead.name}{payday ? ` · gaji masuk setiap tanggal ${payday}` : ""}</small></div>
      {!cash ? <p className="rs-note">Belum ada rekening koran yang terbaca.</p> : (
        <>
          <div className="rs-tiles c4">
            <Tile k="Rata-rata masuk" v={fmtJt(cash.inn)} color={TEAL} />
            <Tile k="Rata-rata keluar" v={fmtJt(cash.out)} color="#c2410c" />
            <Tile k="Margin" v={fmtJt(cash.margin)} color={cash.margin >= 0 ? "#1f8a4c" : "#c2410c"} />
            <Tile k="Rasio margin" v={cash.ratio === null ? "—" : cash.ratio + "%"} color={(cash.ratio ?? 0) >= 0 ? "#1f8a4c" : "#c2410c"} />
          </div>
          <div className="rs-card"><PairBars labels={months.map((m) => MN[Number(m.month.slice(5)) - 1])} a={months.map((m) => m.inn / 1e6)} b={months.map((m) => m.out / 1e6)} aColor={TEAL} bColor={ORANGE} height={120} /><p className="rs-note">Rp juta per bulan, {cash.months} bulan terbaca. Pindah buku ke rekening sendiri tidak dihitung sebagai dana keluar.</p></div>
        </>
      )}

      {/* 4 */}
      <h2>4 · Hasil verifikasi</h2>
      <DocTable docs={docs} />
      <CheckTable title="Identitas pemohon — nomor telepon" sub="Pemeriksaan atas nomor telepon yang didaftarkan pemohon, untuk memastikan nomor tersebut benar miliknya dan sudah lama digunakan." rows={phoneRows(b.phone, svc("phone"))} />
      {joint && <CheckTable title="Identitas pasangan — nomor telepon" sub="Pemeriksaan yang sama atas nomor telepon pasangan, karena penghasilan pasangan turut diperhitungkan." rows={phoneRows(s.phone, { detail: "Cek nomor HP pasangan belum diaktifkan (panggilan berbayar terpisah)." })} />}
      <CheckTable title="Perusahaan" rows={[
        ["Profil perusahaan", b.employer || "—", "Belum tersambung", "na", "Layanan registri usaha Indonesia belum terkonfirmasi, jadi alamat, situs, media sosial, dan status badan usaha belum diperiksa otomatis."],
      ]} />
      <CheckTable title="Penyaringan daftar pengawasan" sub="Pencocokan nama pemohon dan pasangan dengan daftar pejabat publik (PEP) serta daftar sanksi." rows={[
        ["Daftar PEP dan sanksi", `${lead.name} (pemohon)`, "Belum tersambung", "na", "Layanan penyaringan daftar pengawasan belum tersambung."],
        ...(joint ? [["Daftar PEP dan sanksi", `${s.name || "Pasangan"} (pasangan)`, "Belum tersambung", "na", "Layanan penyaringan daftar pengawasan belum tersambung."] as Row] : []),
      ]} />

      {/* 5 */}
      <h2 className="rs-break">5 · Lokasi rumah &amp; kantor</h2>
      <div className="rs-box plain">
        <p>Verifikasi lokasi dilakukan atas nomor telepon <b>{phoneTxt(b.phone)}</b>. Data lokasi bersumber dari operator telekomunikasi pemilik nomor, yang membandingkan titik keberadaan perangkat terhadap alamat rumah dan kantor yang dilaporkan, lalu melaporkan pita jarak. Titik perjalanan individual tidak ditampilkan maupun disimpan.{addr?.sample ? " Hasil saat ini memakai data contoh." : ""}</p>
      </div>
      {(["home", "office"] as const).map((k) => {
        const r = addr && addr.status !== "pending" ? addr.summary?.[k] : null;
        const verdict = r?.verdict || bandVerdict(r?.band);
        const pt = k === "home" ? b.home_point : b.office_point;
        const text = k === "home" ? b.home_address : [b.employer, b.address].filter(Boolean).join(", ");
        return (
          <div key={k} className="rs-card">
            <div className="rs-boxhead"><span><em className="rs-chip">{k === "home" ? "Rumah" : "Kantor"}</em> {k === "home" ? (b.domicile_same_as_ktp ? "Domisili — sesuai KTP" : "Domisili") : `${b.employer || "Tempat kerja"} — tempat kerja`}</span>
              <em className={"rs-verdict " + (verdict === "match" ? "ok" : verdict === "review" ? "warn" : verdict === "mismatch" ? "bad" : "na")}>{r?.band ? `${verdict === "match" ? "✓ Cocok" : verdict === "review" ? "Perlu telaah" : "Tidak cocok"} — pita ${r.band} (${distanceBands[r.band]?.label})` : "Belum dijalankan"}</em>
            </div>
            <div className="rs-kv c2">
              <div><small>Alamat {k === "home" ? "rumah" : "kantor"} yang dilaporkan</small><b>{text || "—"}</b>{pt && <small>Koordinat referensi {pt.lat.toFixed(5)} / {pt.lng.toFixed(5)}</small>}</div>
              <div className="rs-rows">
                <div><span>Pita jarak</span><b>{r?.band ? `${r.band} · ${distanceBands[r.band]?.label}` : "—"}</b></div>
                <div><span>Radius kecocokan</span><b>500 m (sementara)</b></div>
                <div><span>Hari terdeteksi</span><b>—</b></div>
                <div><span>Waktu deteksi dominan</span><b>—</b></div>
              </div>
            </div>
          </div>
        );
      })}
      <p className="rs-note">Jarak rumah ke kantor (garis lurus): {typeof b.address_check?.distances?.home_to_office_km === "number" ? b.address_check.distances.home_to_office_km.toLocaleString("id-ID") + " km" : "—"}. Hari terdeteksi dan waktu deteksi dominan tidak diberikan layanan verifikasi alamat. Batas “cocok” pita A–B (≤ 500 m) masih sementara sampai ada aturan BTN.</p>

      {/* 6 */}
      <h2>6 · Properti</h2>
      <div className="rs-kv c2">
        {([["Proyek", projectName || prop.project || "—"], ["Lokasi", b.project_point?.label || prop.project_point?.label || "—"], ["Unit yang dibeli", prop.name || "—"], ["Harga", fmtRp(prop.price ?? null)], ["Plafon KPR", fmtRp(prop.kpr ?? null)], ["Tenor", prop.tenor_years ? `${prop.tenor_years} tahun` : "—"], ["Developer", "— (belum tersedia dari sumber)"], ["Status sertifikat", "— (belum tersedia dari sumber)"]] as [string, string][]).map(([k, x]) => <div key={k}><small>{k}</small><b>{x}</b></div>)}
      </div>

      {/* 7 */}
      <h2>7 · Rekomendasi SiapKPR</h2>
      <div className="rs-box warm">
        <div className="rs-boxhead"><span>Kesimpulan</span><em>sementara</em></div>
        <p className="rs-head">{advice.headline}</p>
        <p>{advice.summary}</p>
      </div>
      <div className="rs-boxhead"><span className="rs-h3">Faktor pertimbangan</span></div>
      <div className="rs-grid2">
        <div className="rs-card soft"><h3>Faktor pendukung</h3>{advice.good.length ? <ul>{advice.good.map((x) => <li key={x}>{x}.</li>)}</ul> : <p className="rs-note">Belum ada.</p>}</div>
        <div className="rs-card soft"><h3>Data yang masih perlu</h3>{advice.need.length ? <ul>{advice.need.map((x) => <li key={x}>{x}.</li>)}</ul> : <p className="rs-note">Tidak ada.</p>}</div>
      </div>
      {advice.risk.length > 0 && (
        <div className="rs-box warm">
          <div className="rs-boxhead"><span>Catatan yang perlu ditinjau bank</span></div>
          <ul>{advice.risk.map((x) => <li key={x}>{x}.</li>)}</ul>
        </div>
      )}
      <p className="rs-note">Rekomendasi ini disusun dari aturan tetap atas data yang diverifikasi SiapKPR per {longDate(resumeAt)} dan bersifat masukan. Keputusan pemberian kredit sepenuhnya berada pada kebijakan bank.</p>
      <footer className="rs-foot"><span>Dihasilkan oleh SiapKPR · {longDate(new Date().toISOString())}<br />Dokumen ini bersifat rahasia dan hanya untuk bank tujuan</span></footer>
    </div>
  );
}

function Tile({ k, v, s, color, big }: { k: string; v: string; s?: string; color?: string; big?: boolean }) {
  return <div className={"rs-tile" + (big ? " big" : "")}><small>{k}</small><b style={color ? { color } : undefined}>{v}</b>{s && <span>{s}</span>}</div>;
}

type Row = [string, string, string, "ok" | "warn" | "bad" | "na", string];
/** Baris cek nomor HP dari hasil layanan (pemohon). Pasangan belum dijalankan. */
const phoneRows = (phone?: string | null, svc?: any): Row[] => {
  const s = svc?.status === "done" ? svc.summary : null, p = phoneTxt(phone), ex = svc?.sample ? " (data contoh)" : "";
  if (!s) {
    const why = svc?.status === "no_record" ? "Operator tidak punya data nomor ini." : svc ? svc.detail || "Belum dijalankan." : "Belum dijalankan.";
    return [["Kecocokan nomor dengan NIK", p, "Belum ada hasil", "na", why], ["NIK terdaftar di nomor ini", p, "Belum ada hasil", "na", why], ["Usia nomor telepon", p, "Belum ada hasil", "na", why]];
  }
  return [
    ["Kecocokan nomor dengan NIK", p, s.match === "match" ? "Cocok" : s.match === "historical" ? "Perlu telaah" : "Tidak cocok", s.match === "match" ? "ok" : s.match === "historical" ? "warn" : "bad", (s.match === "match" ? `NIK pemohon adalah pemilik nomor saat ini${s.registeredOn ? `, terdaftar sejak ${fmtDate(s.registeredOn)}` : ""}.` : s.match === "historical" ? "NIK pernah terdaftar di nomor ini, bukan pemilik terbaru." : "NIK tidak pernah terdaftar di nomor ini.") + ex],
    ["NIK terdaftar di nomor ini", p, s.registeredIdCount === null ? "—" : `${s.registeredIdCount} NIK`, s.registeredIdCount === 1 ? "ok" : s.registeredIdCount ? "warn" : "na", (s.registeredIdCount === 1 ? "Nomor hanya pernah dipakai satu NIK." : s.registeredIdCount ? "Nomor pernah berpindah pemilik." : "Tidak diberikan layanan.") + ex],
    ["Usia nomor telepon", p, yearsText(s.tenureOnNikDays ?? s.tenureDays), s.tenureOnNikDays !== null && s.tenureOnNikDays >= 730 ? "ok" : "warn", `Atas NIK pemohon ${yearsText(s.tenureOnNikDays)}; sejak pertama terdaftar ${yearsText(s.tenureDays)}.${ex}`],
  ];
};
function CheckTable({ title, sub, rows }: { title: string; sub?: string; rows: Row[] }) {
  return (
    <section className="rs-sec">
      <h4>{title}</h4>
      {sub && <p className="rs-note">{sub}</p>}
      <table className="rs-table">
        <thead><tr><th>Item</th><th>Yang diperiksa</th><th>Hasil</th><th>Detail</th></tr></thead>
        <tbody>{rows.map(([a, b, c, tone, d], i) => <tr key={i}><td><b>{a}</b></td><td>{b}</td><td><span className={"rs-pill " + tone}>{c}</span></td><td>{d}</td></tr>)}</tbody>
      </table>
    </section>
  );
}
const docNames: Record<string, [string, string]> = {
  ktp: ["KTP", "Keabsahan data KTP"], kk: ["Kartu Keluarga", "Susunan keluarga"], salary: ["Slip Gaji", "Tanggal & nominal gaji vs rekening koran"], statement: ["Rekening Koran", "Mutasi & saldo"],
  employment: ["Surat Keterangan Kerja", "Data pemberi kerja"], nib: ["NIB", "Legalitas usaha"], income: ["Bukti penghasilan usaha", "Penghasilan"], credit: ["Dokumen kredit", "Kewajiban"], repayment: ["Bukti pelunasan", "Kewajiban"], other: ["Dokumen lain", "Pendukung"],
};
function DocTable({ docs }: { docs: ReturnType<typeof live> }) {
  const groups = Object.entries(docs.reduce<Record<string, typeof docs>>((a, d) => ({ ...a, [d.owner + ":" + d.kind]: [...(a[d.owner + ":" + d.kind] || []), d] }), {}));
  const ok = groups.filter(([, l]) => l.every((d) => d.status === "verified")).length;
  const rows: Row[] = groups.map(([key, list]) => {
    const [owner, kind] = key.split(":");
    const [name, what] = docNames[kind] || [kind, ""];
    const months = [...new Set(list.flatMap((d) => d.periods || [d.month]))].filter(Boolean).sort();
    const m: any = list.at(-1)!.metadata || {};
    const bad = list.some((d) => d.status === "rejected"), good = list.every((d) => d.status === "verified");
    const detail = kind === "ktp" ? [m.nik_masked && `NIK ${m.nik_masked}`, m.employee && `nama ${m.employee}`, m.birth_date && `lahir ${fmtDate(m.birth_date)}`].filter(Boolean).join(", ") || "Hasil baca KTP belum lengkap."
      : kind === "kk" ? (typeof m.member_count === "number" ? `Kepala keluarga ${m.family_head || "—"}, ${m.member_count} anggota.` : "Jumlah anggota belum terbaca.")
      : kind === "salary" ? `Cakupan ${months.length} bulan. Gaji bersih terakhir ${fmtRp(m.net ?? null)}${m.payment_date ? `, dibayar ${fmtDate(m.payment_date)}` : ""}.`
      : kind === "statement" ? `Cakupan ${months.length} bulan${m.bank ? `, bank ${m.bank}` : ""}${m.account_last4 ? ` ••${m.account_last4}` : ""}.`
      : kind === "employment" ? [m.employer, m.position, m.employee_status, m.start_date && `sejak ${fmtDate(m.start_date)}`].filter(Boolean).join(" · ") || "Isi surat belum terbaca."
      : `${list.length} file.`;
    const reason = bad ? list.find((d) => d.reason)?.reason : null;
    return [`${name}${owner === "co_borrower" ? " Pasangan" : ""}${["salary", "statement"].includes(kind) ? ` (${months.length} bulan)` : ""}`, what, bad ? "Ditolak" : good ? "Terverifikasi" : "Menunggu", bad ? "bad" : good ? "ok" : "warn", detail + (reason ? ` Alasan: ${reason}` : "")];
  });
  return rows.length ? <CheckTable title={`Keaslian dokumen (${ok}/${groups.length} terverifikasi)`} rows={rows} /> : <section className="rs-sec"><h4>Keaslian dokumen</h4><p className="rs-note">Belum ada dokumen yang diunggah.</p></section>;
}
