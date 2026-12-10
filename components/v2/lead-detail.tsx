"use client";
import {LeadWorkspace} from "@/components/v4/lead-workspace";
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  RefreshCw,
  Sparkles,
  ArrowRight,
  Check,
  Plus,
  ShieldCheck,
} from "lucide-react";
import { api, useRows } from "@/lib/v2/client";
import { Lead, journey } from "@/lib/v2/contracts";
import { rupiah } from "@/lib/utils";
import {
  Status,
  Feedback,
  useAction,
  Empty,
  RecordForm,
  UploadField,
  OpenDocument,
} from "./common";
import { IntakeWizard } from "./intake";
import { ProgramPanel } from "./programs";
import { CreditView } from "./credit-view";
import { Journey } from "@/components/v4/journey";
import { StatementForm } from "./statement-form";
import { MilestonePlanner } from "./milestone-planner";
import { LeadScoring } from "./scoring";
const tabs = [
  "Ringkasan",
  "BI Checking",
  "RAC Scoring",
  "Profil Finansial",
  "Debt Recovery",
  "Save to Own",
  "Rent to Own",
  "Simulasi KPR",
  "Rencana Aksi AI",
  "Aktivitas",
  "Milestone DP & Pelunasan",
  "Surat Pernyataan",
  "Program V4",
  "DBR Monitoring",
  "Dokumen",
  "Pembayaran",
];
export const agents = [
  ["credit", "Analisis Kredit"],
  ["rac", "RAC Scoring"],
  ["financial", "Perencana Finansial"],
  ["saving", "Saving Coach"],
  ["debt", "Debt Recovery"],
  ["rent", "Rent to Own"],
  ["readiness", "Kesiapan KPR"],
  ["followup", "Tindak Lanjut"],
  ["task", "Otomasi Tugas"],
  ["management", "Insight Manajemen"],
];
export function LeadDetail({id}:{id:string}){return <LeadWorkspace id={id}/>;}
function LeadSummary({ l, setTab }: { l: Lead; setTab: (n: number) => void }) {
  const profile = useRows("lead_profiles", l.id),
    saving = useRows("saving_transactions", l.id),
    tasks = useRows("tasks", l.id);
  const p = profile.data?.rows[0]?.data;
  return (
    <>
      <div className="v2-two-columns">
        <section className="v2-panel v2-pad">
          <h3>Ringkasan finansial</h3>
          <div className="v2-data-grid">
            <div>
              <span>Pendapatan dilaporkan</span>
              <b>
                {p ? rupiah(p.income + p.additional_income) : "Belum tersedia"}
              </b>
            </div>
            <div>
              <span>Cicilan berjalan</span>
              <b>{p ? rupiah(p.installments) : "Belum tersedia"}</b>
            </div>
            <div>
              <span>Tabungan dilaporkan sendiri</span>
              <b>{p ? rupiah(p.savings_reported) : "Belum tersedia"}</b>
            </div>
            <div>
              <span>Pembayaran tabungan terverifikasi</span>
              <b>
                {rupiah(
                  saving.data?.rows
                    .filter((r) => r.status === "verified")
                    .reduce((a, r) => a + r.data.amount, 0) || 0,
                )}
              </b>
            </div>
          </div>
          <button className="v2-link" onClick={() => setTab(3)}>
            Kelola profil finansial <ArrowRight size={14} />
          </button>
        </section>
        <section className="v2-panel v2-pad v2-highlight">
          <Sparkles size={24} />
          <h3>Langkah yang terarah</h3>
          <p>
            Agen mengusulkan rencana berdasarkan data yang tersedia. Staf
            meninjau usulan sebelum tugas diaktifkan.
          </p>
          <button className="btn btn-primary" onClick={() => setTab(8)}>
            Buka rencana aksi AI <ArrowRight size={14} />
          </button>
        </section>
      </div>
      <section className="v2-panel v2-pad">
        <h3>Perjalanan nasabah</h3>
        <div className="v2-journey">
          {journey
            .filter((j) => j !== "rejected")
            .map((j, i) => (
              <div key={j} className={j === l.journey_status ? "current" : ""}>
                <span>{i + 1}</span>
                <b>{j.replaceAll("_", " ")}</b>
              </div>
            ))}
        </div>
        <p className="v2-small">
          Keputusan bank dicatat manual dengan bukti pendukung; aplikasi tidak
          menyetujui atau menolak kredit.
        </p>
      </section>
      <ProgramPanel kind="task" leadId={l.id} />
    </>
  );
}
export function CreditPanel({
  leadId,
  externalId,
}: {
  leadId: string;
  externalId?: string | null;
}) {
  const a = useAction(),
    [party, setParty] = useState("borrower"),
    q = useQuery({
      queryKey: ["v2", "snapshot", leadId, `credits-${party}`],
      queryFn: () =>
        api({
          resource: "snapshot",
          lead_id: leadId,
          kind: `credits-${party}`,
        }),
    }),
    dbr = useQuery({
      queryKey: ["v2", "snapshot", leadId, "dbr"],
      queryFn: () =>
        api({ resource: "snapshot", lead_id: leadId, kind: "dbr" }),
    }),
    runs = useRows("bi_check_runs", leadId);
  const live = useQuery({
    queryKey: ["v2", "provider-detail", externalId, party],
    queryFn: () =>
      api({
        resource: "provider-lead-detail",
        external_id: externalId!,
        subject_type: party,
      }),
    enabled: !!externalId,
    staleTime: 0,
  });
  const credits = live.data?.credits?.credits || q.data?.value?.credits || [];
  return (
    <>
      <div className="v2-section-head">
        <div>
          <h2>Hasil BI Checking</h2>
          <p>
            Snapshot dari SkorPintar, tanpa asumsi nilai yang tidak tersedia.
          </p>
        </div>
        <select
          aria-label="Pihak laporan"
          value={party}
          onChange={(e) => setParty(e.target.value)}
        >
          <option value="borrower">Debitur utama</option>
          <option value="co_borrower">Pasangan</option>
        </select>
        <button
          className="btn btn-primary"
          disabled={a.busy}
          onClick={() =>
            a.run(
              () =>
                api(
                  {
                    action: "fetch-results",
                    lead_id: leadId,
                    subject_type: party,
                  },
                  "POST",
                ),
              "Seluruh halaman kredit dan DBR tersinkron.",
            )
          }
        >
          Ambil hasil terbaru
        </button>
      </div>
      <Feedback a={a} />
      <section className="ws-source-strip"><ShieldCheck size={26}/><div><b>SkorPintar · Sumber BI Checking</b><p>{live.isFetching?'Memuat hasil tersimpan...':live.data||q.data?'Hasil BI Checking tersedia':'Snapshot belum tersedia'}</p></div><div><small>Snapshot terakhir</small><b>{(live.data?.lead?.last_bi_checked_at||q.data?.created_at)?new Date(live.data?.lead?.last_bi_checked_at||q.data.created_at).toLocaleString('id-ID'):'Waktu sumber belum tersedia'}</b></div><small>{q.data?.created_at?'Snapshot tersimpan':'Hasil baca langsung dari provider'}</small></section>
      {live.error && <p className="v2-error">{live.error.message}</p>}
      <CreditView
        credits={credits}
        loaded={!!(live.data||q.data?.value)}
        dbr={live.data?.dbr || dbr.data?.value || {}}
        summary={
          live.data?.credits?.visible_summary ||
          q.data?.value?.visible_summary ||
          {}
        }
      />
      {!credits.length && (
        <Empty text="Belum ada hasil fasilitas yang tersinkron." />
      )}
      <section className="v2-panel v2-pad">
        <h3>Riwayat pemeriksaan</h3>
        {runs.data?.rows.map((r) => (
          <div key={r.id} className="v2-record">
            <span>{new Date(r.created_at).toLocaleString("id-ID")}</span>
            <span>{r.data.party}</span>
            <Status value={r.status} />
          </div>
        ))}
      </section>
    </>
  );
}
export function AgentPanel({ leadId }: { leadId: string }) {
  const a = useAction(),
    approvals = useRows("v2_approval_requests", leadId),
    runs = useRows("ai_tool_executions", leadId);
  return (
    <>
      <div className="v2-section-head">
        <div>
          <h2>Rencana aksi AI</h2>
          <p>
            Workflow berbasis aturan tersedia. Semua usulan memerlukan
            persetujuan staf.
          </p>
        </div>
      </div>
      <Feedback a={a} />
      <div className="v2-agents">
        {agents.map(([key, label]) => (
          <button
            key={key}
            disabled={a.busy}
            onClick={() =>
              a.run(
                () =>
                  api({ action: "agent", lead_id: leadId, agent: key }, "POST"),
                "Analisis dan usulan tugas disimpan.",
              )
            }
          >
            <Sparkles size={18} />
            <b>{label}</b>
            <span>
              Analisis & usulkan <ArrowRight size={13} />
            </span>
          </button>
        ))}
      </div>
      {approvals.data?.rows.map((r) => (
        <section className="v2-panel v2-pad" key={r.id}>
          <div className="v2-section-head">
            <h3>{agents.find((a) => a[0] === r.data.agent)?.[1]}</h3>
            <Status value={r.status} />
          </div>
          <p>{r.data.summary}</p>
          {r.data.tasks?.map((t: any, i: number) => (
            <div className="v2-record" key={i}>
              <Check size={14} />
              <span>{t.title}</span>
              <small>{t.due_date}</small>
            </div>
          ))}
          {r.status === "draft" && (
            <div className="v2-button-row">
              <button
                className="btn btn-primary"
                disabled={a.busy}
                onClick={() =>
                  a.run(
                    () =>
                      api(
                        {
                          action: "transition",
                          lead_id: leadId,
                          table: "v2_approval_requests",
                          id: r.id,
                          status: "approved",
                        },
                        "POST",
                      ),
                    "Usulan disetujui dan tugas diaktifkan.",
                  )
                }
              >
                Setujui & buat tugas
              </button>
              <button
                className="btn btn-outline"
                disabled={a.busy}
                onClick={() =>
                  a.run(
                    () =>
                      api(
                        {
                          action: "transition",
                          lead_id: leadId,
                          table: "v2_approval_requests",
                          id: r.id,
                          status: "rejected",
                        },
                        "POST",
                      ),
                    "Usulan ditolak.",
                  )
                }
              >
                Tolak
              </button>
            </div>
          )}
        </section>
      ))}
      <section className="v2-panel v2-pad">
        <h3>Riwayat eksekusi</h3>
        {runs.data?.rows.map((r) => (
          <div className="v2-record" key={r.id}>
            <span>{new Date(r.created_at).toLocaleString("id-ID")}</span>
            <b>{r.data.agent}</b>
            <span>Mesin aturan internal</span>
            <Status value={r.status} />
          </div>
        ))}
      </section>
    </>
  );
}
export function ActivityPanel({ l }: { l: Lead }) {
  const q = useRows("v2_audit_logs", l.id),
    notes = useRows("activities", l.id),
    docs = useRows("v2_documents", l.id),
    a = useAction(),
    [note, setNote] = useState(false),
    [status, setStatus] = useState(l.journey_status),
    [evidencePath, setEvidence] = useState("");
  return (
    <>
      <Feedback a={a} />
      <section className="v2-panel v2-pad">
        <h3>Perbarui tahap perjalanan</h3>
        <div className="v2-button-row">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {journey.map((j) => (
              <option key={j}>{j}</option>
            ))}
          </select>
          <button
            className="btn btn-outline"
            disabled={a.busy}
            onClick={() =>
              a.run(
                () =>
                  api(
                    {
                      action: "journey",
                      lead_id: l.id,
                      status,
                      evidence_path: evidencePath,
                      note: "Perubahan tahap oleh staf",
                    },
                    "POST",
                  ),
                "Tahap perjalanan diperbarui.",
              )
            }
          >
            Simpan tahap
          </button>
        </div>
        {["approved", "rejected"].includes(status) && (
          <UploadField
            leadId={l.id}
            label="Bukti keputusan bank"
            onUploaded={setEvidence}
          />
        )}
      </section>
      <section className="v2-panel v2-pad">
        <div className="v2-section-head">
          <h3>Dokumen nasabah</h3>
        </div>
        <UploadField
          leadId={l.id}
          label="Unggah dokumen pendukung"
          onUploaded={() => a.run(async () => true, "Dokumen tersimpan.")}
        />
        {docs.data?.rows.map((d) => (
          <div className="v2-record" key={d.id}>
            <span>{d.name}</span>
            <OpenDocument leadId={l.id} path={d.path} />
          </div>
        ))}
      </section>
      <section className="v2-panel v2-pad">
        <div className="v2-section-head">
          <h3>Catatan & tindak lanjut</h3>
          <button className="btn btn-outline" onClick={() => setNote(true)}>
            <Plus size={14} />
            Catatan
          </button>
        </div>
        {notes.data?.rows.map((n) => (
          <div className="v2-record" key={n.id}>
            <p>{n.data.text || n.data.note || n.data.journey}</p>
            <small>{new Date(n.created_at).toLocaleString("id-ID")}</small>
          </div>
        ))}
      </section>
      {note && (
        <RecordForm
          title="Tambah catatan"
          fields={[{ key: "text", label: "Catatan tindak lanjut" }]}
          onClose={() => setNote(false)}
          onSave={async (data) => {
            await api(
              { action: "record", lead_id: l.id, kind: "note", data },
              "POST",
            );
            await a.run(async () => true, "Catatan disimpan.");
          }}
        />
      )}
      <section className="v2-panel v2-pad">
        <h3>Jejak audit</h3>
        {q.data?.rows.map((r) => (
          <div className="v2-record" key={r.id}>
            <ShieldCheck size={15} />
            <span>{r.action}</span>
            <small>{new Date(r.created_at).toLocaleString("id-ID")}</small>
          </div>
        ))}
      </section>
    </>
  );
}
