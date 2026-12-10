"use client";
import {WorkflowSteps} from "@/components/ui/workflow-steps";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api, upload } from "@/lib/v2/client";
import { Title, Feedback, useAction } from "./common";
import type {Lead} from "@/lib/v2/contracts";
import { PackagePicker, useTokens } from "@/components/v4/check-package";
import type { CheckPackage } from "@/lib/v4/check-packages";

export function IntakeStart({onReady,onBusy}:{onReady?:(lead:Lead)=>void;onBusy?:(busy:boolean)=>void} = {}) {
  const router = useRouter(),
    a = useAction();
  const [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState(""),
    [agreed, setAgreed] = useState(false),
    [project, setProject] = useState(""),
    [pendingId, setPendingId] = useState(""),
    [pkg, setPkg] = useState<CheckPackage | "">(""),
    [stage, setStage] = useState(""),
    [startedAt, setStartedAt] = useState(0),
    [elapsed, setElapsed] = useState(0);
  // Proses KTP butuh sekitar 20 sampai 30 detik (OCR SkorPintar). Tampilkan tahap dan waktu berjalan supaya tidak terlihat macet.
  useEffect(() => {
    if (!a.busy) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [a.busy, startedAt]);
  // Organisasi bertoken (Bank BTN) wajib memilih paket di langkah 1. Token dipotong sekali saat draft dibuat.
  const tokens = useTokens();
  const metered = tokens.data?.metered === true;
  const balance = tokens.data?.metered ? tokens.data.balance : null;
  const needPackage = metered && !pkg;
  useEffect(()=>{setPendingId(sessionStorage.getItem("siapkpr-intake-resume") || "")},[]);
  const options = useQuery({
    queryKey: ["v2", "intake-options"],
    queryFn: () => api({ resource: "intake-options" }),
  });
  const selected =
    project ||
    (options.data?.project_ids?.length === 1
      ? options.data.project_ids[0]
      : "");
  useEffect(()=>{onBusy?.(a.busy)},[a.busy,onBusy]);
  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  async function openReview(id:string){
    const data=await api({resource:"leads",lead_id:id,limit:"1"});
    if(!data.rows?.[0])throw Error("Draft belum dapat dibuka. Coba lanjutkan kembali.");
    if(onReady)onReady(data.rows[0]);else router.push(`/leads/${id}?intake=1`);
  }
  async function submit(chosen:File) {
    setStartedAt(Date.now());
    setElapsed(0);
    setStage("Memeriksa berkas…");
    await a.run(async () => {
      if (!chosen || !agreed || !selected)
        throw Error(
          "Pilih KTP, proyek, dan konfirmasi persetujuan terlebih dahulu.",
        );
      if (needPackage) throw Error("Pilih paket pemeriksaan terlebih dahulu.");
      if (
        !["image/jpeg", "image/png", "image/webp"].includes(chosen.type) ||
        chosen.size > 5 * 1024 * 1024
      )
        throw Error("Gunakan JPG, PNG, atau WEBP maksimal 5 MB.");
      let key = sessionStorage.getItem("siapkpr-draft-request");
      if (!key) {
        key = crypto.randomUUID();
        sessionStorage.setItem("siapkpr-draft-request", key);
      }
      setStage(metered ? "Membuat pengajuan dan memotong token…" : "Membuat draft di SkorPintar…");
      const draft = await api(
        {
          action: "create-draft",
          name: "Draft KTP",
          project_id: selected,
          company_id: options.data.company_id,
          request_key: key,
          ...(metered ? { check_package: pkg } : {}),
        },
        "POST",
      );
      sessionStorage.setItem("siapkpr-intake-resume", draft.id);
      setPendingId(draft.id);
      await api(
        {
          action: "consent-attestation",
          lead_id: draft.id,
          confirmed: true,
          subject_type: "borrower",
        },
        "POST",
      );
      setStage("Mengunggah foto KTP…");
      const document = await upload(chosen, draft.id, "ktp-borrower");
      setStage("OCR SkorPintar sedang membaca KTP (biasanya 10 sampai 20 detik)…");
      await api(
        {
          action: "upload-ktp",
          lead_id: draft.id,
          path: document.path,
          subject_type: "borrower",
          request_key: crypto.randomUUID(),
        },
        "POST",
      );
      setStage("Mengambil hasil OCR…");
      // Poll only the read-only OCR history; never repeat the billable upload.
      for(let attempt=0;attempt<12;attempt++){
        const history=await api({action:"ocr-runs",lead_id:draft.id,subject_type:"borrower"},"POST");
        const run=history.ocr_runs?.find((r:any)=>["borrower","ktp"].includes(r.scope));
        if(run){
          const fresh=await api({action:"refresh",lead_id:draft.id},"POST");
          const fields=run.extracted_fields || fresh.detail?.id_card_extract;
          if(fields && typeof fields==="object" && Object.keys(fields).length)break;
        }
        if(attempt<11)await new Promise(resolve=>setTimeout(resolve,2000));
      }
      setStage("Membuka hasil OCR untuk ditinjau…");
      await api({action:"refresh",lead_id:draft.id},"POST");
      sessionStorage.removeItem("siapkpr-draft-request");
      sessionStorage.removeItem("siapkpr-intake-resume");
      await openReview(draft.id);
    });
  }
  return (
    <>
      <Title
        title="Tambah lead"
        description="Unggah KTP, periksa hasil OCR, lalu lanjutkan pemeriksaan BI."
      />
      <div className="ds-intake-progress"><WorkflowSteps steps={["Upload KTP","Review identitas","BI Checking","Simpan nasabah"]} current={0}/></div>
      <Feedback a={a} />
      {metered && (
        <PackagePicker value={pkg} onChange={setPkg} balance={balance} disabled={a.busy || !!pendingId} />
      )}
      <section className="v2-panel v2-pad">
        <h2>Foto identitas (KTP)</h2>
        <label className="v2-check v2-notice">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
          Saya menyatakan persetujuan tertulis konsumen sudah diperoleh untuk
          pemrosesan KTP dan pemeriksaan riwayat kredit.
        </label>
        <p className="v2-small">
          Pernyataan operator dicatat untuk sesi pemeriksaan selama 24 jam.
          Simpan dokumen persetujuan tertulis konsumen; pernyataan ini bukan
          pengganti dokumen tersebut.
        </p>
        {options.error && (
          <p role="alert" className="v2-error">
            {options.error.message}
          </p>
        )}
        {options.data?.project_ids?.length !== 1 && (
          <label>
            Proyek
            <select
              value={selected}
              onChange={(e) => setProject(e.target.value)}
            >
              <option value="">Pilih proyek</option>
              {options.data?.project_ids?.map((id: string) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Unggah KTP
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={!agreed || !selected || needPackage || a.busy || !!pendingId}
            onChange={(e) => {const chosen=e.target.files?.[0];if(chosen){setFile(chosen);void submit(chosen)}}}
          />
        </label>
        {preview && (
          <img
            className="v2-ktp-preview"
            src={preview}
            alt="Pratinjau KTP yang akan diproses"
          />
        )}
        <p role="status" aria-live="polite">{a.busy ? `${stage || "Memproses…"} (${elapsed} detik)` : needPackage ? "Pilih paket pemeriksaan dulu. Token dipotong sekali saat file KTP dikirim dan pengajuan dibuat." : "Setelah file dipilih, hasil OCR akan dibuka otomatis untuk ditinjau."}</p>
        {pendingId && !a.busy && (
          <button
            className="btn btn-outline"
            onClick={() => {
              const id = sessionStorage.getItem("siapkpr-intake-resume");
              if (id) void a.run(()=>openReview(id));
            }}
          >
            Lanjutkan draft yang sudah dibuat
          </button>
        )}
      </section>
    </>
  );
}
