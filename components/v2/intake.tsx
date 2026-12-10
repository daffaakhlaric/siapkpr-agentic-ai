"use client";
import {WorkflowSteps} from "@/components/ui/workflow-steps";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  RefreshCw,
  ShieldCheck,
  Upload,
  Save,
  TriangleAlert,
} from "lucide-react";
import { api, useRows } from "@/lib/v2/client";
import { intakeSchema, Lead, Party } from "@/lib/v2/contracts";
import {
  Title,
  Status,
  UploadField,
  Feedback,
  useAction,
  OpenDocument,
} from "./common";
import { PackagePicker, PackageSummary, PackageFieldsForm, useTokens } from "@/components/v4/check-package";
import type { CheckPackage } from "@/lib/v4/check-packages";
// Label Indonesia untuk isian hasil OCR KTP SkorPintar. Kunci yang tidak dikenal tetap tampil apa adanya.
const ocrLabels: Record<string, string> = {
  full_name: "Nama lengkap", nama: "Nama lengkap", nik: "NIK", place_of_birth: "Tempat lahir", date_of_birth: "Tanggal lahir",
  gender: "Jenis kelamin", blood_type: "Golongan darah", address: "Alamat", rt_rw: "RT/RW", ward_village: "Kelurahan/desa",
  sub_district: "Kecamatan", city_regency: "Kota/kabupaten", province: "Provinsi", religion: "Agama",
  marriage_status: "Status perkawinan", occupation: "Pekerjaan", citizenship: "Kewarganegaraan",
};
const hiddenOcrKeys = new Set(["photo_url"]);
const steps = [
  "Draft lead",
  "KTP & persetujuan",
  "Proses OCR",
  "Review identitas",
  "BI Checking",
  "Hasil pemeriksaan",
  "Finalisasi",
];
function stage(l?: Lead) {
  if (!l) return 0;
  if (l.next_action === "upload_ktp") return 1;
  return (
    (
      {
        draft: 1,
        ocr_review: 3,
        ocr_confirmed: 4,
        bi_completed: 5,
        published: 6,
      } as Record<string, number>
    )[l.intake_status] ?? 2
  );
}
export function IntakeWizard({
  lead: initial,
  onClose,
}: {
  lead?: Lead;
  onClose?: () => void;
}) {
  const router = useRouter(),
    a = useAction();
  const [current, setCurrent] = useState(stage(initial)),
    [party, setParty] = useState<Party>("borrower"),
    [ktp, setKtp] = useState(""),
    [imageUrl, setImageUrl] = useState(""),
    [phone, setPhone] = useState(""),
    [contactEmail, setContactEmail] = useState(""),
    [consentPath, setConsentPath] = useState(""),
    [identity, setIdentity] = useState(""),
    [expires, setExpires] = useState(""),
    [method, setMethod] = useState("signed_document"),
    [dataConsent, setDataConsent] = useState(false),
    [creditConsent, setCreditConsent] = useState(false),
    [paid, setPaid] = useState(false),
    [recheck, setRecheck] = useState(false),
    [runId, setRunId] = useState(""),
    [corrections, setCorrections] = useState<Record<string, unknown>>({}),
    [confirmIdentity, setConfirmIdentity] = useState(false),
    [requestKey, setRequestKey] = useState(() => crypto.randomUUID()),
    [pkg, setPkg] = useState<CheckPackage | "">("");
  const tokens = useTokens(!initial);
  const metered = tokens.data?.metered === true;
  useEffect(() => {
    if (initial) return;
    const stored = sessionStorage.getItem("siapkpr-draft-request");
    if (stored)
      setRequestKey(
        stored as `${string}-${string}-${string}-${string}-${string}`,
      );
    else sessionStorage.setItem("siapkpr-draft-request", requestKey);
  }, [initial]);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({ resolver: zodResolver(intakeSchema) });
  const projects = useRows("projects");
  const documents = useRows("v2_documents", initial?.id);
  useEffect(() => {
    const doc = documents.data?.rows.find(
      (d: any) => d.category === `ktp-${party}`,
    );
    if (!initial || !doc) {
      setImageUrl("");
      return;
    }
    let active = true;
    api({ action: "document-url", lead_id: initial.id, path: doc.path }, "POST")
      .then((r) => {
        if (active) {
          setImageUrl(r.url);
          setKtp(doc.path);
        }
      })
      .catch(() => {
        if (active) setImageUrl("");
      });
    return () => {
      active = false;
    };
  }, [documents.data, initial?.id, party]);
  const details = useRows("leads", initial?.id, { limit: "1" });
  const l = (initial ? details.data?.rows[0] || initial : undefined) as
    Lead | undefined;
  const detail = useQuery({
    queryKey: ["v2", "snapshot", l?.id, "detail"],
    queryFn: () =>
      api({ resource: "snapshot", lead_id: l!.id, kind: "detail" }),
    enabled: !!l,
  });
  const ocr = useQuery({
    queryKey: ["v2", "snapshot", l?.id, "ocr"],
    queryFn: () => api({ resource: "snapshot", lead_id: l!.id, kind: "ocr" }),
    enabled: !!l,
  });
  const consents = useQuery({
    queryKey: ["v2", "consents", l?.id],
    queryFn: () => api({ resource: "consents", lead_id: l!.id }),
    enabled: !!l,
  });
  const validConsent = consents.data?.rows?.some(
    (c: any) =>
      c.subject_type === party &&
      !c.revoked_at &&
      Date.parse(c.expires_at) > Date.now(),
  );
  const runs = (Array.isArray(ocr.data?.value) ? ocr.data.value : []).filter(
    (r: any) =>
      party === "borrower"
        ? ["borrower", "ktp"].includes(r.scope)
        : ["co_borrower", "ktp_pasangan"].includes(r.scope),
  );
  const selectedRun = runs.find((r: any) => r.id === runId) || runs[0];
  useEffect(() => {
    if (!runId && runs.length && current < 4) {
      setRunId(runs[0].id);
      setCurrent(3);
    }
  }, [ocr.data, party, runId, current]);
  const extracted =
    selectedRun?.extracted_fields ||
    (party === "borrower"
      ? detail.data?.value?.id_card_extract
      : detail.data?.value?.spouse_id_card_extract);
  const review =
    extracted && typeof extracted === "object" && !Array.isArray(extracted)
      ? extracted
      : {};
  async function invoke(action: string, extra: Record<string, unknown> = {}) {
    if (!l) return;
    const result = await a.run(
      () =>
        api(
          {
            action,
            lead_id: l.id,
            subject_type: party,
            request_key: requestKey,
            ...extra,
          },
          "POST",
        ),
      "Langkah tersimpan.",
    );
    if (result) setRequestKey(crypto.randomUUID());
    return result;
  }
  async function cancel() {
    if (
      window.confirm(
        "Tutup wizard? Langkah yang sudah berhasil disimpan tetap tersedia sebagai draft.",
      )
    ) {
      if (onClose) onClose();
      else router.push("/leads");
    }
  }
  return (
    <>
      <Title
        title="Tambah lead"
        description="Tujuh langkah untuk intake yang lengkap dan dapat ditelusuri."
      >
        <button className="btn btn-outline" onClick={cancel}>
          Tutup wizard
        </button>
      </Title>
      <div className="ds-intake-progress"><WorkflowSteps steps={['Upload KTP','Review identitas','BI Checking','Simpan nasabah']} current={current<=1?0:current<=3?1:current<=5?2:3} onSelect={i=>setCurrent([l?1:0,3,4,6][i])} canSelect={i=>!!l||i===0} disabled={a.busy}/></div>
      <Feedback a={a} />
      {l && (
        <div className="v2-wizard-meta">
          <span>
            {l.name} <Status value={l.intake_status} />
          </span>
          <span>ID SkorPintar: {l.external_id || "Belum terhubung"}</span>
          <button
            className="v2-link"
            onClick={async () => {
              await invoke("refresh");
              setCurrent(
                stage(
                  (await api({ resource: "leads", lead_id: l.id, limit: "1" }))
                    .rows[0],
                ),
              );
            }}
          >
            <RefreshCw size={14} />
            Sinkronkan langkah
          </button>
        </div>
      )}
      <section className="v2-panel v2-wizard">
        <div className="v2-section-label">LANGKAH {current<=1?1:current<=3?2:current<=5?3:4} DARI 4</div>
        <h2>{steps[current]}</h2>
        {current === 0 && (
          <form
            onSubmit={handleSubmit(async (v) => {
              const result = await a.run(() =>
                api(
                  { action: "create-draft", ...v, request_key: requestKey, ...(metered ? { check_package: pkg } : {}) },
                  "POST",
                ),
              );
              if (result) {
                sessionStorage.removeItem("siapkpr-draft-request");
                router.push(`/leads/${result.id}?intake=1`);
              }
            })}
          >
            {metered && (
              <PackagePicker value={pkg} onChange={setPkg} balance={tokens.data?.metered ? tokens.data.balance : null} disabled={a.busy} />
            )}
            <p>
              Draft dibuat di SkorPintar menggunakan proyek dan perusahaan yang
              tercantum dalam akses koneksi.
            </p>
            <label>
              Nama untuk draft internal
              <input {...register("name")} placeholder="Nama calon nasabah" />
              {errors.name && <small>{errors.name.message}</small>}
            </label>
            <div className="v2-form-grid">
              <label>
                ID proyek SkorPintar
                <input {...register("project_id")} list="project-options" />
                <datalist id="project-options">
                  {projects.data?.rows.map((p: any) => (
                    <option key={p.id} value={p.external_id}>
                      {p.name}
                    </option>
                  ))}
                </datalist>
                {errors.project_id && (
                  <small>{errors.project_id.message}</small>
                )}
              </label>
              <label>
                ID perusahaan SkorPintar
                <input {...register("company_id")} />
                {errors.company_id && (
                  <small>{errors.company_id.message}</small>
                )}
              </label>
            </div>
            <div className="v2-notice">
              Nama internal disimpan di SiapKPR. Payload draft provider hanya
              berisi intake, project_id, dan company_id sesuai kontrak.
            </div>
            <button className="btn btn-primary" disabled={a.busy || !!l || (metered && !pkg)}>
              {a.busy ? "Membuat draft…" : metered && pkg ? "Buat draft & potong token" : "Buat draft & lanjutkan"}
              <ArrowRight size={15} />
            </button>
          </form>
        )}
        {current > 0 && l && (
          <>
            <div className="v2-party">
              <label>
                Pihak yang diproses
                <select
                  value={party}
                  onChange={(e) => {
                    setParty(e.target.value as Party);
                    setRunId("");
                    setCorrections({});
                    setConfirmIdentity(false);
                    setPaid(false);
                  }}
                >
                  <option value="borrower">Debitur utama</option>
                  <option value="co_borrower">Pasangan / co-borrower</option>
                </select>
              </label>
            </div>
            {current === 1 && (
              <div className="v2-form-grid">
                <div>
                  <UploadField
                    leadId={l.id}
                    label="Gambar KTP (JPG, PNG, WEBP, maksimum 5 MB)"
                    accept=".jpg,.jpeg,.png,.webp"
                    onUploaded={setKtp}
                  />
                  {ktp && <OpenDocument leadId={l.id} path={ktp} />}
                  <label>
                    Identitas pemberi persetujuan
                    <input
                      value={identity}
                      onChange={(e) => setIdentity(e.target.value)}
                    />
                  </label>
                  <UploadField
                    leadId={l.id}
                    label="Bukti persetujuan"
                    onUploaded={setConsentPath}
                  />
                </div>
                <div className="v2-consent-box">
                  <ShieldCheck size={24} />
                  <h3>Persetujuan nasabah</h3>
                  <p>
                    Versi siapKPR consent v1. Pastikan persetujuan diberikan
                    oleh pihak yang dipilih.
                  </p>
                  <label className="v2-check">
                    <input
                      type="checkbox"
                      checked={dataConsent}
                      onChange={(e) => setDataConsent(e.target.checked)}
                    />
                    Pemrosesan identitas dan OCR disetujui
                  </label>
                  <label className="v2-check">
                    <input
                      type="checkbox"
                      checked={creditConsent}
                      onChange={(e) => setCreditConsent(e.target.checked)}
                    />
                    Pemeriksaan riwayat kredit disetujui
                  </label>
                  <label>
                    Metode
                    <select
                      value={method}
                      onChange={(e) => setMethod(e.target.value)}
                    >
                      <option value="signed_document">
                        Dokumen ditandatangani
                      </option>
                      <option value="recorded_in_person">
                        Dicatat tatap muka
                      </option>
                    </select>
                  </label>
                  <label>
                    Berlaku sampai
                    <input
                      type="date"
                      value={expires}
                      onChange={(e) => setExpires(e.target.value)}
                    />
                  </label>
                  <button
                    className="btn btn-outline"
                    disabled={
                      a.busy ||
                      !identity ||
                      !consentPath ||
                      !expires ||
                      !dataConsent ||
                      !creditConsent
                    }
                    onClick={() =>
                      invoke("consent", {
                        identity,
                        evidence_path: consentPath,
                        version: "siapkpr-consent-v1",
                        method,
                        data_processing: true,
                        credit_check: true,
                        expires_at: new Date(
                          expires + "T23:59:59+07:00",
                        ).toISOString(),
                      })
                    }
                  >
                    Simpan persetujuan
                  </button>
                  {validConsent && (
                    <p className="v2-success">
                      Persetujuan aktif untuk pihak ini.
                    </p>
                  )}
                </div>
                <div>
                  <button
                    className="btn btn-primary"
                    disabled={a.busy || !ktp || !validConsent}
                    onClick={async () => {
                      if (await invoke("upload-ktp", { path: ktp }))
                        setCurrent(2);
                    }}
                  >
                    <Upload size={15} />
                    Kirim KTP untuk OCR
                  </button>
                  <p className="v2-small">
                    Upload KTP tidak otomatis menjalankan BI Checking.
                  </p>
                </div>
              </div>
            )}
            {current === 2 && (
              <>
                <p>
                  SkorPintar menjalankan GLAIR setelah upload. Ambil riwayat
                  untuk melihat hasil aktual.
                </p>
                <div className="v2-button-row">
                  <button
                    className="btn btn-primary"
                    disabled={a.busy}
                    onClick={() => invoke("ocr-runs")}
                  >
                    {a.busy ? "Mengambil hasil…" : "Ambil riwayat OCR"}
                  </button>
                  <button
                    className="btn btn-outline"
                    disabled={a.busy || !validConsent}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Jalankan ulang OCR pada KTP yang tersimpan?",
                        )
                      )
                        invoke("ocr-retry");
                    }}
                  >
                    Jalankan ulang OCR
                  </button>
                </div>
                {runs.map((r: any) => (
                  <div key={r.id} className="v2-record">
                    <strong>{r.id}</strong>
                    <Status value={r.scope || "unknown"} />
                    <button
                      className="v2-link"
                      onClick={() => {
                        setRunId(r.id);
                        setCurrent(3);
                      }}
                    >
                      Review hasil <ArrowRight size={14} />
                    </button>
                  </div>
                ))}
                {!runs.length && (
                  <div className="v2-notice">
                    Belum ada OCR run yang dapat ditinjau. Muat riwayat atau
                    periksa kegagalan upload.
                  </div>
                )}
              </>
            )}
            {current === 3 && (
              <>
                <div className="v2-form-grid">
                  <div>
                    <label>
                      OCR run
                      <select
                        value={runId}
                        onChange={(e) => setRunId(e.target.value)}
                      >
                        <option value="">Pilih hasil OCR</option>
                        {runs.map((r: any) => (
                          <option key={r.id} value={r.id}>
                            {r.id}
                          </option>
                        ))}
                      </select>
                    </label>
                    {imageUrl && (
                      <img
                        className="v2-ktp-preview"
                        src={imageUrl}
                        alt="KTP untuk pencocokan hasil OCR"
                      />
                    )}
                    {ktp ? (
                      <OpenDocument leadId={l.id} path={ktp} />
                    ) : (
                      <p className="v2-small">
                        Dokumen tersimpan dapat dibuka dari tab
                        aktivitas/dokumen lead.
                      </p>
                    )}
                    <button
                      className="btn btn-outline"
                      onClick={() => invoke("ocr-runs")}
                    >
                      Muat daftar OCR
                    </button>
                  </div>
                  <div>
                    {Object.entries(review)
                      .filter(
                        ([k, v]) =>
                          !hiddenOcrKeys.has(k) &&
                          (typeof v === "string" || typeof v === "number"),
                      )
                      .map(([key, value]) => (
                        <label key={key}>
                          {ocrLabels[key] || key.replaceAll("_", " ")}
                          <input
                            value={String(corrections[key] ?? value)}
                            onChange={(e) =>
                              setCorrections((v) => ({
                                ...v,
                                [key]: e.target.value,
                              }))
                            }
                          />
                        </label>
                      ))}
                    {!Object.keys(review).length && (
                      <div className="v2-notice">
                        Ekstraksi identitas belum tersedia pada snapshot.
                        Sinkronkan langkah setelah OCR selesai.
                      </div>
                    )}
                  </div>
                </div>
                <div className="v2-notice">
                  Periksa hasil OCR terhadap foto KTP. Koreksi dikirim ke
                  SkorPintar saat Anda mengonfirmasi.
                </div>
                <label className="v2-check">
                  <input
                    type="checkbox"
                    checked={confirmIdentity}
                    onChange={(e) => setConfirmIdentity(e.target.checked)}
                  />
                  Saya telah mencocokkan hasil OCR dengan KTP dan pihak yang
                  dipilih
                </label>
                <button
                  className="btn btn-primary"
                  disabled={
                    a.busy || !runId || !confirmIdentity || !validConsent
                  }
                  onClick={async () => {
                    if (
                      await invoke("ocr-confirm", {
                        ocr_run_id: runId,
                        corrections: Object.keys(corrections).length ? {...review,...corrections} : {},
                      })
                    )
                      setCurrent(4);
                  }}
                >
                  Konfirmasi hasil OCR
                </button>
              </>
            )}
            {current === 4 && (
              <>
                <div className="v2-notice">
                  <TriangleAlert size={18} />
                  Pemeriksaan menggunakan token SkorPintar. Saldo aktif,
                  konfirmasi OCR, dan persetujuan nasabah diperiksa di server
                  sebelum permintaan dikirim.
                </div>
                <label className="v2-check">
                  <input
                    type="checkbox"
                    checked={paid}
                    onChange={(e) => setPaid(e.target.checked)}
                  />
                  Saya berwenang menjalankan pemeriksaan berbayar untuk pihak
                  ini
                </label>
                <label className="v2-check">
                  <input
                    type="checkbox"
                    checked={recheck}
                    onChange={(e) => setRecheck(e.target.checked)}
                  />
                  Otorisasi pemeriksaan ulang jika pemeriksaan sebelumnya sudah
                  berhasil
                </label>
                <button
                  className="btn btn-primary"
                  disabled={a.busy || !paid || !validConsent}
                  onClick={async () => {
                    if (
                      await invoke("bi-check", {
                        authorized_paid_check: true,
                        authorize_recheck: recheck,
                      })
                    )
                      setCurrent(5);
                  }}
                >
                  {a.busy ? "Memproses BI Checking…" : "Proses BI Checking"}
                </button>
                <p className="v2-small">
                  Jika koneksi terputus, jangan mengirim ulang. Sinkronkan
                  status terlebih dahulu; hasil yang belum pasti harus
                  direkonsiliasi.
                </p>
              </>
            )}
            {current === 5 && (
              <>
                <p>
                  Ambil seluruh halaman fasilitas kredit dan hasil DBR untuk
                  pihak yang dipilih.
                </p>
                <button
                  className="btn btn-primary"
                  disabled={a.busy}
                  onClick={() => invoke("fetch-results")}
                >
                  Sinkronkan hasil pemeriksaan
                </button>
                <div className="v2-notice">
                  Jumlah fasilitas dan nilai DBR ditampilkan pada tab BI
                  Checking. Field yang belum tersedia tetap ditandai belum
                  tersedia.
                </div>
                <Link className="v2-link" href={`/leads/${l.id}`}>
                  Lihat detail hasil <ArrowRight size={15} />
                </Link>
              </>
            )}
            {current === 6 && (
              <>
                <label>
                  Nomor telepon
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
                <label>
                  Email (opsional)
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                  />
                </label>
                <PackageSummary leadId={l.id} />
                <PackageFieldsForm leadId={l.id} />
                <h3>Finalisasi lead</h3>
                <p>
                  Finalisasi menghubungkan lead SkorPintar ke nasabah SiapKPR.
                  Server memeriksa kembali status BI sebelum melanjutkan.
                </p>
                <button
                  className="btn btn-primary"
                  disabled={a.busy}
                  onClick={async () => {
                    if (
                      await invoke("finalize", {
                        lead_fields: {
                          ...(phone ? { phone } : {}),
                          ...(contactEmail ? { email: contactEmail } : {}),
                        },
                      })
                    ) {
                      if (onClose) onClose();
                      router.push(`/leads/${l.id}`);
                    }
                  }}
                >
                  Finalisasi & buka nasabah <ArrowRight size={15} />
                </button>
              </>
            )}
          </>
        )}
        <footer className="v2-wizard-footer">
          <button
            className="btn btn-outline"
            disabled={current === 0}
            onClick={() => setCurrent((n) => n - 1)}
          >
            <ArrowLeft size={15} />
            Kembali
          </button>
          {l && (
            <button
              className="btn btn-outline"
              onClick={async () => {
                if (await invoke("refresh"))
                  a.run(
                    async () => true,
                    "Draft tersimpan di server. Anda dapat melanjutkan dari daftar lead.",
                  );
              }}
            >
              <Save size={15} />
              Simpan & sinkronkan draft
            </button>
          )}
          <button
            className="btn btn-outline"
            disabled={!l || current === 6}
            onClick={() => setCurrent((n) => n + 1)}
          >
            Langkah berikutnya
            <ArrowRight size={15} />
          </button>
        </footer>
      </section>
    </>
  );
}
