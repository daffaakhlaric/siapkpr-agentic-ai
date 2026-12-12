"use client";
// Form pengajuan 8 langkah Bank BTN, mengikuti "Mockup SkorPintar Nasabah & Leads 2" (PDF) halaman per halaman.
// Draf gratis dan tersimpan di server. Token dipotong SEKALI saat "Jalankan dan potong N token" (langkah 8),
// tepat sebelum BI Checking SkorPintar; gagal pasti -> token dikembalikan otomatis oleh server.
// Hanya komponen design system bank (./ui) dan komponen bank lain; tidak memakai komponen lama SiapKPR.
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { api, upload } from "@/lib/v2/client";
import { v4Request } from "@/lib/v4/client";
import { packageCatalog, packageFieldInfo, type CheckPackage } from "@/lib/v4/check-packages";
import { completeness, initialEnrichment, type EnrichmentData } from "@/lib/v4/enrichment";
import { coverageMonths, documentGaps } from "@/lib/v4/financial-documents";
import { reference } from "@/lib/v4/bank-queue";
import { ageOn, categoryScore, employmentYears, geolocationKmScore } from "@/lib/v4/simple-rac";
import { racWeights } from "@/lib/v4/rac";
import { normalizeDob } from "@/lib/v4/birth-date";
import { ktpAddress as ktpAddressText, maritalFrom, prefillEnrichment } from "@/lib/v4/prefill";
import type { State } from "@/lib/v4/engine";
import { PackageChoice, PackageFieldInputs, usePackageData, useTokenData } from "./bank-package";
import { useInternal } from "./use-internal";
import { SlikOnly } from "./slik-check";
import { duplicateLead, nikUsedError } from "./nik";
import { agentApi } from "@/lib/v4/agent/client";
import { customerTypes, packageForType, typeFromPackage, typeLabel, type CustomerType } from "@/lib/v2/customer-type";
import { StatementUploader, SupportingDocs } from "./bank-documents";
import { ServiceChecklist } from "./bank-verify";
import { MapPicker } from "./map-picker";
import { DEFAULT_KPR_RATE, kprInstallment, withAutoInstallment } from "@/lib/v4/bank-detail";
import { Badge, Busy, Button, Card, Check as CheckBox, Dropzone, Empty, Field, Fields, Input, MoneyInput, Notice, ProcessSteps, Progress, Section, Segmented, Select, Sheet, Skeleton, fmtNum, fmtRp } from "./ui";

export const formSteps = ["Persetujuan & KTP", "Review identitas", "Kontak & domisili", "Pekerjaan & penghasilan", "Pasangan", "Rekening koran & riwayat", "Properti & cicilan", "Review & jalankan"] as const;
const titles = ["Persetujuan dan KTP", "Review identitas", "Kontak dan domisili", "Pekerjaan dan penghasilan", "Pasangan", "Rekening koran dan riwayat", "Properti dan cicilan", "Review dan jalankan"];
const intros = [
  "Mulai dari memilih paket pemeriksaan, lalu persetujuan calon debitur dan foto KTP.",
  "Periksa hasil OCR sebelum dipakai untuk verifikasi dan penghitungan usia.",
  "Nomor HP dipakai untuk pemeriksaan identitas. Alamat disimpan, verifikasinya menyusul.",
  'Variabel RAC yang belum ada di sumber. Pilih "Pemilik usaha" bila debitur memiliki usaha.',
  "Pilih jenis pengajuan. Data pasangan hanya digabung bila pengajuan bersama.",
  "Rekening koran dan slip gaji untuk tiga indikator RAC; pilih kelengkapan 3, 6, atau 12 bulan. Unggah per bulan atau satu file untuk banyak bulan. Pilih pemilik rekening untuk data pemohon atau pasangan.",
  "Data properti, cicilan KPR usulan, dan skenario pelunasan untuk menghitung RPC.",
  "Data diajukan untuk pemeriksaan. Informasi belum otomatis terverifikasi.",
];
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const weightOf = (key: string) => racWeights.find(([k]) => k === key)?.[2] ?? 0;
const pct = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 }) + "%";
type Run = (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
type SetData = (d: EnrichmentData) => void;
type Owner = "borrower" | "co_borrower";

function useLeadState(leadId?: string) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["v4", leadId], queryFn: () => v4Request(leadId), enabled: !!leadId });
  // Aksi diserialkan (satu per satu) agar dua aksi tidak memakai versi data yang sama. Waktu habis atau versi berubah: ambil versi terbaru lalu ulangi sekali
  // dengan id aksi yang sama (server mengenali id yang sudah diterapkan, tidak ganda).
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  function act(action: string, data: any) {
    const run = async () => {
      const eid = crypto.randomUUID();
      const attempt = async (retry: boolean): Promise<any> => {
        const current = (qc.getQueryData(["v4", leadId]) as any) || q.data;
        try {
          const result = await v4Request(leadId, { lead_id: leadId, expected: current.state.version, id: eid, action, data });
          qc.setQueryData(["v4", leadId], (old: any) => ({ ...(old || {}), state: result.state }));
          qc.invalidateQueries({ queryKey: ["v2", "bank-queue"] });
          return result;
        } catch (e) {
          if (retry && /timed out|timeout|abort|Failed to fetch|NetworkError|berubah|Muat ulang|conflict/i.test(String(e))) {
            const fresh = await v4Request(leadId);
            qc.setQueryData(["v4", leadId], fresh);
            return attempt(false);
          }
          throw e;
        }
      };
      return attempt(true);
    };
    const p = queue.current.catch(() => null).then(run);
    queue.current = p;
    return p;
  }
  return { q, state: q.data?.state as State | undefined, lead: q.data?.lead as any, role: (q.data?.role as string) || "bank_admin", act };
}
const identityConfirmed = (lead: any) => ["ocr_confirmed", "bi_completed", "published"].includes(lead?.intake_status || "");

export function BankApplicationForm() {
  const params = useSearchParams();
  const own = useInternal();
  return own && params.get("mode") === "slik" ? <SlikOnly /> : <ApplicationWizard />;
}
function ApplicationWizard() {
  const router = useRouter(),
    params = useSearchParams(),
    qc = useQueryClient();
  const [leadId, setLeadId] = useState<string | undefined>(params.get("lead") || undefined);
  // Rescore ulang: form dibuka dari detail lead dengan data yang sudah ada. Ubah atau tambah data, lalu hitung ulang skor tanpa memotong token.
  const rescore = params.get("mode") === "rescore" && !!params.get("lead");
  const qs = rescore ? "&mode=rescore" : "";
  const [step, setStepState] = useState(() => Math.min(8, Math.max(1, Number(params.get("step")) || 1)));
  const [dupNote, setDupNote] = useState<false | { upgraded: boolean }>(params.get("dup") === "1" ? { upgraded: params.get("upg") === "1" } : false);
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null),
    [owner, setOwner] = useState<Owner>("borrower");
  const { q, state, lead, role, act } = useLeadState(leadId);
  const tokens = useTokenData();
  const pkgQ = usePackageData(leadId);
  const [data, setData] = useState<EnrichmentData | null>(null);
  useEffect(() => {
    if (state && !data) setData(initialEnrichment(state));
  }, [state, data]);
  // Isi otomatis profil dari hasil baca: OCR KTP pasangan (nama, tanggal lahir, status kawin, alamat KTP) seperti pemohon,
  // dan masa kerja, pemberi kerja, jabatan, gaji dari surat keterangan kerja atau slip gaji. Hanya mengisi yang masih kosong.
  const ocrQ = useQuery({ queryKey: ["v2", "snapshot", leadId, "ocr"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "ocr" }), enabled: !!leadId });
  // Admin SiapKPR: nomor HP, email, penghasilan, dan KTP yang sudah tercatat di SkorPintar ikut diisikan.
  const own = useInternal();
  const detailQ = useQuery({ queryKey: ["v2", "snapshot", leadId, "detail"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "detail" }), enabled: !!leadId && own });
  useEffect(() => {
    if (!data || !state) return;
    const next = prefillEnrichment(data, { ocr: ocrQ.data?.value, source: own ? detailQ.data?.value : null, documents: state.financial_documents });
    if (next.changed) setData(next.data);
  }, [data, state, ocrQ.data, own, detailQ.data]);
  const balance = tokens.data?.metered ? tokens.data.balance : null;
  const pkgData = pkgQ.data && pkgQ.data.package ? pkgQ.data : null;
  const pkg = (pkgData?.package || null) as CheckPackage | null;
  const charged = !!pkgData?.charged;
  const profile = data ? completeness(data, coverageMonths(state).statement) : null;

  const go = (n: number, id = leadId) => {
    setStepState(n);
    setMsg(null);
    if (id) router.replace(`/leads/new?lead=${id}&step=${n}${qs}`, { scroll: false });
    window.scrollTo({ top: 0 });
  };
  const run: Run = async (fn, ok) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (ok) setMsg({ tone: "success", text: ok });
      return true;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = (next?: number) =>
    run(async () => {
      if (data && leadId) await act("enrichment-save", { data });
    }, next ? undefined : "Draf tersimpan.").then((ok) => {
      if (ok && next) go(next);
    });

  const ready = !leadId || (data && state);
  type BarOpts = { pkg?: CheckPackage | null; right?: React.ReactNode };
  /** Satu bilah aksi lengket di bawah kartu: Kembali/Batal + Simpan draf | ringkasan token | tombol maju. */
  const bar = (n: number, o: BarOpts = {}) => (
    <WizardBar
      left={
        <>
          <Button variant="secondary" disabled={busy} onClick={() => (n === 1 || (rescore && n === 2) ? router.push(rescore && leadId ? `/leads/${leadId}` : "/leads") : go(n - 1))}>{n === 1 || (rescore && n === 2) ? "Batal" : "Kembali"}</Button>
          <Button variant="secondary" disabled={busy || !leadId} title={!leadId ? "Draf dibuat setelah KTP diunggah" : undefined} onClick={() => save()}>Simpan draf</Button>
        </>
      }
      token={<TokenSummary pkg={o.pkg !== undefined ? o.pkg : pkg} balance={balance} charged={charged} />}
      right={o.right ?? (n < 8 ? <Button disabled={busy || !leadId} onClick={() => save(n + 1)}>Lanjut: {formSteps[n]}</Button> : null)}
    />
  );
  const pct = profile ? profile.percent : 0;

  return (
    <Sheet className="bk-wizard">
      <Busy on={busy} fixed label="Memproses, mohon tunggu…" />
      <div className="bk-wiz-top">
        <div className="bk-wiz-meta">
          {dupNote && <Notice tone="info">NIK ini sudah pernah diproses di lead yang sama, jadi proses dilanjutkan di lead tersebut sebagai rescore (hasil SkorPintar dipakai ulang, tanpa konfirmasi OCR ulang). {dupNote.upgraded ? "Paket lead dinaikkan sesuai pilihan Anda; tambahkan data KYB di langkah 4. " : ""}Isian di draf baru tidak ikut dibawa.</Notice>}
          <span className="bk-eyebrow">{rescore && leadId ? `${state?.scores?.length ? "Rescore ulang" : "Lanjutkan data"} · ${reference(leadId)} · data lead sudah terisi, ubah atau tambah bila perlu` : <>Pengajuan baru{leadId ? ` · draf ${reference(leadId)} tersimpan otomatis` : ""}</>}</span>
          <span className="bk-wiz-pct" aria-label={`Kelengkapan data ${pct} persen`}>
            <span className="bk-eyebrow">Kelengkapan data</span>
            <b className="bk-mono">{pct}%</b>
            <span style={{ width: 110 }}><Progress value={pct} /></span>
          </span>
        </div>
        <nav aria-label="Langkah pengajuan">
          <ol className="bk-wiz-steps">
            {formSteps.map((label, i) => {
              const n = i + 1;
              const disabled = (n > 1 && !leadId) || busy;
              const cls = n === step ? "on" : n < step ? "done" : "";
              return (
                <li key={label} className={cls}>
                  <a
                    href={leadId ? `/leads/new?lead=${leadId}&step=${n}${qs}` : "#"}
                    title={label}
                    aria-current={n === step ? "step" : undefined}
                    aria-disabled={disabled || undefined}
                    tabIndex={disabled ? -1 : 0}
                    onClick={(e) => { e.preventDefault(); if (!disabled) go(n); }}
                  >
                    <span className="bk-wiz-dot">{n < step ? <Check size={14} /> : n}</span>
                    {n === step && <span className="bk-wiz-name">{label}</span>}
                    <span className="sr-only">{n !== step ? label : ""}{n < step ? " (selesai)" : ""}</span>
                  </a>
                </li>
              );
            })}
          </ol>
        </nav>
      </div>
      <div className="bk-form-title">
        <h2>{titles[step - 1]}</h2>
        <span>Langkah {step} / 8</span>
      </div>
      <p className="bk-sub" style={{ fontSize: 14, marginTop: -14 }}>{intros[step - 1]}</p>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {own && step === 1 && !leadId && (
        <Notice tone="info">Hanya perlu cek SLIK? Cukup unggah KTP. <Button size="sm" variant="secondary" href="/leads/new?mode=slik">Cek SLIK saja</Button></Notice>
      )}
      {!ready || (leadId && q.isLoading) ? (
        <Skeleton />
      ) : step === 1 ? (
        <StepKtp leadId={leadId} lead={lead} pkg={pkg} charged={charged} balance={balance} busy={busy} run={run} onDuplicate={(id, upgraded) => { qc.invalidateQueries({ queryKey: ["v2", "bank-queue"] }); qc.invalidateQueries({ queryKey: ["v2", "package", id] }); setDupNote({ upgraded: !!upgraded }); setLeadId(id); setStepState(3); router.replace(`/leads/new?lead=${id}&step=3&mode=rescore`, { scroll: false }); }} onCreated={(id) => { setLeadId(id); qc.invalidateQueries({ queryKey: ["v2", "bank-queue"] }); go(2, id); }} bar={(p) => bar(1, { pkg: p })} />
      ) : !leadId || !data || !state ? (
        <Empty title="Mulai dari langkah 1">Lengkapi pilihan awal dan unggah KTP untuk membuat draf.</Empty>
      ) : step === 2 ? (
        <StepIdentity leadId={leadId} lead={lead} data={data} setData={setData} busy={busy} run={run} act={act} onNext={() => go(3)} bar={(right) => bar(2, { right })} />
      ) : step === 3 ? (
        <><StepContact data={data} setData={setData} leadId={leadId} />{bar(3)}</>
      ) : step === 4 ? (
        <><StepJob data={data} setData={setData} leadId={leadId} pkg={pkg} />{bar(4)}</>
      ) : step === 5 ? (
        <><StepSpouse data={data} setData={setData} leadId={leadId} state={state} busy={busy} run={run} openStatements={() => { setOwner("co_borrower"); void save(6); }} />{bar(5)}</>
      ) : step === 6 ? (
        <><StepStatements leadId={leadId} state={state} data={data} setData={setData} act={act} owner={owner} setOwner={setOwner} />{bar(6)}</>
      ) : step === 7 ? (
        <><StepProperty data={data} setData={setData} leadId={leadId} />{bar(7)}</>
      ) : (
        <StepReview rescore={rescore} act={act} leadId={leadId} lead={lead} state={state} data={data} pkg={pkg} charged={charged} balance={balance} missingPkg={pkgData?.missing || []} busy={busy} run={run} go={go} role={role} bar={(right) => bar(8, { right })} />
      )}
    </Sheet>
  );
}

/** Bilah aksi lengket di bawah kartu. */
function WizardBar({ left, token, right }: { left: React.ReactNode; token: React.ReactNode; right: React.ReactNode }) {
  return (
    <div className="bk-wiz-bar">
      <div className="bk-wiz-bar-left">{left}</div>
      <div className="bk-wiz-bar-mid">{token}</div>
      <div className="bk-wiz-bar-right">{right}</div>
    </div>
  );
}
/** Ringkasan token di bilah aksi; ikut berubah saat paket diganti di langkah 1. */
function TokenSummary({ pkg, balance, charged }: { pkg: CheckPackage | null; balance: number | null; charged: boolean }) {
  const own = useInternal();
  if (own) return <span className="bk-sub">{pkg ? `Tipe nasabah: ${typeLabel(pkg)}` : "Pilih tipe nasabah di langkah 1"}</span>;
  if (!pkg) return <span className="bk-sub">Pilih paket di langkah 1</span>;
  const cost = packageCatalog[pkg].tokens;
  return (
    <span className="bk-wiz-token">
      <span className="bk-eyebrow">Token pengajuan ini ({charged ? "sudah dipotong" : "dipotong saat dijalankan"})</span>
      <span>
        <b>Paket {packageCatalog[pkg].label}</b> · <b className="bk-mono">{cost} token</b>
        {balance !== null && (
          <> · saldo <span className="bk-mono">{fmtNum(balance)}</span> → <b className="bk-mono">{fmtNum(charged ? balance : balance - cost)}</b></>
        )}
      </span>
    </span>
  );
}

/* ---------- Langkah 1 ---------- */
/** Pesan penolakan SkorPintar yang berarti NIK sudah dipakai lead lain. */
/** Naikkan paket lead lama ke paket yang dipilih di pengajuan baru (mis. Standar + KYB) supaya isian KYB bisa ditambahkan. Gagal (paket sama atau turun) dianggap tidak perlu. */
async function upgradeExisting(existingId: string, target: string | null | undefined): Promise<boolean> {
  if (!target) return false;
  try { await api({ action: "package-upgrade", lead_id: existingId, to: target, request_key: crypto.randomUUID() }, "POST"); return true; } catch { return false; }
}
function StepKtp({ leadId, lead, pkg, charged, balance, busy, run, onCreated, onDuplicate, bar }: { leadId?: string; lead: any; pkg: CheckPackage | null; charged: boolean; balance: number | null; busy: boolean; run: Run; onCreated: (id: string) => void; onDuplicate: (id: string, upgraded?: boolean) => void; bar: (p: CheckPackage | null) => React.ReactNode }) {
  const qc = useQueryClient();
  const [choice, setChoice] = useState<CheckPackage | "">(pkg || "");
  const own = useInternal();
  const [agreed, setAgreed] = useState(false),
    [project, setProject] = useState(""),
    [stage, setStage] = useState(-1),
    [startedAt, setStartedAt] = useState(0),
    [elapsed, setElapsed] = useState(0),
    [preview, setPreview] = useState("");
  // Tampilkan proses berjalan dengan waktu berjalan supaya jelas OCR sedang bekerja.
  useEffect(() => {
    if (stage < 0) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [stage, startedAt]);
  useEffect(() => {
    if (pkg) setChoice(pkg);
  }, [pkg]);
  const options = useQuery({ queryKey: ["v2", "intake-options"], queryFn: () => api<{ company_id: string; project_ids: string[] }>({ resource: "intake-options" }), enabled: !leadId });
  const projects = useQuery({ queryKey: ["v2", "projects", "names"], queryFn: () => api<{ rows: any[] }>({ resource: "projects", limit: "100" }) });
  const selected = project || (options.data?.project_ids?.length === 1 ? options.data.project_ids[0] : "");
  const projectName = (id: string) => projects.data?.rows.find((p) => p.external_id === id)?.name || `Proyek SkorPintar ${id.slice(0, 8)}`;
  async function changePackage(p: CheckPackage) {
    setChoice(p);
    if (leadId && !charged && p !== pkg)
      await run(async () => {
        await api({ action: "package-set", lead_id: leadId, package: p }, "POST");
        await qc.invalidateQueries({ queryKey: ["v2", "package", leadId] });
        qc.invalidateQueries({ queryKey: ["v2", "bank-queue"] });
      }, own ? `Tipe nasabah: ${typeLabel(p)}.` : `Paket diganti ke ${packageCatalog[p].label}. Belum ada token yang dipotong.`);
  }
  async function submit(file: File) {
    setPreview(URL.createObjectURL(file));
    setStartedAt(Date.now());
    setElapsed(0);
    await run(async () => {
      if (!choice) throw Error(own ? "Pilih tipe nasabah terlebih dahulu." : "Pilih paket pemeriksaan terlebih dahulu.");
      if (!agreed) throw Error("Centang pernyataan persetujuan calon debitur.");
      if (!selected || !options.data) throw Error("Pilih proyek.");
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) throw Error("Gunakan JPG, PNG, atau WEBP maksimal 5 MB.");
      const key = sessionStorage.getItem("siapkpr-draft-request") || crypto.randomUUID();
      sessionStorage.setItem("siapkpr-draft-request", key);
      setStage(0);
      const draft = await api<{ id: string }>({ action: "create-draft", name: "Draf KTP", project_id: selected, company_id: options.data.company_id, request_key: key, check_package: choice }, "POST");
      sessionStorage.removeItem("siapkpr-draft-request");
      try {
      await api({ action: "consent-attestation", lead_id: draft.id, confirmed: true, subject_type: "borrower" }, "POST");
      setStage(1);
      const doc = await upload(file, draft.id, "ktp-borrower");
      setStage(2);
      await api({ action: "upload-ktp", lead_id: draft.id, path: doc.path, subject_type: "borrower", request_key: crypto.randomUUID() }, "POST");
      setStage(3);
      for (let i = 0; i < 12; i++) {
        const h = await api<any>({ action: "ocr-runs", lead_id: draft.id, subject_type: "borrower" }, "POST");
        if (h.ocr_runs?.some((r: any) => ["borrower", "ktp"].includes(r.scope) && r.extracted_fields && Object.keys(r.extracted_fields).length)) break;
        await new Promise((r) => setTimeout(r, 2000));
      }
      setStage(4);
      await api({ action: "refresh", lead_id: draft.id }, "POST");
      } catch (err) {
        // NIK sudah dipakai lead yang sama: jangan error, lanjutkan di lead lama sebagai rescore lewat wizard.
        const existing = nikUsedError(err) ? await duplicateLead(draft.id) : null;
        if (!existing) throw err;
        onDuplicate(existing, await upgradeExisting(existing, choice));
        return;
      }
      onCreated(draft.id);
    });
    setStage(-1);
  }
  return (
    <>
      <Section title={own ? "Tipe nasabah" : "Paket pemeriksaan"} sub={own ? "Pekerja atau pengusaha menentukan dokumen dan isian pada langkah berikutnya." : "Pilih satu paket di awal, karena menentukan isian pada langkah berikutnya. Token dipotong sekali saat pemeriksaan dijalankan."}>
        {own ? (
          <Segmented label="Tipe nasabah" value={typeFromPackage(choice) ?? undefined} onChange={(t) => void changePackage(packageForType(t as CustomerType))} options={customerTypes} />
        ) : (
          <PackageChoice value={choice} onChange={(p) => void changePackage(p)} balance={balance} disabled={busy || charged} hideTotal />
        )}
        {charged && <Notice>Pengajuan ini sudah dijalankan. Untuk paket yang lebih lengkap, gunakan Naik paket di detail lead.</Notice>}
      </Section>
      {!leadId ? (
        <>
          <div className="bk-grid c2" style={{ alignItems: "start" }}>
          <Notice tone="warn">
            <CheckBox checked={agreed} onChange={setAgreed}>Saya menyatakan persetujuan tertulis calon debitur sudah diperoleh untuk pemrosesan KTP dan pemeriksaan riwayat kredit.</CheckBox>
            <p style={{ margin: "6px 0 0 28px" }}>Pernyataan operator dicatat untuk sesi pemeriksaan selama 24 jam. Simpan dokumen persetujuan tertulis; pernyataan ini bukan pengganti dokumen tersebut.</p>
          </Notice>
          <Section title="Foto identitas (KTP)">
            {stage >= 0 ? (
              <ProcessSteps title="Memproses KTP, jangan tutup halaman ini" current={stage} elapsed={elapsed} steps={[own ? "Membuat draf" : "Membuat draf (gratis, belum memotong token)", "Mengunggah foto KTP", "OCR SkorPintar membaca KTP (biasanya 10 sampai 20 detik)", "Mengambil hasil OCR", "Membuka hasil untuk ditinjau"]} note="Proses ini tidak memotong token. Bila gagal, draf tetap tersimpan dan bisa dilanjutkan dari Antrean." />
            ) : (
            <Dropzone title="Seret foto KTP ke sini" hint="JPEG, PNG, atau WEBP, maksimal 5 MB" accept="image/jpeg,image/png,image/webp" disabled={busy || !choice || !agreed || !selected} onFile={(f) => void submit(f)} />
            )}
            {preview && <img className="bk-preview" src={preview} alt="Pratinjau KTP yang diproses" />}
            <p className="bk-sub" role="status" aria-live="polite" style={{ marginTop: 0 }}>
              {stage >= 0 ? "" : !choice ? (own ? "Pilih tipe nasabah dulu." : "Pilih paket dulu.") : !agreed ? "Centang pernyataan persetujuan." : "Foto KTP ini juga langsung dipakai untuk verifikasi identitas saat BI Checking berjalan, tanpa unggah ulang. Setelah file dipilih, hasil OCR dibuka otomatis untuk ditinjau. Jika unggahan gagal, draf tetap tersimpan dan bisa dilanjutkan tanpa mengirim ulang."}
            </p>
          </Section>
          </div>
          {/* Proyek dipilih otomatis bila akun hanya punya satu; form hanya tampil bila ada lebih dari satu proyek. */}
          {options.data && options.data.project_ids.length > 1 && (
            <Section title="Proyek">
              <Field label="Proyek / perumahan" hint="Geolokasi 2%">
                <Select value={selected} onChange={setProject} placeholder="Pilih proyek" options={options.data.project_ids.map((id) => [id, projectName(id)])} />
              </Field>
            </Section>
          )}
          {options.error && <Notice tone="error">{(options.error as Error).message}</Notice>}
          {options.data && options.data.project_ids.length === 0 && <Notice tone="warn">Akun bank belum punya proyek. Hubungi admin.</Notice>}
        </>
      ) : (
        <Notice tone="success">KTP sudah diunggah dan dikirim ke OCR SkorPintar. Status: {lead?.intake_status || "draf"}.</Notice>
      )}
      {bar(choice || null)}
    </>
  );
}

/* ---------- Langkah 2 ---------- */
export const ocrFields: [string, string, string, boolean?][] = [
  ["nik", "NIK", "Verifikasi identitas · SLIK"],
  ["full_name", "Nama sesuai KTP", "Verifikasi identitas"],
  ["date_of_birth", "Tanggal lahir", "Verifikasi identitas · Usia 2%"],
  ["place_of_birth", "Tempat lahir", "Verifikasi identitas"],
  ["gender", "Jenis kelamin", "Verifikasi identitas"],
  ["marriage_status", "Status perkawinan", "Status perkawinan 1%"],
  ["address", "Alamat KTP", "Alamat KTP · verifikasi menyusul", true],
  ["ward_village", "Kelurahan / desa", "Alamat KTP · verifikasi menyusul"],
  ["sub_district", "Kecamatan", "Alamat KTP · verifikasi menyusul"],
  ["city_regency", "Kota / kabupaten", "Alamat KTP · verifikasi menyusul"],
  ["occupation", "Pekerjaan di KTP", "Stabilitas pekerjaan 3%"],
];
function StepIdentity({ leadId, lead, data, setData, busy, run, act, onNext, bar }: { leadId: string; lead: any; data: EnrichmentData; setData: SetData; busy: boolean; run: Run; act: (a: string, d: any) => Promise<any>; onNext: () => void; bar: (right: React.ReactNode) => React.ReactNode }) {
  const qc = useQueryClient();
  const ocr = useQuery({ queryKey: ["v2", "snapshot", leadId, "ocr"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "ocr" }) });
  const docs = useQuery({ queryKey: ["v2", "v2_documents", leadId, "ktp"], queryFn: () => api<{ rows: any[] }>({ resource: "v2_documents", lead_id: leadId, limit: "100" }) });
  const ktpPath = docs.data?.rows.find((d) => d.category === "ktp-borrower")?.path as string | undefined;
  const img = useQuery({ queryKey: ["v2", "document-url", ktpPath], queryFn: () => api<{ url: string }>({ action: "document-url", lead_id: leadId, path: ktpPath }, "POST"), enabled: !!ktpPath, staleTime: 240000 });
  const runItem = (Array.isArray(ocr.data?.value) ? ocr.data.value : []).find((r: any) => ["borrower", "ktp"].includes(r.scope));
  const fields: Record<string, any> = runItem?.extracted_fields || {};
  const [corr, setCorr] = useState<Record<string, string>>({});
  const [ok, setOk] = useState(false);
  const [req, setReq] = useState({ column: "", source: "", proposed: "", reason: "" });
  const isRescore = useSearchParams().get("mode") === "rescore";
  const confirmed = identityConfirmed(lead);
  const value = (k: string) => corr[k] ?? (fields[k] == null ? "" : String(fields[k]));
  const dob = normalizeDob(value("date_of_birth"));
  const age = dob ? ageOn(dob, today()) : null;
  async function confirmAndNext() {
    const done = await run(async () => {
      // Rescore: identitas sudah dikonfirmasi saat pengajuan pertama, jadi tidak dikonfirmasi ulang ke SkorPintar (NIK sudah terpakai).
      if (!confirmed && !isRescore) {
        if (!runItem) throw Error("Hasil OCR belum tersedia.");
        try {
          await api({ action: "ocr-confirm", lead_id: leadId, subject_type: "borrower", request_key: crypto.randomUUID(), ocr_run_id: runItem.id, corrections: Object.keys(corr).length ? { ...fields, ...corr } : {} }, "POST");
          await api({ action: "refresh", lead_id: leadId }, "POST");
        } catch (err) {
          // NIK sudah dipakai: lead ini tidak bisa lanjut ke BI Checking (SkorPintar menolak konfirmasi). Pindah ke lead lama yang sudah terkonfirmasi (bukan draf kosong) sebagai rescore.
          const existing = nikUsedError(err) ? await duplicateLead(leadId) : null;
          if (existing && existing !== leadId) {
            const upgraded = await upgradeExisting(existing, lead?.check_package);
            window.location.assign(`/leads/new?lead=${existing}&step=3&mode=rescore&dup=1${upgraded ? "&upg=1" : ""}`);
            return;
          }
          // NIK sudah terkonfirmasi di SkorPintar untuk lead ini: sinkronkan status lalu lanjut, jangan berhenti di langkah 2.
          if (!nikUsedError(err)) throw err;
          await api({ action: "refresh", lead_id: leadId }, "POST").catch(() => null);
        }
      }
      const next: EnrichmentData = {
        ...data,
        borrower: {
          ...data.borrower,
          name: value("full_name") || data.borrower.name,
          ...(dob ? { birth_date: dob } : {}),
          ...(maritalFrom(value("marriage_status")) && !data.borrower.marital ? { marital: maritalFrom(value("marriage_status")) } : {}),
        },
      };
      setData(next);
      await act("enrichment-save", { data: next });
      qc.invalidateQueries({ queryKey: ["v4", leadId] });
    });
    if (done) onNext();
  }
  async function sendCorrection() {
    await run(async () => {
      if (req.column.trim().length < 2 || req.proposed.trim().length < 1 || req.reason.trim().length < 5) throw Error("Isi kolom, usulan koreksi, dan alasan (minimal 5 huruf).");
      await act("note-add", { text: `Permintaan koreksi identitas. Kolom: ${req.column}. Nilai sumber: ${req.source || "-"}. Usulan: ${req.proposed}. Alasan: ${req.reason}` });
      setReq({ column: "", source: "", proposed: "", reason: "" });
    }, "Permintaan koreksi dicatat untuk petugas.");
  }
  return (
    <>
      <div style={{ display: "grid", gap: 8, maxWidth: 360 }}>
        {img.data?.url ? <img className="bk-preview" src={img.data.url} alt="Foto KTP calon debitur" /> : <div className="bk-preview">PRATINJAU FOTO KTP</div>}
        <span className="bk-sub">Bandingkan isian di kanan dengan foto. Koreksi yang Anda ubah dicatat di audit trail dan menjadi bagian konfirmasi OCR.</span>
      </div>
      <Section title="Hasil OCR · bisa diedit">
        {ocr.isLoading ? (
          <Skeleton />
        ) : !runItem ? (
          <Empty title="Hasil OCR belum tersedia">
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => run(async () => { await api({ action: "ocr-runs", lead_id: leadId, subject_type: "borrower" }, "POST"); await qc.invalidateQueries({ queryKey: ["v2", "snapshot", leadId, "ocr"] }); })}>Muat ulang hasil OCR</Button>
          </Empty>
        ) : (
          <Fields>
            {ocrFields.map(([k, l, hint, full]) => (
              <Field key={k} label={l} hint={hint} full={full} help={k === "date_of_birth" ? `${age !== null ? `Usia ${age} tahun · ` : ""}OCR` : "OCR"}>
                <Input value={value(k)} mono={k === "nik"} readOnly={confirmed} onChange={(e) => setCorr({ ...corr, [k]: e.target.value })} />
              </Field>
            ))}
          </Fields>
        )}
      </Section>
      <Section title="Ajukan koreksi identitas" sub="Permintaan dicatat untuk petugas. Tidak mengubah data sumber secara otomatis.">
        <Fields>
          <Field label="Kolom"><Input placeholder="Mis. tanggal lahir" value={req.column} onChange={(e) => setReq({ ...req, column: e.target.value })} /></Field>
          <Field label="Nilai sumber"><Input placeholder="Nilai di KTP" value={req.source} onChange={(e) => setReq({ ...req, source: e.target.value })} /></Field>
          <Field label="Usulan koreksi"><Input placeholder="Nilai yang benar" value={req.proposed} onChange={(e) => setReq({ ...req, proposed: e.target.value })} /></Field>
          <Field label="Alasan"><Input placeholder="Alasan koreksi" value={req.reason} onChange={(e) => setReq({ ...req, reason: e.target.value })} /></Field>
        </Fields>
        <div><Button variant="secondary" size="sm" disabled={busy} onClick={sendCorrection}>Kirim permintaan koreksi</Button></div>
      </Section>
      {confirmed ? (
        <Notice tone="success">Identitas sudah dikonfirmasi.</Notice>
      ) : (
        <Notice>
          <CheckBox checked={ok} onChange={setOk}>Saya telah mencocokkan hasil OCR dengan foto KTP calon debitur.</CheckBox>
          <p style={{ margin: "6px 0 0 28px" }}>Konfirmasi hasil OCR sebelum lanjut. Verifikasi identitas dijalankan setelah semua langkah selesai, bukan saat ini.</p>
        </Notice>
      )}
      {bar(<Button disabled={busy || !runItem || (!confirmed && !ok)} onClick={confirmAndNext}>Lanjut: Kontak & domisili</Button>)}
    </>
  );
}

/* ---------- Bantu isian profil ---------- */
function usePerson(data: EnrichmentData, setData: SetData, owner: Owner = "borrower") {
  const p: any = data[owner];
  const set = (patch: Record<string, unknown>) => setData({ ...data, [owner]: { ...data[owner], ...patch } });
  return { p, set };
}
const employeeOptions: [string, string][] = [["permanent", "Karyawan tetap"], ["contract", "Karyawan kontrak"], ["business", "Pemilik usaha"]];
const employmentText = (v: string) => (v === "business" ? "Wiraswasta" : v === "permanent" ? "Karyawan Tetap" : "Karyawan Kontrak");

/* ---------- Langkah 3 ---------- */
function StepContact({ data, setData, leadId }: { data: EnrichmentData; setData: SetData; leadId: string }) {
  const { p, set } = usePerson(data, setData);
  const ocr = useQuery({ queryKey: ["v2", "snapshot", leadId, "ocr"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "ocr" }) });
  const f = (Array.isArray(ocr.data?.value) ? ocr.data.value : []).find((r: any) => ["borrower", "ktp"].includes(r.scope))?.extracted_fields || {};
  const ktpAddress = ktpAddressText(f);
  return (
    <>
      <Fields>
        <Field label="Nomor HP utama" hint="Validasi nomor HP · Jejak digital 2,5%" help="Dicocokkan dengan NIK"><Input inputMode="tel" placeholder="08xx xxxx xxxx" value={p.phone ?? ""} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Nomor HP lain" hint="Cek nomor HP" help="Boleh kosong"><Input inputMode="tel" placeholder="Jika ada" value={p.phone_alt ?? ""} onChange={(e) => set({ phone_alt: e.target.value })} /></Field>
        <Field label="Alamat domisili saat ini" hint="Geolokasi 2% · verifikasi alamat menyusul" full><Input value={p.home_address ?? ""} disabled={!!p.domicile_same_as_ktp} onChange={(e) => set({ home_address: e.target.value })} /></Field>
        <Field label="Jarak rumah ke proyek (menit)" hint="Geolokasi 2%" help="Dipakai bila jarak km dari alamat belum tersedia. 120 menit: skor perlu konfigurasi."><Input type="number" min={0} mono value={p.distance_minutes ?? ""} onChange={(e) => set({ distance_minutes: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })} /></Field>
        <Field label="Jejak digital" hint="Jejak digital 2,5%" help="Terisi setelah pemeriksaan dijalankan · dari validasi nomor HP"><Input readOnly value={p.digital_footprint === "yes" ? "Ada" : p.digital_footprint === "no" ? "Tidak ada" : "Belum tersedia"} /></Field>
      </Fields>
      <CheckBox checked={!!p.domicile_same_as_ktp} onChange={(v) => set({ domicile_same_as_ktp: v, ...(v && ktpAddress ? { home_address: ktpAddress, home_point: null } : {}) })}>Alamat domisili sama dengan alamat KTP</CheckBox>
      <Section title="Titik rumah di peta" sub={p.domicile_same_as_ktp ? "Alamat KTP dicari otomatis di peta. Periksa titiknya, klik peta untuk memindahkan bila kurang tepat." : "Cari alamat domisili atau klik peta. Titik dipakai untuk jarak rumah ke kantor dan verifikasi alamat."}>
        <MapPicker label="rumah" value={p.home_point} onChange={(pt) => set({ home_point: pt })} query={p.domicile_same_as_ktp ? ktpAddress : p.home_address} autoSearch={!!p.domicile_same_as_ktp} />
      </Section>
      <Notice>Verifikasi identitas memakai foto KTP yang sama dengan BI Checking, tanpa foto wajah atau biometrik. Nomor HP dipakai untuk cek nomor HP (kecocokan NIK dan usia nomor) dan validasi lokasi nomor HP di titik rumah dan kantor. Email dan nomor rekening tidak diperlukan.</Notice>
      <PackageFieldInputs leadId={leadId} only={["location_point"]} title="Titik lokasi untuk surveyor (OTS)" />
    </>
  );
}

/* ---------- Langkah 4 ---------- */
function StepJob({ data, setData, leadId, pkg }: { data: EnrichmentData; setData: SetData; leadId: string; pkg: CheckPackage | null }) {
  const { p, set } = usePerson(data, setData);
  const own = useInternal();
  const qc = useQueryClient();
  // Admin SiapKPR: tipe "pengusaha" yang dipilih di langkah 1 mengisi status pekerjaan, dan sebaliknya.
  useEffect(() => {
    if (own && !p.employee_type && typeFromPackage(pkg) === "pengusaha") set({ employee_type: "business", employment: employmentText("business") });
  }, [own, pkg, p.employee_type]); // eslint-disable-line react-hooks/exhaustive-deps
  async function syncType(v: string) {
    const type: CustomerType = v === "business" ? "pengusaha" : "pekerja";
    if (!own || typeFromPackage(pkg) === type) return;
    await api({ action: "package-set", lead_id: leadId, package: packageForType(type) }, "POST").catch(() => null);
    await qc.invalidateQueries({ queryKey: ["v2", "package", leadId] });
    qc.invalidateQueries({ queryKey: ["v2", "bank-queue"] });
  }
  const years = employmentYears(p.employment_start, today());
  const age = ageOn(p.birth_date || p.manual_birth_date, today());
  const km = (p.address_check as any)?.distances?.home_to_office_km;
  const geo = typeof km === "number" ? geolocationKmScore(km) : typeof p.distance_minutes === "number" ? categoryScore("geolocation", p.distance_minutes) : null;
  const digital = categoryScore("digital", p.paylater_uses != null || p.ewallet_uses != null ? { paylater_uses: p.paylater_uses, ewallet_uses: p.ewallet_uses } : p.digital_footprint);
  const maritalTxt: Record<string, string> = { single: "Belum menikah", married: "Menikah", widowed: "Cerai" };
  const eduTxt: Record<string, string> = { postgraduate: "S2/S3", bachelor: "S1", highschool: "SMA/SMK", basic: "SD/SMP" };
  const depTxt: Record<string, string> = { none: "Tidak ada", spouse1: "Pasangan + 1 anak", spouse2: "Pasangan + 2 anak", spouse3: "Pasangan + 3 anak", other: "Komposisi lain" };
  // Sesuai lembar bobot BTN: hanya indikator yang punya pita skor. Jejak digital tidak punya pita di lembar bobot, jadi tidak ditampilkan.
  const preview: [string, string, number | null, string][] = [
    ["Usia", "age", age === null ? null : categoryScore("age", age), age === null ? "" : age + " tahun"],
    ["Status pernikahan", "marital", categoryScore("marital", p.marital), maritalTxt[p.marital] || ""],
    ["Pendidikan", "education", categoryScore("education", p.education), eduTxt[p.education] || ""],
    ["Geolokasi", "geolocation", geo, typeof km === "number" ? km.toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " km rumah ke kantor" : ""],
    ["Single / Dual income", "dual_income", categoryScore("dual_income", data.application), data.application === "joint" ? "Joint income" : "Single income"],
    ["Tanggungan", "dependents", categoryScore("dependents", p.dependent_category), depTxt[p.dependent_category] || ""],
  ];
  return (
    <>
      <Section title="Status pekerjaan">
        <Segmented label="Status pekerjaan" value={p.employee_type} onChange={(v) => { set({ employee_type: v, employment: employmentText(v) }); void syncType(v); }} options={employeeOptions as [string, string][]} />
      </Section>
      <Fields>
        <Field label="Nama perusahaan / usaha" hint="Stabilitas pekerjaan 3%"><Input value={p.employer ?? ""} onChange={(e) => set({ employer: e.target.value })} /></Field>
        <Field label="Kategori bidang usaha" hint="Bidang usaha (sub-indikator)"><Select value={p.business_category} onChange={(v) => set({ business_category: v || undefined })} options={[["gov_edu_bluechip", "Pemerintahan, pendidikan, bluechip"], ["manufacture_tech", "Manufaktur atau teknologi"], ["high_risk", "Start-up, pertambangan, pelaut, risiko tinggi"]]} /></Field>
        <Field label="Industri" hint="Stabilitas pekerjaan 3%"><Input value={p.industry ?? ""} onChange={(e) => set({ industry: e.target.value })} /></Field>
        <Field label="Mulai bekerja" hint="Masa kerja (sub-indikator)" help={years !== null ? `Masa kerja ${Math.max(0, Math.round(years * 10) / 10).toLocaleString("id-ID")} tahun` : undefined}><Input type="date" value={p.employment_start ?? ""} onChange={(e) => set({ employment_start: e.target.value || undefined })} /></Field>
        <Field label="Alamat perusahaan" hint="Verifikasi alamat" full><Input value={p.address ?? ""} onChange={(e) => set({ address: e.target.value })} /></Field>
      </Fields>
      <Section title="Titik kantor di peta" sub="Cari nama atau alamat kantor, lalu pilih hasil atau klik peta. Titik dipakai untuk jarak rumah ke kantor dan verifikasi alamat kantor.">
        <MapPicker label="kantor" value={p.office_point} onChange={(pt) => set({ office_point: pt })} query={p.address || p.employer || ""} />
      </Section>
      <Section title="Penghasilan dan pengeluaran" sub="Angka berasal dari pernyataan nasabah sampai dokumen diverifikasi.">
        <Fields>
          <Field label="Gaji diterima per bulan (Rp)" hint="RPC 20% · Konsistensi pendapatan 10%"><MoneyInput value={p.salary} onChange={(v) => set({ salary: v })} /></Field>
          <Field label="Penghasilan tambahan (Rp)" hint="RPC 20%"><MoneyInput value={p.additional} onChange={(v) => set({ additional: v })} /></Field>
          <Field label="Biaya hidup bulanan (Rp)" hint="Affordability"><MoneyInput value={p.expenses} onChange={(v) => set({ expenses: v })} /></Field>
          <Field label="Keteraturan bonus" hint="Konsistensi pendapatan 10%"><Select value={p.bonus_pattern} onChange={(v) => set({ bonus_pattern: v || undefined })} placeholder="Belum tersedia" options={[["regular", "Teratur"], ["irregular", "Tidak teratur"], ["none", "Tidak ada bonus"]]} /></Field>
        </Fields>
      </Section>
      <Section title="Profil debitur" sub="Dipakai untuk indikator profil dengan bobot kecil. Ada tinjauan kewajaran sebelum dipakai resmi.">
        <Fields>
          <Field label="Pendidikan" hint="Pendidikan 3%"><Select value={p.education} onChange={(v) => set({ education: v || undefined })} options={[["bachelor", "S1"], ["postgraduate", "S2 / S3"], ["highschool", "SMA / SMK"], ["basic", "SD / SMP"]]} /></Field>
          <Field label="Tanggungan" hint="Tanggungan 2%"><Select value={p.dependent_category} onChange={(v) => set({ dependent_category: v || undefined })} options={[["spouse1", "Pasangan + 1 anak"], ["none", "Tidak ada"], ["spouse2", "Pasangan + 2 anak"], ["spouse3", "Pasangan + 3 anak"], ["other", "Komposisi lainnya (perlu konfigurasi)"]]} /></Field>
        </Fields>
      </Section>
      <PackageFieldInputs leadId={leadId} only={["nib", "akta_usaha", "npwp_badan"]} title="Verifikasi badan usaha (KYB)" note="Isian ini muncul bila paket yang dipilih di langkah 1 memuat KYB (Standar + KYB atau Lengkap)." />
      <Section title="Pratinjau kategori RAC" sub="Bukan skor RAC final. Model terpublikasi dan sumber terverifikasi tetap menentukan hasil resmi.">
        <ul className="bk-list">
          {preview.map(([label, key, score, value]) => (
            <li key={key}>
              <span className="grow">{label}<small>{value || "belum diisi"}</small></span>
              <b className="bk-mono" style={{ width: 90, textAlign: "right" }}>{score === null ? "—" : `${score} / 100`}</b>
              <span className="end" style={{ width: 130 }}>{score === null ? "belum bisa dinilai" : `kontribusi ${pct((score * weightOf(key)) / 100)}`}</span>
            </li>
          ))}
        </ul>
        <span className="bk-sub">
          Bidang usaha {categoryScore("business", p.business_category) ?? "—"} · Masa kerja {years === null ? "—" : categoryScore("tenure", years) ?? "—"} · Status karyawan {categoryScore("employee", p.employee_type) ?? "—"}. Bobot pekerjaan {weightOf("occupation")}%; ketiga sub-indikator disimpan terpisah dan skor gabungan menunggu rumus yang disetujui.
        </span>
      </Section>
    </>
  );
}

/* ---------- Langkah 5 ---------- */
function StepSpouse({ data, setData, leadId, state, busy, run, openStatements }: { data: EnrichmentData; setData: SetData; leadId: string; state: State; busy: boolean; run: Run; openStatements: () => void }) {
  const { p, set } = usePerson(data, setData, "co_borrower");
  const [stage, setStage] = useState(-1);
  const months = new Set((state.financial_documents || []).filter((d) => d.kind === "statement" && d.owner === "co_borrower" && d.status !== "superseded").map((d) => d.month)).size;
  const docs = useQuery({ queryKey: ["v2", "v2_documents", leadId, "ktp"], queryFn: () => api<{ rows: any[] }>({ resource: "v2_documents", lead_id: leadId, limit: "100" }) });
  const spouseKtp = docs.data?.rows.find((d) => d.category === "ktp-co_borrower");
  const qc = useQueryClient();
  const ocrSnap = useQuery({ queryKey: ["v2", "snapshot", leadId, "ocr"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "ocr" }), enabled: !!leadId });
  const hasSpouseRun = (Array.isArray(ocrSnap.data?.value) ? ocrSnap.data.value : []).some((r: any) => ["co_borrower", "ktp_pasangan"].includes(r?.scope) && r?.extracted_fields && Object.keys(r.extracted_fields).length);
  const [reading, setReading] = useState(false);
  const triedRead = useRef(false);
  /** Ambil hasil OCR KTP pasangan dari SkorPintar (seperti pemohon) lalu muat ulang agar nama dan data terisi otomatis. */
  async function readSpouseOcr(tries: number) {
    setReading(true);
    try {
      for (let i = 0; i < tries; i++) {
        const h = await api<any>({ action: "ocr-runs", lead_id: leadId, subject_type: "co_borrower" }, "POST");
        if (h.ocr_runs?.some((r: any) => ["co_borrower", "ktp_pasangan"].includes(r.scope) && r.extracted_fields && Object.keys(r.extracted_fields).length)) break;
        if (i < tries - 1) await new Promise((r) => setTimeout(r, 2000));
      }
      await qc.invalidateQueries({ queryKey: ["v2", "snapshot", leadId, "ocr"] });
    } catch { /* tombol baca ulang tersedia */ } finally { setReading(false); }
  }
  // KTP pasangan sudah diunggah tetapi hasil OCR belum diambil: ambil otomatis sekali.
  useEffect(() => {
    if (data.application !== "joint" || !spouseKtp || hasSpouseRun || triedRead.current || ocrSnap.isLoading) return;
    triedRead.current = true;
    void readSpouseOcr(3);
  }, [data.application, spouseKtp, hasSpouseRun, ocrSnap.isLoading]);
  async function uploadSpouseKtp(file: File) {
    await run(async () => {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) throw Error("Gunakan JPG, PNG, atau WEBP maksimal 5 MB.");
      await api({ action: "consent-attestation", lead_id: leadId, confirmed: true, subject_type: "co_borrower" }, "POST");
      setStage(0);
      const doc = await upload(file, leadId, "ktp-co_borrower");
      setStage(1);
      await api({ action: "upload-ktp", lead_id: leadId, path: doc.path, subject_type: "co_borrower", request_key: crypto.randomUUID() }, "POST");
      await docs.refetch();
      await readSpouseOcr(8);
    }, "KTP pasangan dibaca OCR SkorPintar. Nama dan data pasangan terisi otomatis; periksa lalu lengkapi yang kosong.");
    setStage(-1);
  }
  return (
    <>
      <Section title="Jenis pengajuan">
        <Segmented label="Jenis pengajuan" value={data.application} onChange={(v) => setData({ ...data, application: v })} options={[["individual", "Individual"], ["joint", "Bersama pasangan"]]} />
      </Section>
      {data.application !== "joint" ? (
        <Notice>Pengajuan individual. Data pasangan tidak digabung; lanjutkan ke rekening koran.</Notice>
      ) : (
        <>
          <Notice tone="warn">Akses riwayat kredit pasangan memerlukan persetujuan yang masih berlaku. Persetujuan operator untuk pasangan dicatat saat KTP pasangan diunggah.</Notice>
          <Section title="Data pasangan" sub='Single / Dual income menjadi "Dual income (joint)" (RAC 2%).'>
            <Fields>
              <Field label="Nama pasangan" full><Input value={p.name ?? ""} onChange={(e) => set({ name: e.target.value })} /></Field>
              <Field label="Status pekerjaan" hint="Stabilitas pekerjaan 3%"><Select value={p.employee_type} onChange={(v) => set({ employee_type: v || undefined, employment: v ? employmentText(v) : undefined })} options={employeeOptions} /></Field>
              <Field label="Nama perusahaan / usaha" hint="Stabilitas pekerjaan 3%"><Input placeholder="Tempat bekerja" value={p.employer ?? ""} onChange={(e) => set({ employer: e.target.value })} /></Field>
              <Field label="Mulai bekerja" hint="Masa kerja (sub-indikator)"><Input type="date" value={p.employment_start ?? ""} onChange={(e) => set({ employment_start: e.target.value || undefined })} /></Field>
              <Field label="Gaji diterima per bulan (Rp)" hint="RPC 20%"><MoneyInput value={p.salary} onChange={(v) => set({ salary: v })} /></Field>
              <Field label="Penghasilan tambahan (Rp)" hint="RPC 20%"><MoneyInput value={p.additional} onChange={(v) => set({ additional: v })} /></Field>
              <Field label="Keteraturan bonus" hint="Konsistensi pendapatan 10%"><Select value={p.bonus_pattern} onChange={(v) => set({ bonus_pattern: v || undefined })} placeholder="Belum tersedia" options={[["regular", "Teratur"], ["irregular", "Tidak teratur"], ["none", "Tidak ada bonus"]]} /></Field>
            </Fields>
          </Section>
          <Section title="Foto KTP pasangan" sub="Sama seperti pemohon: satu foto KTP dipakai untuk verifikasi identitas dan BI Checking pasangan, tanpa foto wajah.">
            {stage >= 0 ? <ProcessSteps title="Memproses KTP pasangan" current={stage} steps={["Mengunggah KTP pasangan", "OCR SkorPintar membaca KTP pasangan"]} /> : spouseKtp ? <Notice tone="success">KTP pasangan sudah diunggah ({spouseKtp.name}). {reading ? "Membaca hasil OCR…" : hasSpouseRun ? "Hasil OCR terbaca; nama dan data terisi otomatis." : "Hasil OCR belum tersedia."} {!reading && !hasSpouseRun && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void readSpouseOcr(6)}>Baca hasil OCR</Button>}</Notice> : <Dropzone title="Seret foto KTP pasangan ke sini" hint="JPEG, PNG, atau WEBP, maksimal 5 MB" accept="image/jpeg,image/png,image/webp" disabled={busy} onFile={(f) => void uploadSpouseKtp(f)} />}
            <span className="bk-sub">{"Hasil OCR dibuka untuk ditinjau. NIK pasangan dipakai untuk riwayat kredit pasangan."}</span>
          </Section>
          <Section title="Kontak pasangan" sub="Dipakai untuk cek nomor HP, sama seperti pemohon.">
            <Fields>
              <Field label="Nomor HP pasangan" hint="Validasi nomor HP · Jejak digital 2,5%"><Input inputMode="tel" placeholder="08xx xxxx xxxx" value={p.phone ?? ""} onChange={(e) => set({ phone: e.target.value })} /></Field>
              <Field label="Pengajuan kredit terbaru" hint="SLIK 5%"><Input readOnly value="Otomatis dari SLIK" /></Field>
            </Fields>
          </Section>
          <Section title="Rekening koran dan riwayat pasangan" sub="Data pasangan sama seperti pemohon: rekening koran, penghasilan, tabungan, dan bonus.">
            <Card tone="soft" title="Rekening koran pasangan" sub={`${months} dari ${coverageMonths(state).statement} bulan terunggah · diisi di langkah 6 dengan memilih pemilik rekening "Pasangan"`} action={<Button variant="secondary" size="sm" onClick={openStatements}>Buka rekening koran</Button>} />
          </Section>
        </>
      )}
    </>
  );
}

/* ---------- Langkah 6 ---------- */
function StepStatements({ leadId, state, data, setData, act, owner, setOwner }: { leadId: string; state: State; data: EnrichmentData; setData: SetData; act: (a: string, d: any) => Promise<any>; owner: Owner; setOwner: (o: Owner) => void }) {
  const { p, set } = usePerson(data, setData, owner);
  return (
    <>
      <StatementUploader leadId={leadId} state={state} act={act} owner={owner} onOwner={setOwner} />
      <Section title="Dokumen pendukung" sub="Slip gaji dan surat keterangan kerja. Pemilik usaha menambah NIB dan bukti penghasilan usaha.">
        <SupportingDocs leadId={leadId} state={state} act={act} business={p.employee_type === "business"} owner={owner} />
      </Section>
      <Notice><b>Perilaku pembayaran tidak diisi di sini.</b> Dicek dari SLIK setelah proses selesai, jadi analis tidak perlu mengisi pembayaran utang, belanja kartu, atau pembayaran minimum.</Notice>
      <Notice>Rekening koran memengaruhi tiga indikator RAC dengan total bobot {String(weightOf("income_consistency") + weightOf("saving") + weightOf("dti")).replace(".", ",")}%: konsistensi pendapatan, pola menabung, dan RPC.</Notice>
    </>
  );
}

/* ---------- Langkah 7 ---------- */
function StepProperty({ data, setData, leadId }: { data: EnrichmentData; setData: SetData; leadId: string }) {
  const pr: any = data.property;
  const set = (patch: Record<string, unknown>) => setData({ ...data, property: { ...data.property, ...patch } });
  /** Plafon/tenor/bunga berubah: estimasi cicilan dihitung ulang otomatis. */
  const setKpr = (patch: Record<string, unknown>) => setData({ ...data, property: withAutoInstallment(data.property as any, patch) });
  const { p: b, set: setB } = usePerson(data, setData);
  const credits = useQuery({ queryKey: ["v2", "snapshot", leadId, "credits-borrower"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "credits-borrower" }) });
  const list: any[] = credits.data?.value?.credits || [];
  const payoff: string[] = pr.payoff || [];
  const own = useInternal();
  const master = useQuery({ queryKey: ["agent", { resource: "projects" }], queryFn: () => agentApi<any>({ resource: "projects" }), enabled: own });
  const projects: any[] = (own && master.data?.projects?.filter((p: any) => p.active || p.id === pr.master_id)) || [];
  const chosen = projects.find((p) => p.id === pr.master_id);
  return (
    <>
      <Fields>
        {projects.length > 0 && (
          <>
            <Field label="Dari master proyek">
              <Select value={pr.master_id ?? ""} placeholder="Pilih proyek" onChange={(id) => { const p = projects.find((x) => x.id === id); set({ master_id: id || undefined, ...(p ? { project: p.name, name: undefined } : {}) }); }} options={projects.map((p) => [p.id, p.name])} />
            </Field>
            <Field label="Tipe unit" help={chosen?.units.find((u: any) => u.type === pr.name)?.spec || undefined}>
              <Select value={pr.name ?? ""} placeholder={chosen ? "Pilih tipe" : "Pilih proyek dulu"} disabled={!chosen} onChange={(type) => { const u = chosen?.units.find((x: any) => x.type === type); if (u) set({ name: u.type, price: u.price, ...(chosen?.kind !== "subsidy" && !pr.target ? { target: Math.round(u.price * 0.05) } : {}) }); }} options={(chosen?.units ?? []).map((u: any) => [u.type, `${u.type} · Rp ${fmtNum(u.price)}`])} />
            </Field>
          </>
        )}
        <Field label="Proyek" hint="Geolokasi 2%"><Input value={pr.project ?? ""} onChange={(e) => set({ project: e.target.value })} /></Field>
        <Field label="Properti"><Input placeholder="Contoh: Tipe 36/72" value={pr.name ?? ""} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Harga properti (Rp)"><MoneyInput value={pr.price} onChange={(v) => set({ price: v })} /></Field>
        <Field label="Target DP (Rp)"><MoneyInput value={pr.target} onChange={(v) => set({ target: v })} /></Field>
        <Field label="Plafon KPR diajukan (Rp)" help="Isian bank"><MoneyInput value={pr.kpr} onChange={(v) => setKpr({ kpr: v })} /></Field>
        <Field label="Tenor (tahun)" help="Isian bank"><Input type="number" min={1} max={40} mono value={pr.tenor_years ?? ""} onChange={(e) => setKpr({ tenor_years: e.target.value === "" ? null : Math.min(40, Math.max(1, Math.round(Number(e.target.value)))) })} /></Field>
        <Field label="Bunga bank (% per tahun)" help={`Kosong = bunga bawaan ${DEFAULT_KPR_RATE}%. Dipakai untuk menghitung estimasi cicilan.`}>
          <Input type="number" min={0} max={30} step={0.01} mono placeholder={String(DEFAULT_KPR_RATE)} value={pr.rate_pct ?? ""} onChange={(e) => setKpr({ rate_pct: e.target.value === "" ? null : Math.min(30, Math.max(0, Number(e.target.value))) })} />
        </Field>
        <Field label="Estimasi cicilan KPR per bulan (Rp)" help={kprInstallment(pr) !== null ? `Terisi otomatis dari plafon, tenor, dan bunga ${pr.rate_pct ?? DEFAULT_KPR_RATE}%: Rp ${fmtNum(kprInstallment(pr)!)}. Bisa diubah manual.` : "Isi plafon dan tenor untuk menghitung otomatis, atau isi manual"}>
          <MoneyInput value={pr.installment} onChange={(v) => set({ installment: v })} />
        </Field>
        <Field label="Alamat proyek" hint="Lokasi" full><Input placeholder="Alamat atau nama perumahan" value={b.project_address ?? ""} onChange={(e) => setB({ project_address: e.target.value })} /></Field>
      </Fields>
      <Section title="Titik proyek di peta" sub="Cari alamat atau nama perumahan, lalu pilih hasil atau klik peta. Dipakai untuk jarak dan perkiraan waktu tempuh dari rumah dan kantor ke proyek.">
        <MapPicker label="proyek" value={b.project_point} onChange={(pt) => setB({ project_point: pt })} query={b.project_address || pr.project || ""} />
      </Section>
      <Section title="RPC: fasilitas dan skenario pelunasan" sub="Fasilitas diambil dari riwayat kredit. Centang yang diproyeksikan lunas. Untuk Skor RPC, kartu kredit, paylater, dan kredit tenor 12 bulan atau kurang dihitung jangka pendek, sisanya jangka panjang.">
        {credits.isLoading ? (
          <Skeleton />
        ) : !list.length ? (
          <Empty title="Belum ada fasilitas">Fasilitas kredit muncul setelah BI Checking dijalankan di langkah 8.</Empty>
        ) : (
          <div className="bk-table-wrap">
            <table className="bk-table">
              <thead><tr><th>Proyeksi lunas</th><th>Kreditur</th><th>Kol</th><th className="num">Cicilan bulanan</th><th>Verifikasi</th></tr></thead>
              <tbody>
                {list.map((c, i) => {
                  const id = String(c.credit_id || c.id || i);
                  return (
                    <tr key={id}>
                      <td><input type="checkbox" aria-label={`Proyeksi lunas ${c.organisasi || "fasilitas"}`} checked={payoff.includes(id)} onChange={(e) => set({ payoff: e.target.checked ? [...payoff, id] : payoff.filter((x) => x !== id) })} style={{ width: 18, height: 18, accentColor: "var(--bk-blue)" }} /></td>
                      <td>{c.organisasi || c.lender || "Kreditur"}<small>{c.subject_type === "co_borrower" ? "Pasangan" : "Debitur"} · {c.jenis_kredit || ""}</small></td>
                      <td>Kol {c.kolektabilitas ?? "—"}</td>
                      <td className="num">{fmtNum(typeof c.estimasi_cicilan === "number" ? c.estimasi_cicilan : null)}</td>
                      <td className="bk-muted">Belum diverifikasi</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Field label="Ambang referensi internal (%)" help="Referensi internal, bukan jaminan persetujuan KPR"><Input type="number" min={0} max={100} placeholder="Opsional" mono value={pr.reference_threshold ?? ""} onChange={(e) => set({ reference_threshold: e.target.value === "" ? null : Math.min(100, Math.max(0, Number(e.target.value))) })} /></Field>
        <CheckBox checked={data.application === "joint"} onChange={(v) => setData({ ...data, application: v ? "joint" : "individual" })}>Pengajuan bersama debitur dan pasangan</CheckBox>
      </Section>
      <PackageFieldInputs leadId={leadId} only={["onsite_contact"]} title="Kontak di lokasi untuk surveyor (OTS)" />
    </>
  );
}

/* ---------- Langkah 8 ---------- */
function StepReview({ rescore, act, leadId, lead, state, data, pkg, charged, balance, missingPkg, busy, run, go, role, bar }: { rescore?: boolean; act: (a: string, d: any) => Promise<any>; leadId: string; lead: any; state: State; data: EnrichmentData; pkg: CheckPackage | null; charged: boolean; balance: number | null; missingPkg: string[]; busy: boolean; run: Run; go: (n: number) => void; role: string; bar: (right: React.ReactNode) => React.ReactNode }) {
  const router = useRouter(),
    qc = useQueryClient();
  const [agree, setAgree] = useState(false);
  const own = useInternal();
  const [chargeKey] = useState(() => crypto.randomUUID());
  const prof = completeness(data, coverageMonths(state).statement);
  const gaps = documentGaps(state, "borrower", today(), true);
  const idOk = identityConfirmed(lead);
  const cost = pkg ? packageCatalog[pkg].tokens : 0;
  const docsUploaded = new Set((state.financial_documents || []).filter((d) => d.kind === "statement" && d.status !== "superseded").map((d) => d.owner + d.month)).size;
  const missing = useMemo(() => [...(!idOk ? ["Identitas (hasil OCR KTP) belum dikonfirmasi"] : []), ...missingPkg.map((k) => `Isian paket: ${packageFieldInfo[k as keyof typeof packageFieldInfo]?.label || k}`), ...gaps, ...prof.missing.slice(0, 6)], [idOk, missingPkg, gaps, prof.missing]);
  const blocking = !idOk || (!own && missingPkg.length > 0);
  const inPkg = (x: "kyb" | "ots") => !!pkg && packageCatalog[pkg][x];
  const checks: [string, string, string][] = [
    ["Verifikasi identitas", idOk ? "Foto KTP yang sama dengan BI Checking, tanpa foto wajah" : "Menunggu konfirmasi OCR", idOk ? "ok" : ""],
    ["Riwayat kredit (BI Checking SkorPintar)", charged ? "Dijalankan" : "Dijalankan saat tombol di bawah ditekan", charged ? "ok" : ""],
    ["Credit Score dan Profile Score", "Dihitung otomatis setelah BI Checking dan data dokumen", ""],
    ["Verifikasi badan usaha (KYB)", inPkg("kyb") ? "Belum tersambung: registri usaha Indonesia belum terkonfirmasi" : "Tidak termasuk paket yang dipilih", ""],
    ["Verifikasi lapangan (OTS)", inPkg("ots") ? "Titik lokasi dan kontak di lokasi untuk surveyor" : "Tidak termasuk paket yang dipilih", ""],
  ];
  // Admin SiapKPR: tanpa paket, jadi baris yang tidak berlaku tidak ditampilkan.
  const shownChecks = own ? checks.filter((x) => !x[1].startsWith("Tidak termasuk paket")) : checks;
  async function start() {
    const done = await run(async () => {
      await api({ action: "consent-attestation", lead_id: leadId, confirmed: true, subject_type: "borrower" }, "POST");
      await api({ action: "bi-check", lead_id: leadId, subject_type: "borrower", request_key: crypto.randomUUID(), charge_request_key: chargeKey, authorized_paid_check: true, authorize_recheck: false }, "POST");
      await api({ action: "fetch-results", lead_id: leadId, subject_type: "borrower" }, "POST").catch(() => null);
      // Layanan verifikasi tambahan: berurutan dan tahan gagal, tidak memicu refund paket.
      // Daftar layanan eksplisit: layanan baru tidak ikut berjalan (dan ditagih) di langkah 8 tanpa sengaja.
      await api({ action: "vendor-run", lead_id: leadId, kinds: ["address", "phone", "company"] }, "POST").catch(() => null);
    });
    qc.invalidateQueries({ queryKey: ["v2"] });
    if (done) router.push(`/leads/${leadId}`);
  }
  async function rescoreNow() {
    const done = await run(async () => {
      await act("enrichment-save", { data });
      await act("rac-from-profile", {});
    });
    qc.invalidateQueries({ queryKey: ["v2"] });
    if (done) router.push(`/leads/${leadId}?tab=skor`);
  }
  const primary = rescore ? <Button disabled={busy || role === "auditor"} onClick={rescoreNow}>{busy ? "Menghitung…" : state.scores?.length ? "Simpan dan hitung ulang skor" : "Simpan dan hitung skor"}</Button> : <Button disabled={busy || blocking || !agree || (!!pkg && !charged && balance !== null && balance < cost)} onClick={start}>{busy ? "Menjalankan pemeriksaan…" : charged ? "Jalankan BI Checking" : pkg && !own ? `Jalankan dan potong ${cost} token` : "Jalankan pemeriksaan"}</Button>;
  return (
    <>
      <div className="bk-grid split" style={{ alignItems: "start" }}>
        <div style={{ display: "grid", gap: 20, minWidth: 0 }}>
          <div className="bk-grid c3" style={{ borderTop: "1.5px solid var(--bk-blue-900)", borderBottom: "1px solid var(--bk-line)", padding: "14px 0" }}>
            <div><span className="bk-eyebrow">Pengajuan</span><div style={{ fontSize: 20, fontWeight: 600 }}>{data.application === "joint" ? "Bersama pasangan" : "Individual"}</div></div>
            <div><span className="bk-eyebrow">Properti</span><div style={{ fontSize: 20, fontWeight: 600 }}>{data.property.name || "—"}</div></div>
            <div><span className="bk-eyebrow">Kelengkapan data</span><div className="bk-mono" style={{ fontSize: 20, fontWeight: 600 }}>{prof.percent}%</div></div>
          </div>
          <p style={{ margin: 0, fontSize: 13.5 }}>Identitas: dari KTP, {idOk ? "dikonfirmasi analis" : "belum dikonfirmasi"}. Keuangan dan properti: pernyataan nasabah sampai diverifikasi. Dokumen: {docsUploaded} cakupan bulan rekening koran.</p>
          <Section title="Yang masih kurang">
            {missing.length ? <ul className="bk-list">{missing.slice(0, 10).map((m) => <li key={m}><i className="bk-dot sm amber" /><span className="grow">{m}</span></li>)}</ul> : <span className="bk-sub">Tidak ada.</span>}
          </Section>
          <Section title="Pemeriksaan yang dijalankan">
            <ServiceChecklist leadId={leadId} extra={shownChecks} />
          </Section>
          {rescore ? <Notice tone="info">Perubahan data disimpan lalu skor dihitung dari data terbaru. BI Checking tidak dijalankan lagi{own ? "" : " dan token tidak dipotong"}.{state.scores?.length ? " Hasil lama tetap tercatat di tab Riwayat." : ""}</Notice> : <CheckBox checked={agree} onChange={setAgree} disabled={role === "auditor"}>Persetujuan tertulis calon debitur masih berlaku dan saya berwenang menjalankan pemeriksaan berbayar.</CheckBox>}
          {blocking && !rescore && <Notice tone="warn">Tombol aktif setelah identitas dikonfirmasi dan isian paket lengkap.</Notice>}
        </div>
        <aside className="bk-card bk-sticky-top" aria-label={own ? "Tipe nasabah" : "Paket dan token"}>
          <h2 className="bk-h2">{own ? "Tipe nasabah" : "Paket dan token"}</h2>
          {own ? <b>{typeLabel(pkg)}</b> : pkg ? (
            <>
              <div>
                <div className="bk-option-head"><b>Paket {packageCatalog[pkg].label}</b><Badge tone="blue">{cost} token</Badge></div>
                <p className="bk-sub">{packageCatalog[pkg].description}</p>
                {!charged && <Button variant="ghost" size="sm" onClick={() => go(1)}>Ubah di langkah 1</Button>}
              </div>
              <div className="bk-stat">
                <span className="bk-eyebrow">Total token pengajuan ini</span>
                <b>{charged ? 0 : cost} token</b>
                <span>Saldo <span className="bk-mono">{fmtNum(balance)}</span> → <b className="bk-mono" style={{ fontSize: 13 }}>{balance === null ? "—" : fmtNum(charged ? balance : balance - cost)}</b> {charged ? "(sudah dipotong)" : "setelah dipotong"}</span>
              </div>
              {balance !== null && !charged && balance < cost && <Notice tone="error">Saldo token kurang {cost - balance}. Minta tambah token ke admin SiapKPR.</Notice>}
              <span className="bk-sub">Token dipotong sekali saat pemeriksaan dijalankan. Bila pemeriksaan gagal, token dikembalikan otomatis dan tercatat di buku besar.</span>
            </>
          ) : (
            <span className="bk-sub">Organisasi ini tidak memakai token.</span>
          )}
        </aside>
      </div>
      {bar(primary)}
    </>
  );
}
