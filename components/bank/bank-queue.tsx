"use client";
// Antrean pengajuan Bank BTN (mockup BankAntrean). Hanya komponen design system bank (./ui).
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import { useBankQueue } from "./bank-sidebar";
import { Avatar, Badge, Button, Card, Donut, Dots, Empty, Grid, Meter, PageHeader, Pills, Progress, Provisional, QueryState, Select, Sheet, StageBar, TextLink, fmtNum, riskTone, toneFor, Notice } from "./ui";
import { packageCatalog, packageKeys } from "@/lib/v4/check-packages";
import { dotLabels, inTab, type QueueTab, type RiskKey, type StageKey } from "@/lib/v4/bank-queue";

import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { typeLabel } from "@/lib/v2/customer-type";
import { useInternal } from "./use-internal";
const stageStep: Record<StageKey, number> = { draft: 1, masuk: 1, profiling: 2, scoring: 3, review: 4, analisa: 5 };
const cols = "minmax(180px,1.4fr) minmax(130px,1fr) 84px minmax(110px,.9fr) minmax(104px,.8fr) 84px 64px 116px";

export function BankQueue() {
  const router = useRouter();
  const q = useBankQueue();
  const [tab, setTab] = useState<QueueTab>("all"),
    [search, setSearch] = useState(""),
    [risk, setRisk] = useState(""),
    [analyst, setAnalyst] = useState("");
  const d = q.data;
  const analysts = useMemo(() => [...new Set((d?.rows || []).map((r) => r.analyst).filter(Boolean))] as string[], [d]);
  const rows = (d?.rows || []).filter(
    (r) => inTab(r, tab) && (!risk || r.risk === risk) && (!analyst || r.analyst === analyst) && (!search.trim() || `${r.name} ${r.reference} ${r.property || ""}`.toLowerCase().includes(search.trim().toLowerCase())),
  );
  const t = d?.token;
  const own = useInternal();
  const qc = useQueryClient();
  const [pulling, setPulling] = useState(false),
    [pulled, setPulled] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function pull() {
    setPulling(true);
    setPulled(null);
    try {
      const r = await api<{ count: number; total: number }>({ action: "sync-leads" }, "POST");
      setPulled({ tone: "success", text: `${r.count} lead ditarik atau diperbarui dari ${r.total} lead di SkorPintar. Buka lead lalu lengkapi di form pengajuan.` });
      await qc.invalidateQueries({ queryKey: ["v2", "bank-queue"] });
    } catch (e) {
      setPulled({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setPulling(false);
    }
  }
  const maxStage = Math.max(1, ...(d?.summary.stages.map((s) => s.count) || [1]));
  return (
    <Sheet>
      <PageHeader title="Antrean pengajuan" desc="Pengajuan KPR yang masuk, lengkap dengan posisi tahap, status verifikasi, dan sisa waktu SLA." actions={<Button href="/leads/new"><Plus size={16} /> Pengajuan baru</Button>} />
      {own && (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <Button variant="secondary" disabled={pulling} onClick={pull}>{pulling ? "Menarik data SkorPintar…" : "Tarik lead dari SkorPintar"}</Button>
        </div>
      )}
      {pulled && <Notice tone={pulled.tone}>{pulled.text}</Notice>}
      <QueryState q={q} />
      {d && (
        <>
          {t && (
            <section className="bk-hero" aria-label="Saldo token">
              <div className="bk-grid c3" style={{ alignItems: "center" }}>
                <div>
                  <span className="bk-eyebrow">Saldo token</span>
                  <div>
                    <b className="bk-mono" style={{ fontSize: 34 }}>{fmtNum(t.balance)}</b> <span style={{ color: "#cfe0ff" }}>dari {fmtNum(t.quota)} token</span>
                  </div>
                </div>
                <div style={{ display: "grid", gap: 8 }}>
                  <Progress value={t.quota ? (t.balance / t.quota) * 100 : 0} light />
                  <span style={{ fontSize: 12.5 }}>Terpakai {fmtNum(t.used)} token · {t.label}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 16, justifyContent: "flex-end", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12.5, lineHeight: 1.6 }}>
                    Standar {packageCatalog.standard.tokens} · KYB {packageCatalog.kyb.tokens} · OTS {packageCatalog.ots.tokens} · Lengkap {packageCatalog.full.tokens} token
                    <br />Satu paket per pengajuan, dipilih di awal
                    <br />Dipotong sekali saat dijalankan
                  </span>
                  <Button variant="light" href="/operations/tokens">Lihat pemakaian</Button>
                </div>
              </div>
            </section>
          )}
          <Grid cols={3}>
            <Card title="Posisi pengajuan" sub="Jumlah per tahap saat ini">
              {d.summary.stages.map((s) => (
                <Meter key={s.key} label={s.label} value={s.count} max={maxStage} right={s.count} />
              ))}
              {d.summary.drafts > 0 && <p className="bk-sub">Ditambah {d.summary.drafts} draf yang belum dijalankan.</p>}
            </Card>
            <Card title={<>Kelas risiko {d.risk_provisional && <Provisional title={`Batas sementara: rendah >= ${d.risk_bands.low}, sedang >= ${d.risk_bands.medium}. Belum ditetapkan BTN.`} />}</>} sub="Dari pengajuan yang sudah dinilai">
              <Donut
                center={d.summary.risk.lo + d.summary.risk.mid + d.summary.risk.hi + d.summary.risk.na}
                sub="pengajuan"
                segments={[
                  { label: "Rendah", value: d.summary.risk.lo, color: "#0f7a55" },
                  { label: "Sedang", value: d.summary.risk.mid, color: "#b7791f" },
                  { label: "Tinggi", value: d.summary.risk.hi, color: "#d4121a" },
                  { label: "Belum dinilai", value: d.summary.risk.na, color: "#9fb4dd" },
                ]}
              />
            </Card>
            <Card title="Sisa waktu SLA" sub="Jam tersisa, enam pengajuan teratas">
              <Empty title="SLA belum ditetapkan">Batas waktu per tahap belum diterima dari BTN, jadi sisa waktu belum bisa dihitung.</Empty>
            </Card>
          </Grid>

          <div style={{ display: "grid", gap: 14 }}>
            <Pills items={d.summary.tabs.map((x) => ({ key: x.key as QueueTab, label: x.label, count: x.count }))} value={tab} onChange={setTab} />
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <label className="bk-input" style={{ display: "flex", alignItems: "center", gap: 8, maxWidth: 320 }}>
                <Search size={15} />
                <input aria-label="Cari ID atau nama" placeholder="Cari ID atau nama" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} style={{ border: 0, outline: 0, flex: 1, font: "inherit", background: "none" }} />
              </label>
              <div style={{ width: 180 }}>
                <Select aria-label="Kelas risiko" value={risk} onChange={setRisk} placeholder="Kelas risiko" options={[["lo", "Risiko rendah"], ["mid", "Risiko sedang"], ["hi", "Risiko tinggi"], ["na", "Belum dinilai"], ["dr", "Draf"]]} />
              </div>
              <div style={{ width: 180 }}>
                <Select aria-label="Analis" value={analyst} onChange={setAnalyst} placeholder="Analis" options={analysts.map((a) => [a, a])} />
              </div>
            </div>
          </div>

          {rows.length === 0 ? (
            <Empty title={d.rows.length ? "Tidak ada pengajuan yang cocok" : "Belum ada pengajuan"}>{d.rows.length ? "Ubah tab, pencarian, atau filter." : <TextLink href="/leads/new">Buat pengajuan baru</TextLink>}</Empty>
          ) : (
            <div className="bk-table-wrap">
              <div style={{ minWidth: 960, display: "grid", gap: 10 }}>
                <div className="bk-rows-head" style={{ gridTemplateColumns: cols }}>
                  <span>Debitur</span><span>Tahap</span><span>Skor</span><span>Verifikasi</span><span>Kelengkapan</span><span>{own ? "Tipe nasabah" : "Token"}</span><span>SLA</span><span />
                </div>
                <div className="bk-rows">
                  {rows.map((r) => {
                    const draft = r.stage === "draft";
                    const href = draft ? `/leads/new?lead=${r.id}&step=${r.draftStep}` : `/leads/${r.id}`;
                    const scorePct = r.score !== null && r.scoreMax ? (r.score / r.scoreMax) * 100 : 0;
                    return (
                      <div key={r.id} className="bk-row" style={{ gridTemplateColumns: cols }} onClick={() => router.push(href)} role="link" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") router.push(href); }}>
                        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                          <Avatar text={r.initials} />
                          <div style={{ minWidth: 0 }}>
                            <b>{r.name}</b>
                            <small><span className="bk-mono">{r.reference}</span> · {r.property || "properti belum diisi"}</small>
                            <span style={{ display: "inline-block", marginTop: 6 }}><Badge tone={riskTone[r.risk as RiskKey]}>{r.riskLabel}</Badge></span>
                          </div>
                        </div>
                        <div>
                          <StageBar step={stageStep[r.stage as StageKey]} />
                          <b style={{ fontSize: 13 }}>{r.stageLabel}</b>
                          <small>{r.status}</small>
                        </div>
                        <div>
                          {r.score === null ? <b className="bk-muted">—</b> : <b className="bk-mono" style={{ fontSize: 18 }}>{r.score.toLocaleString("id-ID")}<span className="bk-muted" style={{ fontSize: 11 }}> / {r.scoreMax ?? "?"}</span></b>}
                          <div style={{ marginTop: 6 }}><Progress value={scorePct} tone={toneFor(scorePct)} /></div>
                        </div>
                        <div>
                          <Dots values={r.dots} labels={dotLabels} />
                          <small>{r.verification}</small>
                        </div>
                        <div>
                          <b style={{ fontSize: 13 }}>{r.docs.total && r.docs.done === r.docs.total ? "Lengkap" : `${r.docs.done} dari ${r.docs.total || "—"}`}</b>
                          <div style={{ margin: "6px 0 2px" }}><Progress value={r.docs.pct} tone={toneFor(r.docs.pct)} /></div>
                          <small>{r.docs.missing.length ? `kurang ${r.docs.missing.length} dokumen` : r.docs.pending ? `${r.docs.pending} ditinjau` : "semua terunggah"}</small>
                        </div>
                        <div>
                          {own ? <b style={{ fontSize: 13 }}>{typeLabel(packageKeys.find((k) => packageCatalog[k].label === r.packageLabel))}</b> : (
                            <>
                              <b className="bk-mono" style={{ fontSize: 13 }}>{r.tokens} token</b>
                              <small title={r.tokenNote}>{r.packageLabel || r.tokenNote}</small>
                            </>
                          )}
                        </div>
                        <div>
                          <b>—</b>
                          <small>belum ada</small>
                        </div>
                        <div style={{ display: "grid", justifyItems: "end", gap: 6 }} onClick={(e) => e.stopPropagation()}>
                          <Button variant={draft ? "primary" : "secondary"} size="sm" href={href}>{draft ? "Lanjutkan" : "Buka"}</Button>
                          {r.docs.missing.length > 0 && <TextLink href={`/leads/${r.id}?tab=documents`}>Lengkapi dokumen</TextLink>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          <p className="bk-sub">Titik verifikasi: dokumen, telepon, perusahaan, lokasi, SLIK. Hijau sesuai, kuning perlu telaah, abu-abu belum jalan. Validasi telepon dan perusahaan belum tersambung ke layanan. Kolom Token: pemakaian per pengajuan.</p>
        </>
      )}
    </Sheet>
  );
}
