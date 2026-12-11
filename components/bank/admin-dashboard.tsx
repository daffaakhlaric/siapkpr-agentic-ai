"use client";
// Dashboard admin SiapKPR (mockup "Admin: Dashboard"). Semua angka dihitung server dari data nyata; yang belum
// punya sumber ditulis "belum tercatat", bukan diisi contoh.
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { isInternal } from "@/lib/v2/portal";
import type { Dashboard, Period } from "@/lib/v4/admin-dashboard";
import { V4Report } from "@/components/v4/report";
import { Bars } from "./charts";
import { Badge, Button, Card, Empty, Notice, PageHeader, Pills, Progress, QueryState, Sheet, Skeleton, TextLink, fmtDate, fmtJt, fmtNum, fmtWhen, type Tone } from "./ui";

type Health = {
  priorities: { lead_id: string; name: string; reason: string }[] | null;
  whatsapp: { state: string; sentToday: number; limit: number } | null;
  proofs: { today: number; auto: number; waiting: number } | null;
};
export type AdminDashboardData = Dashboard & { projects: string[]; health: Health };

const cols = "minmax(130px,1fr) minmax(120px,.9fr) minmax(235px,1.2fr) 80px 70px minmax(150px,1fr) 80px";
const kolTone = (k: number | null): Tone => (k === null ? "grey" : k <= 2 ? "green" : k <= 4 ? "amber" : "red");
const kolColor = ["#16734b", "#6cc3c1", "#e0a526", "#e0742c", "#b42318"];

/** Tombol tindakan mengikuti alasan paling mendesak (urutan alasan sudah disusun priorities()). */
function actionFor(p: { lead_id: string; reason: string }): [string, string, "red" | "amber" | "green"] {
  const first = p.reason.split(";")[0];
  const lead = `/leads/${p.lead_id}`;
  if (/lewat jatuh tempo/.test(first)) return ["Hubungi", `${lead}?tab=percakapan`, "red"];
  if (/bukti/.test(first)) return ["Cek bukti", "/operations/proofs", "red"];
  if (/quote/.test(first)) return ["Tinjau", `${lead}?tab=cicilan`, "amber"];
  if (/persetujuan/.test(first)) return ["Perpanjang", lead, "amber"];
  return ["Tinjau paket", `${lead}?tab=milestone`, "green"];
}

function Spark({ values, color }: { values: number[]; color: string }) {
  if (values.length < 2 || !values.some((v) => v > 0)) return null;
  const max = Math.max(...values);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 106},${30 - (v / max) * 26}`).join(" ");
  return (
    <svg width="106" height="34" viewBox="0 0 106 34" aria-hidden="true" style={{ flex: "none" }}>
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
function Kpi({ label, value, note, spark, alert }: { label: string; value: React.ReactNode; note: React.ReactNode; spark?: number[]; alert?: boolean }) {
  return (
    <div className="bk-card" style={{ display: "grid", gap: 8, ...(alert ? { borderColor: "#f3b4b4" } : {}) }} role="group" aria-label={label}>
      <span className="bk-eyebrow">{label}</span>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <b style={{ fontSize: 26, color: alert ? "var(--bk-red-700)" : undefined }}>{value}</b>
        {spark && <Spark values={spark} color="#16734b" />}
      </div>
      <span className="bk-sub">{note}</span>
    </div>
  );
}
const change = (v: number | null, period: Period) =>
  period === "all" ? "Seluruh periode" : v === null ? "Periode sebelumnya belum ada transaksi" : <><b style={{ color: v < 0 ? "var(--bk-red-700)" : "var(--bk-green-700)" }}>{v > 0 ? "+" : ""}{v}%</b> vs periode sebelumnya</>;

function Row({ label, value, max, color }: { label: string; value: number | null; max: number; color: string }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "110px 1fr 36px", gap: 12, alignItems: "center", fontSize: 13 }}>
      <span>{label}</span>
      <span style={{ height: 10, borderRadius: 99, background: "var(--bk-blue-50)", overflow: "hidden" }}>
        <span style={{ display: "block", height: "100%", width: `${value && max ? (value / max) * 100 : 0}%`, background: color, borderRadius: 99 }} />
      </span>
      <b className="bk-mono" style={{ textAlign: "right" }}>{value ?? "—"}</b>
    </div>
  );
}
function Health({ label, value, note, tone }: { label: string; value: string; note: string; tone: "green" | "amber" | "grey" }) {
  return (
    <div className="bk-card" style={{ display: "grid", gap: 6, alignContent: "start" }}>
      <span className="bk-eyebrow"><span className={"bk-dot sm " + (tone === "grey" ? "" : tone)} style={{ marginRight: 8 }} />{label}</span>
      <b style={{ fontSize: 19 }}>{value}</b>
      <span className="bk-sub">{note}</span>
    </div>
  );
}

const csvCell = (v: unknown) => '"' + String(v ?? "").replace(/^[=+@-]/, "'").replaceAll('"', '""') + '"';
function exportCsv(d: AdminDashboardData) {
  const lines = [["Nasabah", "Proyek", "Program", "RAC", "Kol", "Progres"], ...d.table.map((r) => [r.name, r.project, r.program, r.score, r.kol, r.progress])];
  const url = URL.createObjectURL(new Blob(["﻿" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n")], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `siapkpr-dashboard-${d.today}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function AdminDashboardView({ d, period }: { d: AdminDashboardData; period: Period }) {
  const k = d.kpi;
  const h = d.health;
  const funnelMax = d.funnel.leads;
  const weekTotal = d.weeks.reduce((a, w) => a + w.value, 0);
  const kolMax = Math.max(...d.kol.counts, 0);
  const racMax = Math.max(...Object.values(d.rac), 0);
  const priorities = h.priorities;
  return (
    <>
      <div className="bk-grid c3">
        <Kpi label="Program aktif" value={fmtNum(k.active.value)} note={k.active.activated === null ? "Seluruh periode" : <><b>{k.active.activated}</b> diaktifkan pada periode ini</>} />
        <Kpi label="Setoran DP terverifikasi" value={fmtJt(k.saving.value)} spark={k.saving.trend} note={change(k.saving.change, period)} />
        <Kpi label="Fee terverifikasi" value={fmtJt(k.fee.value)} spark={k.fee.trend} note={change(k.fee.change, period)} />
        <Kpi label="Pembayaran utang terverifikasi" value={fmtJt(k.debt.value)} spark={k.debt.trend} note={change(k.debt.change, period)} />
        <Kpi label="Kredit belum dialokasikan" value={fmtJt(k.unapplied.value)} note={k.unapplied.customers ? <><b>{k.unapplied.customers} nasabah</b> punya kelebihan bayar</> : "Tidak ada kelebihan bayar"} />
        <Kpi label="Menunggu verifikasi" value={fmtNum(k.waiting.value)} alert={k.waiting.late > 0} note={k.waiting.late ? <><b>{k.waiting.late} melewati 24 jam</b></> : "Tidak ada yang melewati 24 jam"} />
      </div>

      <div className="bk-grid c2" style={{ alignItems: "start" }}>
        <Card title="Perlu tindakan hari ini" sub="Dihitung dari data nasabah, urut dari yang paling mendesak">
          {priorities === null ? (
            <Empty title="Prioritas harian tidak tersedia">Nyalakan kemampuan prioritas harian di <TextLink href="/operations/companion?tab=aturan">Agen pendamping</TextLink>.</Empty>
          ) : !priorities.length ? (
            <Empty title="Tidak ada yang mendesak" />
          ) : (
            <ul className="bk-list">
              {priorities.slice(0, 5).map((p) => {
                const [label, href, tone] = actionFor(p);
                return (
                  <li key={p.lead_id}>
                    <span className={"bk-dot sm " + tone} />
                    <span className="grow"><b>{p.name}</b><small>{p.reason}</small></span>
                    <Button size="sm" variant="secondary" href={href}>{label}</Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card title="Corong program" sub="Dari pengajuan sampai disetujui bank, seluruh periode">
          <div style={{ display: "grid", gap: 12 }}>
            <Row label="Pengajuan masuk" value={d.funnel.leads} max={funnelMax} color="#b4d6d4" />
            <Row label="Program aktif" value={d.funnel.active} max={funnelMax} color="#6cc3c1" />
            <Row label="Milestone selesai" value={d.funnel.complete} max={funnelMax} color="#1d9996" />
            <Row label="Siap diajukan" value={d.funnel.ready} max={funnelMax} color="#087c80" />
            <Row label="Diajukan ke bank" value={null} max={funnelMax} color="#06676b" />
            <Row label="Disetujui bank" value={null} max={funnelMax} color="#063e43" />
            <span className="bk-sub">Pengajuan ke bank dan keputusannya belum tercatat di sistem.</span>
          </div>
        </Card>
      </div>

      <div className="bk-grid c3" style={{ alignItems: "start" }}>
        <Card title="Setoran DP per minggu" sub="Terverifikasi, enam minggu terakhir">
          {weekTotal ? (
            <>
              <Bars labels={d.weeks.map((w) => fmtDate(w.from).replace(/ \d{4}$/, ""))} values={d.weeks.map((w) => Math.round(w.value / 1e5) / 10)} color="#087c80" />
              <span className="bk-sub">Juta rupiah per minggu.</span>
            </>
          ) : (
            <Empty title="Belum ada setoran terverifikasi" />
          )}
        </Card>
        <Card title="Kol nasabah" sub={`Dari BI Checking terakhir, ${d.kol.total} nasabah`}>
          <div style={{ display: "grid", gap: 12 }}>
            {d.kol.counts.map((n, i) => <Row key={i} label={`Kol ${i + 1}`} value={n} max={kolMax} color={kolColor[i]} />)}
          </div>
        </Card>
        <Card title="Sebaran skor RAC" sub="Nasabah dengan data lengkap dan belum">
          <div style={{ display: "grid", gap: 12 }}>
            <Row label="Belum lengkap" value={d.rac.incomplete} max={racMax} color="#b4cccc" />
            <Row label="Di bawah 50" value={d.rac.low} max={racMax} color="#e0742c" />
            <Row label="50 sampai 65" value={d.rac.mid} max={racMax} color="#e0a526" />
            <Row label="65 ke atas" value={d.rac.high} max={racMax} color="#16734b" />
          </div>
        </Card>
      </div>

      <Card title="Kesehatan otomatisasi" sub="Rescore, WhatsApp, dan agen AI">
        <div className="bk-grid c4">
          <Health label="Rescore otomatis" tone="grey" value="Belum aktif" note="Belum ada BI Checking yang berjalan otomatis." />
          <Health
            label="WhatsApp"
            tone={h.whatsapp?.state === "connected" ? "green" : "amber"}
            value={!h.whatsapp ? "Tidak tersedia" : h.whatsapp.state === "connected" ? "Terhubung" : h.whatsapp.state === "mock" ? "Mode uji" : "Tidak terhubung"}
            note={h.whatsapp ? `${h.whatsapp.sentToday} pesan terkirim hari ini dari batas ${h.whatsapp.limit}` : "Worker WhatsApp tidak berjalan di server ini."}
          />
          <Health
            label="Bukti divalidasi otomatis"
            tone={h.proofs?.waiting ? "amber" : "green"}
            value={!h.proofs ? "—" : h.proofs.today ? `${h.proofs.auto} dari ${h.proofs.today}` : "Belum ada bukti"}
            note={h.proofs ? `${h.proofs.waiting} perlu cek admin` : "Data agen belum tersedia."}
          />
          <Health
            label="Persetujuan BI Checking"
            tone={d.consent.total > d.consent.active ? "amber" : "green"}
            value={d.consent.total ? `${d.consent.active} / ${d.consent.total}` : "Belum ada program"}
            note={d.consent.total > d.consent.active ? `${d.consent.total - d.consent.active} nasabah belum punya persetujuan aktif` : "Nasabah dengan program aktif"}
          />
        </div>
      </Card>

      <Card title="Nasabah dan program" sub={`Menampilkan ${Math.min(6, d.table.length)} dari ${d.table.length}`} action={<TextLink href="/leads">Lihat semua</TextLink>}>
        {!d.table.length ? (
          <Empty title="Tidak ada nasabah yang cocok" />
        ) : (
          <div className="bk-table-wrap">
            <div style={{ minWidth: 1000, display: "grid", gap: 10 }}>
              <div className="bk-rows-head" style={{ gridTemplateColumns: cols }}>
                <span>Nasabah</span><span>Proyek</span><span>Program</span><span>RAC</span><span>Kol</span><span>Progres</span><span />
              </div>
              <div className="bk-rows">
                {d.table.slice(0, 6).map((r) => (
                  <div key={r.id} className="bk-row" style={{ gridTemplateColumns: cols, cursor: "default" }}>
                    <b>{r.name}</b>
                    <span className="bk-sub">{r.project || "—"}</span>
                    <div><Badge tone={r.kind ? "blue" : "grey"}>{r.program}</Badge></div>
                    <b className="bk-mono">{r.score === null ? "Belum lengkap" : fmtNum(r.score)}</b>
                    <div><Badge tone={kolTone(r.kol)}>{r.kol === null ? "Belum ada" : `Kol ${r.kol}`}</Badge></div>
                    <div style={{ display: "grid", gap: 6 }}><small>{r.progress}</small><Progress value={r.pct} /></div>
                    <Button size="sm" variant={r.action ? "primary" : "secondary"} href={`/leads/${r.id}`}>{r.action ? "Tindak" : "Buka"}</Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Card>
      <span className="bk-sub">Nominal transaksi mengikuti tanggal verifikasi; tabungan awal ditampilkan terpisah pada detail program.</span>
    </>
  );
}

function OwnDashboard() {
  const [period, setPeriod] = useState<Period>("30d"),
    [project, setProject] = useState(""),
    [program, setProgram] = useState(""),
    [search, setSearch] = useState("");
  const params = { resource: "admin-dashboard", period, project, program, q: search.trim() };
  const q = useQuery({ queryKey: ["v2", params], queryFn: () => api<AdminDashboardData>(params), placeholderData: keepPreviousData });
  const waiting = q.data?.kpi.waiting.value ?? 0;
  return (
    <Sheet>
      <PageHeader
        title="Dashboard"
        desc="Ringkasan lintas nasabah. Pengelolaan program dilakukan di detail nasabah."
        actions={
          <>
            <Button variant="secondary" disabled={q.isFetching} onClick={() => void q.refetch()}>Muat ulang</Button>
            <Button variant="secondary" disabled={!q.data} onClick={() => q.data && exportCsv(q.data)}>Ekspor CSV</Button>
            <Button href="/operations/proofs">Antrean verifikasi{waiting ? ` (${waiting})` : ""}</Button>
          </>
        }
      />
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <Pills items={[{ key: "7d", label: "7 hari" }, { key: "30d", label: "30 hari" }, { key: "month", label: "Bulan ini" }, { key: "all", label: "Semua" }]} value={period} onChange={setPeriod} />
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select className="bk-input" style={{ width: 170 }} aria-label="Proyek" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">Semua proyek</option>
            {q.data?.projects.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select className="bk-input" style={{ width: 170 }} aria-label="Program" value={program} onChange={(e) => setProgram(e.target.value)}>
            <option value="">Semua program</option>
            <option value="debt">Pelunasan utang</option>
            <option value="saving">Save to Own</option>
            <option value="none">Belum ada program</option>
          </select>
          <input className="bk-input" style={{ width: 170 }} aria-label="Cari nasabah" placeholder="Cari nasabah" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <QueryState q={q} />
      {q.data && <AdminDashboardView d={q.data} period={period} />}
      {q.isError && q.data && <Notice tone="error">Gagal memuat ulang. Angka di atas adalah hasil sebelumnya.</Notice>}
      {q.dataUpdatedAt > 0 && <span className="bk-sub">Dimuat {fmtWhen(new Date(q.dataUpdatedAt).toISOString())}</span>}
    </Sheet>
  );
}

/** Dashboard: admin SiapKPR memakai tampilan ini, peran lain tetap laporan yang lama. */
export function DashboardPage() {
  const w = useQuery({ queryKey: ["v2", "workspace"], queryFn: () => api({ resource: "workspace" }) });
  if (w.isLoading) return <Skeleton />;
  return isInternal(w.data?.role) ? <OwnDashboard /> : <V4Report section="dashboard" />;
}
