"use client";
// Halaman bank (Token, Lengkapi dokumen, Riwayat scoring, Insight AI, Daftar VVIP, Peringatan dini, Audit log).
// Mengikuti "Mockup SkorPintar Nasabah & Leads" (PDF); hanya komponen design system bank (./ui).
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useRows } from "@/lib/v2/client";
import { v4Request } from "@/lib/v4/client";
import { useBankQueue, type BankAlert } from "./bank-sidebar";
import { useTokenData } from "./bank-package";
import { Badge, Button, Card, Empty, Grid, KeyValue, Meter, Notice, PageHeader, Pills, Progress, Provisional, QueryState, Select, Sheet, Stat, TextLink, fmtNum, fmtWhen, riskTone, toneFor, type Tone } from "./ui";
import { alertRules, customerList, type CustomerSort, type LeadRow } from "@/lib/v4/bank-views";
import { packageCatalog, packageKeys, type CheckPackage } from "@/lib/v4/check-packages";
import { scoreBand, riskBands, alertDoneTag, type RiskKey } from "@/lib/v4/bank-queue";
import { racWeights, slikDraft } from "@/lib/v4/rac";

import { useInternal } from "./use-internal";
const pkgColor: Record<CheckPackage, string> = { standard: "#0851ef", kyb: "#b7791f", ots: "#0f7a55", full: "#7b4fd6" };
const bandTone = (b: string | null): Tone => (b === "Baik" ? "green" : b === "Cukup" ? "amber" : b === "Rendah" ? "red" : "grey");
const ref = (id: string) => "KPR-" + id.replace(/-/g, "").slice(0, 6).toUpperCase();

/* ---------- Token & pemakaian ---------- */
export function BankTokens() {
  const q = useTokenData();
  const [filter, setFilter] = useState<CheckPackage | "all">("all");
  const [ask, setAsk] = useState(false);
  const d = q.data;
  return (
    <Sheet>
      <PageHeader title="Token dan pemakaian" desc="Setiap pengajuan memilih satu paket, dan paket itu memakai token. Lihat saldo, tarif per paket, dan rincian pemakaian per debitur." actions={<Button onClick={() => setAsk(true)}>Minta tambah token</Button>} />
      {ask && <Notice>Tambah token dilakukan admin SiapKPR (bukan dari aplikasi bank). Hubungi admin SiapKPR dengan jumlah token yang dibutuhkan.</Notice>}
      <QueryState q={q} />
      {d && !d.metered && <Empty title="Organisasi ini tidak memakai token" />}
      {d && d.metered && (
        <>
          <Grid cols={3}>
            <section className="bk-hero" style={{ alignContent: "start" }}>
              <span className="bk-eyebrow">Saldo token</span>
              <div><b className="bk-mono" style={{ fontSize: 48, lineHeight: 1 }}>{fmtNum(d.balance)}</b> <span style={{ color: "#cfe0ff" }}>dari {fmtNum(d.quota)}</span></div>
              <Progress value={d.quota ? (d.balance / d.quota) * 100 : 0} light />
              <span style={{ fontSize: 12.5 }}>{d.label} · terpakai {fmtNum(d.usage.used)} token{d.quota ? ` (${(Math.round((d.usage.used / d.quota) * 1000) / 10).toLocaleString("id-ID")}%)` : ""}</span>
            </section>
            <Card title="Tarif per paket" sub="Pilih satu paket di awal pengajuan. Draf gratis; dipotong sekali saat pemeriksaan dijalankan, lalu lead diproses sampai dokumen lengkap tanpa potongan tambahan.">
              <ul className="bk-list">
                {packageKeys.map((k) => (
                  <li key={k}><span className="grow"><b>{packageCatalog[k].label}</b><small>{packageCatalog[k].description}</small></span><b className="bk-mono">{packageCatalog[k].tokens} token</b></li>
                ))}
              </ul>
              <span className="bk-sub" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>Naik paket memotong selisih <Provisional title="TODO: aturan selisih ditetapkan di penawaran BTN" /> Turun paket tidak bisa.</span>
            </Card>
            <Card title="Pemakaian per paket" sub={`Total ${fmtNum(d.usage.used)} token terpakai dari ${fmtNum(d.usage.applications)} pengajuan`}>
              <ul className="bk-list">
                {packageKeys.map((k) => (
                  <li key={k} style={{ display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}><i className="bk-dot sm" style={{ background: pkgColor[k] }} /><b style={{ flex: 1 }}>{packageCatalog[k].label}</b><b className="bk-mono">{fmtNum(d.usage.byPackage[k].tokens)} token</b></div>
                    <small>{fmtNum(d.usage.byPackage[k].applications)} pengajuan</small>
                    <span className="bk-progress"><i style={{ width: (d.usage.used ? (d.usage.byPackage[k].tokens / d.usage.used) * 100 : 0) + "%", background: pkgColor[k] }} /></span>
                  </li>
                ))}
              </ul>
            </Card>
          </Grid>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <h2 className="bk-h2">Rincian pemakaian</h2>
            <Pills items={[{ key: "all" as const, label: "Semua" }, ...packageKeys.map((k) => ({ key: k, label: packageCatalog[k].label }))]} value={filter} onChange={setFilter} />
          </div>
          {(() => {
            const rows = d.rows.filter((r) => filter === "all" || r.package === filter);
            return rows.length === 0 ? (
              <Empty title="Belum ada pemakaian" />
            ) : (
              <div className="bk-table-wrap">
                <table className="bk-table">
                  <thead><tr><th>Waktu</th><th>Debitur</th><th>Layanan</th><th className="num">Token</th><th className="num">Saldo</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td className="bk-mono">{fmtWhen(r.created_at)}</td>
                        <td>{r.lead_id ? <><TextLink href={`/leads/${r.lead_id}`}>{r.lead_name || "Lead"}</TextLink> <span className="bk-muted bk-mono" style={{ fontSize: 11.5 }}>{ref(r.lead_id)}</span></> : "—"}</td>
                        <td>{r.reason === "topup" ? `Tambah saldo${r.note ? " · " + r.note : ""}` : r.reason === "refund" ? `Pengembalian · ${r.note || "pemeriksaan gagal"}` : r.reason === "upgrade" ? `Naik paket ${r.from_package ? packageCatalog[r.from_package].label : ""} → ${r.package ? packageCatalog[r.package].label : ""}` : `Paket ${r.package ? packageCatalog[r.package].label : ""}`}</td>
                        <td className="num" style={{ fontWeight: 700, color: r.amount > 0 ? "var(--bk-green)" : "var(--bk-ink)" }}>{r.amount > 0 ? "+" + r.amount : "−" + -r.amount}</td>
                        <td className="num">{fmtNum(r.balance_after)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
          <p className="bk-sub">Tidak ada potongan di akhir proses: resume dan hasil scoring hanya menampilkan token yang sudah terpakai. Rincian ini juga masuk ke audit log.</p>
        </>
      )}
    </Sheet>
  );
}

/* ---------- Lengkapi dokumen ---------- */
export function BankLengkapi() {
  const own = useInternal();
  const q = useBankQueue();
  const list = (q.data?.rows || []).filter((r) => r.stage === "draft" || r.docs.missing.length > 0);
  const [pick, setPick] = useState<string | null>(null);
  const cur = list.find((r) => r.id === pick) || list[0];
  const ktpDone = (r: any) => r.stage !== "draft" || (r.draftStep ?? 1) > 1;
  return (
    <Sheet>
      <PageHeader title="Lengkapi dokumen" desc="Draf dan lead yang dokumennya belum lengkap. Pilih satu, unggah yang kurang, lalu lanjutkan. Lead yang tokennya sudah dipotong terus diproses sampai dokumen lengkap, tanpa potongan lagi." actions={<Button variant="secondary" href="/leads">Kembali ke Antrean</Button>} />
      <QueryState q={q} />
      {q.data && (list.length === 0 ? (
        <Empty title="Semua dokumen lengkap">Tidak ada draf atau lead dengan dokumen kurang.</Empty>
      ) : (
        <>
          <span className="bk-eyebrow">Draf dan lead dengan dokumen kurang</span>
          <Grid cols={3}>
            {list.map((r) => (
              <button key={r.id} className={"bk-option" + (cur?.id === r.id ? " on" : "")} onClick={() => setPick(r.id)}>
                <span className="bk-option-head"><b>{r.name}</b><span className="bk-mono bk-muted" style={{ fontSize: 11 }}>{r.reference}</span></span>
                <p className="bk-muted">{r.stage === "draft" ? r.stageLabel.replace("Draf · ", "") : r.stageLabel}</p>
                <Progress value={r.docs.pct} tone={toneFor(r.docs.pct)} />
                <p><b>{r.docs.done} dari {r.docs.total || "—"}</b> dokumen lengkap</p>
                <span><Badge tone={r.stage === "draft" ? "amber" : "green"}>{own ? (r.stage === "draft" ? "Draf" : "Diproses") : r.stage === "draft" ? "Token belum dipotong" : "Token sudah dipotong"}</Badge></span>
              </button>
            ))}
          </Grid>
          {cur && (
            <Card tone="soft">
              <div className="bk-card-head" style={{ flexWrap: "wrap" }}>
                <div><h2 className="bk-h2">{cur.name} <span className="bk-mono bk-muted" style={{ fontSize: 12 }}>{cur.reference}</span></h2><p className="bk-sub">{cur.stageLabel} · {cur.status}</p></div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Button href={cur.stage === "draft" ? `/leads/new?lead=${cur.id}&step=${cur.draftStep}` : `/leads/${cur.id}?tab=documents`}>{cur.stage === "draft" ? `Lanjutkan pengajuan · langkah ${cur.draftStep}` : "Unggah dokumen"}</Button>
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <b className="bk-mono" style={{ fontSize: 30 }}>{cur.docs.done}</b><span className="bk-sub">dari {cur.docs.total || "—"} dokumen lengkap</span>
                <div style={{ flex: 1 }}><Progress value={cur.docs.pct} tone={toneFor(cur.docs.pct)} /></div>
              </div>
              {!own && <Notice tone={cur.stage === "draft" ? "warn" : "success"}><b>{cur.stage === "draft" ? "Token belum dipotong." : "Token sudah dipotong."}</b> {cur.stage === "draft" ? "Token dipotong sekali saat pemeriksaan dijalankan di langkah 8. Dokumen bisa dilengkapi sebelum atau sesudahnya." : "Unggah dokumen tidak memotong token lagi."}</Notice>}
            </Card>
          )}
          {cur && (
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th style={{ width: 40 }} /><th>Dokumen</th><th>Status</th><th style={{ textAlign: "right" }}>Aksi</th></tr></thead>
                <tbody>
                  <tr><td><StatusIcon s={ktpDone(cur) ? "ok" : "no"} /></td><td><b>Foto KTP pemohon</b><small>Verifikasi identitas dan BI Checking</small></td><td><Badge tone={ktpDone(cur) ? "green" : "red"}>{ktpDone(cur) ? "Lengkap" : "Belum ada"}</Badge></td><td style={{ textAlign: "right" }}>{!ktpDone(cur) && <Button variant="secondary" size="sm" href={`/leads/new?lead=${cur.id}&step=1`}>Unggah</Button>}</td></tr>
                  {cur.docs.missing.map((m: string) => (
                    <tr key={m}><td><StatusIcon s="no" /></td><td><b>{m}</b><small>{/Rekening/.test(m) ? "Enam bulan terakhir" : "Dari dokumen nasabah"}</small></td><td><Badge tone="red">Belum ada</Badge></td><td style={{ textAlign: "right" }}><Button variant="secondary" size="sm" href={cur.stage === "draft" ? `/leads/new?lead=${cur.id}&step=6` : `/leads/${cur.id}?tab=documents`}>Unggah</Button></td></tr>
                  ))}
                  {cur.docs.pending > 0 && <tr><td><StatusIcon s="part" /></td><td><b>{cur.docs.pending} dokumen</b><small>Sudah diunggah</small></td><td><Badge tone="amber">Menunggu verifikasi</Badge></td><td style={{ textAlign: "right" }}><Button variant="secondary" size="sm" href={`/leads/${cur.id}?tab=documents`}>Tinjau</Button></td></tr>}
                  {cur.docs.done > 0 && <tr><td><StatusIcon s="ok" /></td><td><b>{cur.docs.done} dokumen</b><small>Terverifikasi petugas</small></td><td><Badge tone="green">Lengkap</Badge></td><td /></tr>}
                </tbody>
              </table>
            </div>
          )}
          <p className="bk-sub">Ikon: centang berarti lengkap, tanda hubung berarti menunggu verifikasi, tanda silang berarti belum ada. Unggah dokumen tidak memotong token.</p>
        </>
      ))}
    </Sheet>
  );
}
function StatusIcon({ s }: { s: "ok" | "part" | "no" }) {
  const [bg, ch] = s === "ok" ? ["var(--bk-green)", "✓"] : s === "part" ? ["var(--bk-amber)", "–"] : ["var(--bk-red)", "✕"];
  return <span style={{ width: 26, height: 26, borderRadius: "50%", background: bg, color: "#fff", display: "inline-grid", placeItems: "center", fontWeight: 700, fontSize: 13 }}>{ch}</span>;
}

/* ---------- Riwayat scoring ---------- */
export function BankHistory() {
  const q = useBankQueue();
  const [filter, setFilter] = useState<"all" | "up" | "down" | "first">("all");
  const h = q.data?.history || [];
  const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }).slice(0, 7);
  const latest = useMemo(() => {
    const m = new Map<string, (typeof h)[number]>();
    for (const e of h) if (!m.has(e.lead_id)) m.set(e.lead_id, e);
    return [...m.values()];
  }, [h]);
  const vals = latest.map((e) => e.value).filter((v): v is number => v !== null);
  const avg = vals.length ? Math.round((vals.reduce((a, v) => a + v, 0) / vals.length) * 10) / 10 : null;
  const rows = h.filter((e) => filter === "all" || (filter === "first" ? e.first : filter === "up" ? (e.delta ?? 0) > 0 : (e.delta ?? 0) < 0));
  function exportCsv() {
    const csv = "﻿" + ["Waktu,Lead,No,Credit Score,Kategori,Selisih,Pemicu,Model", ...rows.map((e) => [e.at, e.name, e.reference, e.value ?? "", scoreBand(e.value) ?? "", e.delta ?? "", e.trigger, e.version].map((v) => '"' + String(v).replace(/^[=+@-]/, "'").replaceAll('"', '""') + '"').join(","))].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "riwayat-scoring.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }
  const bands = (["Baik", "Cukup", "Rendah"] as const).map((b) => ({ b, n: latest.filter((e) => scoreBand(e.value) === b).length }));
  const maxBand = Math.max(1, ...bands.map((x) => x.n));
  return (
    <Sheet>
      <PageHeader title="Riwayat scoring" desc="Setiap kali Credit Score dihitung, hasilnya dicatat di sini, termasuk perubahan setelah data atau dokumen dilengkapi." actions={<Button variant="secondary" onClick={exportCsv} disabled={!rows.length}>Ekspor riwayat</Button>} />
      <QueryState q={q} />
      {q.data && (
        <>
          <Grid cols={4}>
            <Stat label="Scoring bulan ini" value={h.filter((e) => e.at.startsWith(month)).length} note="termasuk hitung ulang" />
            <Stat label="Rata-rata Credit Score" value={avg ?? "—"} tone="amber" note={<>Baik ≥ {riskBands.low} · Cukup ≥ {riskBands.medium} <Provisional title="Kategori skor belum ditetapkan BTN" /></>} />
            <Stat label="Rata-rata Profile Score" value="—" tone="green" note="Profile Score belum tersedia" />
            <Stat label="Skor berubah" value={h.filter((e) => e.delta !== null && e.delta !== 0).length} note="setelah data dilengkapi" />
          </Grid>
          <Grid cols={2}>
            <Card title="Sebaran Credit Score" sub={`Hasil terbaru per lead (${latest.length} lead)`}>
              {bands.map(({ b, n }) => <Meter key={b} label={b} value={n} max={maxBand} right={n} tone={b === "Baik" ? "green" : b === "Cukup" ? "amber" : "red"} />)}
            </Card>
            <Card title="Model yang dipakai" sub="RAC v4, berlaku untuk riwayat di bawah">
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.6 }}>Credit Score (14 indikator): {racWeights.map(([, l, w]) => `${l.toLowerCase()} ${String(w).replace(".", ",")}`).join(", ")}.</p>
              <span className="bk-sub">Rumus SLIK masih draf ({slikDraft.version}). Perubahan model dicatat sebagai versi baru dan tidak mengubah hasil lama.</span>
            </Card>
          </Grid>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <h2 className="bk-h2">Catatan scoring</h2>
            <Pills items={[{ key: "all" as const, label: "Semua" }, { key: "up" as const, label: "Naik" }, { key: "down" as const, label: "Turun" }, { key: "first" as const, label: "Pemeriksaan awal" }]} value={filter} onChange={setFilter} />
          </div>
          {rows.length === 0 ? (
            <Empty title="Belum ada catatan scoring">Skor dicatat setelah pemeriksaan berjalan dan RAC dihitung.</Empty>
          ) : (
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>Waktu</th><th>Lead</th><th>Credit Score</th><th>Profile Score</th><th>Selisih</th><th>Pemicu</th><th>Model</th><th /></tr></thead>
                <tbody>
                  {rows.map((e, i) => (
                    <tr key={e.lead_id + e.at + i}>
                      <td className="bk-mono">{fmtWhen(e.at)}</td>
                      <td><b>{e.name}</b><small className="bk-mono">{e.reference}</small></td>
                      <td><b className="bk-mono" style={{ fontSize: 15 }}>{e.value ?? "—"}</b> {scoreBand(e.value) && <Badge tone={bandTone(scoreBand(e.value))}>{scoreBand(e.value)}</Badge>}{e.value !== null && !e.official && <small>indikatif</small>}</td>
                      <td className="bk-muted">—</td>
                      <td className="bk-mono" style={{ fontWeight: 700, color: (e.delta ?? 0) > 0 ? "var(--bk-green)" : (e.delta ?? 0) < 0 ? "var(--bk-red)" : undefined }}>{e.first ? "pertama" : e.delta === null ? "—" : (e.delta > 0 ? "+" : "−") + Math.abs(e.delta).toLocaleString("id-ID")}</td>
                      <td>{e.trigger}</td>
                      <td className="bk-mono" style={{ fontSize: 12 }}>{e.version}</td>
                      <td><Button variant="secondary" size="sm" href={`/leads/${e.lead_id}?tab=skor`}>Buka</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="bk-sub">Hitung ulang karena dokumen bertambah tidak memotong token.</p>
        </>
      )}
    </Sheet>
  );
}

/* ---------- Insight AI ---------- */
export function BankInsights() {
  const q = useBankQueue();
  const d = q.data;
  const live = (d?.rows || []).filter((r) => r.stage !== "draft");
  const needDocs = live.filter((r) => r.docs.missing.length > 0);
  const hi = (d?.alertList || []).filter((a) => a.severity === "hi" && !a.done);
  const emp = d?.employment;
  const empTotal = emp ? emp.permanent + emp.contract + emp.business : 0;
  return (
    <Sheet>
      <PageHeader title="Insight AI" desc="Ringkasan otomatis dari antrean dan portofolio. Berupa hitungan dari data yang ada, bukan prediksi model. Keputusan kredit tetap di bank." actions={<Badge tone="blue">Diperbarui {fmtWhen(new Date().toISOString())}</Badge>} />
      <QueryState q={q} />
      {d && (
        <>
          <Grid cols={3}>
            <Card tone="accent-red"><span className="bk-eyebrow">Prioritas hari ini</span><b style={{ fontSize: 17 }}>{needDocs.length + hi.length} lead perlu tindakan</b><span className="bk-sub">{needDocs.length} menunggu dokumen, {hi.length} peringatan tingkat tinggi. SLA belum ditetapkan, jadi prioritas belum memakai sisa waktu.</span></Card>
            <Card tone="accent-amber"><span className="bk-eyebrow" style={{ display: "flex", gap: 6, alignItems: "center" }}>Pola risiko <Provisional title="Batas kelas risiko sementara" /></span><b style={{ fontSize: 17 }}>{d.summary.risk.hi} risiko tinggi dari {d.summary.risk.assessed} pengajuan</b><span className="bk-sub">{d.summary.risk.na} pengajuan belum dinilai.</span></Card>
            <Card tone="accent-blue"><span className="bk-eyebrow">Proses</span><b style={{ fontSize: 17 }}>{d.summary.stages.find((s) => s.key === "review")?.count ?? 0} siap direview, {d.summary.drafts} draf</b><span className="bk-sub">{d.summary.stages.map((s) => `${s.label} ${s.count}`).join(" · ")}</span></Card>
          </Grid>
          <section className="bk-section">
            <div className="bk-section-head"><span className="bk-eyebrow">Perlu perhatian</span></div>
            {needDocs.length === 0 && hi.length === 0 ? (
              <Empty title="Tidak ada yang perlu diperhatikan saat ini" />
            ) : (
              <div style={{ display: "grid", gap: 10 }}>
                {hi.slice(0, 4).map((a) => (
                  <Card key={a.id + a.code} tone="soft"><div className="bk-card-head"><div><b><i className="bk-dot sm red" /> {a.name}: {a.label}</b><p className="bk-sub">{a.detail}</p></div><Button variant="secondary" size="sm" href={`/leads/${a.id}`}>Buka lead</Button></div></Card>
                ))}
                {needDocs.slice(0, 4).map((r) => (
                  <Card key={r.id} tone="soft"><div className="bk-card-head"><div><b><i className="bk-dot sm amber" /> {r.name} menunggu dokumen</b><p className="bk-sub">{r.docs.missing.slice(0, 3).join(", ")}{r.docs.missing.length > 3 ? ` dan ${r.docs.missing.length - 3} lagi` : ""}.</p></div><Button variant="secondary" size="sm" href={`/leads/${r.id}?tab=documents`}>Lengkapi dokumen</Button></div></Card>
                ))}
              </div>
            )}
          </section>
          <section className="bk-section">
            <div className="bk-section-head"><span className="bk-eyebrow">Pola portofolio</span></div>
            {emp && ([["Karyawan tetap", emp.permanent, undefined], ["Pemilik usaha", emp.business, "amber"], ["Karyawan kontrak", emp.contract, undefined]] as const).map(([l, n, tone]) => (
              <Meter key={l} label={l} value={n} max={Math.max(1, empTotal)} right={empTotal ? Math.round((n / empTotal) * 100) + "%" : "—"} tone={tone} />
            ))}
            <Meter label="Dokumen belum lengkap" value={d.summary.needDocs} max={Math.max(1, d.summary.total)} right={`${d.summary.needDocs} lead`} tone="amber" />
            {emp && emp.unknown > 0 && <span className="bk-sub">{emp.unknown} nasabah belum mengisi status pekerjaan.</span>}
          </section>
          <section className="bk-section">
            <div className="bk-section-head"><span className="bk-eyebrow">Tanya Insight AI</span></div>
            <Empty title="Belum tersedia">Tanya jawab dengan asisten belum diaktifkan untuk peran bank. Angka di atas dihitung langsung dari data.</Empty>
          </section>
        </>
      )}
    </Sheet>
  );
}

/* ---------- Daftar VVIP ---------- */
export function BankVip() {
  const leads = useRows("leads");
  const queue = useBankQueue();
  const [query, setQuery] = useState(""),
    [sort, setSort] = useState<CustomerSort>("name"),
    [tab, setTab] = useState<"all" | "attn">("all"),
    [pick, setPick] = useState<string | null>(null);
  const rowsAll = customerList((leads.data?.rows || []) as LeadRow[], { query, sort });
  const qrow = new Map((queue.data?.rows || []).map((r) => [r.id, r]));
  const attn = new Set((queue.data?.alertList || []).filter((a) => !a.done).map((a) => a.id));
  const rows = rowsAll.filter((l) => tab === "all" || attn.has(l.id));
  const cur = rows.find((l) => l.id === pick) || rows[0];
  const cr = cur ? qrow.get(cur.id) : null;
  return (
    <Sheet>
      <PageHeader title="Daftar VVIP" desc="Seluruh nasabah BTN adalah nasabah VVIP dan mendapat penanganan khusus serta maintenance. Daftar ini memuat semua nasabah, tanpa penanda atau kriteria skor." actions={<Button href="/operations/alerts">Lihat peringatan dini</Button>} />
      <Grid cols={3}>
        <Stat label="VVIP dipantau" value={leads.data?.total ?? "—"} note="seluruh nasabah BTN" />
        <Stat label="Perlu perhatian" value={attn.size} tone="red" note="punya peringatan dini aktif" />
        <Stat label="Siap direview" value={queue.data?.summary.stages.find((s) => s.key === "review")?.count ?? "—"} tone="green" note="dari antrean" />
      </Grid>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <Pills items={[{ key: "all" as const, label: "Semua", count: rowsAll.length }, { key: "attn" as const, label: "Perlu perhatian", count: rowsAll.filter((l) => attn.has(l.id)).length }]} value={tab} onChange={setTab} />
        <label className="bk-input" style={{ display: "flex", alignItems: "center", gap: 8, maxWidth: 280, marginLeft: "auto" }}><Search size={15} /><input aria-label="Cari nama" placeholder="Cari nama" value={query} onChange={(e) => setQuery(e.target.value)} style={{ border: 0, outline: 0, flex: 1, font: "inherit", background: "none" }} /></label>
        <div style={{ width: 200 }}><Select aria-label="Urutkan" value={sort} onChange={(v) => setSort(v as CustomerSort)} placeholder={null} options={[["name", "Nama (A sampai Z)"], ["score", "Skor RAC tertinggi"], ["checked", "Terakhir dinilai"]]} /></div>
      </div>
      <QueryState q={leads} />
      {leads.data && (rows.length === 0 ? (
        <Empty title="Tidak ada nasabah yang cocok" />
      ) : (
        <Grid cols="split">
          <div className="bk-table-wrap">
            <table className="bk-table">
              <thead><tr><th>Nasabah</th><th>Kelas risiko</th><th>Kol</th><th>Skor</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((l) => {
                  const r = qrow.get(l.id);
                  const score = r?.score ?? l.rac_score;
                  return (
                    <tr key={l.id} className={"click" + (cur?.id === l.id ? " on" : "")} onClick={() => setPick(l.id)}>
                      <td><b>{l.name}</b><small className="bk-mono">{r?.reference || ref(l.id)}</small></td>
                      <td>{r ? <Badge tone={riskTone[r.risk as RiskKey]}>{r.riskLabel}</Badge> : "—"}</td>
                      <td>{r?.kolCurrent ?? "—"}</td>
                      <td><div style={{ display: "flex", gap: 8, alignItems: "center" }}><b className="bk-mono">{score ?? "—"}</b>{typeof score === "number" && <div style={{ width: 60 }}><Progress value={score} tone={toneFor(score)} /></div>}</div></td>
                      <td>{attn.has(l.id) ? <Badge tone="red">Perhatian</Badge> : <Badge tone="green">Sehat</Badge>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {cur && (
            <Card tone="soft" title={cur.name} sub={`${cr?.reference || ref(cur.id)} · ${cr?.stageLabel || "—"}`}>
              <Grid cols={2}>
                <div className="bk-stat"><span className="bk-eyebrow">Credit Score</span><b>{cr?.score ?? cur.rac_score ?? "—"}</b><span>{cr?.scoreOfficial ? "resmi" : "indikatif"}</span></div>
                <div className="bk-stat green"><span className="bk-eyebrow">Profile Score</span><b>—</b><span>belum tersedia</span></div>
              </Grid>
              <span className="bk-eyebrow">Sinyal pemantauan</span>
              <ul className="bk-list">
                <li><i className={"bk-dot sm " + (cr?.kolCurrent ? (cr.kolCurrent > 1 ? "red" : "ok") : "")} /><span className="grow">{cr?.kolCurrent ? `SLIK Kol ${cr.kolCurrent}${cr.kolWorst ? `, terburuk Kol ${cr.kolWorst}` : ""}` : "SLIK belum tersedia"}</span></li>
                <li><i className={"bk-dot sm " + (cr?.docs.missing.length ? "amber" : "ok")} /><span className="grow">{cr?.docs.missing.length ? `${cr.docs.missing.length} dokumen kurang` : "Dokumen lengkap"}</span></li>
                <li><i className="bk-dot sm blue" /><span className="grow">{cur.last_checked_at ? `Dinilai ${fmtWhen(cur.last_checked_at)}` : "Belum pernah dinilai"}</span></li>
              </ul>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button href={`/leads/${cur.id}`}>Buka nasabah</Button>
              </div>
              <span className="bk-sub">Tier, baki KPR, saran RM, dan pemantauan berkala (pantau ulang) belum tersedia: datanya belum ada di sistem dan tarifnya belum final.</span>
            </Card>
          )}
        </Grid>
      ))}
    </Sheet>
  );
}

/* ---------- Peringatan dini ---------- */
const sevInfo: Record<BankAlert["severity"], [string, Tone]> = { hi: ["Tinggi", "red"], mid: ["Sedang", "amber"], info: ["Info", "blue"] };
export function BankAlerts() {
  const q = useBankQueue();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"all" | BankAlert["severity"] | "done">("all");
  const [busy, setBusy] = useState<string | null>(null),
    [err, setErr] = useState("");
  const all = q.data?.alertList || [];
  const open = all.filter((a) => !a.done);
  const rows = tab === "done" ? all.filter((a) => a.done) : open.filter((a) => tab === "all" || a.severity === tab);
  async function done(a: BankAlert) {
    setBusy(a.id + a.code);
    setErr("");
    try {
      const cur = await v4Request(a.id);
      await v4Request(a.id, { lead_id: a.id, expected: cur.state.version, id: crypto.randomUUID(), action: "note-add", data: { text: `${alertDoneTag(a.code)} Peringatan "${a.label}" ditandai selesai.` } });
      await qc.invalidateQueries({ queryKey: ["v2", "bank-queue"] });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <Sheet>
      <PageHeader title="Peringatan dini" desc="Sinyal dari data nasabah: kolektibilitas SLIK, skor, kelengkapan, dan kesegaran data. Tinjau, lalu tandai selesai." actions={<Button variant="secondary" href="/operations/vip">Daftar VVIP</Button>} />
      <Pills
        items={[
          { key: "all" as const, label: "Semua", count: open.length },
          { key: "hi" as const, label: "Tinggi", count: open.filter((a) => a.severity === "hi").length },
          { key: "mid" as const, label: "Sedang", count: open.filter((a) => a.severity === "mid").length },
          { key: "info" as const, label: "Info", count: open.filter((a) => a.severity === "info").length },
          { key: "done" as const, label: "Selesai", count: all.length - open.length },
        ]}
        value={tab}
        onChange={setTab}
      />
      {err && <Notice tone="error">{err}</Notice>}
      <QueryState q={q} />
      {q.data && (rows.length === 0 ? (
        <Empty title={tab === "done" ? "Belum ada peringatan yang ditandai selesai" : "Tidak ada peringatan"}>Semua nasabah dalam batas aturan saat ini.</Empty>
      ) : (
        <div style={{ display: "grid", gap: 10 }}>
          {rows.map((a) => (
            <Card key={a.id + a.code}>
              <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
                <Badge tone={sevInfo[a.severity][1]}>{sevInfo[a.severity][0]}</Badge>
                <div style={{ flex: 1, minWidth: 240 }}>
                  <b>{a.label}</b> <span className="bk-muted">· {a.name}</span>
                  <p style={{ margin: "4px 0", fontSize: 13.5 }}>{a.detail}</p>
                  <span className="bk-sub">{a.source}</span>
                </div>
                <Button variant="secondary" size="sm" href={`/leads/${a.id}`}>Buka nasabah</Button>
                {!a.done && <Button size="sm" disabled={busy === a.id + a.code} onClick={() => done(a)}>{busy === a.id + a.code ? "Menyimpan…" : "Tandai selesai"}</Button>}
              </div>
            </Card>
          ))}
        </div>
      ))}
      <p className="bk-sub" style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        Aturan: skor di bawah {alertRules.lowScore}, kelengkapan di bawah {alertRules.lowReadiness}%, penilaian lebih dari {alertRules.staleDays} hari, belum ada skor, atau Kol di atas 1 <Provisional title="Ambang peringatan belum ditetapkan BTN" />. Tandai selesai disimpan sebagai catatan lead dan masuk audit log.
      </p>
    </Sheet>
  );
}

/* ---------- Audit log ---------- */
const auditText = (a: string) =>
  a.startsWith("token:package") ? "Token paket dipotong" : a.startsWith("token:refund") ? "Token dikembalikan" : a.startsWith("token:upgrade") ? "Naik paket" : a.startsWith("package:set") ? "Paket diganti (draf)" : a.startsWith("package:fields") ? "Isian paket disimpan" : a.startsWith("intake:bi-check") ? "BI Checking dijalankan" : a.startsWith("intake:upload-ktp") ? "KTP dikirim ke OCR" : a.startsWith("intake:ocr-confirm") ? "Hasil OCR dikonfirmasi" : a.startsWith("consent") ? "Persetujuan dicatat" : a.startsWith("document:") ? "Dokumen diakses/diunggah" : a.startsWith("v4:") ? "Data nasabah dibaca" : a.startsWith("snapshot:") ? "Data sumber dibaca" : a.replaceAll(":", " · ");
export function BankAudit() {
  const q = useRows("v2_audit_logs", undefined, { limit: "100" });
  const leads = useRows("leads");
  const [kind, setKind] = useState<"all" | "token" | "check" | "data" | "system">("all");
  const names = new Map((leads.data?.rows || []).map((l: any) => [l.id, l.name]));
  const isTrigger = (a: string) => /^[a-z0-9_]+:(INSERT|UPDATE|DELETE)$/.test(a);
  const test: Record<typeof kind, (a: string) => boolean> = {
    all: (a) => !isTrigger(a),
    token: (a) => a.startsWith("token:") || a.startsWith("package:"),
    check: (a) => a.startsWith("intake:") || a.startsWith("consent"),
    data: (a) => !isTrigger(a) && /^(document|v4|snapshot|provider)/.test(a),
    system: isTrigger,
  };
  const rows = (q.data?.rows || []).filter((r: any) => test[kind](r.action));
  return (
    <Sheet>
      <PageHeader title="Audit log" desc="Jejak tindakan di organisasi ini: pemotongan token, pemeriksaan, perubahan data, dan akses dokumen. Catatan tidak bisa diubah." />
      <Pills items={[{ key: "all" as const, label: "Tindakan" }, { key: "token" as const, label: "Token" }, { key: "check" as const, label: "Pemeriksaan" }, { key: "data" as const, label: "Data & dokumen" }, { key: "system" as const, label: "Perubahan tabel" }]} value={kind} onChange={setKind} />
      <Grid cols="split">
        <div>
          <QueryState q={q} />
          {q.data && (rows.length === 0 ? (
            <Empty title="Belum ada catatan" />
          ) : (
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>Waktu</th><th>Tindakan</th><th>Lead</th><th>Pelaku</th></tr></thead>
                <tbody>
                  {rows.map((r: any) => (
                    <tr key={r.id}>
                      <td className="bk-mono">{fmtWhen(r.created_at)}</td>
                      <td><b>{auditText(r.action)}</b><small className="bk-mono">{r.action}</small></td>
                      <td>{r.lead_id ? <TextLink href={`/leads/${r.lead_id}`}>{names.get(r.lead_id) || "Lead"}</TextLink> : "—"}</td>
                      <td className="bk-mono" style={{ fontSize: 12 }}>{r.actor_id ? r.actor_id.slice(0, 8) : "sistem"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          {q.data && q.data.total > (q.data.rows?.length || 0) && <p className="bk-sub">Menampilkan 100 catatan terbaru dari {fmtNum(q.data.total)}.</p>}
        </div>
        <Card tone="soft" title="Versi yang dipakai">
          <KeyValue items={[["Model RAC", <span key="m" className="bk-mono">rac-v4.0</span>], ["Rumus SLIK", <span key="s" className="bk-mono">{slikDraft.version}</span>], ["Bobot RAC", "14 kriteria (3 Des)"], ["Kebijakan kredit", "versi bank belum diterima"]]} />
        </Card>
      </Grid>
    </Sheet>
  );
}

