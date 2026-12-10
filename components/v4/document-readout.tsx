"use client";
import { useState } from "react";
import type { State } from "@/lib/v4/engine";
import { crossChecks, employmentRows, identityRows, salaryRows, statementSummaries, type Owner } from "@/lib/v4/document-readout";
import { racWeights, sensitive } from "@/lib/v4/rac";
import { rupiah } from "@/lib/utils";

const rp = (v?: number | null) => (typeof v === "number" ? rupiah(v) : "—");
const statusText: Record<string, string> = { verified: "Terverifikasi", pending: "Menunggu verifikasi", uploaded: "Diunggah", rejected: "Ditolak" };
const src = (s?: string, c?: number) => (s === "ocr" ? `OCR SkorPintar${typeof c === "number" ? " " + Math.round(c * 100) + "%" : ""}` : s === "pdf_text" ? `Teks PDF${typeof c === "number" ? " " + Math.round(c * 100) + "%" : ""}` : s === "manual" ? "Input manual" : "—");
const checkText = { match: "Sesuai", mismatch: "Tidak sesuai", unknown: "Belum bisa dicek" } as const;

/** Hasil baca dokumen dalam tabel. Isi dari data yang sudah dibaca atau diisi, bukan dari OCR baru. */
export function DocumentReadout({ state }: { state: State }) {
  const [owner, setOwner] = useState<Owner>("borrower");
  const docs = state.financial_documents || [];
  const profile: any = state.profiles.find((p) => p.owner === owner) || (state.enrichment as any)?.data?.[owner];
  const name = profile?.name || profile?.full_name || profile?.borrower_name;
  const jobs = employmentRows(docs, owner), ids = identityRows(docs, owner);
  const salary = salaryRows(docs, owner), stmt = statementSummaries(docs, owner), checks = crossChecks(docs, owner, name, { birth_date: profile?.birth_date || profile?.manual_birth_date, dependent_category: profile?.dependent_category });
  return (
    <section className="ws-panel" aria-label="Hasil baca dokumen">
      <h3>Hasil baca dokumen</h3>
      <p className="ws-muted">Data dari dokumen yang diunggah. Angka yang belum terverifikasi ditandai statusnya.</p>
      <label>Pemohon
        <select value={owner} onChange={(e) => setOwner(e.target.value as Owner)}>
          <option value="borrower">Debitur</option>
          <option value="co_borrower">Pasangan / co-debitur</option>
        </select>
      </label>
      <h4>Slip gaji</h4>
      {salary.length === 0 ? <p className="ws-muted">Belum ada slip gaji.</p> : (
        <div className="v4-table"><table>
          <thead><tr><th>Bulan</th><th>Karyawan</th><th>Pemberi kerja</th><th>Pokok</th><th>Tunjangan</th><th>Bonus</th><th>Potongan</th><th>Bersih</th><th>Status</th></tr></thead>
          <tbody>{salary.map((s) => <tr key={s.id}><td>{s.month}</td><td>{s.employee || "—"}</td><td>{s.employer || "—"}</td><td>{rp(s.base)}</td><td>{rp(s.allowances)}</td><td>{rp(s.bonus)}</td><td>{rp(s.deductions)}</td><td>{rp(s.net)}</td><td>{statusText[s.status] || s.status}</td></tr>)}</tbody>
        </table></div>
      )}
      <h4>Rekening koran</h4>
      {stmt.length === 0 ? <p className="ws-muted">Belum ada rekening koran.</p> : (
        <div className="v4-table"><table>
          <thead><tr><th>Bulan</th><th>Bank</th><th>Rek.</th><th>Saldo awal</th><th>Masuk</th><th>Keluar</th><th>Saldo akhir</th><th>Kredit gaji</th><th>Tabungan</th><th>Cicilan</th><th>Saldo</th><th>Status</th></tr></thead>
          <tbody>{stmt.map((s) => <tr key={s.id}><td>{s.month}</td><td>{s.bank || "—"}</td><td>{s.last4 ? "••" + s.last4 : "—"}</td><td>{rp(s.opening)}</td><td>{rp(s.incoming)}</td><td>{rp(s.outgoing)}</td><td>{rp(s.closing)}</td><td>{rp(s.salary_credits)}</td><td>{rp(s.savings)}</td><td>{rp(s.debt)}</td><td>{s.balanced === null ? "Belum lengkap" : s.balanced ? "Seimbang" : "Tidak seimbang"}</td><td>{statusText[s.status] || s.status}</td></tr>)}</tbody>
        </table></div>
      )}
      <h4>Surat keterangan kerja</h4>
      {jobs.length === 0 ? <p className="ws-muted">Belum ada surat keterangan kerja.</p> : (
        <div className="v4-table"><table>
          <thead><tr><th>Karyawan</th><th>Pemberi kerja</th><th>Jabatan</th><th>Status</th><th>Mulai kerja</th><th>Sumber</th><th>Verifikasi</th></tr></thead>
          <tbody>{jobs.map((j) => <tr key={j.id}><td>{j.employee || "—"}</td><td>{j.employer || "—"}</td><td>{j.position || "—"}</td><td>{j.employee_status || "—"}</td><td>{j.start_date || "—"}</td><td>{src(j.source, j.confidence)}</td><td>{statusText[j.status] || j.status}</td></tr>)}</tbody>
        </table></div>
      )}
      <h4>KTP dan Kartu Keluarga</h4>
      {ids.ktp.length + ids.kk.length === 0 ? <p className="ws-muted">Belum ada KTP atau KK.</p> : (
        <div className="v4-table"><table>
          <thead><tr><th>Dokumen</th><th>Nama / kepala keluarga</th><th>Nomor (sebagian)</th><th>Tanggal lahir / anggota</th><th>Alamat</th><th>Sumber</th><th>Verifikasi</th></tr></thead>
          <tbody>
            {ids.ktp.map((k) => <tr key={k.id}><td>KTP</td><td>{k.name || "—"}</td><td>{k.nik || "—"}</td><td>{k.birth_date || "—"}</td><td>{k.address || "—"}</td><td>{src(k.source, k.confidence)}</td><td>{statusText[k.status] || k.status}</td></tr>)}
            {ids.kk.map((k) => <tr key={k.id}><td>KK</td><td>{k.head || "—"}</td><td>{k.number || "—"}</td><td>{k.members ?? "—"} anggota</td><td>—</td><td>{src(k.source, k.confidence)}</td><td>{statusText[k.status] || k.status}</td></tr>)}
          </tbody>
        </table></div>
      )}
      <h4>Kecocokan antar dokumen</h4>
      <ul className="doc-checks">
        {checks.map((c) => <li key={c.label} className={"check-" + c.status}><b>{checkText[c.status]}</b> {c.label}<small>{c.detail}</small></li>)}
      </ul>
    </section>
  );
}

const groups: [string, string[]][] = [
  ["Profil dan pekerjaan", ["age", "occupation", "geolocation", "education", "dependents", "marital", "dual_income", "digital"]],
  ["Keuangan", ["income_consistency", "dti", "saving", "payment"]],
  ["Riwayat kredit", ["slik", "recent_credit"]],
];
/** Kerangka penilaian AI: indikator, bobot, dan penanda indikator sensitif. */
export function RacFramework() {
  return (
    <section className="ws-panel" aria-label="Kerangka penilaian AI">
      <h3>Kerangka penilaian AI</h3>
      <p className="ws-muted">14 indikator, bobot total 100%. Indikator sensitif perlu kajian aturan dan fairness sebelum dihitung resmi.</p>
      {groups.map(([title, keys]) => {
        const items = racWeights.filter(([k]) => keys.includes(k));
        const total = items.reduce((s, [, , w]) => s + w, 0);
        return (
          <div key={title} className="v4-table">
            <table>
              <caption>{title} · {total}%</caption>
              <thead><tr><th>Indikator</th><th>Bobot</th><th>Catatan</th></tr></thead>
              <tbody>{items.map(([k, label, w]) => <tr key={k}><td>{label}</td><td>{w}%</td><td>{sensitive.has(k) ? "Sensitif, perlu kajian aturan dan fairness" : "—"}</td></tr>)}</tbody>
            </table>
          </div>
        );
      })}
    </section>
  );
}
