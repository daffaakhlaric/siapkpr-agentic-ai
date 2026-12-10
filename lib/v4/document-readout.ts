import type { FinancialDocument } from "./financial-documents";
import { kkDependents, profileDependents } from "./document-reading";

export type Owner = "borrower" | "co_borrower";
export type Check = { label: string; status: "match" | "mismatch" | "unknown"; detail: string };
const norm = (s?: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const live = (docs: FinancialDocument[], kind: string, owner: Owner) =>
  docs.filter((d) => d.kind === kind && d.owner === owner && d.status !== "superseded" && d.status !== "rejected").sort((a, b) => a.month.localeCompare(b.month));
const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function salaryRows(docs: FinancialDocument[], owner: Owner) {
  return live(docs, "salary", owner).map((d) => ({ id: d.id, month: d.month, status: d.status, employee: d.metadata.employee, employer: d.metadata.employer, base: d.metadata.base, allowances: d.metadata.allowances, bonus: d.metadata.bonus, deductions: d.metadata.deductions, net: d.metadata.net, payment_date: d.metadata.payment_date }));
}
export function statementSummaries(docs: FinancialDocument[], owner: Owner) {
  return live(docs, "statement", owner).map((d) => {
    const m = d.metadata;
    const balanced = ok(m.opening) && ok(m.closing) && ok(m.incoming) && ok(m.outgoing) ? m.opening + m.incoming - m.outgoing === m.closing : null;
    return { id: d.id, month: d.month, status: d.status, bank: m.bank, last4: m.account_last4, owner_name: m.employee, opening: m.opening, closing: m.closing, incoming: m.incoming, outgoing: m.outgoing, salary_credits: m.salary_credits, savings: m.savings_transfers, debt: m.debt_payments, balanced };
  });
}
/** Pemeriksaan silang antar dokumen. "unknown" berarti datanya belum cukup, bukan lolos. */
export function crossChecks(docs: FinancialDocument[], owner: Owner, profileName?: string, profile: { birth_date?: string; dependent_category?: string } = {}): Check[] {
  const salary = salaryRows(docs, owner), stmt = statementSummaries(docs, owner), out: Check[] = [];
  const ids = identityRows(docs, owner), jobs = employmentRows(docs, owner);
  const names = new Set([...salary.map((s) => s.employee), ...stmt.map((s) => s.owner_name), ...ids.ktp.map((k) => k.name), ...jobs.map((j) => j.employee)].filter(Boolean).map(norm));
  const ref = norm(profileName);
  out.push(
    !ref || names.size === 0
      ? { label: "Nama sesuai di semua dokumen", status: "unknown", detail: "Nama di profil atau dokumen belum lengkap." }
      : [...names].every((n) => n === ref)
        ? { label: "Nama sesuai di semua dokumen", status: "match", detail: "Nama pada KTP, surat keterangan kerja, slip, dan rekening sama dengan profil." }
        : { label: "Nama sesuai di semua dokumen", status: "mismatch", detail: "Ada nama pada dokumen yang berbeda dari profil." },
  );
  const employers = new Set(salary.map((s) => norm(s.employer)).filter(Boolean));
  out.push(employers.size === 0 ? { label: "Pemberi kerja konsisten", status: "unknown", detail: "Belum ada pemberi kerja terbaca." } : employers.size === 1 ? { label: "Pemberi kerja konsisten", status: "match", detail: "Semua slip menyebut pemberi kerja yang sama." } : { label: "Pemberi kerja konsisten", status: "mismatch", detail: `${employers.size} pemberi kerja berbeda pada slip gaji.` });
  for (const s of salary) {
    const st = stmt.find((x) => x.month === s.month);
    const label = `Gaji bersih ${s.month} masuk ke rekening`;
    if (!st || !ok(st.salary_credits) || !ok(s.net)) out.push({ label, status: "unknown", detail: "Slip atau rekening bulan ini belum lengkap." });
    else if (Math.abs(st.salary_credits - s.net) <= 1000) out.push({ label, status: "match", detail: "Kredit penghasilan sama dengan gaji bersih." });
    else out.push({ label, status: "mismatch", detail: `Gaji bersih ${s.net}, kredit di rekening ${st.salary_credits}.` });
  }
  // Tanggal lahir: KTP dibandingkan dengan profil.
  const ktpDob = ids.ktp.map((k) => k.birth_date).find(Boolean);
  out.push(
    !ktpDob || !profile.birth_date
      ? { label: "Tanggal lahir KTP sesuai profil", status: "unknown", detail: "Tanggal lahir di KTP atau profil belum ada." }
      : ktpDob === profile.birth_date
        ? { label: "Tanggal lahir KTP sesuai profil", status: "match", detail: `Keduanya ${ktpDob}.` }
        : { label: "Tanggal lahir KTP sesuai profil", status: "mismatch", detail: `KTP ${ktpDob}, profil ${profile.birth_date}.` },
  );
  // Tanggungan: anggota KK selain kepala keluarga dibandingkan kategori tanggungan di profil (istri + n anak = n + 1).
  const fromKk = kkDependents(ids.kk.map((k) => k.members).find((m) => typeof m === "number"));
  const fromProfile = profileDependents(profile.dependent_category);
  out.push(
    fromKk === null || fromProfile === null
      ? { label: "Jumlah tanggungan sesuai KK", status: "unknown", detail: "Jumlah anggota KK atau kategori tanggungan di profil belum ada." }
      : fromKk === fromProfile
        ? { label: "Jumlah tanggungan sesuai KK", status: "match", detail: `${fromKk} tanggungan di KK dan profil.` }
        : { label: "Jumlah tanggungan sesuai KK", status: "mismatch", detail: `KK menunjukkan ${fromKk} anggota selain kepala keluarga, profil ${fromProfile}. Telaah: pasangan yang bekerja atau anggota lain bisa membuat beda.` },
  );
  for (const st of stmt) if (st.balanced === false) out.push({ label: `Saldo ${st.month} seimbang`, status: "mismatch", detail: "Saldo awal + masuk − keluar tidak sama dengan saldo akhir." });
  return out;
}

/** Surat keterangan kerja hasil baca. */
export function employmentRows(docs: FinancialDocument[], owner: Owner) {
  return live(docs, "employment", owner).map((d) => ({ id: d.id, status: d.status, employee: d.metadata.employee, employer: d.metadata.employer, position: d.metadata.position, employee_status: d.metadata.employee_status, start_date: d.metadata.start_date, source: d.metadata.ocr_source, confidence: d.metadata.ocr_confidence }));
}
/** KTP dan KK hasil baca. NIK dan nomor KK hanya disimpan sebagian. */
export function identityRows(docs: FinancialDocument[], owner: Owner) {
  const ktp = live(docs, "ktp", owner).map((d) => ({ id: d.id, status: d.status, name: d.metadata.employee, nik: d.metadata.nik_masked, birth_date: d.metadata.birth_date, address: d.metadata.address, source: d.metadata.ocr_source, confidence: d.metadata.ocr_confidence }));
  const kk = live(docs, "kk", owner).map((d) => ({ id: d.id, status: d.status, head: d.metadata.family_head, number: d.metadata.kk_number_masked, members: d.metadata.member_count, source: d.metadata.ocr_source, confidence: d.metadata.ocr_confidence }));
  return { ktp, kk };
}
