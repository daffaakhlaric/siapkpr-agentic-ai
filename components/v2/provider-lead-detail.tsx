"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, RefreshCw, ArrowUpRight } from "lucide-react";
import { api } from "@/lib/v2/client";
import { CreditView } from "./credit-view";
import { Status, useAction, Feedback } from "./common";
import {RacDashboard} from '@/components/v4/rac-dashboard';
import {emptyState} from '@/lib/v4/engine';
import {v4Request} from '@/components/v4/journey';
import {leadHref} from '@/lib/v4/navigation';
export function ProviderLeadDetail({ id }: { id: string }) {
  const router = useRouter(), query=useSearchParams(),
    a = useAction(),
    [party, setParty] = useState("borrower"),
    [empty] = useState(emptyState);
  const tab=query.get("tab")||"credit",setTab=(value:string)=>router.push("/leads/provider/"+id+"?tab="+value,{scroll:false});
  const workspace=useQuery({queryKey:["v2","workspace"],queryFn:()=>api({resource:"workspace"})});
  const q = useQuery({
    queryKey: ["v2", "provider-detail", id, party],
    queryFn: () =>
      api({
        resource: "provider-lead-detail",
        external_id: id,
        subject_type: party,
      }),
  });
  const mapping = useQuery({
    queryKey: ["v42-mapping", id],
    queryFn: () => api({ resource: "provider-mapping", external_id: id }),
  });
  useEffect(() => {
    if (mapping.data?.id) router.replace("/leads/" + mapping.data.id+(query.toString()?"?"+query.toString():""));
  }, [mapping.data?.id, router, query]);
  async function importWorkspace(section:string){const r=await api({action:'import-provider-lead',external_id:id},'POST');router.push(leadHref(r.id,section));return r;}
  async function racAction(action:string,data:any){const r=await api({action:'import-provider-lead',external_id:id},'POST');const current=await v4Request(r.id);await v4Request(r.id,{lead_id:r.id,expected:current.state.version,id:crypto.randomUUID(),action,data});router.push(leadHref(r.id,'rac'));}
  const lead = q.data?.lead;
  if (mapping.isLoading || mapping.data?.id)
    return <p>Memuat ruang kerja nasabah...</p>;
  if (mapping.error) return <p role="alert">{mapping.error.message}</p>;
  return (
    <>
      <Link className="v2-back" href="/leads">
        <ArrowLeft size={16} />
        Kembali ke semua lead
      </Link>
      <header className="credit-page-heading">
        <div>
          <span className="v2-kicker">NASABAH / DETAIL LEAD</span>
          <h1>{lead?.borrower_name || "Detail lead"}</h1>
          <p>Ringkasan kredit, fasilitas, dan perencanaan nasabah.</p>
        </div>
        <div className="v2-button-row">
          <button
            className="btn btn-outline"
            disabled={!lead || a.busy}
            onClick={() =>
              a.run(async () => {
                const r = await api(
                  { action: "import-provider-lead", external_id: id },
                  "POST",
                );
                router.push(`/leads/${r.id}?tab=statement`);
                return r;
              })
            }
          >
            Buat SP
          </button>
          <button
            className="btn btn-outline"
            disabled={q.isFetching}
            onClick={() => q.refetch()}
          >
            <RefreshCw size={15} />
            Muat ulang
          </button>
          <button
            className="btn btn-primary"
            disabled={!lead || a.busy}
            onClick={() =>
              a.run(async () => {
                const r = await api(
                  { action: "import-provider-lead", external_id: id },
                  "POST",
                );
                router.push(`/leads/${r.id}?tab=financial&panel=complete`);
                return r;
              })
            }
          >
            Lengkapi Data SIAPKPR <ArrowUpRight size={15} />
          </button>
        </div>
      </header>
      <Feedback a={a} />
      <nav className="v2-tabs" aria-label="Bagian detail lead">
        <button
          className={tab === "credit" ? "selected" : ""}
          onClick={() => setTab("credit")}
        >
          Hasil BI & fasilitas kredit
        </button>
        <button
          className={tab === "customer" ? "selected" : ""}
          onClick={() => setTab("customer")}
        >
          Data nasabah
        </button>
        <button className={tab==="rac"?"selected":""} onClick={()=>setTab("rac")}>RAC Scoring</button>
      </nav>
      {q.isLoading && <div className="v2-skeleton" />}
      {q.error && (
        <p className="v2-error" role="alert">
          {q.error.message}
        </p>
      )}
      {lead && (
        <>
          {tab!=="rac"&&<section className="credit-report-heading">
            <div>
              <span className="v2-kicker">HASIL BI CHECKING</span>
              <h2>
                {party === "borrower"
                  ? lead.borrower_name
                  : lead.co_borrower_name || "Pasangan"}
              </h2>
              <p>
                {lead.last_checked_at
                  ? `Pemeriksaan terakhir ${new Date(lead.last_checked_at).toLocaleString("id-ID")}`
                  : "Waktu pemeriksaan belum tersedia"}
              </p>
            </div>
            <label>
              Pihak yang ditinjau
              <select value={party} onChange={(e) => setParty(e.target.value)}>
                <option value="borrower">Debitur utama</option>
                <option value="co_borrower">Pasangan</option>
              </select>
            </label>
          </section>}
          {tab === "rac" ? <RacDashboard state={empty} source={{...lead,visible_summary:q.data.credits?.visible_summary||lead.visible_summary}} role={workspace.data?.role||"auditor"} act={racAction} go={section=>{if(section==='bi')setTab('credit');else void a.run(()=>importWorkspace(section))}}/> : tab === "credit" ? (
            <CreditView
              key={id + party}
              credits={q.data.credits.credits}
              dbr={q.data.dbr}
              summary={q.data.credits.visible_summary}
            />
          ) : (
            <section className="v2-panel v2-pad">
              <h3>Informasi nasabah</h3>
              <dl className="credit-field-grid">
                {[
                  ["Nama", lead.borrower_name],
                  ["Telepon", lead.phone],
                  ["Email", lead.email],
                  ["Status", lead.status],
                  ["Sales", lead.sales_name],
                  ["User pemeriksa", lead.last_checked_by],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v || "Belum tersedia"}</dd>
                  </div>
                ))}
              </dl>
              <h3>Identitas hasil OCR</h3>
              <dl className="credit-field-grid">
                {Object.entries(
                  (party === "borrower"
                    ? lead.id_card_extract
                    : lead.spouse_id_card_extract) || {},
                )
                  .filter(
                    ([, v]) => typeof v === "string" || typeof v === "number",
                  )
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt>{k.replaceAll("_", " ")}</dt>
                      <dd>{String(v) || "—"}</dd>
                    </div>
                  ))}
              </dl>
            </section>
          )}
        </>
      )}
    </>
  );
}
