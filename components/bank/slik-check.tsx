"use client";
// "Cek SLIK saja" (admin SiapKPR): satu halaman. Unggah KTP, cocokkan nama dan NIK hasil baca, lalu jalankan BI Checking.
// Nasabahnya tersimpan seperti pengajuan biasa, jadi bisa dilanjutkan ke wizard dan program kapan saja.
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, upload } from "@/lib/v2/client";
import { normalizeDob } from "@/lib/v4/birth-date";
import { customerTypes, packageForType, type CustomerType } from "@/lib/v2/customer-type";
import { duplicateMatch, nikUsedError } from "./nik";
import { ocrFields } from "./bank-form";
import { Button, Check, Dropzone, Field, Fields, Input, Notice, PageHeader, ProcessSteps, Section, Segmented, Select, Sheet } from "./ui";

type Read = { id: string; run: string; name: string; nik: string; birth: string; fields: Record<string, unknown>; path?: string };

export function SlikOnly() {
  const router = useRouter();
  const qc = useQueryClient();
  const [type, setType] = useState<CustomerType>(customerTypes[0][0] as CustomerType),
    [agreed, setAgreed] = useState(false),
    [project, setProject] = useState(""),
    [stage, setStage] = useState(-1),
    [read, setRead] = useState<Read | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [corr, setCorr] = useState<Record<string, string>>({}),
    [checking, setChecking] = useState(false),
    [checkStage, setCheckStage] = useState(0),
    [consentBi, setConsentBi] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const working = stage >= 0 || checking;
  useEffect(() => {
    if (!working) return;
    const start = Date.now();
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => { clearInterval(t); setElapsed(0); };
  }, [working]);
  const [chargeKey] = useState(() => crypto.randomUUID());
  const options = useQuery({ queryKey: ["v2", "intake-options"], queryFn: () => api<{ company_id: string; project_ids: string[] }>({ resource: "intake-options" }) });
  const projects = useQuery({ queryKey: ["v2", "projects", "names"], queryFn: () => api<{ rows: any[] }>({ resource: "projects", limit: "100" }) });
  const photo = useQuery({ queryKey: ["v2", "document-url", read?.path], queryFn: () => api<{ url: string }>({ action: "document-url", lead_id: read!.id, path: read!.path }, "POST"), enabled: !!read?.path, staleTime: 240_000 });
  const selected = project || (options.data?.project_ids?.length === 1 ? options.data.project_ids[0] : "");
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : String(e));
  const openResult = (id: string) => {
    void qc.invalidateQueries({ queryKey: ["v2"] });
    router.push(`/leads/${id}?tab=bi`);
  };
  /** NIK sudah pernah diproses: buka nasabah lamanya, jangan membuat pemeriksaan kedua. */
  async function toExisting(draftId: string, e: unknown) {
    const existing = nikUsedError(e) ? await duplicateMatch(draftId) : null;
    if (!existing || existing.id === draftId) throw e;
    openResult(existing.id);
  }

  async function readKtp(file: File) {
    setError(null);
    try {
      if (!selected || !options.data) throw Error("Pilih proyek.");
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) throw Error("Gunakan JPG, PNG, atau WEBP maksimal 5 MB.");
      setStage(0);
      const draft = await api<{ id: string }>({ action: "create-draft", name: "Draf KTP", project_id: selected, company_id: options.data.company_id, request_key: crypto.randomUUID(), check_package: packageForType(type) }, "POST");
      try {
        await api({ action: "consent-attestation", lead_id: draft.id, confirmed: true, subject_type: "borrower" }, "POST");
        setStage(1);
        const doc = await upload(file, draft.id, "ktp-borrower");
        setStage(2);
        await api({ action: "upload-ktp", lead_id: draft.id, path: doc.path, subject_type: "borrower", request_key: crypto.randomUUID() }, "POST");
        let found: any;
        for (let i = 0; i < 12 && !found; i++) {
          const h = await api<any>({ action: "ocr-runs", lead_id: draft.id, subject_type: "borrower" }, "POST");
          found = h.ocr_runs?.find((r: any) => ["borrower", "ktp"].includes(r.scope) && r.extracted_fields && Object.keys(r.extracted_fields).length);
          if (!found) await new Promise((r) => setTimeout(r, 2000));
        }
        if (!found) throw Error("KTP belum selesai dibaca. Draf tersimpan di daftar nasabah, lanjutkan dari sana.");
        const f = found.extracted_fields;
        setRead({ id: draft.id, run: found.id, name: String(f.full_name || ""), nik: String(f.nik || ""), birth: normalizeDob(String(f.date_of_birth ?? "")) || "", fields: f, path: doc.path });
      } catch (e) {
        await toExisting(draft.id, e);
      }
    } catch (e) {
      fail(e);
    }
    setStage(-1);
  }

  /** Catat persetujuan di nasabah yang benar-benar dicek (bisa nasabah lama, bukan draf ini). Berlaku 24 jam. */
  const attest = (leadId: string, party: "borrower" | "co_borrower" = "borrower") =>
    api({ action: "consent-attestation", lead_id: leadId, confirmed: true, subject_type: party }, "POST");

  async function check() {
    if (!read || !consentBi) return;
    setChecking(true);
    setCheckStage(0);
    setError(null);
    try {
      if (!confirmed) {
        const confirmOcr = (corrections: Record<string, unknown>) => api({ action: "ocr-confirm", lead_id: read.id, subject_type: "borrower", request_key: crypto.randomUUID(), ocr_run_id: read.run, corrections }, "POST");
        try {
          try {
            await confirmOcr(Object.keys(corr).length ? { ...read.fields, ...corr } : {});
          } catch (first) {
            // Konfirmasi tanpa isian ditolak: coba sekali lagi dengan isian OCR lengkap (gratis, tidak memotong token). Bila tetap ditolak, jalur lead lama di bawah.
            if (Object.keys(corr).length || !nikUsedError(first)) throw first;
            await confirmOcr({ ...read.fields });
          }
        } catch (e) {
          // KTP ini sudah pernah diproses (di SiapKPR atau langsung di SkorPintar): SkorPintar menolak konfirmasi ulang.
          // Jalankan BI Checking ulang di nasabah lama itu, bukan di draf baru (admin sudah menekan Jalankan BI Checking).
          const existing = nikUsedError(e) ? await duplicateMatch(read.id) : null;
          if (nikUsedError(e) && (!existing || existing.id === read.id))
            throw Error("NIK ini sudah terkunci di SkorPintar pada lead yang tidak terlihat oleh akun SiapKPR (seluruh lead di akun ini sudah dipindai dan tidak ada yang cocok). BI Checking untuk NIK ini perlu dibuka lewat SkorPintar. Coba KTP lain untuk melanjutkan.");
          if (!existing || existing.id === read.id) throw e;
          setCheckStage(1);
          await attest(existing.id, existing.party);
          await api({ action: "bi-check", lead_id: existing.id, subject_type: existing.party, request_key: crypto.randomUUID(), charge_request_key: chargeKey, authorized_paid_check: true, authorize_recheck: true }, "POST");
          setCheckStage(2);
          await api({ action: "fetch-results", lead_id: existing.id, subject_type: existing.party }, "POST").catch(() => null);
          openResult(existing.id);
          return;
        }
        setConfirmed(true);
        setCheckStage(1);
        await api({ action: "refresh", lead_id: read.id }, "POST").catch(() => null);
      }
      setCheckStage(1);
      await attest(read.id);
      await api({ action: "bi-check", lead_id: read.id, subject_type: "borrower", request_key: crypto.randomUUID(), charge_request_key: chargeKey, authorized_paid_check: true, authorize_recheck: false }, "POST");
      setCheckStage(2);
      await api({ action: "fetch-results", lead_id: read.id, subject_type: "borrower" }, "POST").catch(() => null);
      openResult(read.id);
    } catch (e) {
      fail(e);
      setChecking(false);
    }
  }

  const projectName = (id: string) => projects.data?.rows.find((p) => p.external_id === id)?.name || `Proyek SkorPintar ${id.slice(0, 8)}`;
  return (
    <Sheet className="bk-wizard">
      <PageHeader title="Cek SLIK saja" desc="Cukup foto KTP. Data lain bisa dilengkapi kemudian." actions={<Button variant="secondary" href="/leads">Batal</Button>} />
      {error && <Notice tone="error">{error}</Notice>}
      {options.error && <Notice tone="error">{(options.error as Error).message}</Notice>}
      {!read ? (
        <Section title="Foto KTP">
          <Field label="Tipe nasabah"><Segmented label="Tipe nasabah" value={type} onChange={(v) => setType(v as CustomerType)} options={customerTypes} /></Field>
          {options.data && options.data.project_ids.length > 1 && (
            <Field label="Proyek / perumahan"><Select value={selected} onChange={setProject} placeholder="Pilih proyek" options={options.data.project_ids.map((id) => [id, projectName(id)])} /></Field>
          )}
          <Check checked={agreed} onChange={setAgreed}>Persetujuan tertulis calon debitur sudah diperoleh untuk pemrosesan KTP dan pemeriksaan riwayat kredit.</Check>
          {stage >= 0 ? (
            <ProcessSteps title="Memproses KTP, jangan tutup halaman ini" current={stage} elapsed={elapsed} steps={["Membuat draf", "Mengunggah foto KTP", "Membaca KTP (biasanya 10 sampai 20 detik)"]} note="Belum ada pemeriksaan berbayar pada tahap ini." />
          ) : (
            <Dropzone title="Seret foto KTP ke sini" hint="JPEG, PNG, atau WEBP, maksimal 5 MB" accept="image/jpeg,image/png,image/webp" disabled={!agreed || !selected} onFile={(f) => void readKtp(f)} />
          )}
        </Section>
      ) : (
        <Section title="Cocokkan dengan KTP" sub="Semua isian hasil baca KTP. Bandingkan dengan fotonya dan koreksi bila ada yang salah; koreksi dikirim saat konfirmasi.">
          <div style={{ display: "grid", gap: 20, gridTemplateColumns: "minmax(220px, 340px) 1fr", alignItems: "start" }}>
          <div style={{ position: "sticky", top: 12, display: "grid", gap: 8 }}>
            {photo.data?.url ? <img className="bk-preview" src={photo.data.url} alt="Foto KTP calon debitur" /> : <div className="bk-preview">{photo.isLoading ? "MEMUAT FOTO KTP…" : "FOTO KTP TIDAK TERSEDIA"}</div>}
            <span className="bk-sub">Foto KTP untuk dibandingkan dengan isian di sebelah.</span>
          </div>
          <Fields>
            {ocrFields.map(([k, l, , full]) => (
              <Field key={k} label={l} full={full}>
                <Input value={corr[k] ?? (read.fields[k] == null ? "" : String(read.fields[k]))} mono={k === "nik"} placeholder="Tidak terbaca" disabled={checking} onChange={(e) => setCorr({ ...corr, [k]: e.target.value })} />
              </Field>
            ))}
            {Object.entries(read.fields)
              .filter(([k, v]) => !ocrFields.some((o) => o[0] === k) && v != null && typeof v !== "object" && String(v).trim())
              .map(([k, v]) => (
                <Field key={k} label={k.replace(/_/g, " ")}>
                  <Input value={corr[k] ?? String(v)} disabled={checking} onChange={(e) => setCorr({ ...corr, [k]: e.target.value })} />
                </Field>
              ))}
          </Fields>
          </div>
          <Check checked={consentBi} onChange={setConsentBi}>Persetujuan tertulis calon debitur sudah diperoleh untuk pemeriksaan riwayat kredit (BI Checking), termasuk pemeriksaan ulang bila NIK ini sudah pernah dicek.</Check>
          {checking && <ProcessSteps title="Menjalankan BI Checking, jangan tutup halaman ini" current={checkStage} elapsed={elapsed} steps={["Mengonfirmasi data KTP", "Menjalankan BI Checking di SkorPintar (bisa 1 sampai 2 menit)", "Mengambil hasil SLIK"]} note="Pemeriksaan berbayar sedang berjalan; tidak akan diulang otomatis." />}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Button disabled={checking || !consentBi} onClick={() => void check()}>{checking ? "Menjalankan BI Checking…" : "Jalankan BI Checking"}</Button>
            <Button variant="secondary" disabled={checking} href={`/leads/new?lead=${read.id}&step=2`}>Data salah, perbaiki</Button>
          </div>
          <span className="bk-sub">Pemeriksaan ini memakai kuota BI Checking SkorPintar.</span>
        </Section>
      )}
    </Sheet>
  );
}
