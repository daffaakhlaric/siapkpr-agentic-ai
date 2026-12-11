"use client";
// Tab detail lead Bank BTN sesuai mockup docs/mockup/Bank{Verifikasi,Slik,Keuangan,Skor,Rac,Simulasi}.dc.html.
// Semua angka dari data nyata (SLIK SkorPintar, dokumen terbaca, mesin RAC, layanan verifikasi). Yang belum ada tampil "—" dengan alasannya.
import { coverageMonths } from "@/lib/v4/financial-documents";
import { categoryScore, employmentYears } from "@/lib/v4/simple-rac";
import { racTotal, racTotalRows } from "@/lib/v4/rac-total";
import { ReadinessCard } from "./readiness-card";
import { characterInfo, slikCharacter, type CharacterLevel } from "@/lib/v4/slik-character";
import { readinessSummary } from "@/lib/v4/readiness";
import { RacScoreTable, type RacRowView } from "./rac-score-table";
import { indicativeSlikScore } from "@/lib/v4/slik-indicative";
import { casFromFacilities } from "@/lib/v4/credit-application-facilities";
import { simulateCreditApplications } from "@/lib/v4/credit-application-simulation";
import { maritalFromKtp } from "@/lib/v4/simple-rac";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, RefreshCw } from "lucide-react";
import { api } from "@/lib/v2/client";
import type { State } from "@/lib/v4/engine";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { racDashboard } from "@/lib/v4/rac-dashboard";
import { slikDraft } from "@/lib/v4/rac";
import { statementRows, statementIndicators, transactionCategories } from "@/lib/v4/bank-statements";
import { crossChecks, employmentRows, identityRows, salaryRows, statementSummaries, type Owner } from "@/lib/v4/document-readout";
import { indicativeStatementScores, type IndicativeKey } from "@/lib/v4/indicative-statement";
import { facilities as slikFacilities, annuity, cashMonths, cashSummary, creditScore, maxPlafon, profileScore, recurring, scoreLabel, slikView, type affordability } from "@/lib/v4/bank-detail";
import { agentApi } from "@/lib/v4/agent/client";
import { useVendorChecks, ServiceChecklist, VendorRunButton } from "./bank-verify";
import { PackageFieldInputs } from "./bank-package";
import { yearsText } from "@/lib/v4/vendor/phone-text";
import { Bars, Gauge, LineArea, PairBars, TenorCurve } from "./charts";
import { Busy, MoneyInput, Badge, Button, Card, Donut, Empty, Grid, Meter, Notice, Pills, Progress, Provisional, Skeleton, fmtWhen, fmtDate, fmtJt, fmtNum, fmtRp, toneFor } from "./ui";

type Act = (action: string, data: any) => Promise<unknown>;
type Aff = ReturnType<typeof affordability>;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const MN = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const mLabel = (k: string) => `${MN[Number(k.slice(5, 7)) - 1] || k} ${k.slice(0, 4)}`;
const mShort = (k: string) => MN[Number(k.slice(5, 7)) - 1] || k;
const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : `${(Math.round(v * 10 ** d) / 10 ** d).toLocaleString("id-ID")}%`);
const dec = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : (Math.round(v * 10 ** d) / 10 ** d).toLocaleString("id-ID", { minimumFractionDigits: d }));
const Kol = ({ k, partial }: { k: number | "unknown" | null; partial?: boolean }) => (k === null ? <span className="bk-sub">—</span> : k === "unknown" ? <span className="bk-kol na" title="Fasilitas berjalan, kol tahun ini tidak diberikan sumber">?</span> : <span className={"bk-kol k" + k} title={partial ? "Kol terburuk dari fasilitas yang diketahui; ada fasilitas berjalan lain tanpa data kol bulan ini" : undefined}>{k}{partial ? "*" : ""}</span>);

type CheckTone = "ok" | "warn" | "bad" | "info" | "";
function CheckItem({ tone, title, sub, badge, badgeTone, children }: { tone: CheckTone; title: React.ReactNode; sub?: React.ReactNode; badge?: React.ReactNode; badgeTone?: any; children?: React.ReactNode }) {
  return (
    <li>
      <i className={tone} aria-hidden="true">{tone === "ok" ? "✓" : tone === "bad" ? "✕" : tone === "warn" ? "!" : tone === "info" ? "i" : "–"}</i>
      <b>{title}{sub && <small> · {sub}</small>}</b>
      <span>{badge && <Badge tone={badgeTone || (tone === "ok" ? "green" : tone === "warn" ? "amber" : tone === "bad" ? "red" : "grey")}>{badge}</Badge>}</span>
      {children && <p>{children}</p>}
    </li>
  );
}
function Kv({ items }: { items: [React.ReactNode, React.ReactNode][] }) {
  return <div className="bk-kv2">{items.map(([k, v], i) => <div key={i}><span className="bk-sub" style={{ fontSize: 13 }}>{k}</span><b className="bk-mono">{v}</b></div>)}</div>;
}
function Total({ label, value, tone }: { label: string; value: number | null; tone?: "green" | "amber" | "red" }) {
  return <div className="bk-total"><span style={{ fontWeight: 600 }}>{label}</span><b className={value === null ? "na" : tone || (value >= 80 ? "" : value >= 60 ? "amber" : "red")}>{value === null ? "Belum ada" : dec(value)}</b></div>;
}
const businessLabel: Record<string, string> = { gov_edu_bluechip: "Pemerintahan/pendidikan/bluechip", manufacture_tech: "Manufaktur atau teknologi", high_risk: "Risiko tinggi" };
const educationLabel: Record<string, string> = { postgraduate: "S2/S3", bachelor: "S1", highschool: "SMA", basic: "SMP/SD" };
const maritalLabel: Record<string, string> = { married: "Menikah", single: "Belum menikah", widowed: "Cerai" };
const dependentLabel: Record<string, string> = { none: "Tidak ada", spouse1: "Pasangan + 1 anak", spouse2: "Pasangan + 2 anak", spouse3: "Pasangan + 3 anak", other: "Komposisi lain" };
/** Hasil OCR KTP dari langkah 1 (SkorPintar) untuk pemohon atau pasangan. NIK selalu disamarkan. */
export function ktpFromOcr(runs: any, owner: Owner) {
  const scopes = owner === "co_borrower" ? ["co_borrower", "ktp_pasangan"] : ["borrower", "ktp"];
  const f = (Array.isArray(runs) ? runs : []).find((r: any) => scopes.includes(r?.scope) && r?.extracted_fields)?.extracted_fields;
  if (!f) return null;
  const v = (k: string) => { const x = f[k]; const y = x && typeof x === "object" ? x.value ?? x.text : x; return y === null || y === undefined || y === "" ? null : String(y); };
  const nik = v("nik")?.replace(/\D/g, "") || null;
  return {
    name: v("full_name"), nik: nik && nik.length === 16 ? nik.slice(0, 6) + "••••••" + nik.slice(-4) : null, birth: v("date_of_birth"), place: v("place_of_birth"), gender: v("gender"),
    marital: v("marriage_status"), address: [v("address"), v("rt_rw") && "RT/RW " + v("rt_rw"), v("ward_village"), v("sub_district"), v("city_regency")].filter(Boolean).join(", ") || null, job: v("occupation"),
  };
}
const liveDocs = (s: State) => (s.financial_documents || []).filter((d) => d.status !== "superseded");

/** Hasil cek nomor HP pemohon (kecocokan NIK, NIK yang pernah terdaftar, usia nomor) dengan tombol jalankan sendiri. */
function PhoneCard({ leadId, phone, svc, canWrite, fill }: { fill?: React.ReactNode; leadId: string; phone?: string; svc?: { status: string; summary?: any; sample?: boolean; detail: string; at?: string | null }; canWrite: boolean }) {
  const s: any = svc?.status === "done" ? svc.summary : null;
  const run = svc && ["done", "no_record"].includes(svc.status);
  const tag = s?.match;
  return (
    <Card title="Nomor telepon pemohon" sub="Kecocokan dengan NIK, NIK terdaftar, usia nomor (data operator)" action={svc?.sample ? <Badge tone="amber">data contoh</Badge> : undefined}>
      {s ? (
        <ul className="bk-checks">
          <CheckItem tone={tag === "match" ? "ok" : tag === "historical" ? "warn" : "bad"} title="Kecocokan dengan NIK" sub={phone || "—"} badge={tag === "match" ? "Cocok" : tag === "historical" ? "Perlu telaah" : "Tidak cocok"}>
            {tag === "match" ? `NIK pemohon adalah pemilik nomor saat ini${s.registeredOn ? `, terdaftar sejak ${fmtDate(s.registeredOn)}` : ""}.` : tag === "historical" ? <>NIK pemohon pernah terdaftar di nomor ini tetapi bukan pemilik terbaru{s.daysSinceDeregistered !== null ? ` (dilepas ${yearsText(s.daysSinceDeregistered)} lalu)` : ""}. <Provisional title="Kecocokan riwayat (tag 2) belum diberi poin. TODO: aturan BTN." /></> : "NIK pemohon tidak pernah terdaftar di nomor ini."}
          </CheckItem>
          <CheckItem tone={s.registeredIdCount === null ? "info" : s.registeredIdCount <= 1 ? "ok" : "warn"} title="NIK yang pernah terdaftar di nomor ini" sub={phone || "—"} badge={s.registeredIdCount === null ? "—" : `${s.registeredIdCount} NIK`}>
            {s.registeredIdCount === 1 ? "Nomor ini hanya pernah dipakai satu NIK." : s.registeredIdCount ? "Nomor ini pernah berpindah pemilik." : "Tidak diberikan layanan."}
          </CheckItem>
          <CheckItem tone={s.tenureOnNikDays === null ? "info" : s.tenureOnNikDays >= 365 * 2 ? "ok" : "warn"} title="Usia nomor" sub={phone || "—"} badge={s.tenureOnNikDays !== null ? yearsText(s.tenureOnNikDays) : yearsText(s.tenureDays)}>
            Atas NIK pemohon: {yearsText(s.tenureOnNikDays)}. Sejak nomor pertama terdaftar (NIK mana pun): {yearsText(s.tenureDays)}. <Provisional title="Poin usia nomor dihitung dari lama terdaftar atas NIK pemohon. TODO: konfirmasi BTN." />
          </CheckItem>
        </ul>
      ) : fill && !phone ? null : (
        <Notice tone={svc?.status === "failed" ? "error" : svc?.status === "uncertain" ? "warn" : "info"}>{svc?.detail || "Memuat…"}</Notice>
      )}
      {s?.fallback_reason && <Notice tone="warn">Layanan live belum bisa dipakai ({String(s.fallback_reason).slice(0, 120)}). Yang tampil adalah <b>data contoh</b>, bukan hasil operator.</Notice>}
      {fill}
      {canWrite && <VendorRunButton leadId={leadId} kind="phone" label="Jalankan cek nomor HP" hasResult={!!run} sample={svc?.sample} />}
      <span className="bk-sub">Data dari operator seluler. Berbayar bila berhasil; tanpa data atau galat tidak ditagih.</span>
    </Card>
  );
}

/** Hasil validasi perusahaan (KYB) sesuai skema "Business Registry Verification - Pro": data registri (semua lapis), pengurus, pemegang saham, pemilik manfaat. */
const legalTypeId: Record<string, string> = { PRIVATE_LIMITED_LIABILITY_COMPANY: "PT (perseroan tertutup)", PUBLIC_LIMITED_LIABILITY_COMPANY: "PT Terbuka", LIMITED_LIABILITY_COMPANY: "Perseroan terbatas", COOPERATIVE: "Koperasi", FOUNDATION: "Yayasan", ASSOCIATION: "Perkumpulan", LIMITED_PARTNERSHIP: "CV", SOLE_PROPRIETORSHIP: "Usaha perorangan", GENERAL_PARTNERSHIP: "Firma", FEDERATION_OF_FIRMS: "Gabungan firma", CIVIL_PARTNERSHIP: "Persekutuan perdata", PUBLIC_UTILITY_COMPANY: "Perusahaan utilitas publik", STATE_OWNED_COMPANY: "BUMN", OTHERS: "Lainnya" };
const roleId: Record<string, string> = { UBO: "Pemilik manfaat", SHAREHOLDER: "Pemegang saham", REPRESENTATIVE: "Perwakilan", DIRECTOR: "Direktur", MANAGING_DIRECTOR: "Direktur utama / pengelola", AUTHORIZED_PERSON: "Pihak berwenang", COMMISSIONER: "Komisaris", ACCOUNTANT: "Akuntan", AUDITOR: "Auditor", SECRETARY: "Sekretaris", PARTNER: "Sekutu", MEMBER: "Anggota", CORPORATE_REPRESENTATIVE: "Wakil badan hukum", LIQUIDATOR: "Likuidator", GOVERNMENT_APPOINTEE: "Penunjukan pemerintah", OTHER: "Lainnya" };
const regStatusId: Record<string, string> = { ACTIVE: "Aktif", INACTIVE: "Tidak aktif", OTHER: "Lainnya" };
const entityId: Record<string, string> = { COMPANY: "Badan usaha", INDIVIDUAL: "Perorangan" };
const shareTypeId: Record<string, string> = { ORDINARY: "Biasa", PREFERENCE: "Preferen", OTHER: "Lainnya" };
const lbl = (m: Record<string, string>, v?: string | null) => (v ? m[v] || v : "—");
function CompanyCard({ leadId, svc, canWrite }: { leadId: string; svc?: { status: string; summary?: any; sample?: boolean; detail: string; at?: string | null }; canWrite: boolean }) {
  // Hasil yang masih diproses layanan (IN_PROGRESS) tetap ditampilkan sebagian.
  const s: any = svc?.status === "done" || (svc?.status === "running" && svc.summary?.applicationId) ? svc!.summary : null;
  const c = s?.company || {};
  const d = s?.details || null;
  const st: string = s?.status || "";
  const tone = st === "APPROVED" ? "green" : st === "REJECTED" ? "red" : st ? "amber" : "grey";
  const hasKyb = svc?.status !== "not_in_package";
  const run = svc && ["done", "no_record"].includes(svc.status);
  const subject = d?.registrations?.find((r: any) => r.layer === 1) || d?.registrations?.[0] || null;
  const companyStatus: string | null = subject?.status || c.companyStatus || null;
  const others = (d?.registrations || []).filter((r: any) => r !== subject);
  const row = (k: string, v: React.ReactNode) => <tr key={k}><td className="bk-sub" style={{ width: 190 }}>{k}</td><td>{v || "—"}</td></tr>;
  // Pengurus/pemegang saham perusahaan ini sendiri dilaporkan layanan sebagai layer 2 dengan parentNode = nomor registri perusahaan ini (sampel respons vendor).
  const layer = (x: any) => (x.parent && subject?.number && x.parent !== subject.number ? `Dari ${x.parent}` : x.layer > 2 && !x.parent ? `Lapis ${x.layer}` : "Perusahaan ini");
  return (
    <Card title="Validasi perusahaan (KYB)" sub="Legalitas badan usaha dari NIB, dicek ke layanan registri usaha (Business Registry Verification Pro)" action={svc?.sample ? <Badge tone="amber">data contoh</Badge> : undefined}>
      {s ? (
        <div style={{ display: "grid", gap: 14 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <Badge tone={tone}>{d?.inProgress ? "Masih diproses layanan" : st === "APPROVED" ? "Perusahaan terverifikasi" : st === "REJECTED" ? "Tidak ditemukan di registri" : st === "PENDING_REVIEW" ? "Perlu ditinjau" : st === "PENDING_RESUBMISSION" ? "Perlu dikirim ulang" : st || "—"}</Badge>
            {companyStatus && <Badge tone={companyStatus === "ACTIVE" ? "green" : "red"}>{"Status perusahaan: " + lbl(regStatusId, companyStatus)}</Badge>}
            {d?.verifyResult && <Badge tone={d.verifyResult === "EXIST" ? "green" : "red"}>{d.verifyResult === "EXIST" ? "Ada di registri" : "Tidak ada di registri"}</Badge>}
            {s.applicationId && <span className="bk-sub">No. pemeriksaan <span className="bk-mono">{s.applicationId}</span></span>}
            {svc?.at && <span className="bk-sub">{fmtWhen(svc.at)}</span>}
          </div>
          {d?.inProgress && <Notice tone="info">Layanan registri masih memproses pemeriksaan ini. Tekan <b>Jalankan validasi perusahaan</b> lagi untuk mengambil hasilnya; ini tidak menagih ulang.</Notice>}
          {st === "PENDING_REVIEW" && !d?.inProgress && companyStatus && companyStatus !== "ACTIVE" && <Notice tone="warn">Perusahaan ditemukan di registri tetapi statusnya <b>{lbl(regStatusId, companyStatus)}</b>. Tinjau sebelum dipakai.</Notice>}
          <div className="bk-table-wrap"><table className="bk-table"><tbody>
            {row("Nama badan usaha", c.name)}{row("Nomor registrasi di registri", c.registrationNumber)}{row("Status perusahaan", companyStatus ? lbl(regStatusId, companyStatus) : null)}
            {row("Tanggal pendirian", c.registrationDate ? fmtDate(c.registrationDate) : null)}{row("Bentuk badan hukum", c.legalType ? legalTypeId[c.legalType] || c.legalType : null)}{row("Negara", c.country)}
            {row("Alamat terdaftar", c.address)}{row("Sumber data", subject?.source === "LIVE" ? "Langsung dari registri resmi" : subject?.source === "CACHE" ? "Basis data registri (cache)" : null)}
            {c.taxId ? row("NPWP badan", c.taxId) : null}{c.email || c.phone ? row("Email / telepon", [c.email, c.phone].filter(Boolean).join(" · ")) : null}
          </tbody></table></div>
          {d ? (
            <>
              <div style={{ display: "grid", gap: 6 }}>
                <b style={{ fontSize: 14 }}>Pengurus</b>
                {d.officers?.length ? (
                  <div className="bk-table-wrap"><table className="bk-table">
                    <thead><tr><th>Nama</th><th>Jabatan</th><th>Jenis</th><th>Status</th><th>Kewarganegaraan</th><th>Tanggal pengangkatan</th><th>Asal</th></tr></thead>
                    <tbody>{d.officers.map((o: any, i: number) => <tr key={i}><td>{o.name || "—"}{o.address && <small>{o.address}</small>}</td><td>{lbl(roleId, o.role)}</td><td>{lbl(entityId, o.type)}</td><td>{lbl(regStatusId, o.status)}</td><td>{o.nationality || "—"}</td><td>{o.appointed ? (/^\d{4}-\d{2}-\d{2}/.test(o.appointed) ? fmtDate(o.appointed) : o.appointed) : "—"}</td><td>{layer(o)}</td></tr>)}</tbody>
                  </table></div>
                ) : <span className="bk-sub">Tidak dilaporkan layanan.</span>}
              </div>
              <div style={{ display: "grid", gap: 6 }}>
                <b style={{ fontSize: 14 }}>Pemegang saham</b>
                {d.shareholders?.length ? (
                  <div className="bk-table-wrap"><table className="bk-table">
                    <thead><tr><th>Nama</th><th>Jenis</th><th className="num">Kepemilikan</th><th>Jenis saham</th><th>Status</th><th>Kewarganegaraan</th><th>Asal</th></tr></thead>
                    <tbody>{d.shareholders.map((h: any, i: number) => <tr key={i}><td>{h.name || "—"}{h.address && <small>{h.address}</small>}</td><td>{lbl(entityId, h.type)}</td><td className="num">{typeof h.share === "number" ? dec(h.share) + "%" : "—"}</td><td>{lbl(shareTypeId, h.shareType)}{h.currency ? " · " + h.currency : ""}</td><td>{lbl(regStatusId, h.status)}</td><td>{h.nationality || "—"}</td><td>{layer(h)}</td></tr>)}</tbody>
                  </table></div>
                ) : <span className="bk-sub">Tidak dilaporkan layanan.</span>}
              </div>
              <div style={{ display: "grid", gap: 6 }}>
                <b style={{ fontSize: 14 }}>Pemilik manfaat (beneficial owner)</b>
                {d.beneficialOwners?.length ? (
                  <div className="bk-table-wrap"><table className="bk-table">
                    <thead><tr><th>Nama</th><th>Jenis</th><th className="num">Kepemilikan</th><th>Kewarganegaraan</th></tr></thead>
                    <tbody>{d.beneficialOwners.map((b: any, i: number) => <tr key={i}><td>{b.name || "—"}</td><td>{lbl(entityId, b.type)}</td><td className="num">{typeof b.ownership === "number" ? dec(b.ownership) + "%" : "—"}</td><td>{b.nationality || "—"}</td></tr>)}</tbody>
                  </table></div>
                ) : <span className="bk-sub">Tidak dilaporkan layanan.</span>}
              </div>
              {others.length > 0 && (
                <div style={{ display: "grid", gap: 6 }}>
                  <b style={{ fontSize: 14 }}>Badan usaha pemegang saham (lapis berikutnya)</b>
                  <div className="bk-table-wrap"><table className="bk-table">
                    <thead><tr><th>Nama</th><th>Nomor registrasi</th><th>Bentuk</th><th>Status</th><th>Asal</th></tr></thead>
                    <tbody>{others.map((r: any, i: number) => <tr key={i}><td>{r.name || "—"}{r.address && <small>{r.address}</small>}</td><td className="bk-mono">{r.number || "—"}</td><td>{lbl(legalTypeId, r.type)}</td><td>{lbl(regStatusId, r.status)}</td><td>{layer(r)}</td></tr>)}</tbody>
                  </table></div>
                </div>
              )}
              {d.layerCalls && <span className="bk-sub">Panggilan registri yang dihitung layanan: {d.layerCalls.live} langsung, {d.layerCalls.cache} cache.</span>}
            </>
          ) : (s.individuals?.length > 0 || s.companies?.length > 0) ? (
            <>
              <div className="bk-table-wrap"><table className="bk-table">
                <thead><tr><th>Pengurus / pemegang saham</th><th>Peran</th><th className="num">Kepemilikan</th></tr></thead>
                <tbody>{[...(s.individuals || []), ...(s.companies || [])].map((p: any, i: number) => <tr key={i}><td>{p.name || "—"}</td><td>{roleId[p.role] || p.role || "—"}</td><td className="num">{typeof p.share === "number" ? dec(p.share) + "%" : "—"}</td></tr>)}</tbody>
              </table></div>
              <span className="bk-sub">Hasil ini disimpan sebelum rincian lengkap (status perusahaan, pemilik manfaat, lapis kepemilikan) ikut disimpan. Rincian itu baru tersedia bila pemeriksaan dijalankan ulang.</span>
            </>
          ) : null}
        </div>
      ) : (
        <Notice tone={svc?.status === "failed" ? "error" : svc?.status === "uncertain" ? "warn" : "info"}>{svc?.detail || "Memuat…"}</Notice>
      )}
      {s?.fallback_reason && <Notice tone="warn">Layanan KYB live belum bisa dipakai ({String(s.fallback_reason).slice(0, 160)}). Yang tampil adalah <b>data contoh</b>, bukan hasil registri.</Notice>}
      {canWrite && hasKyb && <PackageFieldInputs leadId={leadId} only={["nib", "akta_usaha", "npwp_badan"]} title="Isian badan usaha (KYB)" />}
      {canWrite && hasKyb && <VendorRunButton leadId={leadId} kind="company" label="Jalankan validasi perusahaan" hasResult={!!run} sample={svc?.sample} />}
      <span className="bk-sub">Yang dikirim ke layanan: NIB (sebagai nomor registrasi), Nama badan usaha (atau Nama perusahaan / usaha di langkah 4), dan negara Indonesia. Isian KYB lainnya disimpan di SiapKPR. Alamat dan tanggal lahir pengurus perorangan tidak disimpan.</span>
    </Card>
  );
}

/* ======================= Verifikasi data ======================= */
const docLabel: Record<string, [string, string]> = {
  ktp: ["KTP", "Keabsahan NIK"], kk: ["Kartu keluarga", "Susunan keluarga"], salary: ["Slip gaji", "Tanggal dan nominal vs rekening koran"], statement: ["Rekening koran", "Mutasi dan saldo"],
  employment: ["Surat keterangan kerja", "Data pemberi kerja"], nib: ["NIB", "Legalitas usaha"], income: ["Bukti penghasilan usaha", "Penghasilan"], credit: ["Dokumen kredit", "Kewajiban"], repayment: ["Bukti pelunasan", "Kewajiban"], other: ["Dokumen lain", "Pendukung"],
};
export function VerificationTab({ leadId, state, canWrite, intakeStatus, phoneFill }: { phoneFill?: (owner: "borrower" | "co_borrower") => React.ReactNode; leadId: string; state: State; canWrite: boolean; intakeStatus?: string | null }) {
  const idConfirmed = ["ocr_confirmed", "bi_completed", "published"].includes(intakeStatus || "");
  const vq = useVendorChecks(leadId);
  const ocrQ = useQuery({ queryKey: ["v2", "snapshot", leadId, "ocr"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "ocr" }) });
  const ktp = ktpFromOcr(ocrQ.data?.value, "borrower");
  const e = initialEnrichment(state);
  const joint = e.application === "joint";
  const docs = liveDocs(state);
  const svc = (k: string) => vq.data?.services.find((s) => s.key === k);
  const groups = Object.entries(docs.reduce<Record<string, typeof docs>>((a, d) => ({ ...a, [d.owner + ":" + d.kind]: [...(a[d.owner + ":" + d.kind] || []), d] }), {}));
  // Dokumen yang sudah diunggah dan dibaca di wizard dianggap sudah diperiksa; hanya yang ditolak ditandai bermasalah (tidak ada konfirmasi tambahan).
  const docOk = groups.filter(([, l]) => l.every((d) => d.status !== "rejected")).length;
  const docBad = groups.some(([, l]) => l.some((d) => d.status === "rejected"));
  const phones = [{ who: "pemohon", phone: e.borrower.phone }, ...(joint ? [{ who: "pasangan", phone: (e.co_borrower as any).phone }] : [])];
  const pc = svc("phone");
  const pcs: any = pc?.status === "done" ? pc.summary : null;
  const total = groups.length + 1, passed = docOk + (pcs?.match === "match" ? 1 : 0);
  const score = total ? Math.round((passed / total) * 100) : null;
  const headline = docBad ? "Ada pemeriksaan tidak sesuai" : passed === total ? "Semua pemeriksaan sesuai" : "Sebagian pemeriksaan belum selesai";
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Grid cols={2}>
        <div className="bk-hero grad" style={{ gridTemplateColumns: "minmax(140px, 200px) 1fr", alignItems: "center", gap: 20 }}>
          <Gauge value={score} light label="dari 100" />
          <div style={{ display: "grid", gap: 8 }}>
            <span className="bk-eyebrow">Hasil verifikasi</span>
            <b style={{ fontSize: 22, lineHeight: 1.25 }}>{headline}</b>
            <p>Dokumen {docOk} dari {groups.length} sudah diproses. Validasi perusahaan (KYB) ada di kartu di bawah bila paket memuat KYB. Lokasi ada di tab Lokasi.</p>
          </div>
        </div>
        <Card title="Ringkasan pemeriksaan" sub={joint ? "Untuk pemohon dan pasangan" : "Untuk pemohon"}>
          <Grid cols={2}>
            <div className={"bk-stat " + (docOk === groups.length && groups.length ? "green" : "amber")}><span className="bk-eyebrow">Dokumen</span><b>{docOk} / {groups.length}</b><span>sudah diproses</span></div>
            <div className={"bk-stat " + (pcs?.match === "match" ? "green" : pcs ? "amber" : "ink")}><span className="bk-eyebrow">Telepon</span><b>{pcs?.match === "match" ? 1 : pcs ? 0 : "—"} / {phones.filter((p) => p.phone).length}</b><span>cocok dengan NIK{pc?.sample ? " · data contoh" : pcs ? "" : " · belum dijalankan"}</span></div>
            <div className={"bk-stat " + ((svc("company")?.summary as any)?.status === "APPROVED" ? "green" : svc("company")?.status === "done" ? "amber" : "ink")}><span className="bk-eyebrow">Perusahaan</span><b>{svc("company")?.status === "done" ? ((svc("company")?.summary as any)?.status === "APPROVED" ? "Valid" : "Telaah") : "—"}</b><span>{svc("company")?.status === "done" ? "validasi KYB" + (svc("company")?.sample ? " · data contoh" : "") : svc("company")?.status === "not_in_package" ? "tidak di paket ini" : "belum dijalankan"}</span></div>
          </Grid>
        </Card>
      </Grid>
      <CompanyCard leadId={leadId} svc={svc("company")} canWrite={canWrite} />
      <Card title="Keaslian dokumen" sub={`${docOk} dari ${groups.length} sudah diproses di wizard`}>
        {ktp && !groups.some(([k]) => k === "borrower:ktp") && (
          <ul className="bk-checks" style={{ marginBottom: 8 }}>
            <CheckItem tone="ok" title="KTP" sub="Hasil OCR langkah 1" badge="Terbaca">{[ktp.name && `Nama ${ktp.name}`, ktp.nik && `NIK ${ktp.nik}`, ktp.birth && `lahir ${ktp.birth}`].filter(Boolean).join(", ")}.</CheckItem>
          </ul>
        )}
        {!groups.length ? <Empty title="Belum ada dokumen">Unggah dokumen di tab Dokumen atau langkah 6 form pengajuan.</Empty> : (
          <ul className="bk-checks">
            {groups.map(([key, list]) => {
              const [owner, kind] = key.split(":");
              const [title, sub] = docLabel[kind] || [kind, ""];
              const bad = list.some((d) => d.status === "rejected"), ok = !bad;
              const months = [...new Set(list.flatMap((d) => d.periods || [d.month]))].sort();
              const m: any = list.at(-1)!.metadata || {};
              const detail = kind === "ktp" ? [m.employee && `Nama ${m.employee}`, m.nik_masked && `NIK ${m.nik_masked}`, m.birth_date && `lahir ${fmtDate(m.birth_date)}`].filter(Boolean).join(", ") || "Hasil baca KTP belum lengkap."
                : kind === "kk" ? (typeof m.member_count === "number" ? `Kepala keluarga ${m.family_head || "—"}, ${m.member_count} anggota.` : "Jumlah anggota KK belum terbaca.")
                : kind === "salary" ? `Cakupan ${months.map(mLabel).join(", ")}. Gaji bersih terakhir ${fmtRp(m.net ?? null)}${m.payment_date ? `, dibayar ${fmtDate(m.payment_date)}` : ""}.`
                : kind === "statement" ? `Cakupan ${months.length} bulan (${months.map(mShort).join(", ")}). ${m.bank ? `Bank ${m.bank}` : ""}${m.account_last4 ? ` ••${m.account_last4}` : ""}`
                : kind === "employment" ? [m.employer, m.position, m.employee_status, m.start_date && `sejak ${fmtDate(m.start_date)}`].filter(Boolean).join(" · ") || "Isi surat belum terbaca."
                : `${list.length} file.`;
              return (
                <CheckItem key={key} tone={bad ? "bad" : ok ? "ok" : "warn"} title={`${title}${owner === "co_borrower" ? " pasangan" : ""}${["salary", "statement"].includes(kind) ? ` (${months.length} bulan)` : ""}`} sub={sub} badge={bad ? "Ditolak" : "Sudah diproses"}>
                  {detail}{bad && list.find((d) => d.reason)?.reason ? ` Alasan: ${list.find((d) => d.reason)!.reason}` : ""}
                </CheckItem>
              );
            })}
          </ul>
        )}
      </Card>
      <Grid cols={2}>
        {phones.map((p) => p.who === "pemohon" ? (
          <PhoneCard key={p.who} leadId={leadId} phone={p.phone} svc={pc} canWrite={canWrite} fill={phoneFill?.("borrower")} />
        ) : (
          <Card key={p.who} title={`Nomor telepon ${p.who}`} sub="Kecocokan dengan NIK dan usia nomor">
            <ul className="bk-checks">
              <CheckItem tone="info" title="Cek nomor HP pasangan" sub={p.phone || "nomor belum diisi"} badge="Belum dijalankan">Cek nomor HP saat ini hanya untuk pemohon. Untuk pasangan perlu panggilan berbayar terpisah setelah NIK pasangan dikonfirmasi; belum diaktifkan.</CheckItem>
            </ul>
            {phoneFill?.("co_borrower")}
          </Card>
        ))}
      </Grid>
      <Card title="Perusahaan" sub="Pemeriksaan data badan usaha tempat bekerja">
        <ul className="bk-checks">
          <CheckItem tone={(e.borrower as any).office_point ? "ok" : "warn"} title="Alamat perusahaan" sub={e.borrower.employer || "nama perusahaan belum diisi"} badge={(e.borrower as any).office_point ? "Titik dipilih" : "Belum ada titik"}>
            {e.borrower.address || "Alamat perusahaan belum diisi."}{(e.borrower as any).office_point ? " Titik peta dipilih petugas di langkah 4 dan dipakai verifikasi alamat." : ""}
          </CheckItem>
          <CheckItem tone="info" title="Status badan usaha" sub={e.borrower.employer || "—"} badge="Belum tersambung">Dukungan registri usaha Indonesia belum terkonfirmasi di dokumen layanan.</CheckItem>
          <CheckItem tone="info" title="Situs web dan media sosial" sub={e.borrower.employer || "—"} badge="Belum tersambung">Pemeriksaan jejak daring perusahaan belum tersambung.</CheckItem>
        </ul>
      </Card>
      <Card title="Layanan verifikasi" sub="Status nyata tiap layanan. Yang belum tersambung dijelaskan alasannya."><ServiceChecklist leadId={leadId} /></Card>
      <Notice>KYB lanjutan (legalitas, struktur saham, pemilik manfaat akhir) hanya dijalankan untuk pemohon pemilik usaha dengan paket KYB.</Notice>
    </div>
  );
}

/* ======================= SLIK ======================= */
/** Label karakter debitur dari SLIK dengan warna (Baik hijau, Cukup kuning, Waspada oranye, Buruk merah). */
export function CharacterPill({ level, label, big }: { level: CharacterLevel | null; label: string; big?: boolean }) {
  const c = level ? characterInfo[level] : null;
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: big ? "8px 18px" : "3px 10px", borderRadius: 99, fontWeight: 800, fontSize: big ? 22 : 12, color: c?.color || "#4a5873", background: c?.bg || "#eef1f6", border: "1px solid " + (c?.color || "#c8d1e0") + "33" }}><i style={{ width: big ? 12 : 8, height: big ? 12 : 8, borderRadius: "50%", background: c?.color || "#98a2b3" }} />{label}</span>;
}
function CharacterCard({ credits, income }: { credits: any[]; income: number | null }) {
  const ch = slikCharacter(credits, today(), income);
  if (ch.level === null) return null;
  const info = characterInfo[ch.level];
  return (
    <Card title="Karakter debitur (analisis SLIK)" sub="Dibaca dari pola pinjaman: seberapa sering meminjam, menumpuk pinjaman baru, jumlah kreditur, porsi konsumtif, dan riwayat tunggakan" action={<Provisional title="Ambang dan poin analisis adalah asumsi kerja (TODO: ganti dengan kebijakan BTN). Tidak masuk skor RAC resmi; sebagai peringatan untuk analis." />}>
      <div style={{ display: "grid", gap: 14, borderLeft: "6px solid " + info.color, paddingLeft: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <CharacterPill level={ch.level} label={"Karakter " + ch.label} big />
          <span className="bk-sub">{ch.points} poin risiko{ch.override ? " · ditetapkan otomatis" : ""}</span>
        </div>
        <p style={{ margin: 0, fontSize: 15 }}>{ch.summary}</p>
      </div>
      <div className="bk-table-wrap"><table className="bk-table">
        <thead><tr><th>Indikator</th><th>Nilai</th><th className="num">Poin</th></tr></thead>
        <tbody>{ch.signals.map((x) => <tr key={x.key} title={x.note}><td><b>{x.label}</b></td><td>{x.value}</td><td className="num" style={{ fontWeight: 700, color: x.points >= 3 ? characterInfo.bad.color : x.points >= 1 ? characterInfo.watch.color : characterInfo.good.color }}>{x.points}</td></tr>)}</tbody>
      </table></div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {(["good", "fair", "watch", "bad"] as const).map((k) => <span key={k} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><CharacterPill level={k} label={characterInfo[k].label} /><span className="bk-sub">{k === "good" ? "0–2 poin" : k === "fair" ? "3–5" : k === "watch" ? "6–8" : "≥ 9 atau tunggakan berat"}</span></span>)}
      </div>
    </Card>
  );
}

export function SlikTab({ id, source, canWrite, joint, income = null }: { id: string; source: any; canWrite: boolean; joint: boolean; income?: number | null }) {
  const qc = useQueryClient();
  const [party, setParty] = useState<"borrower" | "co_borrower">("borrower");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [status, setStatus] = useState("active");
  const [open, setOpen] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [allWorst, setAllWorst] = useState(false);
  const PAGE = 10;
  const q = useQuery({ queryKey: ["v2", "snapshot", id, `credits-${party}`], queryFn: () => api<any>({ resource: "snapshot", lead_id: id, kind: `credits-${party}` }) });
  const credits: any[] = q.data?.value?.credits || [];
  // Pasangan: dibaca juga agar tab otomatis pindah ke sana bila debitur kosong tetapi pasangan punya fasilitas.
  const qs = useQuery({ queryKey: ["v2", "snapshot", id, "credits-co_borrower"], queryFn: () => api<any>({ resource: "snapshot", lead_id: id, kind: "credits-co_borrower" }), enabled: party === "borrower" }).data;
  const [auto, setAuto] = useState(false);
  useEffect(() => { if (!auto && q.data && qs?.value?.credits?.length && !(q.data?.value?.credits?.length)) { setParty("co_borrower"); setAuto(true); } }, [auto, q.data, qs]);
  const summary = q.data?.value?.visible_summary || (party === "borrower" ? source?.visible_summary : null) || {};
  // SkorPintar bisa punya hasil BI pasangan walau permohonan di sini bukan gabungan. Hasil itu baru boleh dilihat bila persetujuan pasangan berlaku.
  const sp = source?.spouse_summary;
  const spouseSeen = !!sp && (Number(sp.total_pinjaman_aktif) > 0 || !!sp.kolektabilitas || !!sp.historical_worst_kol);
  const synced = !!q.data?.value;
  const v = useMemo(() => slikView(credits, summary, today()), [credits, summary]);
  const [pdfBusy, setPdfBusy] = useState(false), [sendBusy, setSendBusy] = useState(false), [sendMsg, setSendMsg] = useState("");
  /** Ringkasan Hasil SLIK (PDF SiapKPR): dibuat sekali per nomor cek lalu dipakai ulang. */
  async function downloadSummary() {
    setPdfBusy(true); setErr("");
    try {
      const r = await api<{ url?: string; base64?: string; name: string }>({ action: "slik-summary", lead_id: id }, "POST");
      if (r.url) window.open(r.url, "_blank", "noopener");
      else if (r.base64) {
        const blob = new Blob([Uint8Array.from(atob(r.base64), (ch) => ch.charCodeAt(0))], { type: "application/pdf" });
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = r.name; a.click(); URL.revokeObjectURL(a.href);
      }
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setPdfBusy(false); }
  }
  /** Kirim PDF ke nasabah: satu klik admin; server menolak bila belum disetujui legal (sakelar di Pengaturan agen). */
  async function sendSummary() {
    if (!window.confirm("Kirim PDF ringkasan SLIK lengkap (memuat nama kreditur dan nominal) ke nasabah lewat WhatsApp?")) return;
    setSendBusy(true); setErr(""); setSendMsg("");
    try {
      const r = await agentApi<{ queued: boolean }>({ action: "slik-pdf-send", lead_id: id }, "POST");
      setSendMsg(r.queued ? "PDF masuk antrean pengiriman WhatsApp." : "PDF untuk hasil cek ini sudah pernah diantrekan.");
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setSendBusy(false); }
  }
  async function sync() {
    setBusy(true); setErr("");
    try { await api({ action: "fetch-results", lead_id: id, subject_type: party }, "POST"); if (spouseSeen && party === "borrower") await api({ action: "fetch-results", lead_id: id, subject_type: "co_borrower" }, "POST").catch(() => null); await qc.invalidateQueries({ queryKey: ["v2", "snapshot", id] }); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  const shown = v.list.filter((f) => status === "all" || (status === "active" ? f.active : !f.active));
  const pages = Math.max(1, Math.ceil(shown.length / PAGE)), pageNo = Math.min(page, pages - 1);
  const pageRows = shown.slice(pageNo * PAGE, pageNo * PAGE + PAGE);
  // Tabel kol terburuk: hanya fasilitas berjalan atau pernah kol di atas 1 (yang relevan); sisanya bisa dibuka.
  const worstRows = allWorst ? v.list : v.list.filter((f) => f.active || (f.kolWorst ?? 0) > 1);
  const stillOpen = v.worstFacility && v.worstFacility.active;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        {joint || spouseSeen ? <Pills items={[{ key: "borrower", label: "Debitur" }, { key: "co_borrower", label: "Pasangan" }]} value={party} onChange={setParty} /> : <span className="bk-sub">Data BI Checking SkorPintar. Membaca halaman ini tidak menjalankan pemeriksaan baru.</span>}
        <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {synced && party === "borrower" && <Button variant="secondary" size="sm" disabled={pdfBusy} onClick={downloadSummary}>{pdfBusy ? "Menyiapkan…" : "Unduh ringkasan SLIK"}</Button>}
          {synced && party === "borrower" && canWrite && <Button variant="secondary" size="sm" disabled={sendBusy} onClick={sendSummary}>{sendBusy ? "Mengantrekan…" : "Kirim PDF ke nasabah"}</Button>}
          {canWrite && <Button variant="secondary" size="sm" disabled={busy} onClick={sync}><RefreshCw size={14} /> {busy ? "Menyinkronkan…" : "Sinkronkan hasil"}</Button>}
        </span>
      </div>
      {err && <Notice tone="error">{err}</Notice>}
      {sendMsg && <Notice tone="success">{sendMsg}</Notice>}
      {!joint && spouseSeen && party === "borrower" && !v.list.length && (
        <Notice tone="info">Hasil BI Checking di SkorPintar yang Anda lihat adalah gabungan debitur dan pasangan. Debitur utama sendiri tidak punya fasilitas kredit; pinjaman aktif tercatat pada pasangan. Untuk melihat hasil pasangan, buka tab Pasangan lalu tekan Sinkronkan hasil.</Notice>
      )}
      <Grid cols={5}>
        <div className={"bk-stat " + ((v.kolNow ?? 0) > 1 ? "red" : "green")}><span className="bk-eyebrow">Kol saat ini</span><b>{v.kolNow ? `Kol ${v.kolNow}` : "—"}</b><span>{v.kolNow === 1 ? "lancar" : v.kolNow ? "ada tunggakan" : "belum ada data"}</span></div>
        <div className={"bk-stat " + ((v.kolWorst ?? 0) > 2 ? "red" : (v.kolWorst ?? 0) > 1 ? "amber" : "green")}><span className="bk-eyebrow">Kol terburuk</span><b>{v.kolWorst ? `Kol ${v.kolWorst}` : "—"}</b><span>{v.worstFacility ? `${v.worstFacility.type}, ${v.worstFacility.org}${v.worstFacility.worstDate ? `, ${v.worstFacility.worstDate.slice(0, 4)}` : ""}${v.worstFacility.active ? "" : ", lunas"}` : "riwayat"}</span></div>
        <div className="bk-stat ink"><span className="bk-eyebrow">Pinjaman aktif</span><b>{fmtJt(v.activeTotal)}</b><span>{v.activeCount} fasilitas, {v.lenders} lender</span></div>
        <div className="bk-stat ink"><span className="bk-eyebrow">Cicilan berjalan</span><b>{fmtJt(v.installments)}</b><span>per bulan</span></div>
        <div className={"bk-stat " + (v.npl ? "red" : "green")}><span className="bk-eyebrow">NPL berjalan</span><b>{v.npl === null ? "—" : fmtJt(v.npl)}</b><span>{v.npl ? "baki fasilitas Kol 3–5" : v.npl === 0 ? "tidak ada tunggakan" : "belum ada data"}</span></div>
      </Grid>
      {v.list.length > 0 && <CharacterCard credits={credits} income={income} />}
      {v.list.length > 0 && (() => {
        const sl = indicativeSlikScore(v.list.map((f) => f.raw), today());
        if (sl.score === null) return <Notice tone="warn">Skor SLIK belum bisa dihitung: {sl.reason}</Notice>;
        const bad = sl.items.filter((i) => i.penalty > 0), okCount = sl.items.length - bad.length;
        const color = sl.score >= 80 ? "var(--bk-green)" : sl.score >= 60 ? "var(--bk-amber, #b7791f)" : "var(--bk-red)";
        return (
          <Card title="Skor SLIK" sub="Dihitung otomatis dari kol saat ini dan kol terburuk tiap fasilitas" action={<Provisional title={`Rumus resmi masih draf (${slikDraft.version}). Penalti kol memakai asumsi kerja; TODO ganti dengan rumus BTN.`} />}>
            <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 20, alignItems: "center" }}>
              <div><b className="bk-mono" style={{ fontSize: 44, color }}>{sl.score}</b> <span className="bk-sub">/ 100 · sementara</span></div>
              <div style={{ display: "grid", gap: 6 }}>
                {bad.length ? bad.map((i) => <div key={i.org + i.note} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span><b>{i.org}</b> <small className="bk-sub">{i.note}</small></span><b style={{ color: "var(--bk-red)" }}>−{Math.round(i.penalty * 10) / 10}</b></div>) : <span className="bk-sub">Tidak ada penalti: seluruh fasilitas lancar.</span>}
                {okCount > 0 && bad.length > 0 && <span className="bk-sub">{okCount} fasilitas lain lancar (tanpa penalti).</span>}
              </div>
            </div>
            <div className="bk-quote blue"><b>Cara hitung. </b>100 − total penalti {sl.totalPenalty ?? 0} = {sl.rawScore ?? sl.score}{(sl.rawScore ?? 0) < 0 ? <>. Skor dibatasi minimal 0 karena skala skor 0–100 (tidak ada nilai minus); selisih {Math.abs(sl.rawScore!)} poin di bawah nol berarti penalti sudah melampaui batas.</> : "."}</div>
            <span className="bk-sub">Per fasilitas, kol terburuk dan kol saat ini dihitung yang terbesar (bukan dijumlah). Ikut dihitung di Credit Score dan skor total 1–1.000.</span>
          </Card>
        );
      })()}
      {q.isLoading ? <Skeleton /> : !v.list.length ? (
        <Card><Empty title={synced ? "Tidak ada fasilitas kredit" : "Belum ada data fasilitas"}>{synced ? "Hasil BI Checking sudah disinkronkan dan " + (party === "borrower" ? "debitur" : "pasangan") + " ini tidak punya fasilitas kredit." : "Fasilitas muncul setelah BI Checking dijalankan dan hasilnya disinkronkan. Bila debitur memang tidak punya pinjaman, daftar tetap kosong."}</Empty></Card>
      ) : (
        <>
          <Card title="Kolektibilitas per bulan, 5 tahun" sub="Sumber hanya memberi kol saat ini serta kol terburuk dan tanggalnya per fasilitas. Bulan tanpa data ditandai “?”, bukan dianggap lancar." action={<Provisional title="Riwayat kol bulanan lengkap belum tersedia dari BI Checking SkorPintar. TODO: isi dari riwayat bulanan bila sumber menyediakannya." />}>
            <div style={{ overflowX: "auto" }}>
              <div className="bk-kolgrid" role="table" aria-label="Kolektibilitas per bulan">
                <span />{MN.map((m) => <span key={m} style={{ textAlign: "center" }}>{m}</span>)}
                {v.years.map((y, yi) => [<b key={y}>{y}</b>, ...v.grid[yi].map((k, mi) => <Kol key={y + "-" + mi} k={k as any} partial={v.gridPartial[yi][mi]} />)])}
              </div>
            </div>
            <div className="bk-legend">{[1, 2, 3, 4, 5].map((k) => <span key={k}><span className={"bk-kol k" + k} style={{ minWidth: 14, height: 10, marginRight: 6 }} />Kol {k}</span>)}<span><span className="bk-kol na" style={{ minWidth: 14, height: 10, marginRight: 6 }} />berjalan, kol tidak tersedia</span><span>* kol terburuk dari fasilitas yang diketahui; ada fasilitas berjalan lain tanpa data kol bulan itu</span><span>Bulan mulai pinjaman hapus buku Kol 5 ditandai Kol 5 (asumsi petugas); bulan lain hanya dari data yang ada</span></div>
          </Card>
          <Grid cols={3}>
            <Card title="Pinjaman berjalan" sub="Jumlah fasilitas per tahun"><Bars labels={v.years.map(String)} values={v.perYear.map((p) => p.active)} /></Card>
            <Card title="Lender unik" sub="Satu lender bisa punya beberapa fasilitas"><Bars labels={v.years.map(String)} values={v.perYear.map((p) => p.lenders)} color="#3d7bf5" /></Card>
            <Card title="Pinjaman baru" sub="Rp juta per tahun (plafon awal)"><Bars labels={v.years.map(String)} values={v.perYear.map((p) => p.newJt)} color="#9fbaf5" /></Card>
          </Grid>
          <Grid cols={2}>
            <Card title="Kol terburuk per pinjaman" sub="1 = lancar" flush>
              <div className="bk-table-wrap" style={{ maxHeight: 360, overflowY: "auto" }}>
                <table className="bk-table">
                  <thead style={{ position: "sticky", top: 0, zIndex: 1 }}><tr><th>Pinjaman</th>{v.years.map((y) => <th key={y} style={{ textAlign: "center" }}>{y}</th>)}</tr></thead>
                  <tbody>
                    {worstRows.map((f, i) => (
                      <tr key={f.id}><td><b>{i + 1} · {f.type}</b><small className="bk-sub" style={{ display: "block" }}>{f.org}{f.plafon ? `, plafon ${fmtJt(f.plafon)}` : ""}</small></td>{v.years.map((y) => <td key={y} style={{ textAlign: "center" }}><Kol k={v.cell(f, y)} /></td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {worstRows.length < v.list.length || allWorst ? <div style={{ padding: "8px 20px 0" }}><button type="button" className="bk-btn ghost sm" onClick={() => setAllWorst((x) => !x)}>{allWorst ? "Tampilkan yang relevan saja" : `Tampilkan semua ${v.list.length} pinjaman (${v.list.length - worstRows.length} lagi: selesai dan lancar)`}</button></div> : null}
              <p className="bk-sub" style={{ padding: "0 20px 16px" }}>Kol terburuk tercatat pada tahun tanggal kol terburuk; kol tahun berjalan dari kol saat ini. Tanda — berarti fasilitas belum atau tidak lagi berjalan; “?” berarti berjalan tetapi kol tahun itu tidak diberikan sumber.</p>
            </Card>
            <Card title="Temuan dan keterangan">
              <div className="bk-quote blue"><b>Temuan SLIK. </b>{v.worstFacility ? `Riwayat Kol ${v.worstFacility.kolWorst} pada ${v.worstFacility.worstDate ? fmtDate(v.worstFacility.worstDate) : "tanggal tidak tercatat"} (${v.worstFacility.type}, ${v.worstFacility.org}${v.worstFacility.plafon ? `, plafon ${fmtJt(v.worstFacility.plafon)}` : ""}). Kol saat ini ${v.worstFacility.kolNow ?? "—"}.` : "Tidak ada fasilitas dengan kol terburuk di atas Kol 1."} {v.activeCount} fasilitas aktif dari {v.list.length} tercatat.</div>
              {stillOpen && (v.worstFacility!.kolWorst ?? 0) >= 3 && <div className="bk-quote"><b>Perlu ditelaah analis. </b>Fasilitas dengan riwayat Kol {v.worstFacility!.kolWorst} masih tercatat berjalan. Minta keterangan dan bukti pelunasan bila debitur menyatakan sudah ditutup.</div>}
              {(v.badDebt ?? 0) > 0 && <div className="bk-quote"><b>Hapus buku. </b>Nilai Kol 5 hapus buku {fmtRp(v.badDebt)}.</div>}
              <span className="bk-sub">Keterangan pemohon dari wawancara dicatat di tab Riwayat (catatan).</span>
            </Card>
          </Grid>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "end" }}>
            <div><h3 style={{ margin: 0, fontSize: 18, textTransform: "uppercase" }}>Daftar fasilitas kredit ({v.list.length})</h3><span className="bk-sub">Klik baris untuk melihat rincian. {PAGE} per halaman; bawaan hanya fasilitas aktif.</span></div>
            <Pills items={[{ key: "all", label: "Semua", count: v.list.length }, { key: "active", label: "Aktif", count: v.activeCount }, { key: "closed", label: "Selesai", count: v.list.length - v.activeCount }]} value={status} onChange={(k: string) => { setStatus(k); setPage(0); setOpen(null); }} />
          </div>
          <Card flush>
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>Kreditur</th><th>Jenis</th><th>Waktu pinjam</th><th>Status</th><th>Kol sekarang</th><th>Kol terburuk</th><th className="num">Plafon</th><th className="num">Baki debit</th><th className="num">Cicilan</th><th /></tr></thead>
                <tbody>
                  {pageRows.map((f) => [
                    <tr key={f.id} style={{ cursor: "pointer" }} onClick={() => setOpen(open === f.id ? null : f.id)}>
                      <td><b>{f.org}</b></td><td>{f.type}</td>
                      <td>{f.start ? fmtDate(f.start) : String(f.raw.waktu_pinjam || "—")}{f.end ? <small className="bk-sub" style={{ display: "block" }}>s.d. {fmtDate(f.end)}</small> : null}</td>
                      <td style={{ color: f.active ? "var(--bk-green)" : "var(--bk-blue)" }}>{f.status}</td>
                      <td style={{ color: (f.kolNow ?? 0) > 1 ? "var(--bk-red)" : "var(--bk-green)" }}>{f.kolNow ? "Kol " + f.kolNow : "—"}</td>
                      <td style={{ color: (f.kolWorst ?? 0) > 1 ? "var(--bk-red)" : "var(--bk-green)" }}>{f.kolWorst ? "Kol " + f.kolWorst : "—"}{f.worstDate ? <small className="bk-sub" style={{ display: "block" }}>{fmtDate(f.worstDate)}</small> : null}</td>
                      <td className="num">{fmtRp(f.plafon)}</td><td className="num">{fmtRp(f.baki)}</td><td className="num">{f.cicilan ? fmtRp(f.cicilan) : "—"}</td>
                      <td><ChevronDown size={15} style={{ transform: open === f.id ? "rotate(180deg)" : undefined }} aria-label="Lihat rincian fasilitas" /></td>
                    </tr>,
                    open === f.id ? <tr key={f.id + "-d"}><td colSpan={10}>
                      <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, margin: 0 }}>
                        {([["Tunggakan bunga", fmtRp(n0(f.raw.tunggakan_bunga))], ["Denda", fmtRp(n0(f.raw.denda))], ["Total outstanding", fmtRp(n0(f.raw.total_outstanding))], ["Frekuensi tunggakan", f.raw.frek_tunggakan ?? "—"], ["Hari tunggakan maks.", f.raw.hari_tunggakan_max ?? "—"], ["Suku bunga", f.raw.bunga ?? "—"], ["Sektor", f.raw.sektor ?? "—"], ["Referensi", f.id]] as [string, any][]).map(([k, x]) => <div key={k}><dt className="bk-sub">{k}</dt><dd style={{ margin: 0 }}>{String(x)}</dd></div>)}
                      </dl>
                    </td></tr> : null,
                  ])}
                  {!pageRows.length && <tr><td colSpan={10} className="bk-sub" style={{ textAlign: "center" }}>Tidak ada fasilitas untuk filter ini.</td></tr>}
                </tbody>
              </table>
            </div>
            {shown.length > PAGE && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "10px 20px 14px", flexWrap: "wrap" }}>
                <span className="bk-sub">Menampilkan {pageNo * PAGE + 1}–{Math.min(shown.length, pageNo * PAGE + PAGE)} dari {shown.length} fasilitas</span>
                <span style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <button type="button" className="bk-btn ghost sm" disabled={pageNo === 0} onClick={() => setPage(pageNo - 1)}>Sebelumnya</button>
                  <b className="bk-mono">{pageNo + 1}/{pages}</b>
                  <button type="button" className="bk-btn ghost sm" disabled={pageNo >= pages - 1} onClick={() => setPage(pageNo + 1)}>Berikutnya</button>
                </span>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
const n0 = (x: unknown) => (typeof x === "number" ? x : null);

/* ======================= Profil keuangan ======================= */
type DocTab = "mutasi" | "ringkasan" | "slip" | "kerja" | "ktp" | "cocok";
export function FinanceTab({ state, aff, ocr }: { state: State; aff: Aff; ocr?: any }) {
  const e = initialEnrichment(state);
  const joint = e.application === "joint";
  const docs = state.financial_documents || [];
  const owners: Owner[] = joint ? ["borrower", "co_borrower"] : ["borrower"];
  const data = owners.map((o) => {
    const rows = statementRows(state, o).map((r) => r.value);
    const months = cashMonths(rows as any, statementSummaries(docs, o) as any);
    return { owner: o, rows, months, sum: cashSummary(months), recurring: recurring(rows as any) };
  });
  const me = data[0];
  const last12 = me.months.slice(-12);
  const salaryIn = me.rows.filter((r) => r.category === "income" && r.direction === "credit").sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  const [tab, setTab] = useState<DocTab>("mutasi");
  const b: any = e.borrower, c: any = e.co_borrower;
  const income = (b.salary ?? 0) + (b.additional ?? 0), spouseIncome = joint ? c.salary ?? 0 : 0;
  const share = income + spouseIncome > 0 ? (income / (income + spouseIncome)) * 100 : 0;
  // Kelengkapan data dari konsumen
  const live = liveDocs(state);
  const has = (k: string, o?: Owner) => live.filter((d) => d.kind === k && (!o || d.owner === o));
  const stmtMonths = new Set(has("statement", "borrower").flatMap((d) => d.periods || [d.month])).size;
  const slipMonths = new Set(has("salary", "borrower").flatMap((d) => d.periods || [d.month])).size;
  const completeness: [string, string, boolean][] = [
    ["Nama dan nomor HP konsumen", b.name && b.phone ? "Formulir · Lengkap" : "Formulir · Belum lengkap", !!(b.name && b.phone)],
    ["KTP", ktpFromOcr(ocr, "borrower") ? "OCR langkah 1 · terbaca" : `Dokumen · ${has("ktp").length} terunggah`, !!ktpFromOcr(ocr, "borrower") || has("ktp").length > 0],
    ["Status menikah dan jumlah tanggungan", b.marital || ktpFromOcr(ocr, "borrower")?.marital || b.dependent_category ? "KTP dan formulir" : "Belum diisi", !!((b.marital || ktpFromOcr(ocr, "borrower")?.marital) && b.dependent_category)],
    [`Rekening koran ${coverageMonths(state).statement} bulan`, `Dokumen · ${stmtMonths} dari ${coverageMonths(state).statement} bulan`, stmtMonths >= coverageMonths(state).statement],
    ["Slip gaji", `Dokumen · ${slipMonths} dari ${coverageMonths(state).salary} bulan`, slipMonths >= coverageMonths(state).salary],
    ["Surat keterangan kerja", `Dokumen · ${has("employment").length} terunggah`, has("employment").length > 0],
    ["Pendidikan", b.education ? "Formulir · Diisi manual" : "Belum diisi", !!b.education],
    ["Lokasi pembelian rumah", (e.borrower as any).project_point ? "Titik peta · Terisi" : (e as any).property?.project_point || e.property.project ? "Formulir · Terisi" : "Belum diisi", !!((e.borrower as any).project_point || e.property.project)],
  ];
  const checks = owners.flatMap((o) => crossChecks(docs, o, o === "borrower" ? b.name : c.name, o === "borrower" ? { birth_date: b.birth_date || b.manual_birth_date, dependent_category: b.dependent_category } : {}).map((x) => ({ ...x, owner: o })));
  const okChecks = checks.filter((x) => x.status === "match").length, warnChecks = checks.filter((x) => x.status === "mismatch").length;
  const donut = aff.combined ? [
    { label: "Cicilan berjalan", value: aff.current ?? 0, color: "#e3b323" },
    { label: "Cicilan KPR usulan", value: aff.kpr ?? 0, color: "#0851ef" },
    { label: "Sisa penghasilan", value: Math.max(0, aff.combined - (aff.current ?? 0) - (aff.kpr ?? 0)), color: "#c9daff" },
  ] : [];
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Grid cols={5}>
        <div className="bk-stat ink"><span className="bk-eyebrow">Rata-rata masuk</span><b>{fmtJt(me.sum?.inn)}</b><span>per bulan{me.sum ? `, ${me.sum.months} bulan` : ""}</span></div>
        <div className="bk-stat amber"><span className="bk-eyebrow">Rata-rata keluar</span><b>{fmtJt(me.sum?.out)}</b><span>per bulan, tanpa pindah buku sendiri</span></div>
        <div className={"bk-stat " + ((me.sum?.margin ?? 0) >= 0 ? "green" : "red")}><span className="bk-eyebrow">Margin</span><b>{me.sum ? fmtJt(me.sum.margin) : "—"}</b><span>per bulan</span></div>
        <div className="bk-stat green"><span className="bk-eyebrow">Rasio margin</span><b>{me.sum?.ratio == null ? "—" : me.sum.ratio + "%"}</b><span>dari dana masuk</span></div>
        <div className="bk-stat ink"><span className="bk-eyebrow">Saldo rata-rata</span><b>{fmtJt(me.sum?.balance)}</b><span>{me.sum?.neverZero === true ? "tidak pernah nol" : me.sum?.neverZero === false ? "pernah nol atau minus" : "butuh saldo dari mutasi"}</span></div>
      </Grid>
      <Grid cols={2}>
        <Card title="Dana masuk dan keluar" sub={`Rp juta per bulan, rekening pemohon${b.name ? ` a.n. ${b.name}` : ""}. Dari mutasi yang dibaca${last12.some((m) => m.source === "dokumen") ? " dan ringkasan dokumen" : ""}.`}>
          {last12.length ? <PairBars labels={last12.map((m) => mShort(m.month))} a={last12.map((m) => m.inn / 1e6)} b={last12.map((m) => m.out / 1e6)} /> : <Empty title="Belum ada rekening koran terbaca">Unggah rekening koran PDF di langkah 6 atau tab Dokumen.</Empty>}
        </Card>
        <Card title="Sumber penghasilan" sub={joint ? "Penghasilan pemohon dan pasangan dari formulir" : "Penghasilan pemohon dari formulir"}>
          <div style={{ display: "flex", height: 12, borderRadius: 99, overflow: "hidden", background: "var(--bk-blue-100)" }}><span style={{ width: share + "%", background: "var(--bk-blue)" }} /><span style={{ flex: 1, background: joint ? "#9fbaf5" : "transparent" }} /></div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13 }}>
            <span><b>Pemohon</b> {fmtJt(income || null)}<small className="bk-sub" style={{ display: "block" }}>{[b.employment, b.employer].filter(Boolean).join(", ") || "—"}</small></span>
            {joint && <span style={{ textAlign: "right" }}><b>Pasangan</b> {fmtJt(spouseIncome || null)}<small className="bk-sub" style={{ display: "block" }}>{[c.employment, c.employer].filter(Boolean).join(", ") || "—"}</small></span>}
          </div>
          <span className="bk-eyebrow">Gaji masuk, 3 bulan terakhir</span>
          {salaryIn.length ? <Kv items={salaryIn.map((r) => [fmtDate(r.date), fmtRp(r.amount)])} /> : <span className="bk-sub">Belum ada transaksi yang diklasifikasikan sebagai penghasilan.</span>}
        </Card>
        <Card title="Beban cicilan terhadap penghasilan" sub={aff.combined ? `Penghasilan gabungan ${fmtJt(aff.combined)} per bulan` : "Butuh penghasilan dari formulir"}>
          {donut.length && aff.dti !== null ? (
            <>
              <Donut segments={donut} center={pct(aff.dti)} sub="RPC gabungan" format={fmtJt} />
              {aff.limit !== null && <Notice tone={aff.overLimit ? "warn" : "success"}><b>{aff.overLimit ? `Di atas batas ${aff.limit}%.` : `Di bawah batas ${aff.limit}%.`}</b> Coba penyesuaian plafon atau tenor di tab Simulasi.</Notice>}
            </>
          ) : <Empty title="RPC belum bisa dihitung">Butuh penghasilan, cicilan berjalan (SLIK), dan estimasi cicilan KPR.</Empty>}
        </Card>
        <Card title="Arus kas bulanan" sub="Selisih dana masuk dan keluar per bulan, Rp juta">
          <LineArea labels={last12.map((m) => mShort(m.month))} values={last12.map((m) => (m.inn - m.out) / 1e6)} />
        </Card>
      </Grid>
      <Card title="Hasil baca dokumen" sub="Data dari dokumen nasabah yang dibaca otomatis, siap dicek per bagian. Dokumen asli dibuka di tab Dokumen." action={checks.length ? <Badge tone={warnChecks ? "amber" : okChecks ? "green" : "grey"}>{okChecks} dari {checks.length} pemeriksaan cocok{warnChecks ? `, ${warnChecks} perlu cek` : ""}</Badge> : undefined}>
        <div style={{ display: "flex", justifyContent: "space-between" }}><b>Kelengkapan data dari konsumen</b><span className="bk-sub">{completeness.filter((x) => x[2]).length} dari {completeness.length} bagian terisi</span></div>
        <div className="bk-grid c3">
          {completeness.map(([t, s, ok]) => (
            <div key={t} className="bk-card" style={{ padding: 12, gridTemplateColumns: "26px 1fr", alignItems: "center", gap: 10 }}>
              <span className={"bk-kol " + (ok ? "" : "na")} style={{ borderRadius: 99, minWidth: 22 }}>{ok ? "✓" : "–"}</span>
              <span style={{ fontSize: 13 }}><b>{t}</b><small className="bk-sub" style={{ display: "block" }}>{s}</small></span>
            </div>
          ))}
        </div>
        <Pills items={[{ key: "mutasi", label: "Mutasi harian" }, { key: "ringkasan", label: "Ringkasan rekening" }, { key: "slip", label: "Slip gaji" }, { key: "kerja", label: "Surat kerja" }, { key: "ktp", label: "KTP" }, { key: "cocok", label: "Kecocokan dokumen" }] as { key: DocTab; label: string }[]} value={tab} onChange={setTab} />
        {tab === "mutasi" ? <Mutations data={data} state={state} /> : tab === "ringkasan" ? (
          <div style={{ display: "grid", gap: 16 }}>
            {data.map((d) => (
              <div key={d.owner} style={{ display: "grid", gap: 8 }}>
                <b>Rekening {d.owner === "borrower" ? "pemohon" : "pasangan"} <span className="bk-sub">{d.months.length} bulan</span></b>
                {!d.months.length ? <span className="bk-sub">Belum ada rekening terbaca.</span> : (
                  <div className="bk-table-wrap"><table className="bk-table">
                    <thead><tr><th>Bulan</th><th className="num">Dana masuk</th><th className="num">Dana keluar</th><th className="num">Pindah buku sendiri</th><th className="num">Saldo terendah</th><th className="num">Saldo rata-rata</th><th className="num">Saldo akhir</th><th className="num">Transaksi</th><th className="num">Baca</th><th>Status</th></tr></thead>
                    <tbody>
                      {d.months.map((m) => <tr key={m.month}><td>{mLabel(m.month)}</td><td className="num">{fmtRp(m.inn)}</td><td className="num">{fmtRp(m.out)}</td><td className="num">{m.own ? fmtRp(m.own) : "—"}</td><td className="num">{fmtRp(m.low)}</td><td className="num">{fmtRp(m.avg)}</td><td className="num">{fmtRp(m.end)}</td><td className="num">{m.count || "—"}</td><td className="num">{m.confidence == null ? "—" : m.confidence + "%"}</td><td>{m.source === "dokumen" ? <Badge tone="grey">Ringkasan dokumen</Badge> : m.check ? <Badge tone="amber">{m.check} perlu cek</Badge> : <Badge tone="green">Sesuai</Badge>}</td></tr>)}
                      {d.sum && <tr style={{ fontWeight: 700 }}><td>Rata-rata</td><td className="num">{fmtRp(d.sum.inn)}</td><td className="num">{fmtRp(d.sum.out)}</td><td className="num">{d.sum.own ? fmtRp(d.sum.own) : "—"}</td><td /><td className="num">{fmtRp(d.sum.balance)}</td><td colSpan={4} /></tr>}
                    </tbody>
                  </table></div>
                )}
              </div>
            ))}
            <b>Transaksi berulang yang terdeteksi</b>
            {!me.recurring.length ? <span className="bk-sub">Belum ada keterangan transaksi yang muncul di minimal 3 bulan.</span> : (
              <div className="bk-table-wrap"><table className="bk-table">
                <thead><tr><th>Keterangan terbaca</th><th>Kategori</th><th>Arah</th><th className="num">Rata-rata per bulan</th><th>Muncul</th><th>Waktu</th></tr></thead>
                <tbody>{me.recurring.map((r) => <tr key={r.label + r.direction}><td>{r.label}</td><td>{(transactionCategories as any)[r.category] || r.category}</td><td>{r.direction}</td><td className="num">{fmtRp(r.monthly)}</td><td>{r.months} dari {r.of} bulan</td><td>Tgl {r.dayFrom === r.dayTo ? r.dayFrom : `${r.dayFrom} sampai ${r.dayTo}`}</td></tr>)}</tbody>
              </table></div>
            )}
            <span className="bk-sub">Dana keluar tidak termasuk pindah buku ke rekening sendiri (tabungan). Baris “perlu cek” berarti transaksi belum diklasifikasikan.</span>
          </div>
        ) : tab === "slip" ? (
          <div style={{ display: "grid", gap: 16 }}>
            {owners.map((o) => {
              const rows = salaryRows(docs, o);
              const stmt = statementSummaries(docs, o);
              return (
                <div key={o} style={{ display: "grid", gap: 8 }}>
                  <b>Slip gaji {o === "borrower" ? "pemohon" : "pasangan"}</b>
                  {!rows.length ? <span className="bk-sub">Belum ada slip gaji.</span> : (
                    <div className="bk-table-wrap"><table className="bk-table">
                      <thead><tr><th>Bulan</th><th className="num">Gaji pokok</th><th className="num">Tunjangan</th><th className="num">Bonus</th><th className="num">Potongan</th><th className="num">Gaji bersih</th><th className="num">Masuk di mutasi</th><th>Hasil</th></tr></thead>
                      <tbody>{rows.map((r) => { const st = stmt.find((s) => s.month === r.month); const match = typeof st?.salary_credits === "number" && typeof r.net === "number" ? Math.abs(st.salary_credits - r.net) <= 1000 : null; return <tr key={r.id}><td>{mLabel(r.month)}</td><td className="num">{fmtRp(r.base ?? null)}</td><td className="num">{fmtRp(r.allowances ?? null)}</td><td className="num">{fmtRp(r.bonus ?? null)}</td><td className="num">{r.deductions == null ? "—" : "−" + fmtRp(r.deductions)}</td><td className="num"><b>{fmtRp(r.net ?? null)}</b></td><td className="num">{fmtRp(st?.salary_credits ?? null)}</td><td>{match === null ? <Badge tone="grey">Belum bisa dicek</Badge> : match ? <Badge tone="green">Cocok</Badge> : <Badge tone="amber">Perlu cek</Badge>}</td></tr>; })}</tbody>
                    </table></div>
                  )}
                </div>
              );
            })}
          </div>
        ) : tab === "kerja" ? (
          <div style={{ display: "grid", gap: 16 }}>
            {owners.map((o) => {
              const rows = employmentRows(docs, o), p: any = o === "borrower" ? b : c;
              const r: any = rows.at(-1);
              const same = (a?: string, x?: string) => (!a || !x ? null : a.toLowerCase().replace(/\W/g, "").includes(x.toLowerCase().replace(/\W/g, "").slice(0, 8)));
              const lines: [string, any, any][] = r ? [["Nama perusahaan", r.employer, p.employer], ["Jabatan", r.position, null], ["Status kepegawaian", r.employee_status, p.employment], ["Mulai bekerja", r.start_date && fmtDate(r.start_date), p.employment_start && fmtDate(p.employment_start)], ["Nama karyawan", r.employee, p.name]] : [];
              return (
                <div key={o} style={{ display: "grid", gap: 8 }}>
                  <b>{o === "borrower" ? "Pemohon" : "Pasangan"}{r?.employer ? `: ${r.employer}` : ""}</b>
                  {!r ? <span className="bk-sub">Belum ada surat keterangan kerja.</span> : (
                    <div className="bk-table-wrap"><table className="bk-table">
                      <thead><tr><th>Isian</th><th>Terbaca dari dokumen</th><th>Isian di formulir</th><th className="num">Baca</th><th>Hasil</th></tr></thead>
                      <tbody>{lines.map(([k, a, x]) => { const m = same(a, x); return <tr key={k}><td>{k}</td><td>{a || "—"}</td><td>{x || "—"}</td><td className="num">{typeof r.confidence === "number" ? Math.round(r.confidence * 100) + "%" : r.source === "manual" ? "Manual" : "—"}</td><td>{m === null ? <Badge tone="grey">—</Badge> : m ? <Badge tone="green">Cocok</Badge> : <Badge tone="amber">Perlu cek</Badge>}</td></tr>; })}</tbody>
                    </table></div>
                  )}
                </div>
              );
            })}
          </div>
        ) : tab === "ktp" ? (
          (() => {
            // KTP dari OCR langkah 1; dokumen KTP yang diunggah ulang di tab Dokumen menjadi cadangan.
            const ids = owners.map((o) => identityRows(docs, o).ktp.at(-1) as any);
            const pick = (o: Owner, i: number) => { const x = ktpFromOcr(ocr, o); const d = ids[i]; return x ? { ...x, src: "OCR KTP" } : d ? { name: d.name, nik: d.nik, birth: d.birth_date, address: d.address, src: "Dokumen KTP" } : null; };
            const k0: any = pick("borrower", 0), k1: any = joint ? pick("co_borrower", 1) : null;
            const fmtB = (x?: string | null) => (x && /^\d{4}-\d{2}-\d{2}/.test(x) ? fmtDate(x) : x);
            const rows: [string, any, any][] = [["Nama", k0?.name, k1?.name], ["NIK", k0?.nik, k1?.nik], ["Tempat, tanggal lahir", [k0?.place, fmtB(k0?.birth)].filter(Boolean).join(", "), [k1?.place, fmtB(k1?.birth)].filter(Boolean).join(", ")], ["Jenis kelamin", k0?.gender, k1?.gender], ["Status perkawinan", k0?.marital, k1?.marital], ["Alamat KTP", k0?.address, k1?.address], ["Pekerjaan di KTP", k0?.job, k1?.job], ["Pendidikan (formulir)", b.education, joint ? c.education : null], ["Sumber", k0?.src, k1?.src]];
            return !k0 && !k1 ? <span className="bk-sub">Hasil OCR KTP belum ada. KTP diunggah dan dibaca di langkah 1 form pengajuan. NIK hanya ditampilkan sebagian.</span> : (
              <div className="bk-table-wrap"><table className="bk-table">
                <thead><tr><th>Isian</th><th>Pemohon</th>{joint && <th>Pasangan</th>}</tr></thead>
                <tbody>{rows.map(([k, a, x]) => <tr key={k}><td>{k}</td><td>{a || "—"}</td>{joint && <td>{x || "—"}</td>}</tr>)}</tbody>
              </table></div>
            );
          })()
        ) : (
          <div className="bk-table-wrap"><table className="bk-table">
            <thead><tr><th>Pemeriksaan</th>{joint && <th>Pemilik</th>}<th>Catatan</th><th>Hasil</th></tr></thead>
            <tbody>{checks.map((x, i) => <tr key={i} style={x.status === "mismatch" ? { background: "#fff8e6" } : undefined}><td><b>{x.label}</b></td>{joint && <td>{x.owner === "borrower" ? "Pemohon" : "Pasangan"}</td>}<td><span className="bk-sub">{x.detail}</span></td><td>{x.status === "match" ? <Badge tone="green">Cocok</Badge> : x.status === "mismatch" ? <Badge tone="amber">Perlu cek</Badge> : <Badge tone="grey">Belum bisa dicek</Badge>}</td></tr>)}</tbody>
          </table></div>
        )}
      </Card>
      <Notice>Angka bulanan dihitung dari mutasi yang dibaca dari PDF; bulan tanpa mutasi memakai ringkasan pada dokumen. Baris “perlu cek” tidak mengubah skor otomatis.</Notice>
    </div>
  );
}
function Mutations({ data, state }: { data: { owner: Owner; rows: any[] }[]; state: State }) {
  const [who, setWho] = useState(0), [mi, setMi] = useState(-1), [day, setDay] = useState(""), [flt, setFlt] = useState("all");
  const rows = data[who]?.rows.filter((r) => !r.excluded) || [];
  const months = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort();
  const month = months[mi < 0 ? months.length - 1 : Math.min(mi, months.length - 1)];
  const inMonth = rows.filter((r) => r.date.startsWith(month || "x"));
  const days = [...new Set(inMonth.map((r) => r.date))].sort();
  const shown = inMonth.filter((r) => (!day || r.date === day) && (flt === "all" || (flt === "in" ? r.direction === "credit" : flt === "out" ? r.direction === "debit" : r.category === "unknown")));
  const sumBy = (l: any[], d: string) => l.filter((r) => r.direction === d).reduce((a, r) => a + r.amount, 0);
  if (!rows.length) {
    // Sebutkan kondisinya: belum ada rekening koran, belum dibaca, atau terbaca tanpa transaksi dikenali.
    const stmts = liveDocs(state).filter((d) => d.kind === "statement");
    const runs = (state.statement_runs || []) as any[];
    const unread = stmts.filter((d) => !runs.some((r) => r.document_id === d.id)).length;
    const zero = stmts.filter((d) => { const r = runs.filter((x) => x.document_id === d.id).at(-1); return r && !(r.original || []).length; }).length;
    return <Empty title={!stmts.length ? "Belum ada rekening koran" : unread ? `${unread} rekening koran belum dibaca mutasinya` : "Mutasi tidak dikenali"}>
      {!stmts.length ? "Unggah rekening koran PDF di tab Dokumen." : unread ? "Buka tab Dokumen, lalu tekan Baca mutasi pada tiap rekening koran PDF. Unggahan baru dibaca otomatis." : `${zero} rekening koran terbaca, tetapi tidak ada baris transaksi yang dikenali. Format bank ini kemungkinan belum didukung; kirim contoh format (data disamarkan).`}
    </Empty>;
  }
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {data.length > 1 && <Pills items={data.map((d, i) => ({ key: String(i), label: d.owner === "borrower" ? "Pemohon" : "Pasangan" }))} value={String(who)} onChange={(v) => { setWho(Number(v)); setMi(-1); setDay(""); }} />}
      <div className="bk-grid c4" style={{ gridTemplateColumns: `repeat(${Math.min(6, months.length)}, minmax(0, 1fr))` }}>
        {months.slice(-6).map((m) => { const l = rows.filter((r) => r.date.startsWith(m)), chk = l.filter((r) => r.category === "unknown").length; return (
          <button key={m} type="button" className={"bk-card" + (m === month ? " selected" : "")} style={{ padding: 12, textAlign: "left", cursor: "pointer", fontSize: 12 }} onClick={() => { setMi(months.indexOf(m)); setDay(""); }}>
            <b style={{ fontSize: 13 }}>{mLabel(m)}</b><span>Masuk {fmtJt(sumBy(l, "credit"))}</span><span>Keluar {fmtJt(sumBy(l, "debit"))}</span><span style={{ color: chk ? "var(--bk-amber-700)" : "var(--bk-green-700)", fontWeight: 600 }}>{chk ? `${chk} perlu cek` : "Sesuai"}</span>
          </button>
        ); })}
      </div>
      <b>{month ? mLabel(month) : ""} · {inMonth.length} transaksi</b>
      {(() => { const dim = month ? new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate() : 0; const all = Array.from({ length: dim }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`); return <PairBars labels={all.map((d) => String(Number(d.slice(8))))} a={all.map((d) => sumBy(inMonth.filter((r) => r.date === d), "credit") / 1e6)} b={all.map((d) => sumBy(inMonth.filter((r) => r.date === d), "debit") / 1e6)} height={90} />; })()}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <Pills items={[{ key: "all", label: "Semua" }, { key: "in", label: "Masuk" }, { key: "out", label: "Keluar" }, { key: "chk", label: "Perlu cek" }]} value={flt} onChange={setFlt} />
        <select className="bk-input" style={{ width: 180, height: 36 }} aria-label="Pilih tanggal" value={day} onChange={(e) => setDay(e.target.value)}><option value="">Semua tanggal</option>{days.map((d) => <option key={d} value={d}>{fmtDate(d)}</option>)}</select>
      </div>
      <div className="bk-table-wrap" style={{ maxHeight: 420, overflowY: "auto" }}><table className="bk-table">
        <thead><tr><th>Tanggal</th><th>Teks asli di rekening koran</th><th>Terbaca sebagai</th><th className="num">Debit</th><th className="num">Kredit</th><th className="num">Saldo</th></tr></thead>
        <tbody>
          {shown.map((r) => <tr key={r.id + r.date + r.line} style={r.category === "unknown" ? { background: "#fff8e6" } : undefined}><td className="bk-mono">{fmtDate(r.date)}</td><td style={{ maxWidth: 360 }}><span style={{ fontSize: 12.5 }}>{r.original_text || r.description}</span></td><td><Badge tone={r.category === "unknown" ? "amber" : r.direction === "credit" ? "green" : "blue"}>{(transactionCategories as any)[r.category] || r.category}</Badge></td><td className="num">{r.direction === "debit" ? fmtNum(r.amount) : ""}</td><td className="num">{r.direction === "credit" ? fmtNum(r.amount) : ""}</td><td className="num">{fmtNum(r.balance ?? null)}</td></tr>)}
          {!shown.length && <tr><td colSpan={6} style={{ textAlign: "center" }}>Tidak ada transaksi untuk filter ini.</td></tr>}
        </tbody>
      </table></div>
      <span className="bk-sub"><b>{shown.length} transaksi ditampilkan</b> · Debit {fmtRp(sumBy(shown, "debit"))} · Kredit {fmtRp(sumBy(shown, "credit"))}. Kategori dikoreksi petugas di tab Dokumen.</span>
    </div>
  );
}

/* ======================= Skor ======================= */
export function ScoreTab({ leadId, state, source, act, canWrite, aff }: { leadId: string; state: State; source: any; act: Act; canWrite: boolean; aff: Aff }) {
  const m = racDashboard(state, source, today());
  const vq = useVendorChecks(leadId);
  const svc = (k: string) => vq.data?.services.find((s) => s.key === k) as any;
  const creditsQ = useQuery({ queryKey: ["v2", "snapshot", leadId, "credits-borrower"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "credits-borrower" }) });
  const ps = profileScore({ address: svc("address"), phone: svc("phone"), company: svc("company"), slikFound: !!creditsQ.data?.value, domicileSame: !!(initialEnrichment(state).borrower as any).domicile_same_as_ktp });
  const [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null), [play, setPlay] = useState(0);
  const e = initialEnrichment(state); const b: any = e.borrower;
  // Skor RAC dihitung otomatis dari profil bila belum pernah dihitung (gratis, tidak memotong token).
  const autoScored = useRef(false);
  useEffect(() => {
    if (!canWrite || autoScored.current || state.scores.length > 0) return;
    autoScored.current = true;
    act("rac-from-profile", {}).catch(() => {});
  }, [canWrite, state.scores.length, act]);
  const cas = useMemo(() => { try { const sim = simulateCreditApplications(source, today()); if (sim.available && sim.included > 0) return { counts: sim.counts, rows: [] as { creditor: string; date: string; category: string; points: number }[], raw: sim.raw as number, score: sim.score, weights: sim.weights, cutoff: sim.cutoff, rejectedAvailable: true }; } catch {} return casFromFacilities(creditsQ.data?.value?.credits || [], today()); }, [source, creditsQ.data]);
  // Credit Score mencakup skor sementara (SLIK, pengajuan kredit, rekening koran) bila skor resmi belum ada; ditandai sementara.
  const fbMap = useMemo(() => new Map(racTotalRows(state, source, creditsQ.data?.value?.credits || [], today()).map((r) => [r.key, r])), [state, source, creditsQ.data]);
  const cs = creditScore(m.rows.map((r) => ({ ...r, score: r.score ?? fbMap.get(r.key)?.score ?? null })) as any);
  const csProvisional = m.rows.some((r) => r.score === null && (fbMap.get(r.key)?.score ?? null) !== null && ["income_consistency", "dti", "slik", "recent_credit", "saving", "payment"].includes(r.key));
  const slikInd = useMemo(() => indicativeSlikScore(creditsQ.data?.value?.credits || [], today()), [creditsQ.data]);
  const row = (k: string) => cs.items.find((i) => i.key === k)!;
  const rr = (k: string) => m.rows.find((r) => r.key === k);
  async function recompute() {
    setBusy(true); setMsg(null);
    try { await act("rac-from-profile", {}); setMsg({ tone: "success", text: "Skor dihitung ulang dari data terbaru. Hitung ulang tidak memotong token." }); }
    catch (x) { setMsg({ tone: "error", text: x instanceof Error ? x.message : String(x) }); } finally { setBusy(false); }
  }
  const sc = (v: number | null | undefined) => (v === null || v === undefined ? "—" : dec(v));
  const insights: [string, string, string][] = [];
  if (row("slik").score === null) insights.push(["amber", "Skor kredit dari tunggakan belum dihitung", `Rumus SLIK masih draf (${slikDraft.version}). Kol saat ini ${source?.visible_summary?.kolektabilitas ?? "—"}, terburuk ${source?.visible_summary?.historical_worst_kol ?? "—"}: telaah manual di tab SLIK.`]);
  if (aff.dti !== null) insights.push([aff.overLimit ? "red" : "green", aff.overLimit ? "Kemampuan bayar menahan skor" : "Kemampuan bayar dalam batas", `RPC gabungan ${pct(aff.dti)}${aff.limit !== null ? ` terhadap batas ${aff.limit}%` : ""}. Skor RPC RAC ${sc(row("dti").score)}.`]);
  const low = cs.items.filter((i) => i.score !== null && i.score < 60);
  if (low.length) insights.push(["amber", "Komponen dengan skor rendah", low.map((i) => `${i.label} ${sc(i.score)}`).join(", ") + "."]);
  const missing = cs.items.filter((i) => i.score === null).map((i) => i.label);
  if (missing.length) insights.push(["blue", `${missing.length} komponen Credit Score belum terhitung`, `${missing.join(", ")}. Skor dihitung dari ${cs.coverage}% bobot yang tersedia.`]);
  if (ps.score !== null) insights.push(["green", `Profile Score ${sc(ps.score)} dari ${ps.available} poin tersedia`, `Cek yang belum ada hasilnya (identitas NIK, perusahaan, atau cek yang belum dijalankan) belum masuk penyebut.`]);
  // Skor sementara dari hasil baca rekening koran (belum terverifikasi). Tidak masuk skor resmi; tampil di samping bila skor resmi belum ada.
  const ind = useMemo(() => indicativeStatementScores(state, today(), creditsQ.data?.value?.credits || []), [state, creditsQ.data]);
  const pickB = (k: IndicativeKey) => rr(k)?.breakdown ?? ((rr(k)?.score ?? null) === null ? ind[k].breakdown : null);
  const ic: any = pickB("income_consistency"), sv: any = pickB("saving"), py: any = rr("payment")?.breakdown, dt: any = pickB("dti"), rc: any = rr("recent_credit");
  const Ind = ({ k }: { k: IndicativeKey }) => (rr(k)?.score ?? null) !== null ? null : (
    <div className="bk-total" style={{ background: "var(--bk-amber-50, #fff7e6)" }}>
      <span style={{ fontWeight: 600, display: "flex", gap: 8, alignItems: "center" }}>Skor sementara dari hasil baca <Provisional title="Dari mutasi yang dibaca otomatis: dokumen belum diverifikasi, kategori transaksi berupa saran kata kunci, rumus belum disetujui. Tidak masuk Credit Score." /></span>
      <b className={ind[k].score === null ? "na" : ind[k].score! >= 80 ? "" : ind[k].score! >= 60 ? "amber" : "red"}>{ind[k].score === null ? "Belum ada" : dec(ind[k].score)}</b>
    </div>
  );
  const scI = (k: IndicativeKey) => (rr(k)?.score ?? null) !== null ? sc(rr(k)!.score) : ind[k].score !== null ? `${sc(ind[k].score)} (sementara)` : "—";
  const IndNote = ({ k }: { k: IndicativeKey }) => (rr(k)?.score ?? null) !== null ? null : <span className="bk-sub">{ind[k].reason}{row(k).reason ? ` Skor resmi: ${row(k).reason}.` : ""}</span>;
  // Baris skor total: 14 indikator dengan data lead, skor, dan rincian sub.
  const credits = creditsQ.data?.value?.credits || [];
  const yrsWork = employmentYears(b.employment_start, today());
  const km3 = b.address_check?.distances || {};
  const kmTxt = (v: unknown) => (typeof v === "number" ? v.toLocaleString("id-ID", { maximumFractionDigits: 1 }) + " km" : "—");
  const empLabel: Record<string, string> = { permanent: "Karyawan tetap", contract: "Karyawan kontrak", business: "Pemilik usaha" };
  const info: Record<string, { data: string; subs: [string, string][] }> = {
    age: { data: m.age === null || m.age === undefined ? "—" : m.age + " tahun", subs: [["Tanggal lahir", b.birth_date ? fmtDate(b.birth_date) : "—"]] },
    occupation: {
      data: [empLabel[b.employee_type] || "", businessLabel[b.business_category] || ""].filter(Boolean).join(" · ") || "—",
      subs: [["Bidang usaha", (businessLabel[b.business_category] || "—") + " · skor " + (categoryScore("business", b.business_category) ?? "—")], ["Masa kerja", yrsWork === null ? "—" : dec(Math.max(0, Math.round(yrsWork * 10) / 10)) + " tahun · skor " + (categoryScore("tenure", yrsWork) ?? "—")], ["Status karyawan", (empLabel[b.employee_type] || "—") + " · skor " + (categoryScore("employee", b.employee_type) ?? "—")], ["Skor gabungan", "menunggu rumus yang disetujui BTN"]],
    },
    geolocation: { data: kmTxt(km3.home_to_office_km) + " (rumah ke kantor)", subs: [["Rumah ke kantor", kmTxt(km3.home_to_office_km)], ["Rumah ke proyek", kmTxt(km3.home_to_project_km)], ["Proyek ke kantor", kmTxt(km3.project_to_office_km)]] },
    education: { data: educationLabel[b.education] || "—", subs: [] },
    dependents: { data: dependentLabel[b.dependent_category] || "—", subs: [] },
    marital: { data: maritalLabel[b.marital || (state.scores.at(-1) as any)?.inputs?.marital] || "—", subs: [] },
    dual_income: { data: e.application === "joint" ? "Joint income" : "Single income", subs: [] },
    income_consistency: { data: ic?.CV !== undefined ? "CV " + pct(ic.CV * 100, 1) : "—", subs: ic?.income ? [["Penghasilan per bulan", (ic.income as number[]).map((x) => fmtJt(x)).join(" · ")], ["Koefisien variasi (CV)", pct(ic.CV * 100, 2)], ["Rata-rata pertumbuhan", pct(ic.G_avg * 100, 2)], ["Volatilitas pertumbuhan", pct(ic.sigma_growth * 100, 2)]] : [["Status", ind.income_consistency.reason]] },
    dti: { data: aff.dti === null ? "—" : "RPC " + pct(aff.dti), subs: [["RPC bank (gabungan)", pct(aff.dti)], ["Penghasilan bulanan (rekening)", fmtRp(dt?.monthly_income ?? null)], ["Cicilan jangka pendek per bulan", fmtRp(dt?.monthly_short ?? null)], ["Kewajiban jangka panjang per tahun", fmtRp(dt?.annual_long ?? null)]] },
    slik: { data: "Kol " + (source?.visible_summary?.kolektabilitas ?? "—") + ", terburuk " + (source?.visible_summary?.historical_worst_kol ?? "—"), subs: slikInd.items.map((i) => [i.org, i.note] as [string, string]) },
    recent_credit: { data: rc?.raw ? rc.raw.unsecured + " pengajuan tanpa jaminan" : "—", subs: [["Tanpa jaminan 12 bulan", String(rc?.raw?.unsecured ?? "—")], ["Berjaminan disetujui", String(rc?.raw?.secured_approved ?? "—")], ["Berjaminan ditolak", String(rc?.raw?.secured_rejected ?? "—")]] },
    saving: { data: sv?.monthly_rate !== undefined ? "MSR " + pct(sv.monthly_rate * 100) : "—", subs: sv?.savings ? [["Tabungan per bulan", (sv.savings as number[]).map((x) => fmtJt(x)).join(" · ")], ["Rasio menabung bulanan", pct(sv.monthly_rate * 100)]] : [["Status", ind.saving.reason]] },
    payment: { data: py ? py.debt_ontime + " dari " + py.debt_total + " tepat waktu" : "—", subs: [["Status", py ? "dari mutasi dengan jatuh tempo" : ind.payment.reason]] },
    digital: { data: "—", subs: [["Catatan", "Lembar bobot BTN tidak memuat pita jejak digital; belum dinilai."]] },
  };
  const racRows: RacRowView[] = racTotalRows(state, source, credits, today()).map((r) => ({ ...r, data: info[r.key]?.data ?? "—", subs: info[r.key]?.subs ?? [] }));
  const racTot = racTotal(racRows);
  const kolNum = Number(String(source?.visible_summary?.kolektabilitas ?? "").replace(/[^0-9]/g, "")) || null;
  const readiness = readinessSummary({ score1000: racTot.score1000, provisional: racTot.provisional, coverage: racTot.coverage, rows: racRows, rpc: aff.dti, limit: aff.limit, overLimit: aff.overLimit, kolNow: kolNum, income: aff.combined, existing: aff.current, maxTenor: m.age === null || m.age === undefined ? null : MAX_AGE - m.age });
  const salCfg: any = state.rules.find((r) => r.key === "saving")?.config || {};
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <ReadinessCard sum={readiness} />
      <RacScoreTable rows={racRows} />
      <Card title="Kerangka penilaian" sub="Dari data mentah menjadi skor kesiapan KPR. Angka dari data lead ini; yang belum ada ditandai “—”." action={<Button variant="secondary" size="sm" onClick={() => setPlay((x) => x + 1)}>Putar ulang animasi</Button>}>
        <div className="bk-frame" key={play}>
          <div className="bk-frame-cells">
            {([["D", "Data demografi", "#e6efff", [`Status perkawinan: ${maritalLabel[b.marital || (state.scores.at(-1) as any)?.inputs?.marital] || "—"}`, `Tanggungan: ${dependentLabel[b.dependent_category] || "—"}`, `Usia: ${m.age ?? "—"} tahun`, `Single / Dual income: ${e.application === "joint" ? "dual (joint)" : "single"}`]],
              ["K", "Data keuangan", "#e3f5ec", [`Konsistensi pendapatan: ${scI("income_consistency")}`, `RPC ${pct(aff.dti)}: skor ${scI("dti")}`, "Dari rekening koran dan slip gaji"]],
              ["S", "Data kredit (SLIK)", "#efe9ff", [`Kol saat ini: ${source?.visible_summary?.kolektabilitas ?? "—"}`, `Pengajuan kredit terbaru: ${sc(row("recent_credit").score)}`, `Skor kredit: ${sc(row("slik").score)}`]],
              ["P", "Stabilitas dan profil", "#fdf3df", [`Pekerjaan: ${sc(rr("occupation")?.score)}`, `Geolokasi: ${sc(rr("geolocation")?.score)}`, `Profile Score ${sc(ps.score)}`]],
              ["B", "Perilaku keuangan", "#fde8e8", [`Pola menabung: ${scI("saving")}`, `Perilaku bayar: ${scI("payment")}`, `Jejak digital: ${sc(rr("digital")?.score)}`]]] as [string, string, string, string[]][]).map(([k, t, bg, l], i) => (
              <div key={k} className="bk-frame-cell" style={{ background: bg, animationDelay: i * 0.12 + "s" }}><b><span className="bk-kol" style={{ background: "var(--bk-blue)", marginRight: 8 }}>{k}</span>{t}</b><ul>{l.map((x) => <li key={x}>{x}</li>)}</ul></div>
            ))}
          </div>
          <div style={{ display: "grid", justifyItems: "center", gap: 6 }}><div className="bk-frame-ai">AI</div><span className="bk-sub">SiapKPR Risk Assessment</span></div>
          <div className="bk-card soft" style={{ animation: "bk-pop .6s .9s ease both" }}>
            <span className="bk-eyebrow">Hasil</span>
            <Kv items={[["Credit Score", `${sc(cs.score)} · ${scoreLabel(cs.score)}`], ["Profile Score", `${sc(ps.score)} · ${scoreLabel(ps.score)}`], ["RPC gabungan", pct(aff.dti)], ["Cakupan Credit Score", cs.coverage + "%"]]} />
          </div>
        </div>
      </Card>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Grid cols={2}>
        <Card title="Credit Score" sub="Dari BI Checking (SLIK) dan rekening koran" action={<span style={{ display: "flex", gap: 6, alignItems: "center" }}><Badge tone={cs.score === null ? "grey" : toneFor(cs.score)}>{scoreLabel(cs.score)}</Badge>{csProvisional && <Badge tone="amber">termasuk sementara</Badge>}<Provisional title={`Batas label sementara: Baik >= 80, Cukup >= 60. Bobot dinormalisasi ke komponen yang sudah terhitung (cakupan ${cs.coverage}%).`} /></span>}>
          <div><b className="bk-mono" style={{ fontSize: 48, color: cs.score === null ? "var(--bk-muted)" : "var(--bk-green)" }}>{sc(cs.score)}</b> <span className="bk-sub">/ 100 · cakupan {cs.coverage}%</span></div>
          <Meter label="" value={cs.score} tone={cs.score === null ? undefined : toneFor(cs.score)} />
          <Kv items={cs.items.map((i) => [`${i.label}, bobot ${String(i.weight).replace(".", ",")}`, sc(i.score)])} />
        </Card>
        <Card title="Profile Score" sub="Hanya dari hasil verifikasi data" action={<Badge tone={ps.score === null ? "grey" : toneFor(ps.score)}>{scoreLabel(ps.score)}</Badge>}>
          <div><b className="bk-mono" style={{ fontSize: 48, color: ps.score === null ? "var(--bk-muted)" : "var(--bk-green)" }}>{sc(ps.score)}</b> <span className="bk-sub">/ 100</span></div>
          <Meter label="" value={ps.score} tone={ps.score === null ? undefined : toneFor(ps.score)} />
          <Kv items={[...ps.items.map((i) => [`${i.label}, bobot ${i.weight}`, i.points === null ? "belum ada" : `${i.points} poin`] as [string, string]), ["Poin diperoleh", `${ps.earned} dari ${ps.available}`]]} />
        </Card>
      </Grid>
      <Card title="Insight" sub="Ringkasan otomatis dari angka di halaman ini, diperbarui setiap data lead berubah" action={canWrite ? <Button variant="secondary" size="sm" disabled={busy} onClick={recompute}><RefreshCw size={14} /> {busy ? "Menghitung…" : "Hitung ulang skor"}</Button> : undefined}>
        <ul className="bk-list">{insights.map(([tone, t, d]) => <li key={t} style={{ alignItems: "flex-start" }}><i className={"bk-dot sm " + tone} style={{ marginTop: 6 }} /><span className="grow"><b>{t}</b><small style={{ fontSize: 12.5 }}>{d}</small></span></li>)}</ul>
        <span className="bk-sub">Disusun dari aturan tetap atas angka di halaman ini sebagai pendukung analisis. Keputusan kredit tetap di bank.</span>
      </Card>
      <div><h3 style={{ margin: 0 }}>Credit Score</h3><span className="bk-sub">Dihitung otomatis setelah BI Checking selesai dan rekening koran terverifikasi.</span></div>
      <Grid cols={2}>
        <Card title="Skor kredit dari tunggakan" sub="Penalti per tunggakan, dijumlahkan, lalu dikurangkan dari 100">
          <div className="bk-formula">{`Skor = ${slikDraft.formula}\nP = S + R + (2 − T)/2 + log(1 + A)`}</div>
          {slikInd.score !== null && (
            <div className="bk-total" style={{ background: "var(--bk-amber-50, #fff7e6)" }}>
              <span style={{ fontWeight: 600, display: "flex", gap: 8, alignItems: "center" }}>Skor sementara dari data fasilitas <Provisional title="Rumus resmi masih draf. Skor ini memakai penalti kol saat ini dan kol terburuk sebagai asumsi kerja, tidak masuk Credit Score resmi. TODO: ganti dengan rumus BTN." /></span>
              <b className={slikInd.score >= 80 ? "" : slikInd.score >= 60 ? "amber" : "red"}>{dec(slikInd.score)}</b>
            </div>
          )}
          {slikInd.items.filter((i) => i.penalty > 0).map((i) => <span key={i.org + i.note} className="bk-sub">{i.org}: {i.note}</span>)}
          <Notice tone="warn">Rumus resmi belum final ({slikDraft.version}): {slikDraft.missing.join("; ")}. Angka di atas hanya perkiraan sementara.</Notice>
          <Total label="Skor kredit" value={row("slik").score} />
        </Card>
        <Card title="Credit Application Score" sub="Pengajuan kredit 12 bulan terakhir dari data SLIK" action={row("recent_credit").score === null ? <Provisional title="Dihitung dari daftar fasilitas SLIK: jenis agunan ditebak dari jenis kredit dan nama kreditur, pengajuan ditolak tidak tercatat, bobot dari simulasi. TODO: ganti dengan data agunan dan bobot resmi BTN." /> : undefined}>
          <Kv items={[["Tanpa agunan, disetujui atau ditolak (U)", String(cas.counts.unsecured)], ["Beragunan, disetujui (reward)", String(cas.counts.secured_approved)], ["Beragunan, ditolak (penalti)", cas.rejectedAvailable ? String(cas.counts.secured_rejected) : "tidak tercatat di sumber (0)"]]} />
          <div className="bk-formula">Credit Application Score = 100 − U_penalty − S_penalty + S_reward</div>
          <div className="bk-formula">{`= 100 − ${cas.counts.unsecured}×${cas.weights.unsecured_penalty} − ${cas.counts.secured_rejected}×${cas.weights.rejection_penalty} + ${cas.counts.secured_approved}×${cas.weights.approval_reward} = ${cas.raw}`}</div>
          {cas.rows.length === 0 && <span className="bk-sub">Tidak ada pengajuan yang tercatat dalam 12 bulan terakhir ({fmtDate(cas.cutoff)} sampai hari ini).</span>}
          <Total label="Credit Application Score" value={row("recent_credit").score ?? cas.score} />
          {row("recent_credit").score === null && cas.score !== null && <span className="bk-sub">Skor sementara. Skor resmi: {row("recent_credit").reason}.</span>}
        </Card>
        <Card title="Konsistensi pendapatan" sub="Dari penghasilan 6 bulan rekening koran">
          {ic?.income ? <Bars labels={(ic.months as string[]).map(mShort)} values={(ic.income as number[]).map((x) => Math.round(x / 1e5) / 10)} /> : <span className="bk-sub">{row("income_consistency").reason}</span>}
          <Kv items={[["Koefisien variasi (CV)", pct(ic ? ic.CV * 100 : null, 2)], ["Rata-rata pertumbuhan bulanan", pct(ic ? ic.G_avg * 100 : null, 2)], ["Volatilitas pertumbuhan", pct(ic ? ic.sigma_growth * 100 : null, 2)], ["Prediktabilitas bonus B", ic ? String(ic.B) : "—"]]} />
          <div className="bk-formula">{"S = 100 − CV×50 + G×15 − σ×15 + B×20"}</div>
          <Total label="Konsistensi pendapatan" value={row("income_consistency").score} />
          <Ind k="income_consistency" /><IndNote k="income_consistency" />
        </Card>
        <Card title="Skor RPC" sub="Dari cicilan dan penghasilan">
          <Kv items={[["Penghasilan bulanan (rekening)", fmtRp(dt?.monthly_income ?? null)], ["Cicilan jangka pendek per bulan", fmtRp(dt?.monthly_short ?? null)], ["Kewajiban jangka panjang per tahun", fmtRp(dt?.annual_long ?? null)], ["Penghasilan dasar + ½ bonus per tahun", dt ? fmtRp(dt.annual_base + 0.5 * dt.annual_bonus) : "—"]]} />
          <div className="bk-formula">{"Skor RPC = max(0, 100 × (1 − (0,4×LT + 0,6×ST + penalti) / 0,5))"}</div>
          <span className="bk-sub">Berbeda dari RPC bank {pct(aff.dti)}: skor ini memberi bobot lebih ke cicilan jangka pendek.</span>
          <Total label="Skor RPC" value={row("dti").score} />
          <Ind k="dti" /><IndNote k="dti" />
        </Card>
        <Card title="Pola menabung" sub="Dari tabungan 6 bulan rekening koran">
          {sv?.savings ? <Bars labels={(sv.months as string[]).map(mShort)} values={(sv.savings as number[]).map((x) => Math.round(x / 1e5) / 10)} /> : <span className="bk-sub">{row("saving").reason}</span>}
          <Kv items={[["Rasio menabung bulanan (MSR)", pct(sv ? sv.monthly_rate * 100 : null)], ["Rasio tabungan bonus (BSR)", pct(sv ? sv.bonus_rate * 100 : null)], ["Konsistensi menabung C", dec(sv?.consistency)]]} />
          <div className="bk-formula">{"Skor = 40×MSR/MSRmax + 20×BSR/BSRmax + 40×C/100"}</div>
          <Total label="Pola menabung" value={row("saving").score} />
          <Ind k="saving" /><IndNote k="saving" />
        </Card>
        <Card title="Perilaku pembayaran" sub="Dari mutasi rekening dengan jatuh tempo terverifikasi">
          <Kv items={[["Pembayaran utang tepat waktu", py ? `${py.debt_ontime} dari ${py.debt_total}` : "—"], ["Pembayaran non-utang tepat waktu", py ? `${py.other_ontime} dari ${py.other_total}` : "—"], ["Belanja harian pakai kartu kredit", py ? `${fmtJt(py.card_expenses)} dari ${fmtJt(py.expenses)}` : "—"], ["Pembayaran kartu hanya minimum", py ? `${py.minimum_card} dari ${py.card_total}` : "—"]]} />
          <div className="bk-formula">{"Skor = 50×utang tepat + 50×non-utang tepat − 40×porsi kartu − 60×porsi minimum"}</div>
          <Total label="Perilaku pembayaran" value={row("payment").score} />
          <Ind k="payment" /><IndNote k="payment" />
        </Card>
      </Grid>
      <div><h3 style={{ margin: 0 }}>Profile Score</h3><span className="bk-sub">Dihitung otomatis dari hasil verifikasi data setiap lead.</span></div>
      <Grid cols={2}>
        <Card title="Poin per pemeriksaan" sub="Nilai awal bobot, total 90 poin (cek platform pinjaman dihapus; pengajuan kredit dibaca dari SLIK)" flush>
          <div className="bk-table-wrap"><table className="bk-table">
            <thead><tr><th>Pemeriksaan</th><th>Hasil</th><th className="num">Bobot</th><th className="num">Poin</th></tr></thead>
            <tbody>{ps.items.map((i) => <tr key={i.key}><td><b>{i.label}</b><small className="bk-sub" style={{ display: "block" }}>{i.rule}</small></td><td><span className="bk-sub">{i.result}</span></td><td className="num">{i.weight}</td><td className="num"><b>{i.points === null ? "belum ada" : `${i.points} poin`}</b></td></tr>)}</tbody>
          </table></div>
          <div style={{ padding: "0 20px 20px", display: "grid", gap: 10 }}>
            <div className="bk-formula">{`Profile Score = poin diperoleh / poin tersedia × 100 = ${ps.earned} / ${ps.available || "—"} × 100 = ${sc(ps.score)}`}</div>
            <span className="bk-sub">Cek yang belum ada hasilnya tidak dihitung; bobotnya masuk setelah hasil tersedia. Poin platform memakai jumlah segmen platform dengan pengajuan 30 hari (sementara).</span>
            <Total label="Profile Score" value={ps.score} />
          </div>
        </Card>
        <Card title="Parameter skor" sub="Parameter diubah administrator di Aturan & pengaturan">
          <Kv items={[["α (faktor penggandaan tunggakan)", "1,1 (draf)"], ["Maksimum tabungan bulanan (MSRmax)", salCfg.msr_max != null ? pct(Number(salCfg.msr_max) * 100, 0) : "belum diatur"], ["Maksimum tabungan bonus (BSRmax)", salCfg.bsr_max != null ? pct(Number(salCfg.bsr_max) * 100, 0) : "belum diatur"], ["Bobot aplikasi kredit (tanpa jaminan, ditolak, disetujui)", "−5, −3, +2"], ...cs.items.map((i) => [`Bobot ${i.label.toLowerCase()}`, String(i.weight).replace(".", ",")] as [string, string]), ["Batas label Baik dan Cukup", "80 dan 60 (sementara)"], ["Pengurang per platform pinjaman", "1 poin"]]} />
          <Button variant="secondary" size="sm" href="/operations/settings">Ubah di Pengaturan</Button>
        </Card>
      </Grid>
    </div>
  );
}

/* ======================= RAC scoring ======================= */
const groupOf = (k: string) => (statementIndicators.some(([x]) => x === k) ? "Rekening koran" : k === "slik" ? "Riwayat kredit" : "Profil dan perilaku");
export function RacTab({ leadId, state, source, card }: { leadId: string; state: State; source: any; card: { partial: number | null; coverage: number; official: number | null; indicative: number | null } }) {
  const mOfficial = racDashboard(state, source, today());
  // Semua indikator dihitung langsung: skor resmi bila ada, selain itu pratinjau profil atau skor sementara (tanpa menunggu tinjauan aturan).
  const creditsQ = useQuery({ queryKey: ["v2", "snapshot", leadId, "credits-borrower"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "credits-borrower" }) });
  const fb = new Map(racTotalRows(state, source, creditsQ.data?.value?.credits || [], today()).map((r) => [r.key, r]));
  const m = { ...mOfficial, rows: mOfficial.rows.map((r) => { const f = fb.get(r.key); const score = r.score ?? f?.score ?? null; return { ...r, score, contribution: score === null ? null : (score * r.weight) / 100, fbSource: r.score === null ? f?.source ?? null : null }; }), calculated: [...fb.values()].filter((r) => r.score !== null).length };
  const tot = racTotal([...fb.values()]);
  const order = ["income_consistency", "dti", "saving", "payment", "slik", "occupation", "recent_credit", "education", "digital", "age", "geolocation", "dependents", "dual_income", "marital"];
  const rows = [...m.rows].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Grid cols={2}>
        <Card title="Skor parsial" sub={`${m.calculated} dari 14 indikator terhitung`}>
          <div><b className="bk-mono" style={{ fontSize: 56, color: "var(--bk-blue)" }}>{tot.points === null ? "—" : dec(tot.points)}</b> <span className="bk-sub">dari maks {fmtNum(tot.weightScored)} (cakupan {tot.coverage}%)</span></div>
          <div><b className="bk-mono" style={{ fontSize: 30 }}>{tot.score1000 === null ? "—" : tot.score1000.toLocaleString("id-ID")}</b> <span className="bk-sub">skor total dari 1.000{tot.provisional ? " · sebagian sementara" : ""}</span></div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {card.official !== null ? <Badge tone="green">Skor resmi {dec(card.official)}</Badge> : <Badge tone="amber">Skor resmi belum tersedia</Badge>}
            {card.indicative !== null && <Badge tone="blue">Indikatif {dec(card.indicative)}</Badge>}
            <Badge tone="grey">Model {state.model_status === "published" ? "diterbitkan" : "draf"}</Badge>
          </div>
        </Card>
        <Card title="Kontribusi tiap indikator" sub="Poin didapat dari bobot maksimum">
          {rows.map((r) => <Meter key={r.key} label={r.label} value={r.contribution ?? 0} max={r.weight} right={`${dec(r.contribution ?? 0, 2)} / ${String(r.weight).replace(".", ",")}`} />)}
        </Card>
      </Grid>
      <Card title="Rincian 14 indikator" sub={`Dikelompokkan sesuai bobot: rekening koran ${fmtNum(m.weights.bank)}%, riwayat kredit ${fmtNum(m.weights.slik)}%, profil dan perilaku ${fmtNum(m.weights.other)}%`} flush>
        <div className="bk-table-wrap"><table className="bk-table">
          <thead><tr><th>No.</th><th>Indikator</th><th>Kelompok</th><th className="num">Bobot</th><th style={{ width: "26%" }}>Skor</th><th className="num">Kontribusi</th><th>Aturan</th></tr></thead>
          <tbody>{rows.map((r, i) => {
            const rule = state.rules.find((x) => x.key === r.key);
            return (
              <tr key={r.key} title={r.reason}>
                <td>{i + 1}</td><td><b>{r.label}</b></td><td>{groupOf(r.key)}</td><td className="num">{String(r.weight).replace(".", ",")}%</td>
                <td>{r.score === null ? <span className="bk-sub">Belum ada data: {r.reason.slice(0, 60)}</span> : <div style={{ display: "grid", gridTemplateColumns: "1fr 40px", gap: 8, alignItems: "center" }}><Progress value={r.score} tone={toneFor(r.score)} /><b>{Math.round(r.score)}</b></div>}</td>
                <td className="num">{r.contribution === null ? "—" : dec(r.contribution, 2)}</td>
                <td>{!rule?.enabled ? <Badge tone="grey">Nonaktif</Badge> : <Badge tone="green">Terverifikasi</Badge>}{(r as any).fbSource && <small className="bk-sub" style={{ display: "block" }}>{(r as any).fbSource === "pratinjau" ? "dari profil" : "sementara"}</small>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      </Card>
      <Notice tone="warn">SLIK memakai draf rumus yang belum final. Indikator yang belum terhitung tidak diisi nol dan tidak ada bobot yang dinormalisasi ulang secara diam-diam pada skor parsial.</Notice>
    </div>
  );
}

/* ======================= Simulasi ======================= */
type SimSaved = { plafon: number; tenor: number; rate: number; main: number | null; spouse: number | null; extra: number | null; pm: number; ps: number; pe: number; kpr: number | null; paid: string[]; at?: string };
/** Simulasi: parameter KPR (plafon, tenor, bunga), penghasilan dan % pengakuan bank, serta fasilitas yang disimulasikan lunas, semuanya saling mempengaruhi kartu hasil. Bisa disimpan ke lead. */
export function SimulationTab({ leadId, state, aff, age, act, canWrite }: { leadId: string; state: State; aff: Aff; age: number | null; act: (action: string, data: any) => Promise<any>; canWrite: boolean }) {
  const e: any = initialEnrichment(state), p: any = e.property;
  const saved: SimSaved | undefined = (state as any).simulation;
  const joint = e.application === "joint";
  const maxTenor = age !== null ? Math.max(1, Math.min(30, MAX_AGE - age)) : 30;
  const startPlafon = p.kpr ?? (p.price ? p.price - (p.target ?? 0) : null);
  const [plafon, setPlafon] = useState<number>(saved?.plafon ?? (startPlafon ? Math.round(startPlafon / 1e6) : 300));
  const [tenor, setTenor] = useState<number>(Math.min(maxTenor, saved?.tenor ?? (p.tenor_years || maxTenor)));
  const [rate, setRate] = useState<number>(saved?.rate ?? 7);
  const [main, setMain] = useState<number | null>(saved ? saved.main : e.borrower.salary ?? null);
  const [spouse, setSpouse] = useState<number | null>(saved ? saved.spouse : joint ? e.co_borrower.salary ?? null : null);
  const [extra, setExtra] = useState<number | null>(saved ? saved.extra : e.borrower.additional ?? null);
  const [pm, setPm] = useState(saved?.pm ?? 100), [ps, setPs] = useState(saved?.ps ?? 100), [pe, setPe] = useState(saved?.pe ?? 100);
  const [kprManual, setKprManual] = useState<number | null>(saved?.kpr ?? null);
  const [paid, setPaid] = useState<Set<string>>(new Set(saved?.paid || []));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const creditsQ = useQuery({ queryKey: ["v2", "snapshot", leadId, "credits-borrower"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "credits-borrower" }) });
  const list = useMemo(() => slikFacilities(creditsQ.data?.value?.credits || [], today()).filter((f) => f.active), [creditsQ.data]);
  const limit = aff.limit;
  const recognized = (main ?? 0) * pm / 100 + (spouse ?? 0) * ps / 100 + (extra ?? 0) * pe / 100;
  const income = recognized > 0 ? recognized : aff.combined;
  const keep = list.filter((f) => !paid.has(f.id)).reduce((a, f) => a + (f.cicilan ?? 0), 0);
  const released = list.filter((f) => paid.has(f.id)).reduce((a, f) => a + (f.cicilan ?? 0), 0);
  const exist = list.length ? keep : aff.current ?? 0;
  const instSim = annuity(plafon * 1e6, tenor, rate);
  const inst = kprManual ?? instSim, total = inst + exist;
  const dti = income ? (total / income) * 100 : null;
  const over = dti !== null && limit !== null ? dti > limit : null;
  const maxInst = income && limit !== null ? (income * limit) / 100 : null;
  const curve = income ? Array.from({ length: Math.max(2, maxTenor - 4) }, (_, i) => i + 5).filter((t) => t <= maxTenor).map((t) => ({ tenor: t, dti: ((annuity(plafon * 1e6, t, rate) + exist) / income) * 100 })) : [];
  const slider = (label: string, shown: string, value: number, set: (n: number) => void, min: number, max: number, step: number, lo: string, hi: string) => (
    <div style={{ display: "grid", gap: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}><b>{label}</b><b style={{ color: "var(--bk-blue)", fontSize: 18 }}>{shown}</b></div>
      <input type="range" className="bk-range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(x) => { set(Number(x.target.value)); setKprManual(null); }} />
      <div style={{ display: "flex", justifyContent: "space-between" }} className="bk-sub"><span>{lo}</span><span>{hi}</span></div>
    </div>
  );
  const pctBox = (v: number, set: (n: number) => void, label: string) => <input className="bk-input mono" style={{ width: 70 }} type="number" min={0} max={100} aria-label={label} value={v} onChange={(x) => set(Math.max(0, Math.min(100, Number(x.target.value) || 0)))} />;
  const field = (label: string, v: number | null, set: (n: number | null) => void, p?: number, setP?: (n: number) => void) => (
    <label style={{ display: "grid", gap: 4 }}><span className="bk-sub">{label}</span><span style={{ display: "flex", gap: 8, alignItems: "center" }}><MoneyInput value={v} onChange={set} aria-label={label} />{setP && <>{pctBox(p!, setP, label + " persen pengakuan bank")}<span className="bk-sub">%</span></>}</span></label>
  );
  async function save() {
    setBusy(true); setMsg(null);
    try { await act("simulation-save", { plafon, tenor, rate, main, spouse, extra, pm, ps, pe, kpr: kprManual, paid: [...paid] }); setMsg({ tone: "success", text: "Simulasi disimpan di lead ini." }); }
    catch (x) { setMsg({ tone: "error", text: x instanceof Error ? x.message : String(x) }); } finally { setBusy(false); }
  }
  return (
    <div className="bk-grid bk-sim">
      <Busy on={busy} fixed label="Menyimpan simulasi…" />
      <Card title="Parameter simulasi" sub="Ubah untuk melihat dampak ke beban cicilan. Hasil bisa disimpan di lead ini. Tidak memotong token.">
        {slider("Plafon KPR", `Rp ${fmtNum(plafon)} jt`, plafon, setPlafon, 50, Math.max(1000, plafon), 5, "Rp 50 jt", `Rp ${fmtNum(Math.max(1000, plafon))} jt`)}
        {slider("Tenor", `${tenor} tahun`, tenor, setTenor, 1, maxTenor, 1, "1 tahun", `${maxTenor} tahun`)}
        {slider("Suku bunga (asumsi)", `${dec(rate)}% per tahun`, rate, setRate, 3, 15, 0.1, "3%", "15%")}
        <span className="bk-sub" style={{ borderTop: "1px solid var(--bk-line)", paddingTop: 12 }}>
          Penghasilan diakui {fmtJt(income)} dan cicilan berjalan {fmtJt(exist)} mengikuti kartu Simulasi RPC di bawah (awalnya dari formulir dan SLIK). Tenor maksimum {maxTenor} tahun{age !== null ? ` (s.d. usia ${MAX_AGE})` : ""} <Provisional title={`Batas usia akhir tenor ${MAX_AGE} tahun adalah nilai sementara. TODO: ganti dengan aturan BTN.`} />. Suku bunga adalah asumsi, bukan penawaran.
        </span>
        {canWrite && <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><Button onClick={save} disabled={busy}>Simpan simulasi</Button>{saved?.at && <span className="bk-sub">Tersimpan {fmtDate(saved.at)}</span>}</div>}
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      </Card>
      <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
        <Grid cols={3}>
          <div className="bk-stat ink"><span className="bk-eyebrow">Cicilan KPR</span><b>{fmtJt(inst)}</b><span>{kprManual !== null ? "diubah manual" : "per bulan"}</span></div>
          <div className="bk-stat ink"><span className="bk-eyebrow">Total cicilan</span><b>{fmtJt(total)}</b><span>dengan cicilan berjalan {fmtJt(exist)}{released > 0 ? ` (setelah lunas ${fmtJt(released)})` : ""}</span></div>
          <div className="bk-stat"><span className="bk-eyebrow">Plafon maksimum</span><b>{income && limit !== null ? `Rp ${fmtNum(Math.floor(maxPlafon(income, exist, limit, tenor, rate) / 1e6))} jt` : "—"}</b><span>{limit !== null ? `agar RPC maksimal ${limit}%` : "batas RPC bank belum diatur"}</span></div>
        </Grid>
        <div className={"bk-stat " + (over === null ? "ink" : over ? "red" : "green")}><span className="bk-eyebrow">Beban terhadap penghasilan</span><b>{dti === null ? "—" : pct(dti, 0)}</b><span>{dti === null ? "Penghasilan belum diisi di formulir" : limit === null ? "Batas RPC bank belum diatur" : over ? `Di atas batas bank ${limit}%` : `Di bawah batas bank ${limit}%`}{maxInst !== null ? ` · angsuran maksimum ${fmtJt(maxInst)}` : ""}</span></div>
        <Card title="Beban cicilan menurut tenor" sub={`Dengan plafon dan suku bunga terpilih.${limit !== null ? ` Garis putus-putus adalah batas bank ${limit}%.` : ""}`}>
          {curve.length >= 2 ? <TenorCurve points={curve} limit={limit} pick={tenor} /> : <Empty title="Butuh penghasilan">Isi penghasilan di langkah 4 form.</Empty>}
        </Card>
        <Card title="Simulasi RPC (pelunasan dan penghasilan)" sub="Awal diisi dari data wizard. Centang fasilitas yang disimulasikan lunas. Hasilnya ikut mengubah kartu di atas.">
          <div style={{ display: "grid", gap: 16 }}>
            <div className="bk-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
              {field("Pendapatan utama dan % pengakuan bank", main, setMain, pm, setPm)}
              <div style={{ display: "grid", gap: 4 }}>
                {field("Perkiraan cicilan KPR yang diajukan", Math.round(inst), (v) => setKprManual(v))}
                {kprManual !== null && <button type="button" className="bk-sub" style={{ justifySelf: "start", background: "none", border: 0, padding: 0, color: "var(--bk-blue)", cursor: "pointer" }} onClick={() => setKprManual(null)}>Ikuti hasil simulasi plafon dan tenor ({fmtJt(instSim)})</button>}
              </div>
              {joint && field("Pendapatan pasangan dan % pengakuan bank", spouse, setSpouse, ps, setPs)}
              {field("Pendapatan tambahan dan % pengakuan bank", extra, setExtra, pe, setPe)}
            </div>
            <div className="bk-table-wrap"><table className="bk-table">
              <thead><tr><th>Simulasi lunas</th><th>Kreditur</th><th>Jenis</th><th className="num">Baki debit</th><th className="num">Cicilan</th></tr></thead>
              <tbody>{list.length ? list.map((f) => <tr key={f.id}>
                <td><input type="checkbox" aria-label={"Simulasi lunas " + f.org} checked={paid.has(f.id)} onChange={() => setPaid((s) => { const n = new Set(s); n.has(f.id) ? n.delete(f.id) : n.add(f.id); return n; })} /></td>
                <td>{f.org}</td><td>{f.type}</td><td className="num">{fmtRp(f.baki)}</td><td className="num">{fmtRp(f.cicilan)}</td></tr>) : <tr><td colSpan={5} className="bk-sub">{creditsQ.isLoading ? "Memuat fasilitas…" : "Tidak ada fasilitas aktif dari BI Checking."}</td></tr>}</tbody>
            </table></div>
          </div>
        </Card>
        <Card title="Sensitivitas suku bunga" flush>
          <div className="bk-table-wrap"><table className="bk-table">
            <thead><tr><th>Suku bunga</th><th className="num">Cicilan KPR</th><th className="num">Beban terhadap penghasilan</th></tr></thead>
            <tbody>{[0, 1, 2].map((k) => { const r = rate + k, ii = annuity(plafon * 1e6, tenor, r), d = income ? ((ii + exist) / income) * 100 : null; return <tr key={k}><td><b>{dec(r)}%{k ? ` (+${k})` : ""}</b></td><td className="num">{fmtJt(ii)}</td><td className="num" style={{ color: d !== null && limit !== null && d > limit ? "var(--bk-red)" : undefined }}>{d === null ? "—" : pct(d, 0)}</td></tr>; })}</tbody>
          </table></div>
        </Card>
      </div>
    </div>
  );
}
/** TODO: usia akhir tenor sementara sampai BTN menetapkan aturan. */
export const MAX_AGE = 55;
