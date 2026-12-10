"use client";
import {WorkflowSteps} from "@/components/ui/workflow-steps";
import { useEffect, useState } from "react";
import { jakartaDate, sourceDob, normalizeDob } from "@/lib/v4/birth-date";
import type { State } from "@/lib/v4/engine";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { ageOn, categoryScore, employmentYears, geolocationDetail } from "@/lib/v4/simple-rac";
import { geoBasis, runAddressCheck } from "@/lib/v4/address-verification";
import { digitalInput, geolocationInput } from "@/lib/v4/enrichment";
import { SmartDocuments } from "./smart-documents";
import { smartEnrichment, hasValue, onboardingSteps } from "@/lib/v4/smart-onboarding";
import { RacScoreBreakdown } from "./rac-breakdown";
import { FinancialWorkspace } from "./financial-workspace";
const choices: Record<string, [string, string][]> = {
  marital: [
    ["single", "Belum menikah"],
    ["widowed", "Janda / Duda"],
    ["married", "Menikah"],
  ],
  education: [
    ["postgraduate", "S2 / S3"],
    ["bachelor", "S1"],
    ["highschool", "SMA / SMK"],
    ["basic", "SD / SMP"],
  ],
  business_category: [
    ["gov_edu_bluechip", "Pemerintahan, pendidikan, atau perusahaan well-known (bluechip)"],
    ["manufacture_tech", "Manufaktur atau teknologi"],
    ["high_risk", "Start-up, pertambangan, pelaut, atau profil risiko tinggi"],
    ["1", "Kategori lama 1 (data lama)"],
    ["2", "Kategori lama 2 (data lama)"],
    ["3", "Kategori lama 3 (data lama)"],
    ["4", "Kategori lama 4 (data lama)"],
  ],
  employee_type: [
    ["permanent", "Tetap"],
    ["contract", "Kontrak"],
    ["business", "Pemilik usaha"],
  ],
  dependent_category: [
    ["none", "Tidak ada"],
    ["spouse1", "Pasangan + 1 anak"],
    ["spouse2", "Pasangan + 2 anak"],
    ["spouse3", "Pasangan + 3 anak"],
    ["other", "Komposisi lainnya — perlu konfigurasi"],
  ],
  digital_footprint: [
    ["yes", "Ada"],
    ["no", "Tidak ada"],
  ],
};
const fields = [
  ["salary", "Gaji diterima per bulan (Rp)", "number"],
  ["marital", "Status pernikahan"],
  ["education", "Pendidikan"],
  ["employer", "Nama perusahaan / usaha"],
  ["business_category", "Kategori bidang usaha"],
  ["home_address", "Alamat rumah saat ini"],
  ["address", "Alamat kantor / perusahaan"],
  ["project_address", "Alamat rumah proyek yang diinginkan (opsional)"],
  ["employment_start", "Mulai bekerja", "date"],
  ["employee_type", "Status pekerjaan"],
  ["distance_minutes", "Jarak manual (menit), hanya dipakai jika alamat belum lengkap", "number"],
  ["dependent_category", "Tanggungan"],
  ["digital_footprint", "Jejak digital (jika frekuensi belum diisi)"],
  ["paylater_uses", "Pemakaian PayLater (kali)", "number"],
  ["ewallet_uses", "Pemakaian OVO / GoPay (kali)", "number"],
];
export function SimpleOnboarding({
  leadId,
  state,
  role,
  source,
  act,
  onState,
  embedded,
  go,
  demo = false,
  section = "profile",
  initialStep = 1,
}: {
  leadId: string;
  state: State;
  role: string;
  source: any;
  act: (a: string, d: any) => Promise<void>;
  onState: (s: State) => void;
  embedded: (s: string) => React.ReactNode;
  go: (s: string) => void;
  demo?: boolean;
  section?: string;
  initialStep?: number;
}) {
  const [data, setData] = useState(() => smartEnrichment(state, source)),
    [step, setStep] = useState(0),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [program, setProgram] = useState("saving"),
    [programVisited, setProgramVisited] = useState(false),
    [showFilled, setShowFilled] = useState(false),
    [advanced, setAdvanced] = useState(false),
    [advancedSection, setAdvancedSection] = useState("profile");
  useEffect(() => {
    const saved = sessionStorage.getItem("siapkpr-onboarding-step:" + leadId);
    setStep(initialStep > 1 && initialStep <= 5 ? initialStep - 1 : saved && /^[0-4]$/.test(saved) ? Number(saved) : 0);
  }, [initialStep, leadId]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(()=>{if(step === 3) setProgramVisited(true)},[step]);
  function navigate(key: string) {
    if (
      [
        "employment",
        "spouse",
        "income",
        "dbr",
        "statements",
        "support",
      ].includes(key)
    ) {
      setStep(1);
      setAdvanced(true);
      setAdvancedSection(key);
    } else go(key);
  }
  useEffect(() => {
    if (
      [
        "employment",
        "spouse",
        "income",
        "dbr",
        "statements",
        "support",
      ].includes(section)
    ) {
      setStep(1);
      setAdvanced(true);
      setAdvancedSection(section);
    }
  }, [section]);
  useEffect(() => {
    if (!dirty) setData(smartEnrichment(state, source));
  }, [state.version]);
  const [referenceDate, setReferenceDate] = useState(() => jakartaDate()),
    [manualDob, setManualDob] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setReferenceDate(jakartaDate()), 30000);
    return () => clearInterval(timer);
  }, []);
  const p = data.borrower,
    today = referenceDate,
    rawBirth = sourceDob(source, today),
    age = ageOn(rawBirth || undefined, today),
    tenure = employmentYears(p.employment_start, today),
    canWrite = role !== "auditor";
  function change(key: string, value: any) {
    setData({
      ...data,
      borrower: {
        ...p,
        [key]: value,
        ...(key === "employee_type"
          ? {
              employment:
                value === "business"
                  ? "Wiraswasta"
                  : value === "permanent"
                    ? "Karyawan Tetap"
                    : value === "contract" ? "Karyawan Kontrak" : "",
            }
          : {}),
      },
    });
    setDirty(true);
  }
  async function save() {
    setBusy(true);
    setMessage("");
    try {
      await act("enrichment-save", {
        data: {
          ...data,
          borrower: {
            ...data.borrower,
            ...(age !== null ? { birth_date: rawBirth! } : {}),
          },
          simple_form: true,
          review_documents: true,
        },
      });
      setDirty(false);
      setMessage(
        "Data RAC tersimpan sebagai draf. Penghasilan tetap memerlukan verifikasi.",
      );
      return true;
    } catch (e) {
      setMessage(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function move(n: number) {
    if (dirty && !(await save())) return;
    setStep(n);
    sessionStorage.setItem("siapkpr-onboarding-step:" + leadId, String(n));
  }
  const addrCheck = runAddressCheck({
    home_address: (p as any).home_address,
    office_address: (p as any).address,
    project_address: (p as any).project_address,
  });
  const geoInput = geolocationInput({ address_check: addrCheck, distance_minutes: p.distance_minutes });
  const geo = typeof geoInput === "object" && geoInput ? geolocationDetail(geoInput) : null;
  const km = (v: number | null) => (v === null ? "belum tersedia" : `${v.toLocaleString("id-ID")} km`);
  const preview = [
    ["age", "Usia", age, 2],
    ["marital", "Pernikahan", p.marital, 1],
    ["education", "Pendidikan", p.education, 3],
    ["geolocation", "Geolokasi", geoInput, 2],
    ["dual_income", "Single / Dual income", data.application, 2],
    ["dependents", "Tanggungan", p.dependent_category, 2],
    ["digital", "Jejak digital", digitalInput(p), 2.5],
  ] as const;
  return (
    <section className="ds-workflow">
      <header className="ws-section-head">
        <div>
          <h2>Lengkapi Data SIAPKPR</h2>
          <p className="ws-muted">
            Satu nasabah, satu alur. Simpan draf untuk melanjutkan nanti.
          </p>
        </div>
      </header>
      <div className="ds-workflow-layout"><WorkflowSteps steps={onboardingSteps} current={step} onSelect={i=>void move(i)} disabled={busy} label="Tahapan kelengkapan"/><div className="ds-workflow-content">
      {message && <p role="status">{message}</p>}
      {step === 0 && <section className="ws-panel"><h3>Data dari SkorPintar</h3><dl className="ws-summary-list"><div><dt>Nasabah dipilih</dt><dd>{source?.borrower_name || "Nama belum tersedia"}</dd></div><div><dt>Usia dari KTP / OCR</dt><dd>{age === null ? "Tanggal lahir belum tersedia" : `${age} Tahun`}</dd></div><div><dt>Proyek</dt><dd>{data.property.project || "Belum dipilih"}</dd></div><div><dt>Fasilitas kredit tersinkron</dt><dd>{state.obligations.length || "Belum tersedia"}</dd></div></dl><p>Identitas dan hasil BI tidak perlu diketik ulang. Buka tab BI Checking untuk rincian sumber.</p><button className="btn btn-primary" onClick={()=>void move(1)}>Lanjut lengkapi variabel RAC</button></section>}
      {step === 1 && (
        <>
          <p>Hanya data yang belum tersedia ditampilkan. Data tersimpan tetap dapat ditinjau dan dikoreksi.</p><label><input type="checkbox" checked={showFilled} onChange={e=>setShowFilled(e.target.checked)}/> Tampilkan juga data yang sudah terisi</label>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <fieldset disabled={!canWrite || busy}>
              <div className="ws-fields">
                <label>
                  Usia dari KTP / OCR
                  <input
                    readOnly
                    value={
                      age === null
                        ? "Tanggal lahir belum tersedia"
                        : `${age} Tahun`
                    }
                  />
                  <small>
                    {age !== null && age > 40
                      ? `Usia di atas 40: skor turun 5 poin per tahun dari 100.`
                      : "Identitas mengikuti sumber SkorPintar."}
                  </small>
                </label>
                {age === null && (
                  <div>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => setManualDob(!manualDob)}
                    >
                      Lengkapi tanggal lahir
                    </button>
                    {manualDob && (
                      <label>
                        Tanggal lahir SIAPKPR (belum diverifikasi)
                        <input
                          type="date"
                          max={today}
                          value={p.manual_birth_date || ""}
                          onChange={(e) => {
                            const value = e.target.value;
                            if (value && !normalizeDob(value, today)) {
                              setMessage(
                                "Tanggal lahir tidak valid atau di masa depan.",
                              );
                              return;
                            }
                            change("manual_birth_date", value || undefined);
                          }}
                        />
                        <small>
                          Disimpan terpisah. Tidak mengganti OCR atau dipakai
                          sebagai skor usia sebelum konfirmasi sumber.
                        </small>
                      </label>
                    )}
                    {p.manual_birth_date && (
                      <small>
                        Tanggal manual tersimpan sebagai draf belum
                        terverifikasi.
                      </small>
                    )}
                  </div>
                )}
                {fields.filter(([key]) => showFilled || !hasValue((smartEnrichment(state, source).borrower as any)[key]) || (choices[key] && !choices[key].some(([v])=>v === (smartEnrichment(state, source).borrower as any)[key]))).map(([key, label, type = "text"]) => (
                  <label key={key}>
                    {label}
                    {choices[key] ? (
                      <select
                        value={(p as any)[key] ?? ""}
                        onChange={(e) => change(key, e.target.value || undefined)}
                      >
                        <option value="">{key === "digital_footprint" ? "Belum diverifikasi" : "Belum diisi"}</option>
                        {choices[key].map(([v, t]) => (
                          <option key={v} value={v}>
                            {t}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={type}
                        min={0}
                        step={type === "number" ? 1 : undefined}
                        max={
                          key === "distance_minutes"
                            ? 1440
                            : type === "date"
                              ? today
                              : undefined
                        }
                        maxLength={1000}
                        value={(p as any)[key] ?? ""}
                        onChange={(e) =>
                          change(
                            key,
                            type === "number"
                              ? e.target.value === ""
                                ? null
                                : Number(e.target.value)
                              : type === "date" && !e.target.value
                                ? undefined
                                : e.target.value,
                          )
                        }
                      />
                    )}
                    {key === "distance_minutes" &&
                      p.distance_minutes === 120 && (
                        <small>120 menit: skor perlu konfigurasi.</small>
                      )}
                  </label>
                ))}
                <label>
                  Sumber penghasilan
                  <select
                    value={data.application}
                    onChange={(e) => {
                      setData({
                        ...data,
                        application: e.target.value as "individual" | "joint",
                      });
                      setDirty(true);
                    }}
                  >
                    <option value="individual">Individu</option>
                    <option value="joint">Gabungan (debitur & pasangan)</option>
                  </select>
                </label>
              </div>
              {!hasValue(smartEnrichment(state, source).property.project) && <label>Proyek properti<input value={data.property.project || ""} onChange={e=>{setData({...data,property:{...data.property,project:e.target.value}});setDirty(true)}}/></label>}
              {data.application === "joint" && <div className="ws-fields"><label>Penghasilan pasangan per bulan (Rp)<input type="number" min={0} step={1} value={data.co_borrower.salary ?? ""} onChange={e=>{setData({...data,co_borrower:{...data.co_borrower,salary:e.target.value === "" ? null : Number(e.target.value)}});setDirty(true)}}/></label><label>Status pekerjaan pasangan<select value={data.co_borrower.employee_type || ""} onChange={e=>{setData({...data,co_borrower:{...data.co_borrower,employee_type:e.target.value || undefined,employment:e.target.value==="business"?"Wiraswasta":e.target.value==="permanent"?"Karyawan Tetap":e.target.value==="contract"?"Karyawan Kontrak":""}});setDirty(true)}}><option value="">Belum diisi</option>{choices.employee_type.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label></div>}
              {data.application === "joint" && (
                <p className="ws-notice">
                  Penghasilan pasangan, persetujuan, dan kewajiban tanpa
                  duplikasi dilengkapi pada data lanjutan sebelum DBR dapat
                  diverifikasi.
                </p>
              )}
              <button className="btn btn-primary" disabled={busy}>
                {busy ? "Menyimpan…" : "Simpan Draf"}
              </button>
            </fieldset>
          </form>
          <section className="ws-panel" aria-label="Verifikasi alamat dan jarak">
            <b>Verifikasi alamat (layanan dummy)</b>
            <p>Rumah ke kantor: {km(addrCheck.distances.home_to_office_km)}</p>
            <p>Rumah proyek ke kantor: {km(addrCheck.distances.project_to_office_km)}</p>
            <p>
              Dasar skor: {geoBasis() === "both" ? "rata-rata kedua jarak" : geoBasis() === "project_to_office" ? "rumah proyek ke kantor" : "rumah saat ini ke kantor"}.
              {geo ? ` Pita ${geo.band ?? "-"}, skor ${geo.score ?? "-"}, kontribusi ${geo.points ?? "-"} dari ${geo.weight} poin.` : " Skor memakai jarak manual sampai alamat lengkap."}
            </p>
            {geo?.provisional && <p role="status"><b>Nilai sementara.</b> Jarak ini berada di celah pita RAC (10 sampai 11 km atau 20 sampai 25 km). Skor memakai nilai sementara, ganti dengan nilai resmi BTN.</p>}
            <small>Layanan address verification belum aktif. Jarak garis lurus dari koordinat dummy, bukan jarak tempuh nyata.</small>
          </section>
          <details>
            <summary>Pratinjau kategori RAC & subindikator pekerjaan</summary>
            <p>
              Pratinjau kategori bukan skor RAC final. Model terpublikasi dan
              sumber terverifikasi tetap menentukan hasil resmi.
            </p>
            <div className="ws-fields">
              {preview.map(([key, label, value, weight]) => {
                const n = categoryScore(key, value);
                return (
                  <div className="ws-panel" key={key}>
                    <b>{label}</b>
                    <p>
                      {n === null
                        ? "Belum tersedia / perlu konfigurasi"
                        : `${n} / 100 · kontribusi ${(n * weight) / 100}%`}
                    </p>
                  </div>
                );
              })}
            </div>
            <p>
              Bidang usaha:{" "}
              {categoryScore("business", p.business_category) ?? "—"} · Masa
              kerja: {categoryScore("tenure", tenure) ?? "—"} · Status karyawan:{" "}
              {categoryScore("employee", p.employee_type) ?? "—"}
            </p>
            <p>
              Bobot pekerjaan 5,5%. Ketiga subindikator disimpan terpisah; skor
              gabungan menunggu rumus yang disetujui.
            </p>
          </details>
          <button
            className="btn btn-outline"
            disabled={busy}
            onClick={async () => {
              if (dirty && !(await save())) return;
              if (advanced) setData(smartEnrichment(state, source));
              setAdvanced(!advanced);
            }}
          >
            {advanced ? "Tutup" : "Buka"} data lanjutan untuk verifikasi
            penghasilan, pasangan & DBR
          </button>
          {advanced && (
            <FinancialWorkspace
              leadId={leadId}
              state={state}
              role={role}
              source={source}
              section={advancedSection}
              go={navigate}
              act={act}
              onState={onState}
              embedded={embedded}
              demo={demo}
            />
          )}
        </>
      )}
      {step === 2 && (
        <>
          <p>
            Rekening koran minimal 6 bulan.{" "}
            {p.employee_type === "business"
              ? "Pemilik usaha: NIB dan bukti penghasilan usaha."
              : "Karyawan: slip gaji dan surat keterangan kerja."}{" "}
            Dokumen yang sama dapat digunakan pada modul terkait setelah
            diverifikasi.
          </p>
          <SmartDocuments
            leadId={leadId}
            state={state}
            role={role}
            act={act}
            demo={demo}
          />
        </>
      )}
      {programVisited && (
        <div hidden={step !== 3}>
          <section className="ws-panel"><h3>Hasil RAC</h3><p>Skor: <b>{state.scores.at(-1)?.score ?? "Belum dapat dihitung"}</b> · Kelengkapan RAC: {state.scores.at(-1)?.data_coverage ?? 0}%</p><button className="btn btn-outline" disabled={!canWrite || busy} onClick={async()=>{setBusy(true);try{await act("rac-from-profile",{});setMessage("Hasil RAC diperbarui. Indikator yang belum lengkap tetap ditandai.")}catch{setMessage("RAC belum dapat diperbarui. Periksa data dan verifikasi dokumen, lalu coba lagi.")}finally{setBusy(false)}}}>Perbarui hasil RAC</button><details><summary>Lihat detail scoring & indikator yang belum lengkap</summary><RacScoreBreakdown state={state}/><button className="btn btn-outline" onClick={()=>go("rac")}>Tinjau input dan aturan RAC</button></details></section><p>Pilih satu atau kedua program sesuai kebutuhan nasabah.</p>
          <div className="v2-button-row">
            <button
              className={
                "btn " + (program === "saving" ? "btn-primary" : "btn-outline")
              }
              onClick={() => setProgram("saving")}
            >
              Save to Own
            </button>
            <button
              className={
                "btn " + (program === "debt" ? "btn-primary" : "btn-outline")
              }
              onClick={() => setProgram("debt")}
            >
              Debt Recovery
            </button>
          </div>
          <div hidden={program !== "saving"}>{embedded("saving")}</div>
          <div hidden={program !== "debt"}>{embedded("debt")}</div>
        </div>
      )}
      {step === 4 && (
        <>
          <h3>Program tersimpan & milestone</h3><p>{state.programs.length} program tersimpan. Jadwal terbentuk saat simulasi disimpan; milestone operasional berlaku setelah aktivasi Finance/Admin.</p>{!state.programs.length && <button className="btn btn-primary" onClick={()=>void move(3)}>Buat dan simpan simulasi</button>}{state.programs.map(p=><article className="ws-panel" key={p.id}><b>{p.kind === "saving" ? "Save to Own" : "Debt Recovery"}</b><p>{p.status === "draft" ? "Draf simulasi" : p.status === "active" ? "Aktif" : "Selesai"} · {p.schedule.length} jadwal</p><button className="btn btn-outline" onClick={()=>go(p.kind)}>Lihat hasil & aktivasi</button></article>)}
          <div className="v2-button-row">
            {[
              ["rac", "Hitung / tinjau RAC"],
              ["dbr", "DBR individu & pasangan"],
              ["declarations", "Surat pernyataan"],
              ["payments", "Pembayaran & bukti transfer"],
            ].map(([key, label]) => (
              <button
                className="btn btn-outline"
                key={key}
                onClick={() => navigate(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {embedded("milestones")}
        </>
      )}
      <footer className="v2-button-row smart-onboarding-footer">{step > 0 && <button className="btn btn-outline" disabled={busy} onClick={()=>void move(step-1)}>Kembali</button>}{step > 0 && step < 4 && <button className="btn btn-primary" disabled={busy} onClick={()=>void move(step+1)}>{dirty ? "Simpan & lanjut" : "Lanjut"} → {onboardingSteps[step+1]}</button>}<button className="btn btn-outline" disabled={busy} onClick={async()=>{if(dirty && !(await save()))return;go("overview")}}>Kembali ke detail nasabah</button></footer>
    </div></div></section>
  );
}
