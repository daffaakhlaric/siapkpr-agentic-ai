// Fakta bersumber untuk Ringkasan nasabah BRI (tampilan Meja Analis). Semua dari data nyata:
// ringkasan portal (simulasi, SLIK, penghasilan) dan hasil baca dokumen. Yang belum ada tampil "belum ada", tidak dikarang.
import type { FinancialDocument } from "./financial-documents";
import { crossChecks, employmentRows, identityRows, salaryRows, statementSummaries, type Owner } from "./document-readout";
import type { Sum } from "./bri-analysis";

export type FullSum = Sum & {
  app_no: string | null; product: string;
  house: { name: string; cluster: string; price: number; developer: string };
  sim: Sum["sim"] & { promo_installment: number; float_installment: number; saved_at: string };
  income_source: string | null;
  approval: { status: string } | null;
  times: { started_at: string; applied_at: string | null; docs_done_at: string | null; sp3k_at: string | null };
};
export type Fact = { key: string; label: string; value: string; doc: string; page: string; lines: string[]; note: string };
export type Level = "OK" | "Perlu cek" | "Kurang";
export type Row = { label: string; level: Level; detail: string; ev: string; ask: string | null };

const rp = (v: number | null | undefined) => (typeof v === "number" ? "Rp " + Math.round(v).toLocaleString("id-ID") : "belum ada");
const rate = (v: number) => String(+(v * 100).toFixed(2)).replace(".", ",") + "%";
const pc = (v: number | null) => (v === null ? "belum ada" : (v * 100).toFixed(1).replace(".", ",") + "%");
const monthsBetween = (from: string, now: Date) => { const d = new Date(from + "T00:00:00Z"); return Number.isNaN(d.getTime()) ? null : (now.getUTCFullYear() - d.getUTCFullYear()) * 12 + now.getUTCMonth() - d.getUTCMonth(); };
const ageOn = (dob: string, now: Date) => { const d = new Date(dob + "T00:00:00Z"); if (Number.isNaN(d.getTime())) return null; let a = now.getUTCFullYear() - d.getUTCFullYear(); if (now.getUTCMonth() < d.getUTCMonth() || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())) a--; return a; };

/** Semua fakta yang bisa dirujuk di memo, kartu, dan Tanya berkas. Urutan = nomor F01, F02, ... */
export function buildFacts(s: FullSum, docs: FinancialDocument[], now: Date, owner: Owner = "borrower"): Fact[] {
  const sim = s.sim, out: Fact[] = [];
  const salary = salaryRows(docs, owner), stmt = statementSummaries(docs, owner), jobs = employmentRows(docs, owner), ids = identityRows(docs, owner);
  const slip = salary[salary.length - 1];
  out.push({ key: "sim", label: "Plafon dan angsuran KPR", value: rp(sim.loan), doc: "Simulasi KPR di chat WhatsApp", page: "dikirim Jennie ke nasabah", lines: [`Harga ${rp(sim.price)}`, `Uang muka ${sim.dp_pct}% = ${rp(sim.dp)}`, `*Plafon ${rp(sim.loan)} · tenor ${sim.tenor} tahun`, `Angsuran promo ${rate(sim.promo_rate)}: ${rp(sim.promo_installment)}`, `Angsuran floating ${rate(sim.float_rate)}: ${rp(sim.float_installment)}`], note: "Dihitung Jennie lalu dibekukan saat nasabah mengajukan." });
  out.push({ key: "income", label: "Penghasilan bersih per bulan", value: rp(s.income), doc: slip ? "Slip gaji " + slip.month : "Jawaban nasabah di WhatsApp", page: slip ? "hasil baca dokumen" : "pesan chat", lines: slip ? [`Pemberi kerja: ${slip.employer ?? "—"}`, `Gaji pokok ${rp(slip.base)} · tunjangan ${rp(slip.allowances)}`, `Potongan ${rp(slip.deductions)}`, `*Gaji bersih ${rp(slip.net)}`] : [s.income_source ?? "Nasabah belum menjawab pertanyaan penghasilan."], note: slip && typeof slip.net === "number" && s.income && Math.abs(slip.net - s.income) > 1000 ? `Slip ${rp(slip.net)} berbeda dari angka yang dipakai DBR (${rp(s.income)}, jawaban nasabah). Perlu dicek.` : "Angka DBR memakai penghasilan jawaban nasabah." });
  out.push({ key: "obl", label: "Cicilan berjalan di SLIK", value: rp(s.obligations_total), doc: "Hasil SLIK OJK", page: "estimasi cicilan per fasilitas", lines: s.obligations.length ? [...s.obligations.map((o) => `${o.type}${(o as { kol?: number | null }).kol ? ` · Kol ${(o as { kol?: number | null }).kol}` : ""}: ${rp(o.cicilan)} per bulan`), `*Total ${rp(s.obligations_total)}`] : [s.has_slik ? "Tidak ada fasilitas bercicilan." : "Hasil SLIK belum ada."], note: "Untuk kartu kredit angka ini estimasi dari SLIK, bukan tagihan sebenarnya." });
  const total = sim.promo_installment + s.obligations_total, totalS = sim.float_installment + s.obligations_total;
  out.push({ key: "dbr", label: "DBR (bunga promo)", value: pc(s.dbr), doc: "Hitungan sistem", page: "DBR = (angsuran KPR + cicilan SLIK) ÷ penghasilan bersih", lines: [`Angsuran KPR ${rp(sim.promo_installment)} + cicilan berjalan ${rp(s.obligations_total)} = ${rp(total)}`, s.income ? `*${rp(total)} ÷ ${rp(s.income)} = ${pc(s.dbr)}` : "Penghasilan belum ada."], note: `Batas ${s.dbr_max * 100}%.` });
  out.push({ key: "stress", label: "DBR stress (bunga 11%)", value: pc(s.dbr_stress), doc: "Hitungan sistem", page: "angsuran floating + cicilan SLIK", lines: [`Angsuran floating ${rp(sim.float_installment)} + cicilan berjalan ${rp(s.obligations_total)} = ${rp(totalS)}`, s.income ? `*${rp(totalS)} ÷ ${rp(s.income)} = ${pc(s.dbr_stress)}` : "Penghasilan belum ada."], note: `Batas ${s.dbr_stress_max * 100}%.` });
  out.push({ key: "slik", label: "Kolektibilitas SLIK", value: s.kol ? `Kol ${s.kol}` : "belum ada", doc: "Hasil SLIK OJK", page: "kolektibilitas terburuk", lines: [s.kol ? `*Kolektibilitas terburuk: Kol ${s.kol}` : "Hasil SLIK belum ada."], note: "Kol 1 lancar, Kol 2 dalam perhatian khusus." });
  out.push({ key: "ltv", label: "LTV", value: Math.round(s.ltv * 100) + "%", doc: "Hitungan sistem", page: "plafon ÷ harga rumah", lines: [`*${rp(sim.loan)} ÷ ${rp(sim.price)} = ${Math.round(s.ltv * 100)}%`], note: "Batas 90% untuk rumah pertama. Taksasi agunan belum ada di sistem." });
  if (s.rac) out.push({ key: "rac", label: "Pemeriksaan RAC", value: `${s.rac.checks.filter((c) => c.ok).length} / ${s.rac.checks.length}`, doc: "Aturan RAC bank", page: "hitungan sistem", lines: s.rac.checks.map((c) => `${c.ok ? "" : "*"}${c.ok ? "✓" : "✗"} ${c.label}: ${c.value}`), note: "Baris bertanda kuning belum terpenuhi." });
  if (jobs.length) { const j = jobs[jobs.length - 1]; out.push({ key: "job", label: "Surat keterangan kerja", value: j.employee_status || "terbaca", doc: "Surat keterangan kerja", page: "hasil baca dokumen", lines: [`Nama: ${j.employee ?? "—"}`, `Pemberi kerja: ${j.employer ?? "—"}`, `Jabatan: ${j.position ?? "—"}`, `*Status: ${j.employee_status ?? "—"} · mulai ${j.start_date ?? "—"}`], note: "Dibaca otomatis; periksa ke dokumen asli di tab Dokumen." }); }
  for (const x of salary) out.push({ key: "slip-" + x.month, label: "Slip gaji " + x.month, value: rp(x.net), doc: "Slip gaji " + x.month, page: "hasil baca dokumen", lines: [`Pemberi kerja: ${x.employer ?? "—"}`, `Gaji pokok ${rp(x.base)} · tunjangan ${rp(x.allowances)} · bonus ${rp(x.bonus)}`, `Potongan ${rp(x.deductions)}`, `*Gaji bersih ${rp(x.net)}`], note: x.payment_date ? `Dibayar ${x.payment_date}.` : "Tanggal bayar belum terbaca." });
  for (const x of stmt) out.push({ key: "stmt-" + x.month, label: "Rekening koran " + x.month, value: rp(x.closing), doc: `Rekening koran ${x.bank ?? ""} ${x.last4 ? "•••• " + x.last4 : ""}`.trim() + " " + x.month, page: "ringkasan hasil baca", lines: [`Saldo awal ${rp(x.opening)}`, `Dana masuk ${rp(x.incoming)} · kredit gaji ${rp(x.salary_credits)}`, `Dana keluar ${rp(x.outgoing)} · cicilan ${rp(x.debt)} · tabungan ${rp(x.savings)}`, `*Saldo akhir ${rp(x.closing)}`], note: x.balanced === false ? "Saldo tidak seimbang. Perlu dicek." : x.balanced ? "Saldo awal + masuk − keluar = saldo akhir." : "Belum cukup angka untuk uji saldo." });
  for (const k of ids.ktp) out.push({ key: "ktp", label: "KTP", value: k.nik ?? "terbaca", doc: "KTP", page: "hasil baca (NIK disamarkan)", lines: [`Nama: ${k.name ?? "—"}`, `NIK: ${k.nik ?? "—"}`, `*Tanggal lahir: ${k.birth_date ?? "—"}`], note: "Nomor KTP tidak ditampilkan penuh." });
  for (const k of ids.kk) out.push({ key: "kk", label: "Kartu Keluarga", value: typeof k.members === "number" ? k.members + " anggota" : "terbaca", doc: "Kartu Keluarga", page: "hasil baca", lines: [`Kepala keluarga: ${k.head ?? "—"}`, `*Jumlah anggota: ${k.members ?? "—"}`], note: "Nomor KK tidak ditampilkan penuh." });
  return out.filter((f, i, a) => a.findIndex((g) => g.key === f.key) === i);
}

/** Verifikasi silang dalam bahasa analis. "Kurang" = data belum cukup untuk dicocokkan, bukan lolos. */
export function crossRows(docs: FinancialDocument[], profileName: string | undefined, profile: { birth_date?: string; dependent_category?: string }, owner: Owner = "borrower"): Row[] {
  return crossChecks(docs, owner, profileName, profile).map((c) => {
    const level: Level = c.status === "match" ? "OK" : c.status === "mismatch" ? "Perlu cek" : "Kurang";
    const ev = /Gaji bersih (\d{4}-\d{2})/.exec(c.label)?.[1] ? "stmt-" + /Gaji bersih (\d{4}-\d{2})/.exec(c.label)![1] : /Saldo (\d{4}-\d{2})/.exec(c.label)?.[1] ? "stmt-" + /Saldo (\d{4}-\d{2})/.exec(c.label)![1] : /lahir/i.test(c.label) ? "ktp" : /tanggungan/i.test(c.label) ? "kk" : /pemberi kerja/i.test(c.label) ? "job" : "ktp";
    const ask = level === "OK" ? null : level === "Kurang" ? `Mohon kirim dokumen yang kurang untuk memeriksa: ${c.label.toLowerCase()}.` : `Mohon bantu jelaskan atau kirim dokumen pendukung: ${c.label.toLowerCase()}. ${c.detail}`;
    return { label: c.label, level, detail: c.detail, ev, ask };
  });
}

/** Kartu profil kerja: masa kerja, status, pemberi kerja, usia saat lunas. */
export function profileCards(s: FullSum, docs: FinancialDocument[], now: Date, owner: Owner = "borrower") {
  const j = employmentRows(docs, owner).slice(-1)[0], k = identityRows(docs, owner).ktp.find((x) => x.birth_date);
  const m = j?.start_date ? monthsBetween(j.start_date, now) : null;
  const age = k?.birth_date ? ageOn(k.birth_date, now) : null;
  return [
    { l: "Masa kerja", v: m === null ? "belum ada" : m >= 12 ? `${Math.floor(m / 12)} th ${m % 12} bln` : `${m} bln`, n: m === null ? "surat keterangan kerja belum terbaca" : "dari tanggal mulai di surat keterangan", tone: m === null ? undefined : m >= 12 ? "green" : "amber" },
    { l: "Status kerja", v: j?.employee_status || "belum ada", n: j?.position || "jabatan belum terbaca", tone: undefined },
    { l: "Pemberi kerja", v: j?.employer || salaryRows(docs, owner).slice(-1)[0]?.employer || "belum ada", n: "dari dokumen terbaca", tone: undefined },
    { l: "Usia saat lunas", v: age === null ? "belum ada" : `${age + s.sim.tenor} th`, n: age === null ? "tanggal lahir KTP belum terbaca" : `usia ${age} th + tenor ${s.sim.tenor} th`, tone: age === null ? undefined : age + s.sim.tenor <= 65 ? "green" : "red" },
  ] as { l: string; v: string; n: string; tone?: string }[];
}

/** Arus kas bulanan. Pengeluaran rutin hanya dihitung bila ada rekening koran; selain itu "belum ada". */
export function cashRows(s: FullSum, docs: FinancialDocument[], owner: Owner = "borrower") {
  const st = statementSummaries(docs, owner), last = st[st.length - 1];
  const routine = last && [last.outgoing, last.debt].every((x) => typeof x === "number") ? Math.max(0, (last.outgoing as number) - (last.debt as number) - (typeof last.savings === "number" ? last.savings : 0)) : null;
  const left = s.income === null ? null : s.income - s.obligations_total - s.sim.promo_installment - (routine ?? 0);
  return [
    { l: "Pendapatan bersih", n: s.income_source ?? "slip gaji / jawaban nasabah", v: rp(s.income), ref: "income" },
    { l: "Pengeluaran rutin", n: last ? `rekening koran ${last.month} (keluar − cicilan − tabungan)` : "rekening koran belum terbaca", v: routine === null ? "belum ada" : "− " + rp(routine), ref: last ? "stmt-" + last.month : "" },
    { l: "Cicilan aktif", n: "dari SLIK (estimasi)", v: "− " + rp(s.obligations_total), ref: "obl" },
    { l: "Cicilan KPR baru", n: `bunga promo ${rate(s.sim.promo_rate)} · ${s.sim.tenor} th`, v: "− " + rp(s.sim.promo_installment), ref: "sim" },
    { l: "Sisa per bulan", n: routine === null ? "belum memperhitungkan pengeluaran rutin" : "setelah semua kewajiban", v: left === null ? "belum ada" : rp(left), ref: "", bold: true },
  ] as { l: string; n: string; v: string; ref: string; bold?: boolean }[];
}

export type Ask = { q: string; a: string; refs: string[] };
/** Jawaban Tanya berkas berbasis aturan: hanya membaca data berkas ini dan selalu menyebut sumber. Tidak memanggil model. */
export function askFile(question: string, s: FullSum, facts: Fact[]): Ask {
  const has = (k: string) => facts.some((f) => f.key === k);
  const q = question.toLowerCase();
  const slips = facts.filter((f) => f.key.startsWith("slip-")), stmts = facts.filter((f) => f.key.startsWith("stmt-"));
  const refs = (...k: string[]) => k.filter(has);
  if (/dbr|rasio|cicilan.*(penghasilan|gaji)/.test(q)) return { q: question, a: s.dbr === null ? "DBR belum bisa dihitung karena penghasilan belum ada." : `DBR ${pc(s.dbr)} dan ${pc(s.dbr_stress)} pada stress test bunga 11%, terhadap batas ${s.dbr_max * 100}% dan ${s.dbr_stress_max * 100}%. Dihitung dari angsuran KPR ${rp(s.sim.promo_installment)} ditambah cicilan SLIK ${rp(s.obligations_total)}, dibagi penghasilan ${rp(s.income)}.`, refs: refs("dbr", "stress", "sim", "obl", "income") };
  if (/slik|kol|riwayat|utang|hutang|pinjam/.test(q)) return { q: question, a: s.has_slik ? `Kolektibilitas terburuk Kol ${s.kol ?? "—"}; ${s.obligations.length ? `${s.obligations.length} fasilitas bercicilan dengan total ${rp(s.obligations_total)} per bulan.` : "tidak ada fasilitas bercicilan."}` : "Hasil SLIK belum ada di berkas.", refs: refs("slik", "obl") };
  if (/gaji|slip|penghasilan|income/.test(q)) return { q: question, a: slips.length ? `Ada ${slips.length} slip gaji terbaca; yang terakhir bernilai ${slips[slips.length - 1].value}. Angka DBR memakai penghasilan ${rp(s.income)}${s.income_source ? ` (${s.income_source.toLowerCase()})` : ""}.` : `Belum ada slip gaji terbaca. Penghasilan ${rp(s.income)} berasal dari ${s.income_source?.toLowerCase() ?? "belum ada sumber"}.`, refs: refs("income", ...slips.map((x) => x.key)) };
  if (/rekening|mutasi|saldo|dana|tabungan|dp|uang muka/.test(q)) return { q: question, a: stmts.length ? `Ada ${stmts.length} rekening koran terbaca; saldo akhir terakhir ${stmts[stmts.length - 1].value}. Uang muka yang dibutuhkan ${rp(s.sim.dp)}; kecukupannya belum otomatis dinilai.` : `Belum ada rekening koran terbaca. Uang muka yang dibutuhkan ${rp(s.sim.dp)}; asal dananya belum bisa dicek.`, refs: refs("sim", ...stmts.map((x) => x.key)) };
  if (/kerja|jabatan|status|pegawai|karyawan|tetap/.test(q)) return { q: question, a: has("job") ? `Surat keterangan kerja terbaca: ${facts.find((f) => f.key === "job")!.lines.join("; ").replace(/\*/g, "")}.` : "Surat keterangan kerja belum terbaca.", refs: refs("job") };
  if (/ltv|agunan|rumah|harga|plafon/.test(q)) return { q: question, a: `Plafon ${rp(s.sim.loan)} untuk ${s.house.name} (harga ${rp(s.sim.price)}), LTV ${Math.round(s.ltv * 100)}% dengan batas 90%. Taksasi agunan belum ada di sistem.`, refs: refs("sim", "ltv") };
  if (/rac|syarat|layak|lolos/.test(q)) return { q: question, a: s.rac ? `${s.rac.checks.filter((c) => c.ok).length} dari ${s.rac.checks.length} pemeriksaan RAC terpenuhi${s.rac.checks.filter((c) => !c.ok).length ? `; yang belum: ${s.rac.checks.filter((c) => !c.ok).map((c) => c.label).join(", ")}` : ""}.` : "Pemeriksaan RAC berjalan setelah dokumen lengkap.", refs: refs("rac") };
  return { q: question, a: "Saya hanya membaca data berkas ini. Pertanyaan itu tidak terjawab dari data yang ada; coba tanya soal DBR, SLIK, gaji, rekening, status kerja, plafon, atau RAC.", refs: [] };
}
export const SUGGESTED_ASKS = ["Berapa DBR nasabah ini dan dari mana angkanya?", "Bagaimana riwayat SLIK dan cicilan berjalannya?", "Apa isi slip gaji dan apakah cocok dengan penghasilan?", "Apakah uang muka sudah terlihat di rekening?", "Bagaimana status kerja nasabah?", "Pemeriksaan RAC mana yang belum terpenuhi?"];
