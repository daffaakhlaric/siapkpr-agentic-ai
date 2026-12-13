"use client";
// Halaman admin SiapKPR: daftar nasabah program dan jadwal rescore (mockup admin SiapKPR).
// Penjadwal rescore otomatis belum dibangun: halaman jadwal menampilkan rencana aturannya, tanpa tanggal atau riwayat run.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { api } from "@/lib/v2/client";
import { typeLabel } from "@/lib/v2/customer-type";
import { programLabels, programStatusLabels, type ProgramRow, type ProgramStatus } from "@/lib/v4/program-summary";
import { useBankQueue } from "./bank-sidebar";
import { deltaText } from "./program-tabs";
import { SkorPintarList } from "./skorpintar-list";
import { CustomerTable } from "./customer-table";
import { Avatar, Badge, Button, Card, Empty, Grid, Notice, PageHeader, Pills, Progress, Provisional, QueryState, Sheet, Stat, TextLink, fmtWhen, type Tone } from "./ui";

const statusTone: Record<ProgramStatus, Tone> = { none: "grey", draft: "amber", running: "blue", action: "red", ready: "green" };
const cols = "minmax(210px,1.5fr) minmax(110px,.8fr) minmax(150px,1fr) minmax(120px,.8fr) minmax(130px,.8fr) 96px";
export type Tab = "all" | "debt" | "saving" | "action" | "ready";
/** Tab "Save to Own" memuat program terpadu (sto) dan Save to Own lama. */
export const inTab = (p: ProgramRow, t: Tab) => (t === "all" ? true : t === "saving" ? p.kind === "saving" || p.kind === "sto" : t === "debt" ? p.kind === "debt" : p.status === t);
export const programName = (p: ProgramRow) => (!p.kind ? "Belum dipilih" : p.kind === "saving" || p.kind === "sto" ? `${programLabels.saving} · ${p.months} bln` : programLabels.debt);
const wizard = (id: string) => `/leads/new?lead=${id}&step=2&mode=rescore`;

export function ProgramList() {
  const router = useRouter();
  const q = useBankQueue();
  const [tab, setTab] = useState<Tab>("all"),
    [search, setSearch] = useState(""),
    [source, setSource] = useState<"nasabah" | "local" | "skorpintar">("nasabah");
  // Kunci sama dengan halaman pertama SkorPintarList, jadi tidak menambah permintaan.
  const provider = useQuery({ queryKey: ["v2", "provider-leads", 1, false], queryFn: () => api<any>({ resource: "provider-leads", page: "1", bi: "false" }) });
  const all: any[] = (q.data?.rows || []).filter((r) => r.program);
  const count = (t: Tab) => all.filter((r) => inTab(r.program, t)).length;
  const term = search.trim().toLowerCase();
  const rows = all.filter((r) => inTab(r.program, tab) && (!term || `${r.name} ${r.reference}`.toLowerCase().includes(term)));
  const consented = all.filter((r) => r.consent).length;
  return (
    <Sheet>
      <PageHeader
        title="Nasabah"
        desc={source === "skorpintar" ? "Nasabah yang sudah ada di SkorPintar. Lanjutkan datanya tanpa mengulang KTP dan BI Checking." : source === "local" ? "Nasabah SiapKPR, programnya, dan progresnya." : `${(provider.data?.pagination?.total ?? 0) + all.length} nasabah · ${provider.data?.pagination?.total ?? 0} dari SkorPintar, ${all.length} di SiapKPR`}
        actions={
          <>
            {!!q.data?.summary.needDocs && <Button variant="secondary" href="/operations/lengkapi">Lengkapi dokumen ({q.data.summary.needDocs})</Button>}
            <Button variant="secondary" href="/leads/new?mode=slik">Cek SLIK saja</Button>
            <Button href="/leads/new"><Plus size={16} /> Pengajuan baru</Button>
          </>
        }
      />
      <Pills items={[{ key: "nasabah", label: "Semua nasabah" }, { key: "skorpintar", label: "Dari SkorPintar", count: provider.data?.pagination?.total }, { key: "local", label: "Program dan rescore", count: all.length }]} value={source} onChange={setSource} />
      {source === "nasabah" && <CustomerTable />}
      {source === "skorpintar" && <SkorPintarList />}
      {source === "local" && <QueryState q={q} />}
      {source === "local" && q.data && (
        <>
          <section className="bk-hero" aria-label="Rescore otomatis">
            <div className="bk-grid c3" style={{ alignItems: "center" }}>
              <div>
                <span className="bk-eyebrow">Rescore otomatis</span>
                <div><b style={{ fontSize: 30 }}>Belum aktif</b></div>
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.7 }}>
                {consented} dari {all.length} nasabah punya persetujuan cek ulang aktif
                <br />Tidak ada BI Checking yang berjalan otomatis
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end" }}><Button variant="light" href="/operations/rescore">Lihat jadwal</Button></div>
            </div>
          </section>
          <Grid cols={4}>
            <Stat label="Nasabah aktif" value={all.length} note={`${all.filter((r) => r.program.kind).length} dalam program`} />
            <Stat label="Pelunasan utang" value={count("debt")} note="milestone bulanan" />
            <Stat label="Save to Own" value={count("saving")} note="tabungan DP + pelunasan utang" />
            <Stat label="Siap diajukan ke bank" value={count("ready")} note={<>milestone selesai <Provisional title="Program tuntas dan pengajuan di tahap Siap direview. Syarat resmi belum ditetapkan." /></>} />
          </Grid>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <Pills
              items={([["all", "Semua"], ["debt", "Pelunasan utang"], ["saving", "Save to Own"], ["action", "Perlu tindakan"], ["ready", "Siap diajukan"]] as [Tab, string][]).map(([key, label]) => ({ key, label, count: count(key) }))}
              value={tab}
              onChange={setTab}
            />
            <label className="bk-input" style={{ display: "flex", alignItems: "center", gap: 8, maxWidth: 280 }}>
              <Search size={15} />
              <input aria-label="Cari ID atau nama" placeholder="Cari ID atau nama" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} style={{ border: 0, outline: 0, flex: 1, font: "inherit", background: "none" }} />
            </label>
          </div>
          {!rows.length ? (
            <Empty title={all.length ? "Tidak ada nasabah yang cocok" : "Belum ada nasabah"}>{all.length ? "Ubah filter atau pencarian." : "Ambil dari tab Dari SkorPintar atau buat pengajuan baru."}</Empty>
          ) : (
            <div className="bk-table-wrap">
              <div style={{ minWidth: 900, display: "grid", gap: 10 }}>
                <div className="bk-rows-head" style={{ gridTemplateColumns: cols }}>
                  <span>Nasabah</span><span>Program</span><span>Milestone</span><span>Kol dan skor</span><span>Rescore berikutnya</span><span />
                </div>
                <div className="bk-rows">
                  {rows.map((r) => {
                    const p: ProgramRow = r.program;
                    // Selalu ke detail lead (hasil BI Checking, dokumen, riwayat). Wizard dibuka dari tombol "Lanjutkan proses" di detail.
                    const href = p.reasonKind === "payment" ? `/leads/${r.id}?tab=pembayaran` : r.stage === "draft" ? `/leads/${r.id}?tab=bi` : `/leads/${r.id}`;
                    return (
                      <div key={r.id} className="bk-row" style={{ gridTemplateColumns: cols }} onClick={() => router.push(href)} role="link" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") router.push(href); }}>
                        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                          <Avatar text={r.initials} />
                          <div style={{ minWidth: 0 }}>
                            <b>{r.name}</b>
                            <small><span className="bk-mono">{r.reference}</span> · {typeLabel(r.package)}</small>
                            <span style={{ display: "inline-block", marginTop: 6 }}><Badge tone={statusTone[p.status]} title={p.reason ?? undefined}>{programStatusLabels[p.status]}</Badge></span>
                          </div>
                        </div>
                        <div><b style={{ fontSize: 13 }}>{programName(p)}</b></div>
                        <div>
                          <b style={{ fontSize: 13 }}>{p.title ?? "—"}</b>
                          {p.title && <div style={{ margin: "6px 0 2px" }}><Progress value={p.pct} /></div>}
                          <small>{p.reason ?? p.note}</small>
                        </div>
                        <div>
                          <b className="bk-mono" style={{ fontSize: 18 }}>{p.score === null ? "—" : p.score.toLocaleString("id-ID")}</b>
                          {p.score !== null && <span className={"bk-delta" + (p.delta !== null && p.delta < 0 ? " down" : "")}>{deltaText(p.delta)}</span>}
                          <small>{p.kol === null ? "Kol belum ada" : `Kol ${p.kol}`} · skor SiapKPR</small>
                        </div>
                        <div>
                          <b style={{ fontSize: 13 }}>Belum dijadwalkan</b>
                          <small>{r.consent ? "persetujuan aktif" : "tanpa persetujuan cek ulang"}</small>
                        </div>
                        <div style={{ display: "grid", justifyItems: "end" }} onClick={(e) => e.stopPropagation()}>
                          <Button variant={p.status === "action" ? "primary" : "secondary"} size="sm" href={href}>{r.stage === "draft" ? "Lanjutkan" : p.status === "action" ? "Tindak" : "Buka"}</Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          <p className="bk-sub">Perubahan skor dibandingkan perhitungan sebelumnya. Kolom Kol menunjukkan kolektibilitas fasilitas yang belum ditutup, atau dari BI Checking terakhir.</p>
        </>
      )}
    </Sheet>
  );
}

export function RescoreSchedule() {
  const q = useBankQueue();
  const all: any[] = (q.data?.rows || []).filter((r) => r.program);
  const ok = all.filter((r) => r.consent);
  const missing = all.filter((r) => !r.consent);
  const history = (q.data?.history || []).slice(0, 20);
  return (
    <Sheet>
      <PageHeader title="Jadwal rescore dan BI Checking ulang" desc="Aturan cek ulang nasabah, cakupan persetujuan, dan riwayat perhitungan skor." actions={<Badge tone="amber">Jadwal belum aktif</Badge>} />
      <Notice tone="warn">Penjadwal otomatis belum dibangun di backend. Tidak ada BI Checking yang berjalan sendiri. Rescore dilakukan manual lewat tombol <b>Rescore sekarang</b>.</Notice>
      <QueryState q={q} />
      <Grid cols={2}>
        <Card title="Aturan jadwal" sub="Rancangan, belum diterapkan">
          <ul className="bk-rules">
            <li>Frekuensi: tiap 14, 30, atau 60 hari</li>
            <li>Jam jalan 02:00 WIB, di luar jam kerja bank</li>
            <li>Pemicu tambahan: bukti lunas terverifikasi, setoran Save to Own terlambat lebih dari 3 hari, tombol "Rescore sekarang"</li>
            <li>Syarat: persetujuan cek ulang aktif dan program berjalan</li>
          </ul>
        </Card>
        <Card title="Notifikasi dan kegagalan" sub="Rancangan, belum diterapkan">
          <ul className="bk-rules">
            <li>Kol terburuk memburuk</li>
            <li>Skor turun 5 poin atau lebih <Provisional title="Ambang belum disepakati." /></li>
            <li>Skor naik melewati ambang "Siap diajukan"</li>
            <li>Run gagal: ulangi 3 kali, lalu tandai "perlu manual"</li>
          </ul>
        </Card>
      </Grid>
      {q.data && (
        <>
          <Card title="Cakupan persetujuan" sub="BI Checking ulang membutuhkan persetujuan nasabah">
            <div><b className="bk-mono" style={{ fontSize: 30 }}>{ok.length} / {all.length}</b> <span className="bk-sub">nasabah punya persetujuan aktif</span></div>
            {missing.length > 0 && <p className="bk-sub">Tanpa persetujuan aktif: {missing.slice(0, 10).map((r) => r.name).join(", ")}{missing.length > 10 ? `, dan ${missing.length - 10} lainnya` : ""}.</p>}
          </Card>
          <Card title="Nasabah program" sub="Rescore manual per nasabah">
            {!all.some((r) => r.program.kind) ? (
              <Empty title="Belum ada nasabah dalam program">Buat program di tab Pelunasan utang atau Save to Own pada detail nasabah.</Empty>
            ) : (
              <div className="bk-table-wrap">
                <table className="bk-table">
                  <thead><tr><th>Nasabah</th><th>Program</th><th>Persetujuan</th><th /></tr></thead>
                  <tbody>
                    {all.filter((r) => r.program.kind).map((r) => (
                      <tr key={r.id}>
                        <td><TextLink href={`/leads/${r.id}?tab=rescore`}>{r.name}</TextLink></td>
                        <td>{programName(r.program)}</td>
                        <td><Badge tone={r.consent ? "green" : "amber"}>{r.consent ? "Aktif" : "Tidak ada"}</Badge></td>
                        <td><Button variant="secondary" size="sm" href={wizard(r.id)}>Rescore sekarang</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card title="Riwayat perhitungan skor" sub="20 terbaru, dari rescore manual">
            {!history.length ? (
              <Empty title="Belum ada perhitungan skor" />
            ) : (
              <div className="bk-table-wrap">
                <table className="bk-table">
                  <thead><tr><th>Waktu</th><th>Nasabah</th><th>Pemicu</th><th>Skor</th><th>Perubahan</th></tr></thead>
                  <tbody>
                    {history.map((h, i) => (
                      <tr key={h.lead_id + h.at + i}>
                        <td>{fmtWhen(h.at)}</td>
                        <td><TextLink href={`/leads/${h.lead_id}?tab=rescore`}>{h.name}</TextLink></td>
                        <td>{h.trigger}</td>
                        <td className="bk-mono">{h.value === null ? "—" : h.value.toLocaleString("id-ID")}</td>
                        <td className="bk-mono">{h.delta === null ? "—" : deltaText(h.delta)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </Sheet>
  );
}
