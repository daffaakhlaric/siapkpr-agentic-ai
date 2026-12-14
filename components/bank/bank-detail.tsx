"use client";
// Detail lead Bank BTN (mockup docs/mockup/BankDetail.dc.html dan tab-tabnya). Semua tab memakai design system bank (./ui).
// Angka dari data nyata (lib/v4/bank-detail.ts, mesin RAC, SLIK SkorPintar, layanan verifikasi). Yang belum ada tampil "—" dengan alasannya.
import { coverageMonths } from "@/lib/v4/financial-documents";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Printer, RefreshCw, Sparkles } from "lucide-react";
import { api } from "@/lib/v2/client";
import type { State } from "@/lib/v4/engine";
import { affordability, cashMonths, reviewFlow, scoreCard } from "@/lib/v4/bank-detail";
import { queueRow, initials, reference, riskBands, riskBandsProvisional } from "@/lib/v4/bank-queue";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { maskNik } from "@/lib/v4/document-reading";
import { racDashboard } from "@/lib/v4/rac-dashboard";
import { racTotal, racTotalRows } from "@/lib/v4/rac-total";
import { readinessGrade, readinessSummary } from "@/lib/v4/readiness";
import { ReadinessCard } from "./readiness-card";
import { statementRows } from "@/lib/v4/bank-statements";
import { crossChecks, statementSummaries } from "@/lib/v4/document-readout";
import { eventName } from "@/lib/v4/event-names";
import { distanceBands } from "@/lib/v4/vendor/address";
import { PackageFieldInputs, usePackageData } from "./bank-package";
import { DocumentManager, useAutoRead } from "./bank-documents";
import { WhatsAppFiles } from "./wa-files";
import { useVendorChecks } from "./bank-verify";
import { LocationTab } from "./bank-location";
import { LocationFill, PhoneFill, ProfileFill } from "./data-fill";
import { CharacterPill, FinanceTab, MAX_AGE, RacTab, ScoreTab, SimulationTab, SlikTab, VerificationTab } from "./bank-detail-tabs";
import { slikCharacter } from "@/lib/v4/slik-character";
import { PairBars, Radar } from "./charts";
import { ResumePrint } from "./bank-resume";
import { DebtTab, RescoreTab, SavingTab } from "./program-tabs";
import { StoTab } from "./sto-tab";
import { ConversationTab } from "./agent-pages";
import { isInternal } from "@/lib/v2/portal";
import { detailGroups, movedTabs, resolveTab } from "@/lib/v4/detail-nav";
import { briDetailGroups } from "@/lib/v4/bri-ui";
import { useBri } from "./bri-context";
import { BriOverview } from "./bri-overview";
import { useSearchParams } from "next/navigation";
import { DetailNav } from "./detail-nav";
import { OwnLeadHeader } from "./detail-header";
import { wizardHref } from "@/lib/v4/navigation";
import { typeLabel } from "@/lib/v2/customer-type";
import { Avatar, Badge, Button, Card, Empty, Grid, KeyValue, Meter, Page, Pills, Provisional, Sheet, Tabs, TextLink, fmtDate, fmtJt, fmtNum, fmtRp, fmtWhen, riskTone } from "./ui";

export const bankTabs = [
  ["overview", "Ringkasan"],
  ["verifikasi", "Verifikasi data"],
  ["lokasi", "Lokasi"],
  ["bi", "SLIK"],
  ["financial", "Profil keuangan"],
  ["skor", "Skor"],
  ["rac", "RAC scoring"],
  ["simulasi", "Simulasi"],
  ["activity", "Riwayat"],
  ["documents", "Dokumen"],
] as const;
/** Tab khusus admin SiapKPR; isinya modul program V4 (kunci bagian Journey di kolom ketiga). */
export const internalTabs = [
  ["sto", "Save to Own", null],
  ["cicilan", "Pelunasan utang (lama)", "debt"],
  ["menabung", "Save to Own (lama)", "saving"],
  ["rescore", "Rescore", null],
  ["percakapan", "Percakapan", null],
  ["pembayaran", "Pembayaran", "payments"],
  ["milestone", "Milestone", "milestones"],
] as const;
export type InternalSection = Exclude<(typeof internalTabs)[number][2], null>;
type Act = (action: string, data: any) => Promise<unknown>;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const kolText = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : `Kol ${String(v).replace(/\D/g, "") || v}`);
const kolN = (v: unknown) => Number(String(v ?? "").replace(/\D/g, "")) || null;
const pctTxt = (v: number | null) => (v === null ? "—" : v.toLocaleString("id-ID") + "%");
const avg = (v: (number | null | undefined)[]) => { const k = v.filter((x): x is number => typeof x === "number"); return k.length ? k.reduce((a, x) => a + x, 0) / k.length : null; };

export function BankLeadDetail({ id, lead, state, source, projectName, canWrite, role, act, tab, onTab, internal }: { id: string; lead: any; state: State; source: any; projectName?: string | null; canWrite: boolean; role: string; act: Act; tab: string; onTab: (t: string) => void; internal?: (section: InternalSection) => React.ReactNode }) {
  const own = isInternal(role) && !!internal;
  // Demo BRI: tanpa grup Program dan sub-tab Rescore; tab itu dibuka sebagai Ringkasan.
  const bri = useBri() && own;
  // Dibuka dari menu Meja Analis: Ringkasan berisi lima langkah kerja analis; dari menu Nasabah Ringkasan biasa.
  const analis = useSearchParams()?.get("view") === "analis";
  const groups = bri ? briDetailGroups(detailGroups) : detailGroups;
  const moved = own ? movedTabs[tab] : undefined;
  // Admin: tab lama yang digabung dibuka sebagai sub-tab penggantinya.
  const view = own ? resolveTab(tab, groups).tab : tab;
  const section = own ? internalTabs.find(([k]) => k === view)?.[2] : undefined;
  useEffect(() => {
    if (!moved) return;
    window.history.replaceState(null, "", `/leads/${id}?tab=${moved.tab}`);
    // Isi dimuat setelah alamat berganti; tidak dibatalkan karena efek ini langsung dijalankan ulang.
    setTimeout(() => document.getElementById(moved.anchor)?.scrollIntoView(), 300);
  }, [moved, id]);
  const pkg = usePackageData(id);
  const rules = useQuery({ queryKey: ["v2", "bank-rules"], queryFn: () => api<{ rules: { max_dbr?: number } | null }>({ resource: "bank-rules" }) });
  const ocr = useQuery({ queryKey: ["v2", "snapshot", id, "ocr"], queryFn: () => api<any>({ resource: "snapshot", lead_id: id, kind: "ocr" }) });
  const ledger = (pkg.data && "ledger" in pkg.data ? pkg.data.ledger : []) as any[];
  const metered = !!pkg.data?.metered;
  const row = queueRow({ lead, state, ledger, credit: source?.visible_summary, projectName, metered }, today());
  const e = initialEnrichment(state);
  const aff = affordability(state, source, typeof rules.data?.rules?.max_dbr === "number" ? rules.data.rules.max_dbr : null);
  const card = scoreCard(state, source, today());
  const age = racDashboard(state, source, today()).age ?? null;
  const nikRaw = (Array.isArray(ocr.data?.value) ? ocr.data.value : []).find((r: any) => ["borrower", "ktp"].includes(r.scope))?.extracted_fields?.nik || source?.id_card_extract?.nik;
  const nik = typeof nikRaw === "string" && /^\d{16}$/.test(nikRaw) ? maskNik(nikRaw) : null;
  const resume = card.calculatedAt || lead.last_checked_at;
  const maxTenor = age !== null ? Math.max(0, MAX_AGE - age) : null;
  const [printing, setPrinting] = useState(false);
  // Admin bisa mengisi data kosong langsung di tab; tampilan Bank BTN tidak berubah.
  const fill = own && canWrite ? { leadId: id, state, source, act } : null;
  // Dokumen yang diunggah dibaca otomatis (rekening koran, slip gaji, dll.) di tab mana pun, tanpa tombol.
  const readErrors = useAutoRead(state, canWrite ? role : "auditor", act, false);
  const stopPrint = useCallback(() => setPrinting(false), []);
  const vq = useVendorChecks(id);
  const advice = assistant({ state, source, aff, card, docs: (state.financial_documents || []).filter((d) => d.status !== "superseded"), address: vq.data?.services.find((s) => s.key === "address"), m: racDashboard(state, source, today()) });
  const facts: [string, React.ReactNode][] = [
    ["Proyek", projectName || e.property.project || "—"],
    ["Unit", e.property.name || "—"],
    ["Pekerjaan", [e.borrower.employment, e.borrower.employer].filter(Boolean).join(", ") || "—"],
    ["Penghasilan gabungan", aff.combined === null ? "—" : `${fmtJt(aff.combined)}/bln`],
    ["Est. cicilan KPR", aff.kpr === null ? (e.property.installment ? fmtRp(e.property.installment) : "—") : fmtRp(aff.kpr)],
    ["Tenor maksimum", maxTenor === null ? "Usia belum diketahui" : <>{maxTenor} tahun (s.d. usia {MAX_AGE}) <Provisional title={`Usia akhir tenor ${MAX_AGE} tahun sementara. TODO: aturan BTN.`} /></>],
    ["RPC", aff.dti === null ? "—" : `${aff.dti.toLocaleString("id-ID")}%${aff.limit !== null ? ` (batas ${aff.limit.toLocaleString("id-ID")}%)` : ""}`],
    ["SLIK saat ini", kolText(source?.visible_summary?.kolektabilitas)],
    ["SLIK terburuk", kolText(source?.visible_summary?.historical_worst_kol)],
    ["Analis", lead.assigned_sales || "Belum ditugaskan"],
    own ? ["Tipe nasabah", typeLabel(lead.check_package)] : ["Token terpakai", metered ? `${row.tokens} token` : "Tidak memakai token"],
  ];
  return (
    <Page>
      <ReadinessRecorder id={id} state={state} source={source} canWrite={canWrite} act={act} />
      {!own && <TextLink href="/leads">← Antrean pengajuan</TextLink>}
      <Sheet>
        <section className={own ? "bk-dhead own" : "bk-dhead"}>
          {own ? (
            <OwnLeadHeader id={id} name={lead.name} initials={initials(lead.name)} stageLabel={row.stageLabel} kolNow={kolN(source?.visible_summary?.kolektabilitas)} pic={lead.assigned_sales || null} nik={nik} printing={printing} onPrint={() => setPrinting(true)} converse
              primary={canWrite ? (!state.scores.length ? { label: "Lanjutkan proses", href: wizardHref(id, lead.intake_status) } : { label: "Lengkapi data", href: `/leads/new?lead=${id}&step=2&mode=rescore` }) : null} />
          ) : (
          <header style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <Avatar text={initials(lead.name)} size="lg" />
            <div style={{ flex: 1, minWidth: 240 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <h1 style={{ margin: 0, fontSize: 28 }}>{lead.name}</h1>
                <Badge tone="blue">{row.stageLabel}</Badge>
                <Badge tone={riskTone[row.risk]}>{row.riskLabel}</Badge>
              </div>
              <p className="bk-sub bk-mono" style={{ marginTop: 6 }}>No. {reference(id)} · {resume ? `resume ${fmtDate(resume)}` : "resume belum ada"}{nik ? ` · NIK ${nik}` : ""}</p>
            </div>
            <div className="bk-noprint bk-dhead-actions" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {own && canWrite && !state.scores.length ? <Button href={wizardHref(id, lead.intake_status)}>Lanjutkan proses</Button> : canWrite && <Button variant="secondary" href={`/leads/new?lead=${id}&step=2&mode=rescore`} title="Buka form pengajuan berisi data lead ini, ubah atau tambah bila perlu, lalu hitung ulang skor."><RefreshCw size={15} /> {own ? "Lengkapi di wizard" : "Rescore ulang"}</Button>}
              <Button variant="secondary" disabled={printing} onClick={() => setPrinting(true)}><Printer size={15} /> {printing ? "Menyiapkan…" : "Cetak resume"}</Button>
            </div>
          </header>
          )}
          {own ? (
            <details className="bk-lh-facts">
              <summary>Data singkat <small className="bk-mono">No. {reference(id)} · {resume ? `resume ${fmtDate(resume)}` : "resume belum ada"}</small></summary>
              <div className="bk-facts">{facts.map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}</div>
              <TextLink href={`/leads/${id}?view=lama`}>Tampilan lengkap (aturan RAC, DBR, Rent to Own, simulasi KPR)</TextLink>
            </details>
          ) : <div className="bk-facts">{facts.map(([k, v]) => <div key={k}><small>{k}</small><b>{v}</b></div>)}</div>}
        </section>
        <div className="bk-dnav-wrap">
          {own ? (
            <DetailNav leadId={id} tab={view} state={state} onTab={onTab} groups={groups} />
          ) : (
            <Tabs items={bankTabs as any} value={(bankTabs.some(([k]) => k === tab) ? tab : "overview") as any} onChange={onTab} />
          )}
          <div className="bk-dnav-body">
        {own && view === "sto" ? (
          <StoTab id={id} state={state} act={act} canWrite={canWrite} />
        ) : section === "debt" ? (
          <>
            <DebtTab id={id} state={state} onTab={onTab} canWrite={canWrite} editor={internal!(section)} />
            <section id="milestone" aria-label="Milestone" style={{ display: "grid", gap: 16 }}>{internal!("milestones")}</section>
          </>
        ) : section === "saving" ? (
          <SavingTab id={id} state={state} onTab={onTab} canWrite={canWrite} editor={internal!(section)} />
        ) : own && view === "rescore" ? (
          <RescoreTab id={id} name={lead.name} state={state} canWrite={canWrite} />
        ) : own && view === "percakapan" ? (
          <ConversationTab id={id} canWrite={canWrite} />
        ) : section ? (
          <div style={{ display: "grid", gap: 16 }}>{internal!(section)}</div>
        ) : view === "verifikasi" ? (
          <VerificationTab leadId={id} state={state} canWrite={canWrite} intakeStatus={lead.intake_status} phoneFill={fill ? (owner) => <PhoneFill key={id + owner} owner={owner} {...fill} /> : undefined} />
        ) : view === "lokasi" ? (
          <div style={{ display: "grid", gap: 16 }}>{fill && <LocationFill key={id} projectName={projectName} {...fill} />}{(!fill || e.borrower.address_check) && <LocationTab state={state} leadId={id} canWrite={canWrite} />}<PackageFieldInputs leadId={id} only={["location_point"]} title="Titik lokasi survei (OTS)" canWrite={canWrite} /></div>
        ) : view === "bi" ? (
          <SlikTab id={id} source={source} canWrite={canWrite} joint={e.application === "joint"} income={aff.combined} />
        ) : view === "financial" ? (
          <div style={{ display: "grid", gap: 16 }}>{fill && <ProfileFill key={id} projectKnown={!!projectName} {...fill} />}<FinanceTab state={state} aff={aff} ocr={ocr.data?.value} /></div>
        ) : view === "skor" ? (
          <ScoreTab leadId={id} state={state} source={source} act={act} canWrite={canWrite} aff={aff} />
        ) : view === "rac" ? (
          <RacTab leadId={id} state={state} source={source} card={card} />
        ) : view === "simulasi" || view === "program" ? (
          <SimulationTab leadId={id} state={state} aff={aff} age={age} act={act} canWrite={canWrite} />
        ) : view === "activity" ? (
          <HistoryTab state={state} />
        ) : view === "documents" ? (
          <>
            {own && <WhatsAppFiles leadId={id} state={state} act={act} canWrite={canWrite} />}
            <DocumentManager leadId={id} state={state} role={role} act={act} readErrors={readErrors} />
          </>
        ) : (
          bri && analis ? (
            <BriOverview id={id} state={state} onTab={onTab} fallback={<Overview id={id} lead={lead} state={state} source={source} ledger={ledger} card={card} aff={aff} canWrite={canWrite} projectName={projectName} onTab={onTab} maxTenor={maxTenor} />} />
          ) : bri ? (
            <Overview id={id} lead={lead} state={state} source={source} ledger={ledger} card={card} aff={aff} canWrite={canWrite} projectName={projectName} onTab={onTab} maxTenor={maxTenor} />
          ) : (
            <Overview id={id} lead={lead} state={state} source={source} ledger={ledger} card={card} aff={aff} canWrite={canWrite} projectName={projectName} onTab={onTab} maxTenor={maxTenor} />
          )
        )}
          </div>
        </div>
      </Sheet>
      {printing && <ResumePrint id={id} lead={lead} state={state} source={source} aff={aff} projectName={projectName} nikRaw={typeof nikRaw === "string" ? nikRaw : null} nikMasked={nik} maxTenor={maxTenor} maxAge={MAX_AGE} advice={advice} onDone={stopPrint} />}
    </Page>
  );
}

/* ---------- Ringkasan ---------- */
function Overview({ id, lead, state, source, ledger, card, aff, canWrite, projectName, onTab, maxTenor }: { id: string; lead: any; state: State; source: any; ledger: any[]; card: ReturnType<typeof scoreCard>; aff: ReturnType<typeof affordability>; canWrite: boolean; projectName?: string | null; onTab: (t: string) => void; maxTenor: number | null }) {
  const m = racDashboard(state, source, today());
  const sc = (k: string) => m.rows.find((r) => r.key === k)?.score ?? null;
  const docs = (state.financial_documents || []).filter((d) => d.status !== "superseded");
  const docPct = docs.length ? (docs.filter((d) => d.status === "verified").length / docs.length) * 100 : null;
  const axes = [
    { label: "Dokumen & identitas", value: docPct },
    { label: "Lokasi & kontak", value: avg([sc("geolocation"), sc("digital")]) },
    { label: "Arus kas", value: avg([sc("income_consistency"), sc("saving")]) },
    { label: "Kemampuan bayar", value: sc("dti") },
    { label: "Riwayat kredit", value: avg([sc("slik"), sc("payment"), sc("recent_credit")]) },
  ];
  const months = cashMonths(statementRows(state, "borrower").map((r) => r.value) as any, statementSummaries(state.financial_documents || [], "borrower") as any).slice(-12);
  const vq = useVendorChecks(id);
  const address: any = vq.data?.services.find((s) => s.key === "address");
  const advice = assistant({ state, source, aff, card, docs, address, m });
  const ovCredits = useQuery({ queryKey: ["v2", "snapshot", id, "credits-borrower"], queryFn: () => api<any>({ resource: "snapshot", lead_id: id, kind: "credits-borrower" }) });
  const ovRows = racTotalRows(state, source, ovCredits.data?.value?.credits || [], today());
  const ovTot = racTotal(ovRows);
  const ovKol = Number(String(source?.visible_summary?.kolektabilitas ?? "").replace(/[^0-9]/g, "")) || null;
  const readiness = readinessSummary({ score1000: ovTot.score1000, provisional: ovTot.provisional, coverage: ovTot.coverage, rows: ovRows, rpc: aff.dti, limit: aff.limit, overLimit: aff.overLimit, kolNow: ovKol, income: aff.combined, existing: aff.current, maxTenor: maxTenor ?? null });
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <ReadinessCard sum={readiness} />
      {(() => { const ch = slikCharacter(ovCredits.data?.value?.credits || [], today(), aff.combined); return ch.level === null ? null : <Card flush><div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: "14px 20px" }}><b>Karakter debitur (SLIK)</b><CharacterPill level={ch.level} label={ch.label} big /><span className="bk-sub" style={{ flex: 1, minWidth: 240 }}>{ch.summary}</span><TextLink onClick={() => onTab("bi")}>Lihat analisis</TextLink></div></Card>; })()}
      {/* Panel "Paket dan token lead ini" disembunyikan atas permintaan (komponen LeadPackagePanel tetap ada di bank-package.tsx). */}
      {/* Kartu "Alur pemeriksaan" disembunyikan atas permintaan (komponen FlowCard tetap ada di file ini). */}
      <Grid cols={3}>
        <div className="bk-hero grad">
          <span className="bk-eyebrow">{card.official !== null ? "Skor resmi" : "Skor sementara"}</span>
          <div><span className="bk-hero-num bk-mono">{(card.official ?? card.indicative)?.toLocaleString("id-ID") ?? "—"}</span> <span style={{ opacity: 0.85 }}>{card.official !== null ? "/ 100" : "indikatif / 100"}</span></div>
          <span className="bk-progress light" aria-hidden="true"><i style={{ width: Math.min(100, card.official ?? card.indicative ?? 0) + "%" }} /></span>
          <p>Skor parsial <b>{card.partial?.toLocaleString("id-ID") ?? "—"}</b> dari maks {fmtNum(card.coverage)} (cakupan {fmtNum(card.coverage)}%).{card.official === null ? " Belum resmi." : ""}{card.slikMissing ? " Skor SLIK menunggu aturan." : ""}</p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <span className="bk-hero-chip">{card.riskLabel}{riskBandsProvisional ? " (batas sementara)" : ""}</span>
            {aff.overLimit && <span className="bk-hero-chip">RPC di atas batas</span>}
          </div>
        </div>
        <Card title="Skor per kelompok" sub="Penilaian 0 sampai 100 dari indikator yang sudah terhitung">
          <Radar axes={axes} />
        </Card>
        <Card title="Kontribusi vs bobot" sub="Poin yang didapat dari bobot maksimum kelompok" action={riskBandsProvisional ? <Provisional title={`Batas kelas risiko sementara: rendah >= ${riskBands.low}, sedang >= ${riskBands.medium}.`} /> : undefined}>
          {card.groups.map((g) => <Meter key={g.key} label={g.label} value={g.points ?? 0} max={g.weight} right={`${fmtNum(g.points ?? 0)} / ${fmtNum(g.weight)}`} />)}
          {card.slikMissing > 0 && <span className="bk-sub">SLIK belum dihitung: {fmtNum(card.slikMissing)} poin belum masuk skor.</span>}
        </Card>
      </Grid>
      <Grid cols={3}>
        <AffordabilityCard aff={aff} maxTenor={maxTenor} source={source} />
        <LocationCard state={state} address={address} onOpen={() => onTab("lokasi")} />
        <PropertyCard state={state} projectName={projectName} />
      </Grid>
      <AssistantCard advice={advice} />
      <Grid cols={2}>
        <Card title="Dana masuk dan keluar 12 bulan" sub="Rp juta per bulan, rekening pemohon. Dari mutasi rekening koran yang dibaca.">
          {months.length ? <PairBars labels={months.map((x) => ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"][Number(x.month.slice(5)) - 1])} a={months.map((x) => x.inn / 1e6)} b={months.map((x) => x.out / 1e6)} /> : <Empty title="Belum ada rekening koran terbaca">Unggah rekening koran di tab Dokumen.</Empty>}
        </Card>
        <Card title="Rekomendasi SiapKPR" sub="Masukan untuk bank, bukan keputusan" action={<Provisional title="Rekomendasi disusun dari aturan tetap atas data lead (RPC, SLIK, dokumen, verifikasi). TODO: selaraskan dengan kebijakan kredit BTN." />}>
          <div className="bk-quote"><b>{advice.headline}. </b>{advice.summary}</div>
          <ul className="bk-list">{advice.points.map(([tone, t, d]) => <li key={t} style={{ alignItems: "flex-start" }}><i className={"bk-dot sm " + tone} style={{ marginTop: 6 }} /><span className="grow"><b>{t}</b> <span style={{ fontSize: 13 }}>{d}</span></span></li>)}</ul>
        </Card>
      </Grid>
    </div>
  );
}

type Advice = ReturnType<typeof assistant>;
/** Asisten analis berbasis aturan tetap: faktor pendukung, risiko, data yang kurang, pengingat, dan saran langkah. Bukan keputusan kredit. */
function assistant({ state, source, aff, card, docs, address, m }: { state: State; source: any; aff: ReturnType<typeof affordability>; card: ReturnType<typeof scoreCard>; docs: any[]; address: any; m: ReturnType<typeof racDashboard> }) {
  const good: string[] = [], risk: string[] = [], need: string[] = [], remind: { t: string; d: string; when: string; tone: string }[] = [];
  const verified = docs.filter((d) => d.status === "verified").length;
  if (docs.length && verified === docs.length) good.push(`${verified} dari ${docs.length} dokumen terverifikasi`);
  else if (docs.length) remind.push({ t: `${docs.length - verified} dokumen menunggu verifikasi petugas`, d: "Buka tab Dokumen untuk memverifikasi atau menolak.", when: "Sebelum keputusan", tone: "amber" });
  const kNow = kolN(source?.visible_summary?.kolektabilitas), kWorst = kolN(source?.visible_summary?.historical_worst_kol);
  if (kNow === 1) good.push("Kolektibilitas saat ini Kol 1 (lancar)");
  if (kNow && kNow > 1) risk.push(`Kolektibilitas saat ini Kol ${kNow}`);
  if (kWorst && kWorst >= 3) risk.push(`Pernah Kol ${kWorst} di riwayat SLIK`);
  if (aff.dti !== null && aff.limit !== null) (aff.overLimit ? risk : good).push(`RPC ${pctTxt(aff.dti)}, ${aff.overLimit ? "di atas" : "di bawah"} batas bank ${aff.limit}%`);
  if (aff.dti === null) need.push("RPC: penghasilan, cicilan berjalan, atau estimasi KPR belum lengkap");
  const ic = m.rows.find((r) => r.key === "income_consistency")?.score;
  if (typeof ic === "number" && ic >= 80) good.push(`Pendapatan konsisten (skor ${Math.round(ic)})`);
  const home = address?.summary?.home;
  if (home?.verdict === "match") good.push(`Lokasi nomor HP cocok dengan rumah (pita ${home.band})`);
  if (home?.verdict === "mismatch") risk.push(`Lokasi nomor HP jauh dari rumah (pita ${home.band})`);
  const mism = crossChecks(state.financial_documents || [], "borrower", initialEnrichment(state).borrower.name).filter((c) => c.status === "mismatch");
  if (mism.length) risk.push(`${mism.length} ketidakcocokan antar dokumen (lihat Profil keuangan)`);
  const stmtMonths = new Set(docs.filter((d) => d.kind === "statement" && d.owner === "borrower").flatMap((d) => d.periods || [d.month])).size;
  if (stmtMonths < coverageMonths(state).statement) need.push(`Rekening koran ${stmtMonths} dari ${coverageMonths(state).statement} bulan`);
  if (!docs.some((d) => d.kind === "salary")) need.push("Slip gaji belum diunggah");
  if (!docs.some((d) => d.kind === "employment")) need.push("Surat keterangan kerja belum diunggah");
  if (card.slikMissing) need.push("Aturan skor SLIK belum final");
  if (m.review) need.push(`${m.review} dari 14 indikator RAC belum terhitung`);
  if (card.slikMissing) remind.push({ t: "Telaah hasil SLIK secara manual", d: "Aturan skor SLIK masih draf.", when: "Sebelum keputusan", tone: "red" });
  if (!state.scores.length) remind.push({ t: "Skor belum pernah dihitung", d: "Jalankan Hitung ulang skor di tab Skor setelah data lengkap.", when: "Sekarang", tone: "blue" });
  const headline = risk.length && aff.overLimit ? "Review lanjutan, dengan penyesuaian struktur" : risk.length ? "Review lanjutan, telaah faktor risiko" : need.length > 2 ? "Lengkapi data sebelum keputusan" : "Lanjut ke review analis";
  const summary = aff.overLimit ? `RPC ${pctTxt(aff.dti)} melewati batas ${aff.limit}%. Pertimbangkan penurunan plafon atau perpanjangan tenor di tab Simulasi, lalu putuskan.` : risk.length ? `Ada ${risk.length} faktor risiko yang perlu ditelaah sebelum keputusan.` : need.length ? `Masih ada ${need.length} data yang perlu dilengkapi agar skor dan rekomendasi utuh.` : "Data utama lengkap dan tidak ada faktor risiko menonjol.";
  const points: [string, string, string][] = [...good.slice(0, 3).map((g) => ["green", g + ".", ""] as [string, string, string]), ...risk.map((r) => ["amber", r + ".", ""] as [string, string, string]), ...(need.length ? [["blue", "Data yang masih perlu:", need.slice(0, 3).join("; ") + "."] as [string, string, string]] : [])];
  const basis = [aff.limit !== null ? `Batas RPC bank ${aff.limit}%` : "Batas RPC bank belum diatur", `Cakupan skor ${fmtNum(card.coverage)}%, bukan 100%`, ...(aff.overLimit ? [`RPC di atas batas ${aff.limit}%`] : [])];
  return { good, risk, need, remind, headline, summary, points, basis };
}
function AssistantCard({ advice }: { advice: Advice }) {
  const [tab, setTab] = useState("analisa");
  const list = (title: string, items: string[], tone: string) => (
    <div style={{ display: "grid", gap: 6, alignContent: "start" }}>
      <span className="bk-eyebrow" style={{ color: `var(--bk-${tone}-700, var(--bk-${tone}))` }}>{title}</span>
      {items.length ? <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: "grid", gap: 4 }}>{items.map((x) => <li key={x}>{x}</li>)}</ul> : <span className="bk-sub">Tidak ada.</span>}
    </div>
  );
  return (
    <Card title={<span style={{ display: "flex", gap: 10, alignItems: "center" }}><span className="bk-kol" style={{ background: "var(--bk-blue)", width: 32, height: 32, borderRadius: 10 }}><Sparkles size={16} /></span>Asisten analis</span>} sub="Merangkum, mengingatkan, dan menyarankan dari data lead. Bank yang memutuskan." action={<Pills items={[{ key: "analisa", label: "Analisa skor" }, { key: "ingat", label: "Pengingat", count: advice.remind.length }, { key: "saran", label: "Saran keputusan" }]} value={tab} onChange={setTab} />}>
      <div className="bk-card soft">
        {tab === "analisa" ? (
          <div className="bk-grid c3">{list("Faktor pendukung", advice.good, "green")}{list("Faktor risiko", advice.risk, "amber")}{list("Data yang masih perlu", advice.need, "blue")}</div>
        ) : tab === "ingat" ? (
          advice.remind.length ? <ul className="bk-list">{advice.remind.map((r) => <li key={r.t}><i className={"bk-dot sm " + r.tone} /><span className="grow"><b>{r.t}</b><small>{r.d}</small></span><span className="end">{r.when}</span></li>)}</ul> : <span className="bk-sub">Tidak ada pengingat.</span>
        ) : (
          <div className="bk-grid split">
            <div style={{ display: "grid", gap: 6 }}><span className="bk-eyebrow">Saran langkah berikutnya</span><b style={{ fontSize: 22, color: "var(--bk-blue)", lineHeight: 1.3 }}>{advice.headline}</b><span style={{ fontSize: 13.5 }}>{advice.summary}</span></div>
            {list("Dasar saran", advice.basis, "blue")}
          </div>
        )}
      </div>
      <span className="bk-sub">Asisten hanya memberi rekomendasi dari aturan tetap atas data di halaman ini. Keputusan kredit diputuskan oleh bank.</span>
    </Card>
  );
}
function FlowCard({ id, lead, state, ledger }: { id: string; lead: any; state: State; ledger: any[] }) {
  const steps = reviewFlow({ createdAt: null, ledger, leadId: id, lastCheckedAt: lead.last_checked_at, state });
  const open = steps.findIndex((s) => !s.at);
  return (
    <Card title="Alur pemeriksaan" sub="Lima tahap sesuai alur proposal. Keputusan kredit tetap di bank.">
      <ol className="bk-flow h">
        {steps.map((s, i) => (
          <li key={s.label} className={s.at ? "done" : i === open ? "on" : ""}>
            <span>{s.at ? "✓" : i + 1}</span>
            <div><b>{s.label}</b><small>{s.detail}</small></div>
            <em>{s.at ? fmtWhen(s.at) : i === open ? "Menunggu" : "—"}</em>
          </li>
        ))}
      </ol>
    </Card>
  );
}
function AffordabilityCard({ aff, maxTenor, source }: { aff: ReturnType<typeof affordability>; maxTenor: number | null; source: any }) {
  const total = aff.combined || 0, cur = aff.current ?? 0, kpr = aff.kpr ?? 0;
  // Skala bar: minimal 100% penghasilan; bila cicilan melebihi penghasilan, skala diperlebar agar bar tidak keluar dari kartu.
  const scale = total > 0 ? Math.max(1, (cur + kpr) / total) : 1;
  const curW = total > 0 ? (cur / total / scale) * 100 : 0, kprW = total > 0 ? (kpr / total / scale) * 100 : 0, limitLeft = aff.limit !== null ? Math.min(100, aff.limit / scale) : null;
  const tiles: [string, string, string][] = [
    ["Penghasilan pemohon", fmtJt(aff.applicant), "gaji dan penghasilan tambahan"],
    ["Penghasilan pasangan", aff.joint ? fmtJt(aff.spouse) : "—", aff.joint ? aff.spouseName || "pasangan" : "pengajuan individual"],
    ["Cicilan berjalan", fmtJt(aff.current), source?.visible_summary ? "ringkasan SLIK" : "SLIK belum ada"],
    ["Est. cicilan KPR", fmtJt(aff.kpr), maxTenor !== null ? `tenor maks ${maxTenor} th` : "estimasi SkorPintar"],
  ];
  return (
    <Card title="Kemampuan bayar" sub="Penghasilan gabungan dipakai dalam perhitungan">
      <Grid cols={2}>{tiles.map(([k, v, s]) => <div key={k} className="bk-stat ink"><span className="bk-eyebrow">{k}</span><b className="bk-mono" style={{ fontSize: 22 }}>{v}</b><span>{s}</span></div>)}</Grid>
      <div style={{ display: "flex", alignItems: "baseline", gap: 10 }}>
        <b className="bk-mono" style={{ fontSize: 34, color: aff.dti === null ? "var(--bk-muted)" : aff.overLimit ? "var(--bk-amber)" : "var(--bk-green)" }}>{pctTxt(aff.dti)}</b>
        <span className="bk-sub">RPC gabungan{aff.combined ? ` dari penghasilan ${fmtJt(aff.combined)}` : ""}</span>
      </div>
      {total > 0 && (
        <div style={{ position: "relative", height: 12, borderRadius: 99, background: "var(--bk-blue-50)", overflow: "visible" }} aria-hidden="true">
          <span style={{ position: "absolute", left: 0, width: curW + "%", height: "100%", background: "#e3b323", borderRadius: "99px 0 0 99px" }} />
          <span style={{ position: "absolute", left: curW + "%", width: kprW + "%", height: "100%", background: "var(--bk-blue)", borderRadius: "0 99px 99px 0" }} />
          {limitLeft !== null && <span style={{ position: "absolute", left: limitLeft + "%", top: -4, bottom: -4, width: 2, background: "var(--bk-red)" }} />}
        </div>
      )}
      <span className="bk-legend"><span><i style={{ background: "#e3b323" }} />Cicilan berjalan {fmtJt(aff.current)}</span><span><i style={{ background: "var(--bk-blue)" }} />KPR {fmtJt(aff.kpr)}</span>{aff.limit !== null ? <span style={{ color: "var(--bk-red)" }}>garis merah: batas {aff.limit}% dari penghasilan{scale > 1 ? ` · skala bar diperlebar karena cicilan ${pctTxt(aff.dti)} dari penghasilan` : ""}</span> : <span>batas RPC bank belum diatur</span>}</span>
    </Card>
  );
}
function LocationCard({ state, address, onOpen }: { state: State; address: any; onOpen: () => void }) {
  const e = initialEnrichment(state);
  const c: any = e.borrower.address_check;
  const s = address && address.status !== "pending" ? address.summary : null;
  const line = (k: "home" | "office", label: string) => {
    const r = s?.[k];
    const tone = r?.verdict === "match" ? "green" : r?.verdict === "review" ? "amber" : r?.verdict === "mismatch" ? "red" : "grey";
    return <li key={k}><span className="grow">{label}</span><Badge tone={tone as any}>{r?.band ? `Pita ${r.band} · ${distanceBands[r.band]?.label || ""}` : r?.message ? "Tanpa hasil" : "Belum dijalankan"}</Badge></li>;
  };
  const km = c?.distances?.home_to_office_km;
  return (
    <Card title="Lokasi rumah dan kantor" sub={s ? `Lokasi nomor HP dibandingkan titik peta${address.sample ? " (data contoh)" : ""}` : "Verifikasi alamat berjalan setelah pemeriksaan dijalankan"}>
      <ul className="bk-list">{line("home", `Rumah${e.borrower.domicile_same_as_ktp ? ", sesuai KTP" : ""}`)}{line("office", `Kantor${e.borrower.employer ? `, ${e.borrower.employer}` : ""}`)}</ul>
      <div className="bk-stat ink" style={{ gridTemplateColumns: "1fr auto", alignItems: "center" }}><span className="bk-eyebrow">Jarak rumah ke kantor</span><span style={{ gridRow: "span 2", textAlign: "right", maxWidth: 110 }}>garis lurus dari koordinat peta</span><b>{typeof km === "number" ? km.toLocaleString("id-ID") + " km" : "—"}</b></div>
      <Button variant="secondary" onClick={onOpen}>Lihat detail lokasi</Button>
    </Card>
  );
}
function PropertyCard({ state, projectName }: { state: State; projectName?: string | null }) {
  const e = initialEnrichment(state);
  const p: any = e.property;
  return (
    <Card title="Properti" sub="Unit yang diajukan">
      <KeyValue items={[["Proyek", projectName || p.project || "—"], ["Lokasi", (e.borrower as any).project_point?.label || p.project_point?.label || (e.borrower as any).project_address || "—"], ["Unit dibeli", p.name || "—"], ["Harga", fmtRp(p.price ?? null)], ["Target DP", fmtRp(p.target ?? null)], ["Plafon KPR", fmtRp(p.kpr ?? null)], ["Tenor", p.tenor_years ? `${p.tenor_years} tahun` : "—"]]} />
      <span className="bk-sub">Developer, total unit, dan sertifikat belum tersedia dari sumber.</span>
    </Card>
  );
}

/** Mencatat Mortgage Readiness Score ke riwayat lead tiap kali skor gabungan atau cakupannya berubah (hanya petugas yang boleh menulis). */
function ReadinessRecorder({ id, state, source, canWrite, act }: { id: string; state: State; source: any; canWrite: boolean; act: Act }) {
  const credits = useQuery({ queryKey: ["v2", "snapshot", id, "credits-borrower"], queryFn: () => api<any>({ resource: "snapshot", lead_id: id, kind: "credits-borrower" }) });
  const tot = racTotal(racTotalRows(state, source, credits.data?.value?.credits || [], today()));
  const last = (state.readiness || []).at(-1);
  const sent = useRef("");
  useEffect(() => {
    if (!canWrite || credits.isLoading || tot.score1000 === null) return;
    if (last && last.score === tot.score1000 && last.coverage === tot.coverage) return;
    const key = tot.score1000 + ":" + tot.coverage;
    if (sent.current === key) return;
    sent.current = key;
    act("readiness-record", { score: tot.score1000, score100: tot.score100 ?? 0, coverage: tot.coverage, provisional: tot.provisional, grade: readinessGrade(tot.score1000), trigger: "Dihitung otomatis dari data terbaru" }).catch(() => { sent.current = ""; });
  }, [canWrite, credits.isLoading, tot.score1000, tot.coverage, last?.score, last?.coverage]);
  return null;
}

/* ---------- Riwayat ---------- */
function HistoryTab({ state }: { state: State }) {
  const events = [...state.events].sort((a, b) => b.at.localeCompare(a.at));
  const notes = [...(state.notes || [])].sort((a, b) => b.at.localeCompare(a.at));
  const readiness = (state.readiness || []).map((r: any, i: number, all: any[]) => ({ ...r, first: i === 0, delta: i > 0 ? r.score - all[i - 1].score : null })).reverse();
  const scores = state.scores.map((s: any, i: number) => {
    const v = typeof s.score === "number" ? s.score : typeof s.partial === "number" ? s.partial : null;
    const prev: any = state.scores[i - 1];
    const pv = prev ? (typeof prev.score === "number" ? prev.score : typeof prev.partial === "number" ? prev.partial : null) : null;
    return { at: s.calculated_at || s.at, v, official: typeof s.score === "number", coverage: s.coverage, delta: v !== null && pv !== null ? Math.round((v - pv) * 10) / 10 : null, first: i === 0, evidence: s.evidence, version: s.version || s.model_version };
  }).reverse();
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Card title="Riwayat Mortgage Readiness Score" sub="Skor gabungan profil dan kredit (skala 1–1.000). Tercatat otomatis tiap skor atau cakupan data berubah." flush>
        {!readiness.length ? <div style={{ padding: 16 }}><Empty title="Belum ada catatan">Dicatat otomatis setelah data lead cukup untuk dihitung. Buka tab Skor bila belum muncul.</Empty></div> : (
          <div className="bk-table-wrap"><table className="bk-table">
            <thead><tr><th>Waktu</th><th className="num">Skor (1–1.000)</th><th>Grade</th><th>Jenis</th><th className="num">Cakupan</th><th className="num">Selisih</th><th>Pemicu</th></tr></thead>
            <tbody>{readiness.map((r, i) => <tr key={i}><td className="bk-mono">{fmtWhen(r.at)}</td><td className="num"><b>{r.score.toLocaleString("id-ID")}</b></td><td>{r.grade || "—"}</td><td>{r.provisional ? <Badge tone="amber">Sementara</Badge> : <Badge tone="green">Resmi</Badge>}</td><td className="num">{r.coverage}%</td><td className="num" style={{ color: (r.delta ?? 0) > 0 ? "var(--bk-green)" : (r.delta ?? 0) < 0 ? "var(--bk-red)" : undefined }}><b>{r.first ? "pertama" : r.delta === null ? "—" : (r.delta > 0 ? "+" : "") + r.delta.toLocaleString("id-ID")}</b></td><td>{r.trigger || "—"}</td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
      <Card title="Catatan model resmi (parsial)" sub="Hasil model RAC resmi: hanya indikator yang rumusnya sudah final dan datanya terverifikasi, jadi cakupan sering rendah dan skornya 0. Skor sorotan ada di tabel di atas. Setiap hitung ulang tercatat; perubahan model dicatat sebagai versi baru dan tidak mengubah hasil lama. Hitung ulang tidak memotong token." flush>
        {!scores.length ? <div style={{ padding: 16 }}><Empty title="Belum ada scoring">Skor dihitung setelah pemeriksaan dijalankan.</Empty></div> : (
          <div className="bk-table-wrap"><table className="bk-table">
            <thead><tr><th>Waktu</th><th className="num">Skor</th><th>Jenis</th><th className="num">Cakupan</th><th className="num">Selisih</th><th>Pemicu</th><th>Model</th></tr></thead>
            <tbody>{scores.map((s, i) => <tr key={i}><td className="bk-mono">{fmtWhen(s.at)}</td><td className="num"><b>{s.v === null ? "—" : s.v.toLocaleString("id-ID")}</b></td><td>{s.official ? <Badge tone="green">Resmi</Badge> : <Badge tone="amber">Parsial</Badge>}</td><td className="num">{typeof s.coverage === "number" ? s.coverage + "%" : "—"}</td><td className="num" style={{ color: (s.delta ?? 0) > 0 ? "var(--bk-green)" : (s.delta ?? 0) < 0 ? "var(--bk-red)" : undefined }}><b>{s.first ? "pertama" : s.delta === null ? "—" : (s.delta > 0 ? "+" : "") + s.delta.toLocaleString("id-ID")}</b></td><td>{s.evidence || "—"}</td><td className="bk-mono">{s.version || "—"}</td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
      <Grid cols={2}>
        <Card title="Riwayat aktivitas" sub="Setiap perubahan data lead tercatat dan tidak bisa diubah.">
          {events.length === 0 ? <Empty title="Belum ada aktivitas" /> : (
            <ul className="bk-timeline">{events.slice(0, 60).map((ev) => <li key={ev.id}><time>{fmtWhen(ev.at)}</time><i /><div><b>{eventName(ev.action)}</b><small className="bk-mono">{ev.action}</small></div></li>)}</ul>
          )}
        </Card>
        <Card title="Catatan" sub="Termasuk keterangan pemohon, permintaan koreksi identitas, dan peringatan yang ditandai selesai.">
          {notes.length === 0 ? <Empty title="Belum ada catatan" /> : <ul className="bk-list">{notes.map((n) => <li key={n.id}><span className="grow">{n.text}<small>{fmtWhen(n.at)}</small></span></li>)}</ul>}
        </Card>
      </Grid>
    </div>
  );
}
