"use client";
import {BiCheckingScore} from "./bi-checking-score";
import { SimpleOnboarding } from "./simple-onboarding";
import {CustomerWorkspaceHeader,CustomerNavigationTabs,ProfileCompletionIndicator,CustomerOverview} from './workspace-ui';
import {RacDashboard} from './rac-dashboard';
import {FinancialWorkspace} from './financial-workspace';
import {FinancialDocuments} from './financial-documents';
import {DocumentReadout,RacFramework} from './document-readout';
import {LeadPackageCard,PackageFieldsForm} from './check-package';
import {BankLeadDetail} from '@/components/bank/bank-detail';
import {bankTab,isInternal,showsFullView,usesBankUi} from '@/lib/v2/portal';

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api, useRows } from "@/lib/v2/client";
import { Lead } from "@/lib/v2/contracts";
import { Journey, v4Request } from "./journey";
import { State } from "@/lib/v4/engine";
import { initialEnrichment, completeness } from "@/lib/v4/enrichment";
import { leadTabs, leadLocation, leadHref } from "@/lib/v4/navigation";
import { CreditPanel, ActivityPanel } from "@/components/v2/lead-detail";
import { IntakeWizard } from "@/components/v2/intake";
import { ProgramPanel } from "@/components/v2/programs";
import { StatementForm } from "@/components/v2/statement-form";
import { Status } from "@/components/v2/common";
import { CompletionWizard } from "./completion-wizard";
import { DeclarationPanel } from "./declaration-panel";
export function LeadWorkspace({ id }: { id: string }) {
  const router = useRouter(),
    query = useSearchParams(),
    loc = leadLocation(query),
    leadQuery = useRows("leads", id, { limit: "1" }),
    q = useQuery({
      queryKey: ["v42-workspace", id],
      queryFn: () => v4Request(id),
    }),
    [state, setState] = useState<State | null>(null),
    [message, msg] = useState(""),
    [busy, setBusy] = useState(false);
  const latest=useRef<State|null>(null);latest.current=latest.current&&state&&latest.current.version>state.version?latest.current:state;
  const queue=useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (q.data?.state) setState(q.data.state);
  }, [q.data]);
  const lead = leadQuery.data?.rows[0] as Lead | undefined;
  // Admin SiapKPR yang membuka tampilan lengkap tetap di sana saat pindah tab.
  const keepView = () => (query.get("view") === "lama" ? "&view=lama" : query.get("view") === "analis" ? "&view=analis" : "");
  function go(section: string) {
    router.push(leadHref(id, section) + keepView(), { scroll: false });
  }
  function primary(tab: string) {
    // Pindah tab tanpa navigasi server (tidak merender ulang halaman): cukup ubah URL; Next ikut memperbarui useSearchParams.
    window.history.pushState(null, "", "/leads/" + id + "?tab=" + tab + keepView());
  }
  async function reload() {
    await Promise.all([q.refetch(), leadQuery.refetch()]);
  }
  async function sync() {
    setBusy(true);
    try {
      if (lead?.external_id)
        await api(
          { action: "import-provider-lead", external_id: lead.external_id },
          "POST",
        );
      await reload();
      msg("Data sumber disinkronkan tanpa menjalankan OCR atau BI baru.");
    } catch (e) {
      msg(String(e));
    } finally {
      setBusy(false);
    }
  }
  if (leadQuery.isLoading || q.isLoading)
    return <div className="v2-skeleton" />;
  if (leadQuery.error || q.error)
    return (
      <div className="v2-error" role="alert">
        <p>{leadQuery.error?.message || q.error?.message}</p>
        <button onClick={reload}>Coba lagi</button>
      </div>
    );
  if (!lead || !state) return <p>Lead tidak ditemukan.</p>;
  const summary = completeness(initialEnrichment(state)),
    external = q.data.external,
    source = {...(external?.value || {}),visible_summary:q.data.credit_summary||external?.value?.visible_summary},
    joint =
      state.enrichment?.data.application === "joint" ||
      state.dbr_history.at(-1)?.input.joint,
    property =
      state.enrichment?.data.property.name ||
      state.programs.find((p) => p.kind === "saving")?.terms.property,
    role = q.data.role,
    canWrite = role !== "auditor";
  if (query.get("intake") === "1")
    return (
      <IntakeWizard
        lead={lead}
        onClose={() => router.replace("/leads/" + id)}
      />
    );
  const section =
    loc.section ||
    (loc.tab === "financial"
      ? "profile"
      : loc.tab === "activity"
        ? "history"
        : loc.tab);
  // Versi terbaru disimpan di ref agar dua aksi berturut-turut (mis. simpan lalu baca mutasi) tidak bentrok versi.
  function act(action:string,data:any){const p=queue.current.catch(()=>null).then(()=>actNow(action,data));queue.current=p;return p}
  async function actNow(action:string,data:any,retry=true,eid:string=crypto.randomUUID()):Promise<any>{setBusy(true);try{const result=await v4Request(id,{lead_id:id,expected:latest.current!.version,id:eid,action,data});latest.current=result.state;setState(result.state);msg('Perubahan tersimpan.');return result}catch(e){/* Waktu habis atau versi berubah (server lambat, aksi sebelumnya sudah selesai): ambil versi terbaru lalu ulangi sekali dengan id yang sama; server mengenali id yang sudah diterapkan sehingga tidak ganda. */if(retry&&/timed out|timeout|abort|Failed to fetch|NetworkError|berubah|Muat ulang|conflict/i.test(String(e))){try{const fresh=await v4Request(id);latest.current=fresh.state;setState(fresh.state);return await actNow(action,data,false,eid)}catch(e2){msg(String(e2));throw e2}}msg(String(e));throw e}finally{setBusy(false)}}
  const embedded = (s: string) => (
    <Journey
      key={id + "-" + s}
      seed={state}
      workspaceRole={role}
      leadId={id}
      externalId={lead.external_id}
      initial={s}
      embedded
      onNavigate={go}
      onState={setState}
    />
  );
  // Peran Bank BTN: detail lead memakai design system bank (components/bank), tanpa komponen lama.
  if (usesBankUi(role) && !loc.panel && !showsFullView(role, loc.section, query.get("view")))
    return (
      <BankLeadDetail id={id} lead={lead} state={state} source={source} projectName={q.data.project_name || source.project_name} canWrite={canWrite} role={role} act={act} tab={bankTab(role, loc)} onTab={primary} internal={isInternal(role) ? embedded : undefined} />
    );
  return (
    <>
      <Link className="v2-back" href="/leads">
        ← Nasabah & Leads
      </Link>
      <CustomerWorkspaceHeader lead={lead} state={state} source={source} projectName={q.data.project_name||source.project_name} canWrite={canWrite} busy={busy} sync={sync} go={go} act={act}/>
      {message&&<p role="status">{message}</p>}
      {loc.tab==='overview'&&<ProfileCompletionIndicator state={state} onComplete={()=>go('profile')}/>}
      <CustomerNavigationTabs tab={loc.tab} onChange={primary}/>
      {loc.panel === "complete" && !canWrite ? (
        <p>Auditor hanya dapat membaca data.</p>
      ) : loc.panel === "complete" ? (
        <SimpleOnboarding initialStep={Number(query.get("step")||1)} section={section} key={id} leadId={id} state={state} role={role} source={source} act={act} onState={setState} embedded={embedded} go={go}/>

      ) : loc.panel === "declarations" ||
        loc.panel === "documents" ||
        loc.panel === "statement" ? (
        <>
          <div className="v2-button-row">
            <button
              className="btn btn-outline"
              onClick={() => go("declarations")}
            >
              Deklarasi & persetujuan
            </button>
            <button className="btn btn-outline" onClick={() => go("documents")}>
              Semua dokumen
            </button>
            <button className="btn btn-outline" onClick={() => go("statement")}>
              Surat Pernyataan program
            </button>
          </div>
          {loc.panel === "statement" ? (
            <StatementForm
              leadId={id}
              name={lead.name}
              externalId={lead.external_id}
            />
          ) : loc.panel === "documents" ? (
            embedded("documents")
          ) : (
            <DeclarationPanel
              leadId={id}
              name={lead.name}
              state={state}
              role={role}
              reload={() => void reload()}
            />
          )}
        </>
      ) : (
        <>
          {loc.tab==='overview'&&<><LeadPackageCard leadId={id} canWrite={canWrite}/><PackageFieldsForm leadId={id} canWrite={canWrite}/><CustomerOverview state={state} go={go} act={act} canWrite={canWrite} busy={busy}/></>}
          {loc.tab === "bi" && (
            <>
              <p>
                Data sumber SkorPintar. Membaca halaman ini tidak menjalankan
                pemeriksaan kredit baru.
              </p>
              <BiCheckingScore source={source} state={state}/>
              <CreditPanel leadId={id} externalId={lead.external_id} />
              <section className="ws-panel"><h3>Aksi Selanjutnya</h3><div className="v2-button-row">{[['profile','Lengkapi Profil Keuangan'],['rac','Tinjau RAC Scoring'],['program','Buat Simulasi Program']].map(([key,label])=><button className="btn btn-outline" key={key} onClick={()=>go(key)}>{label} →</button>)}</div></section>
              <details>
                <summary>Pemeriksaan baru / lanjutkan intake</summary>
                <p>
                  Gunakan hanya bila perlu pemeriksaan baru dan persetujuan
                  tersedia.
                </p>
                <button
                  className="btn btn-outline"
                  disabled={!canWrite}
                  onClick={() => router.push("/leads/" + id + "?intake=1")}
                >
                  Buka alur intake
                </button>
              </details>
            </>
          )}
          {loc.tab==='financial'&&<SimpleOnboarding initialStep={Number(query.get("step")||1)} section={section} key={id} leadId={id} state={state} role={role} source={source} act={act} onState={setState} embedded={embedded} go={go}/>}
          {loc.tab==='documents'&&<><DocumentReadout state={state}/><FinancialDocuments leadId={id} state={state} role={role} act={act}/><button className="btn btn-outline" onClick={()=>go('declarations')}>Pernyataan & Persetujuan</button><details><summary>Semua berkas & dokumen historis</summary>{embedded('documents')}</details></>}
          {loc.tab === "rac" && <>
            <RacFramework/><RacDashboard state={state} source={source} act={act} go={go} role={role}/>
            <details open={section==='rules'}><summary>Input lanjutan RAC & versi aturan</summary>{embedded(section==='rules'?'rules':'rac')}</details>
          </>}
          {loc.tab === "program" && (
            <>
              <div className="program-choice-grid">
                <button
                  className={
                    "program-choice " + (section === "saving" ? "selected" : "")
                  }
                  onClick={() => go("saving")}
                >
                  <span>TABUNGAN DP</span>
                  <h3>Save to Own</h3>
                  <p>
                    Simulasi 6/12 bulan · biaya platform 2% flat · pembayaran &
                    progres DP.
                  </p>
                </button>
                <button
                  className={
                    "program-choice " + (section === "debt" ? "selected" : "")
                  }
                  onClick={() => go("debt")}
                >
                  <span>PEMULIHAN KEWAJIBAN</span>
                  <h3>Debt Recovery</h3>
                  <p>
                    Fasilitas KOL 1/5 · quote terverifikasi · pelunasan &
                    konfirmasi kreditur.
                  </p>
                </button>
              </div>
              <div className="v2-button-row">
                <button
                  className="btn btn-outline"
                  onClick={() => go("payments")}
                >
                  Pembayaran & verifikasi
                </button>
                <button
                  className="btn btn-outline"
                  onClick={() => go("declarations")}
                >
                  Dokumen program
                </button>
                <button
                  className="btn btn-outline"
                  onClick={() => go("mortgage")}
                >
                  Simulasi KPR
                </button>
                <details>
                  <summary>Program lainnya</summary>
                  <button className="v2-link" onClick={() => go("rent")}>
                    Rent to Own
                  </button>
                </details>
              </div>
              {["saving", "debt", "payments"].includes(section) ? (
                embedded(section)
              ) : ["rent", "mortgage"].includes(section) ? (
                <ProgramPanel leadId={id} kind={section} />
              ) : (
                <p>
                  Pilih program untuk membuat simulasi. Simulasi draf tidak
                  menambah saldo atau mengaktifkan milestone.
                </p>
              )}
            </>
          )}
          {loc.tab === "milestones" && embedded("milestones")}
          {loc.tab === "activity" && (
            <>
              {embedded("history")}
              <details>
                <summary>Aktivitas dan dokumen historis</summary>
                <ActivityPanel l={lead} />
              </details>
            </>
          )}
        </>
      )}
    </>
  );
}

