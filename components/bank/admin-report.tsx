"use client";
// Laporan & Analitik admin SiapKPR (mockup "Admin: Laporan & Analitik (baru)"). Semua angka dari /api/report.
// Filter hidup di URL supaya bisa dibagikan dan bertahan saat dimuat ulang.
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { isInternal } from "@/lib/v2/portal";
import { leadHref } from "@/lib/v4/navigation";
import { periodText, programStatusText, parseReportQuery, toSearchParams, type Change, type Report, type ReportPeriod, type ReportQuery } from "@/lib/v4/report-analytics";
import type { Impact } from "@/lib/v4/report-impact";
import type { ReportSchedule } from "@/lib/v4/report-schedule";
import { reportAction, reportApi, reportDownload } from "@/lib/v4/report-client";
import { programLabels } from "@/lib/v4/program-summary";
import { V4Report } from "@/components/v4/report";
import { Composition, Spark, WeeklyChart, decimal } from "./report-charts";
import { Badge, Button, Empty, Field, Input, Notice, QueryState, Select, Sheet, Skeleton, fmtJt, fmtNum, fmtRp } from "./ui";

export type ReportData = Omit<Report, "projects"> & { byProject: Report["projects"]; query: ReportQuery; impact: Impact | null; projects: { id: string; name: string }[]; schedule: ReportSchedule | null; canSchedule: boolean; unreadable: number };

const longDate = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const programTone = { active: "green", draft: "amber", completed: "blue" } as const;

function ChangeText({ change, neutral }: { change: Change; neutral?: boolean }) {
  if (change.kind === "baru") return <><b>baru</b>, periode lalu kosong</>;
  if (change.kind === "sama") return <>Tetap dibanding periode lalu</>;
  const up = change.value > 0;
  return (
    <>
      <b className={neutral ? "" : up ? "bk-rep-up" : "bk-rep-down"}>
        {up ? "▲ +" : "▼ −"}
        {fmtNum(Math.abs(change.value))}
        {change.kind === "persen" ? "%" : ""}
      </b>{" "}
      vs periode lalu
    </>
  );
}

function Kpi({ label, value, spark, color, change, note, alert, href }: { label: string; value: string; spark: number[]; color: string; change: React.ReactNode; note?: React.ReactNode; alert?: boolean; href?: string }) {
  const body = (
    <>
      <span className="bk-eyebrow">{label}</span>
      <span className="bk-rep-kpi-value">
        <b>{value}</b>
        <Spark values={spark} color={color} />
      </span>
      <span className="bk-sub">{change}</span>
      {note && <span className="bk-sub">{note}</span>}
    </>
  );
  const cls = "bk-card bk-rep-kpi" + (alert ? " alert" : "");
  return href ? <Link className={cls} href={href}>{body}</Link> : <div className={cls} role="group" aria-label={label}>{body}</div>;
}

function ProgramCard({ card, activeTotal }: { card: Report["programs"][number]; activeTotal: number }) {
  const dash = (v: number | null, f: (n: number) => string) => (v === null ? "Belum ada data" : f(v));
  const own: [string, string][] =
    card.kind === "saving"
      ? [["Setoran tepat waktu", dash(card.onTime, (n) => n + "%")], ["Rata-rata tabungan terkumpul", dash(card.averageSaved, fmtJt)]]
      : [["Utang terlunasi (fasilitas)", `${fmtNum(card.settled)} dari ${fmtNum(card.facilities)}`], ["Rata-rata kenaikan skor", dash(card.scoreGain, (n) => `${n > 0 ? "+" : ""}${decimal(n)} poin`)]];
  const rows: [string, string][] = [["Nasabah aktif", fmtNum(card.customers)], ["Rata-rata progres", dash(card.progress, (n) => n + "%")], ...own, ["Siap diajukan", fmtNum(card.ready)]];
  return (
    <section className="bk-card" aria-label={programLabels[card.kind]}>
      <div>
        <h2 className="bk-h2">{programLabels[card.kind]}</h2>
        <p className="bk-sub">{fmtNum(card.customers)} nasabah{activeTotal ? `, ${Math.round((card.customers / activeTotal) * 100)}% dari program aktif` : ""}</p>
      </div>
      <dl className="bk-rep-list">
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd><b>{v}</b></dd></div>)}
      </dl>
    </section>
  );
}

function ImpactCard({ impact }: { impact: Impact }) {
  const none = "belum ada data";
  const tiles: [string, string, string][] = [
    [`${decimal(impact.hoursSaved)} jam`, "Waktu admin dihemat", `perkiraan: ${fmtNum(impact.automatic)} tindakan × ${impact.minutesPerAction} menit`],
    [fmtNum(impact.sent), "Pesan terkirim agen", impact.replyRate === null ? none : `${impact.replyRate}% dibalas nasabah`],
    [impact.autoProofRate === null ? "—" : impact.autoProofRate + "%", "Bukti divalidasi otomatis", impact.autoProofRate === null ? none : "sisanya dicek admin"],
    [impact.onTime === null ? "—" : impact.onTime + "%", "Setoran tepat waktu", impact.onTime === null ? none : impact.onTimeDelta === null ? "pembanding sebelum agen belum ada" : `${impact.onTimeDelta >= 0 ? "naik" : "turun"} ${Math.abs(impact.onTimeDelta)} poin sejak agen aktif`],
    [impact.responseHours === null ? "—" : decimal(impact.responseHours) + " jam", "Waktu rata-rata respon", impact.responseHours === null ? none : "dari pesan masuk sampai dibalas"],
  ];
  return (
    <section className="bk-card" aria-label="Dampak otomasi">
      <div>
        <h2 className="bk-h2">Dampak otomasi</h2>
        <p className="bk-sub">Ukuran manfaat agen AI pada periode ini. <Link className="bk-link" href="/operations/companion?tab=kinerja">Buka Agen pendamping</Link></p>
      </div>
      <div className="bk-rep-impact">
        {tiles.map(([value, label, note]) => (
          <div key={label}><b>{value}</b><span>{label}</span><small>{note}</small></div>
        ))}
      </div>
    </section>
  );
}

function Schedule({ data, search, summary, close }: { data: ReportData; search: string; summary: string; close: () => void }) {
  const qc = useQueryClient();
  const [frequency, setFrequency] = useState(data.schedule?.frequency ?? "mingguan"),
    [recipients, setRecipients] = useState(data.schedule?.recipients.join(", ") ?? ""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      await reportAction(body);
      await qc.invalidateQueries({ queryKey: ["report"] });
      close();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog ref={ref} className="bk-rep-dialog" onClose={close} aria-labelledby="report-schedule-title">
      <h2 className="bk-h2" id="report-schedule-title">Jadwalkan laporan</h2>
      <Notice tone="warn">Repo belum punya pengirim email. Jadwal disimpan, tetapi laporan belum terkirim otomatis.</Notice>
      <Field label="Frekuensi">
        <Select value={frequency} placeholder={null} onChange={(v) => setFrequency(v as "mingguan" | "bulanan")} options={[["mingguan", "Mingguan"], ["bulanan", "Bulanan"]]} aria-label="Frekuensi" />
      </Field>
      <Field label="Penerima" help="Alamat email admin, pisahkan dengan koma.">
        <Input type="text" inputMode="email" value={recipients} onChange={(e) => setRecipients(e.target.value)} aria-label="Penerima" />
      </Field>
      <p className="bk-sub">Filter yang disimpan: {summary}</p>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="bk-rep-actions">
        {data.schedule && <Button variant="secondary" disabled={busy} onClick={() => send({ action: "schedule-remove" })}>Hapus jadwal</Button>}
        <Button variant="secondary" onClick={close}>Batal</Button>
        <Button disabled={busy} onClick={() => send({ action: "schedule", schedule: { frequency, filter: search, recipients: recipients.split(/[\s,;]+/).filter(Boolean) } })}>Simpan jadwal</Button>
      </div>
    </dialog>
  );
}

export function ReportView({ data, update, search, reload, reloading }: { data: ReportData; update: (patch: Partial<ReportQuery>) => void; search: string; reload: () => void; reloading: boolean }) {
  const q = data.query,
    k = data.kpi,
    r = data.range;
  const [term, setTerm] = useState(q.q),
    [custom, setCustom] = useState(q.period === "custom"),
    [draft, setDraft] = useState({ from: r.from, to: r.to }),
    [scheduling, setScheduling] = useState(false),
    [error, setError] = useState(""),
    menu = useRef<HTMLDetailsElement>(null);
  // Hanya perubahan URL dari luar (chip, reset, tombol kembali) yang menimpa isian.
  const sent = useRef(q.q);
  useEffect(() => {
    if (q.q === sent.current) return;
    sent.current = q.q;
    setTerm(q.q);
  }, [q.q]);
  useEffect(() => {
    if (term.trim() === q.q) return;
    const t = setTimeout(() => {
      sent.current = term.trim();
      update({ q: term.trim() });
    }, 350);
    return () => clearTimeout(t);
  }, [term, q.q]);

  type Chip = [string, Partial<ReportQuery>];
  const projectName = (id: string) => data.projects.find((p) => p.id === id)?.name ?? "Proyek tidak ditemukan";
  const chips: Chip[] = [
    [q.period === "custom" ? `${longDate(r.from)} – ${longDate(r.to)}` : periodText[q.period], { period: "30d", from: "", to: "" }],
    ...(q.q ? [[`Cari: ${q.q}`, { q: "" }] as Chip] : []),
    ...(q.project ? [[projectName(q.project), { project: "" }] as Chip] : []),
    ...(q.program ? [[programLabels[q.program], { program: "" }] as Chip] : []),
    ...(q.status ? [[programStatusText[q.status], { status: "" }] as Chip] : []),
  ];
  const barMax = Math.max(1, ...data.byProject.map((p) => p.saving));
  async function download(format: "csv" | "xlsx") {
    if (menu.current) menu.current.open = false;
    setError("");
    try {
      await reportDownload(search, format);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Sheet className="bk-rep">
      <header className="bk-head">
        <div>
          <span className="bk-eyebrow">Operasional SiapKPR</span>
          <h1>Laporan &amp; Analitik</h1>
          <p>Ringkasan lintas nasabah. Pengelolaan program dilakukan di detail nasabah.</p>
        </div>
        <div className="bk-head-actions">
          <Button variant="secondary" onClick={reload} disabled={reloading}>{reloading ? "Memuat…" : "Muat ulang"}</Button>
          <details className="bk-rep-menu" ref={menu}>
            <summary className="bk-btn secondary">Ekspor ▾</summary>
            <div>
              <button type="button" onClick={() => download("csv")}>CSV</button>
              <button type="button" onClick={() => download("xlsx")}>Excel (.xlsx)</button>
            </div>
          </details>
          {data.canSchedule && <Button onClick={() => setScheduling(true)}>Jadwalkan laporan</Button>}
        </div>
      </header>
      {error && <Notice tone="error">{error}</Notice>}
      {data.unreadable > 0 && <Notice tone="warn">{fmtNum(data.unreadable)} nasabah datanya tidak bisa dibuka, jadi tidak ikut dihitung.</Notice>}
      {data.schedule && <p className="bk-sub">Jadwal tersimpan: {data.schedule.frequency} ke {data.schedule.recipients.join(", ")} (belum terkirim otomatis).</p>}

      <section className="bk-card" aria-label="Filter laporan">
        <div className="bk-rep-periods">
          <span className="bk-eyebrow" id="report-period">Periode transaksi</span>
          <div role="group" aria-labelledby="report-period">
            {([["7d", "7 hari"], ["30d", "30 hari"], ["month", "Bulan ini"], ["custom", "Kustom"]] as [ReportPeriod, string][]).map(([key, label]) => {
              const on = custom ? key === "custom" : q.period === key;
              return (
                <button key={key} type="button" aria-pressed={on} className={"bk-btn " + (on ? "primary" : "secondary")} onClick={() => { setCustom(key === "custom"); if (key !== "custom") update({ period: key, from: "", to: "" }); else setDraft({ from: r.from, to: r.to }); }}>
                  {label}
                </button>
              );
            })}
          </div>
          <span className="bk-sub">{longDate(r.from)} – {longDate(r.to)}</span>
          <span className="bk-sub compare">Dibanding periode sebelumnya ({longDate(r.prevFrom)} – {longDate(r.prevTo)})</span>
        </div>
        {custom && (
          <div className="bk-rep-custom">
            <Field label="Dari"><Input type="date" aria-label="Dari tanggal" value={draft.from} max={draft.to} onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></Field>
            <Field label="Sampai"><Input type="date" aria-label="Sampai tanggal" value={draft.to} min={draft.from} onChange={(e) => setDraft({ ...draft, to: e.target.value })} /></Field>
            <Button disabled={!draft.from || !draft.to || draft.from > draft.to} onClick={() => update({ period: "custom", ...draft })}>Terapkan</Button>
          </div>
        )}
        <div className="bk-rep-filters">
          <Field label="Cari nasabah"><Input type="search" aria-label="Cari nasabah" placeholder="Nama atau ID nasabah" value={term} onChange={(e) => setTerm(e.target.value)} /></Field>
          <Field label="Proyek"><Select aria-label="Proyek" value={q.project} placeholder="Semua proyek" onChange={(v) => update({ project: v })} options={data.projects.map((p) => [p.id, p.name])} /></Field>
          <Field label="Program"><Select aria-label="Program" value={q.program} placeholder="Semua program" onChange={(v) => update({ program: v as ReportQuery["program"] })} options={[["saving", programLabels.saving], ["debt", programLabels.debt]]} /></Field>
          <Field label="Status program"><Select aria-label="Status program" value={q.status} placeholder="Semua status" onChange={(v) => update({ status: v as ReportQuery["status"] })} options={Object.entries(programStatusText)} /></Field>
        </div>
        <div className="bk-rep-chips">
          <span className="bk-sub">Filter aktif</span>
          {chips.map(([label, patch], i) =>
            // Periode bawaan selalu berlaku, jadi chipnya tidak bisa dihapus.
            i === 0 && q.period === "30d" ? (
              <span key={label} className="bk-rep-chip">{label}</span>
            ) : (
              <button key={label} type="button" className="bk-rep-chip" onClick={() => { if (i === 0) setCustom(false); update(patch); }} aria-label={`Hapus filter ${label}`}>
                {label} <span aria-hidden="true">✕</span>
              </button>
            ),
          )}
          <button type="button" className="bk-link reset" onClick={() => { setCustom(false); setTerm(""); update({ period: "30d", from: "", to: "", q: "", project: "", program: "", status: "" }); }}>Reset filter</button>
        </div>
      </section>

      <div>
        <div className="bk-rep-kpis">
          <Kpi label="Program aktif" value={fmtNum(k.active.value)} spark={k.active.spark} color="var(--bk-green-700)" change={k.active.change.kind === "selisih" ? <><b className="bk-rep-up">▲ +{fmtNum(k.active.change.value)}</b> program baru sejak periode lalu</> : "Tidak ada program baru sejak periode lalu"} />
          <Kpi label="Setoran DP terverifikasi" value={fmtJt(k.saving.value)} spark={k.saving.spark} color="var(--bk-green-700)" change={<ChangeText change={k.saving.change} />} />
          <Kpi label="Fee terverifikasi" value={fmtJt(k.fee.value)} spark={k.fee.spark} color="var(--bk-green-700)" change={<ChangeText change={k.fee.change} />} />
          <Kpi label="Pembayaran utang terverifikasi" value={fmtJt(k.debt.value)} spark={k.debt.spark} color="var(--bk-green-700)" change={<ChangeText change={k.debt.change} />} />
          <Kpi label="Kredit belum dialokasikan" value={fmtJt(k.unapplied.value)} spark={k.unapplied.spark} color="var(--bk-amber-700)" change={<ChangeText change={k.unapplied.change} neutral />} note={`${fmtNum(k.unapplied.customers)} nasabah punya kredit belum dialokasikan`} />
          <Kpi label="Menunggu verifikasi" value={fmtNum(k.waiting.value)} spark={k.waiting.spark} color={k.waiting.late ? "var(--bk-red-700)" : "var(--bk-amber-700)"} alert={k.waiting.late > 0} href="/operations/proofs" change={<ChangeText change={k.waiting.change} neutral />} note={k.waiting.late ? <><b className="bk-rep-down">{fmtNum(k.waiting.late)} lewat 24 jam</b> · buka antrean bukti bayar →</> : "Buka antrean bukti bayar →"} />
        </div>
        <p className="bk-sub bk-rep-note">Nominal transaksi mengikuti rentang tanggal. Tabungan awal ditampilkan terpisah pada detail program.</p>
      </div>

      <div className="bk-rep-split">
        <section className="bk-card" aria-label="Tren verifikasi per minggu">
          <div><h2 className="bk-h2">Tren verifikasi per minggu</h2><p className="bk-sub">Tiga jenis dana, enam minggu sampai {longDate(r.to)}</p></div>
          <WeeklyChart weeks={data.weeks} summary={data.weekSummary} />
        </section>
        <section className="bk-card" aria-label="Komposisi dana terverifikasi">
          <div><h2 className="bk-h2">Komposisi dana terverifikasi</h2><p className="bk-sub">Seluruh periode terpilih</p></div>
          <Composition data={data.composition} />
        </section>
      </div>

      <section className="bk-card" aria-label="Per proyek">
        <div><h2 className="bk-h2">Per proyek</h2><p className="bk-sub">Klik baris untuk menyaring seluruh laporan ke proyek itu. Nominal dalam rupiah.</p></div>
        {data.byProject.length ? (
          <div className="bk-rep-scroll" tabIndex={0} role="region" aria-label="Tabel per proyek">
            <table className="bk-rep-table">
              <thead><tr><th scope="col">Proyek</th><th scope="col">Program aktif</th><th scope="col">Setoran DP</th><th scope="col">Fee</th><th scope="col">Pembayaran utang</th><th scope="col">Belum dialokasikan</th><th scope="col">Menunggu</th></tr></thead>
              <tbody>
                {data.byProject.map((p) => (
                  <tr key={p.id} className="click" onClick={() => update({ project: p.id })}>
                    <th scope="row">
                      <button type="button" onClick={(e) => { e.stopPropagation(); update({ project: p.id }); }}>{p.name}</button>
                      <span className="bar" aria-hidden="true"><i style={{ width: `${(p.saving / barMax) * 100}%` }} /></span>
                    </th>
                    <td>{fmtNum(p.active)}</td><td><b>{fmtNum(p.saving)}</b></td><td>{fmtNum(p.fee)}</td><td>{fmtNum(p.debt)}</td><td>{fmtNum(p.unapplied)}</td>
                    <td><Badge tone={p.pending ? "red" : "grey"}>{fmtNum(p.pending)}</Badge></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Total</th>
                  <td>{fmtNum(data.projectTotal.active)}</td><td>{fmtNum(data.projectTotal.saving)}</td><td>{fmtNum(data.projectTotal.fee)}</td><td>{fmtNum(data.projectTotal.debt)}</td><td>{fmtNum(data.projectTotal.unapplied)}</td><td>{fmtNum(data.projectTotal.pending)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : <Empty title="Tidak ada nasabah yang sesuai filter." />}
      </section>

      <div className="bk-rep-two">
        {data.programs.map((p) => <ProgramCard key={p.kind} card={p} activeTotal={data.programs[0].customers + data.programs[1].customers} />)}
      </div>

      {data.impact && <ImpactCard impact={data.impact} />}

      <section className="bk-card" aria-label="Nasabah dan program">
        <div><h2 className="bk-h2">Nasabah dan program</h2><p className="bk-sub">Mengikuti filter di atas. Ekspor memuat seluruh {fmtNum(data.table.total)} baris.</p></div>
        {data.table.rows.length ? (
          <div className="bk-rep-scroll" tabIndex={0} role="region" aria-label="Tabel nasabah dan program">
            <table className="bk-rep-table">
              <thead><tr><th scope="col">Nasabah</th><th scope="col">Proyek</th><th scope="col">Program</th><th scope="col">RAC</th><th scope="col">Milestone berikutnya</th><th scope="col">Terkumpul</th><th scope="col"><span className="bk-sr">Tindakan</span></th></tr></thead>
              <tbody>
                {data.table.rows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">{row.name}<small>{row.reference}</small></th>
                    <td>{row.project}</td>
                    <td>{row.programs.length ? <span className="stack">{row.programs.map((p, i) => <Badge key={i} tone={programTone[p.status]}>{p.label}</Badge>)}</span> : <Badge tone="grey">Belum ada program</Badge>}</td>
                    <td>{row.score === null ? <span className="bk-sub">Belum lengkap</span> : <b>{decimal(row.score)}</b>}</td>
                    <td>{row.milestone}</td>
                    <td>{fmtRp(row.collected)}</td>
                    <td><Button size="sm" variant={row.action ? "primary" : "secondary"} href={leadHref(row.id, row.action === "payment" ? "payments" : "overview")}>{row.action ? "Tindak" : "Buka"} →</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty title="Tidak ada nasabah yang sesuai filter." />}
        <div className="bk-rep-pager">
          <span className="bk-sub">Menampilkan {fmtNum(data.table.rows.length)} dari {fmtNum(data.table.total)} nasabah · halaman {data.table.page} dari {data.table.pages}</span>
          <span>
            <Button variant="secondary" size="sm" disabled={data.table.page <= 1} onClick={() => update({ page: data.table.page - 1 })}>‹ Sebelumnya</Button>
            <Button size="sm" disabled={data.table.page >= data.table.pages} onClick={() => update({ page: data.table.page + 1 })}>Berikutnya ›</Button>
          </span>
        </div>
      </section>
      {scheduling && <Schedule data={data} search={search} summary={chips.map((c) => c[0]).join(", ")} close={() => setScheduling(false)} />}
    </Sheet>
  );
}

function OwnReport() {
  const router = useRouter();
  const query = parseReportQuery(new URLSearchParams(useSearchParams().toString()));
  const search = toSearchParams(query).toString();
  const q = useQuery({ queryKey: ["report", search], queryFn: () => reportApi<ReportData>(search), placeholderData: keepPreviousData });
  // Ubah filter selalu kembali ke halaman 1, kecuali yang diubah memang halamannya.
  const update = (patch: Partial<ReportQuery>) => {
    const next = toSearchParams({ ...query, page: 1, ...patch }).toString();
    router.replace("/operations/reports" + (next ? "?" + next : ""), { scroll: false });
  };
  if (!q.data) return <Sheet><QueryState q={q} /></Sheet>;
  return (
    <>
      {q.error && <Notice tone="error">{(q.error as Error).message} Angka di bawah belum diperbarui.</Notice>}
      <ReportView data={{ ...q.data, query: { ...query, page: q.data.table.page } }} update={update} search={search} reload={() => void q.refetch()} reloading={q.isFetching} />
    </>
  );
}

export function ReportPage() {
  const w = useQuery({ queryKey: ["v2", "workspace"], queryFn: () => api({ resource: "workspace" }) });
  if (w.isLoading) return <Skeleton />;
  return isInternal(w.data?.role) ? <OwnReport /> : <V4Report section="reports" />;
}
