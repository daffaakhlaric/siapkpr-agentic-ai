// Analisis kredit untuk nasabah BRI nyata dari portal: 5C, panduan wawancara, dan struktur kredit.
// Semua dihitung dari ringkasan sistem (portal-summary); yang belum ada ditulis "Belum ada data", tidak dikarang.
import { annuity } from "./meja-analis";

export type Sum = {
  stage: string;
  house: { price: number };
  sim: { price: number; dp_pct: number; dp: number; loan: number; tenor: number; promo_rate: number; float_rate: number };
  income: number | null; has_slik: boolean; kol: number | null;
  obligations: { type: string; cicilan: number }[]; obligations_total: number;
  dbr: number | null; dbr_stress: number | null; dbr_max: number; dbr_stress_max: number; ltv: number;
  rac: { checks: { label: string; value: string; ok: boolean }[]; passed: boolean } | null;
  docs: { id: string; label: string; status: "ada" | "lewati" | null; count: number }[];
};
export type CLevel = "Kuat" | "Cukup" | "Perlu perhatian" | "Lemah" | "Belum ada data";
export type CrossRow = { label: string; status: string; detail: string };
const p = (v: number) => (v * 100).toFixed(1).replace(".", ",") + "%";
const rp = (v: number) => "Rp " + Math.round(v).toLocaleString("id-ID");

export function fiveC(s: Sum): { n: string; d: string; lv: CLevel; t: string }[] {
  const kol: CLevel = s.kol === null ? "Belum ada data" : s.kol === 1 ? "Kuat" : s.kol === 2 ? "Cukup" : "Lemah";
  const cap: CLevel = s.dbr === null || s.dbr_stress === null ? "Belum ada data" : s.dbr > s.dbr_max ? "Lemah" : s.dbr_stress > s.dbr_stress_max ? "Perlu perhatian" : s.dbr > s.dbr_max * 0.85 ? "Cukup" : "Kuat";
  const capital: CLevel = s.sim.dp_pct >= 20 ? "Kuat" : s.sim.dp_pct >= 10 ? "Cukup" : "Perlu perhatian";
  const coll: CLevel = s.ltv <= 0.8 ? "Kuat" : s.ltv <= 0.9 + 1e-9 ? "Cukup" : "Perlu perhatian";
  const tenure = s.rac?.checks.find((c) => /masa kerja/i.test(c.label));
  const cond: CLevel = tenure ? (tenure.ok ? "Cukup" : "Perlu perhatian") : "Belum ada data";
  return [
    { n: "Character", d: "Reputasi & riwayat bayar", lv: kol, t: s.kol === null ? "Hasil SLIK belum ada." : `Kolektibilitas SLIK Kol ${s.kol}${s.obligations.length ? `, ${s.obligations.length} fasilitas berjalan` : ", tidak ada fasilitas berjalan"}.` },
    { n: "Capacity", d: "Kemampuan finansial", lv: cap, t: s.dbr === null ? "Penghasilan belum ada, DBR belum bisa dihitung." : `DBR ${p(s.dbr)} (batas ${s.dbr_max * 100}%), stress test bunga 11% ${p(s.dbr_stress!)} (batas ${s.dbr_stress_max * 100}%).` },
    { n: "Capital", d: "DP & tabungan", lv: capital, t: `Uang muka ${s.sim.dp_pct}% (${rp(s.sim.dp)}). Asal dana dan saldo belum diverifikasi; cek mutasi rekening di tab Dokumen.` },
    { n: "Collateral", d: "Nilai & kelayakan agunan", lv: coll, t: `LTV ${Math.round(s.ltv * 100)}% (batas 90% rumah pertama). Taksasi dan legalitas agunan belum ada di sistem.` },
    { n: "Condition", d: "Ekonomi & sektor", lv: cond, t: tenure ? `${tenure.label}: ${tenure.value}.` : "Masa kerja dan sektor pemberi kerja belum terbaca dari dokumen." },
  ];
}

/** Kebutuhan wawancara dari aturan dan panduan pertanyaan yang disusun dari temuan. Jawaban dicatat di percakapan WhatsApp/tab Catatan. */
export function interview(s: Sum, cross: CrossRow[]) {
  const mism = cross.filter((c) => c.status !== "match" && c.status !== "unknown");
  const racFail = s.rac ? s.rac.checks.filter((c) => !c.ok).length : 0;
  const hard = (s.dbr !== null && s.dbr > s.dbr_max) || mism.length > 0 || racFail > 0;
  const soft = s.dbr_stress !== null && s.dbr_stress > s.dbr_stress_max || s.dbr === null || !s.has_slik;
  const need = hard ? { k: "Wawancara wajib", tone: "red" as const, why: [racFail ? `${racFail} pemeriksaan RAC belum terpenuhi` : "", mism.length ? `${mism.length} dokumen tidak cocok` : "", s.dbr !== null && s.dbr > s.dbr_max ? "DBR melewati batas" : ""].filter(Boolean).join(", ") + "." }
    : soft ? { k: "Wawancara disarankan", tone: "amber" as const, why: "Data penghasilan, SLIK, atau stress test belum aman." }
    : { k: "Wawancara tidak wajib", tone: "green" as const, why: "Angka dan dokumen konsisten; cukup konfirmasi singkat lewat Jennie." };
  const qs: { q: string; why: string }[] = [];
  if (s.income === null) qs.push({ q: "Berapa penghasilan bersih per bulan, dan dari mana saja sumbernya?", why: "penghasilan belum ada sehingga DBR belum bisa dihitung" });
  for (const m of mism) qs.push({ q: `Mohon jelaskan: ${m.label.toLowerCase()}.`, why: m.detail });
  qs.push({ q: "Adakah cicilan atau pinjaman lain di luar SLIK (paylater, pinjaman online, arisan)?", why: s.obligations_total ? "cicilan SLIK sudah dihitung; yang di luar SLIK belum terlihat" : "SLIK tidak mencatat semua kewajiban" });
  if (s.dbr_stress !== null && s.dbr_stress > s.dbr_stress_max) qs.push({ q: "Bagaimana rencana membayar bila bunga naik setelah masa fix 3 tahun?", why: `stress test ${p(s.dbr_stress)} melewati batas ${s.dbr_stress_max * 100}%` });
  qs.push({ q: "Uang muka berasal dari dana mana?", why: `uang muka ${rp(s.sim.dp)} perlu asal dana yang jelas` });
  qs.push({ q: "Rumah akan dihuni sendiri?", why: "memastikan tujuan rumah pertama" });
  const hrd = s.docs.find((d) => d.id === "hrd");
  const third = [{ who: "HRD pemberi kerja", what: "konfirmasi status kerja dan gaji", st: hrd?.status === "ada" ? "Kontak diterima · belum dikonfirmasi" : "Belum ada kontak" }];
  return { need, qs, third };
}

/** Struktur kredit yang dipilih analis. Penghasilan dan cicilan berjalan dari data sistem. */
export function bankStructure(s: Sum, plafon: number, tenor: number) {
  const inst = annuity(plafon, s.sim.promo_rate, tenor), instStress = annuity(plafon, s.sim.float_rate, tenor);
  const dbr = s.income ? (inst + s.obligations_total) / s.income : null, stress = s.income ? (instStress + s.obligations_total) / s.income : null;
  let rec: string, tone: "green" | "amber" | "red";
  if (dbr === null || stress === null) { rec = "Tunda: penghasilan nasabah belum ada"; tone = "red"; }
  else if (s.rac && !s.rac.passed) { rec = "Tunda: pemeriksaan RAC belum terpenuhi"; tone = "red"; }
  else if (dbr <= s.dbr_max && stress <= s.dbr_stress_max) { rec = "Setujui"; tone = "green"; }
  else { rec = "Tidak direkomendasikan pada struktur ini"; tone = "red"; }
  return { inst, instStress, dbr, stress, rec, tone };
}

/** Plafon alternatif yang ditawarkan: plafon asli dan plafon dengan DP 20% (bila beda). */
export const plafonOptions = (s: Sum) => { const alt = Math.round(s.sim.price * 0.8); return alt < s.sim.loan ? [s.sim.loan, alt] : [s.sim.loan]; };
