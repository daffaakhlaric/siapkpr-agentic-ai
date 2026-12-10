// Skor SEMENTARA dari hasil baca rekening koran (dan data pendukung), untuk ditampilkan di samping skor resmi.
// Memakai rumus yang sama (formula() di rac.ts), tetapi input diambil langsung dari mutasi yang dibaca:
// dokumen belum diverifikasi, kategori transaksi berupa saran kata kunci, dan rumus belum disetujui.
// TIDAK PERNAH disimpan ke state.scores dan tidak masuk Credit Score resmi maupun parsial.
// Bila mutasi tidak memuat kata kunci yang dibutuhkan (mis. tidak ada kredit berketerangan gaji), ada cadangan yang ditulis jelas di alasan:
//  - Konsistensi pendapatan: total arus masuk per bulan (bukan hanya gaji).
//  - DTI: penghasilan dari profil (pernyataan) dan cicilan dari SLIK bila mutasi tidak memuatnya.
//  - Pola menabung: tidak ada transaksi tabungan terdeteksi = 0.
import type { State } from "./engine";
import { formula } from "./rac";
import { statementRows } from "./bank-statements";
import { expectedMonths } from "./financial-documents";
import { smartCategories, suggestCategory } from "./category-suggest";
import { facilities } from "./bank-detail";
import { initialEnrichment } from "./enrichment";
import { indicativeSlikScore } from "./slik-indicative";
import { memoByState } from "./memo";

export type IndicativeKey = "income_consistency" | "saving" | "payment" | "dti";
export type Indicative = { score: number | null; reason: string; breakdown: Record<string, any> | null };

export { suggestCategory } from "./category-suggest";

const sum = (a: number[]) => a.reduce((n, x) => n + x, 0);
const mean = (a: number[]) => (a.length ? sum(a) / a.length : 0);
const sd = (a: number[]) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));
const nextMonth = (ym: string) => { const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)); return m === 12 ? (y + 1) + "-01-15" : y + "-" + String(m + 1).padStart(2, "0") + "-15"; };

/** Cicilan bulanan dari SLIK: jangka pendek (kartu, paylater, tenor 12 bulan atau kurang) dan jangka panjang (sisanya), hanya fasilitas berjalan. */
function slikInstallments(credits: any[], today: string) {
  let short = 0, long = 0;
  for (const f of facilities(credits || [], today)) {
    if (!f.active || !f.cicilan) continue;
    const months = f.start && f.end ? (Number(f.end.slice(0, 4)) - Number(f.start.slice(0, 4))) * 12 + (Number(f.end.slice(5, 7)) - Number(f.start.slice(5, 7))) : null;
    const isShort = /kartu|card|paylater|pay later/i.test(f.type) || (months !== null && months <= 12);
    if (isShort) short += f.cicilan; else long += f.cicilan;
  }
  return { short, long, known: (credits || []).length > 0 };
}

/** Skor sementara empat indikator rekening koran pemohon, enam bulan terakhir yang ada datanya. credits: daftar fasilitas SLIK (opsional, untuk DTI). */
function computeIndicativeStatementScores(state: State, today: string, credits: any[] = []): Record<IndicativeKey, Indicative> {
  // Enam bulan terakhir yang ada datanya (berakhir di bulan mutasi terbaru, tidak melewati bulan ini). Skor resmi tetap memakai enam bulan kalender terakhir.
  const holder = String(initialEnrichment(state).borrower?.name || "");
  const all = statementRows(state, "borrower").map((r) => ({ key: r.run.id + "|" + r.value.id, ...r.value })).filter((t) => !t.excluded && t.date.slice(0, 7) <= today.slice(0, 7));
  const smart = smartCategories(all, holder);
  // Bulan yang ada mutasinya (maksimal enam terakhir, minimal tiga). Skor resmi tetap memakai enam bulan kalender terakhir.
  const months = [...new Set(all.map((t) => t.date.slice(0, 7)))].sort().slice(-6);
  const tx = all.filter((t) => months.includes(t.date.slice(0, 7))).map((t) => ({ ...t, cat: t.category && t.category !== "unknown" ? t.category : smart.get(t.key) || suggestCategory(t, holder) }));
  const none = (reason: string): Indicative => ({ score: null, reason, breakdown: null });
  if (months.length < 3) {
    const r = tx.length ? `Baru ${months.length} bulan mutasi terbaca; butuh minimal 3 bulan.` : "Belum ada mutasi terbaca.";
    return { income_consistency: none(r), saving: none(r), payment: none(r), dti: none(r) };
  }
  const cfg = (k: string) => (state.rules.find((r) => r.key === k)?.config || {}) as Record<string, any>;
  const per = (cat: string, dir: string) => months.map((m) => sum(tx.filter((t) => t.date.startsWith(m) && t.cat === cat && t.direction === dir).map((t) => t.amount)));
  const income = per("income", "credit"), bonus = per("bonus", "credit");
  const inflow = months.map((m) => sum(tx.filter((t) => t.date.startsWith(m) && t.direction === "credit" && t.cat !== "internal_transfer").map((t) => t.amount)));
  const bonusMonths = bonus.filter((x) => x > 0).length;
  const bonusPattern = bonusMonths === 0 ? "none" : bonusMonths === months.length ? "regular" : "irregular";
  const missingMonths = months.filter((m) => !tx.some((t) => t.date.startsWith(m)));
  const hasSalary = income.every((x) => x > 0);

  // Konsistensi pendapatan, urutan sumber: (1) kredit berketerangan gaji di mutasi, (2) gaji bersih per bulan dari slip gaji, (3) total arus masuk rekening.
  const slipNet = new Map<string, number>();
  for (const d of (state.financial_documents || []).filter((x) => x.owner === "borrower" && x.kind === "salary" && x.status !== "superseded")) {
    const ser = String((d.readout?.fields as any)?.net_series || "");
    for (const part of ser.split(";")) { const [m, v] = part.split(":"); if (/^\d{4}-\d{2}$/.test(m || "") && Number(v) > 0) slipNet.set(m, Number(v)); }
    if (!ser && typeof d.metadata.net === "number" && d.metadata.net > 0) slipNet.set((d.periods?.at(-1) || d.month), d.metadata.net);
  }
  const slipMonths = [...slipNet.keys()].sort().slice(-6);
  const useSlip = !hasSalary && slipMonths.length >= 3;
  const series = hasSalary ? income : useSlip ? slipMonths.map((m) => slipNet.get(m)!) : inflow;
  const seriesMonths = useSlip ? slipMonths : months;
  const meanS = mean(series), growth = series.slice(1).map((x, i) => (series[i] > 0 ? x / series[i] - 1 : 0));
  const B = { regular: 1, irregular: 0.5, none: 0 }[bonusPattern];
  const okSeries = series.length >= 3 && series.every((x) => x > 0);
  const icScore = okSeries ? Math.max(0, Math.min(100, 100 - (sd(series) / meanS) * 50 + mean(growth) * 15 - sd(growth) * 15 + B * 20)) : null;
  const income_consistency: Indicative = {
    score: icScore,
    reason: icScore === null ? "Butuh penghasilan positif minimal 3 bulan." : hasSalary ? "Penghasilan = kredit berketerangan gaji/upah di mutasi." : useSlip ? `Gaji bersih per bulan dari slip gaji (${slipMonths.length} bulan). Mutasi tidak memuat kredit berketerangan gaji.` : "Tidak ada kredit berketerangan gaji dan slip gaji per bulan; memakai total arus masuk rekening per bulan.",
    breakdown: okSeries ? { months: seriesMonths, income: series, CV: sd(series) / meanS, G_avg: mean(growth), sigma_growth: sd(growth), B } : { months: seriesMonths, income: series },
  };

  // Pola menabung. Tanpa transaksi tabungan terdeteksi, MSR = BSR = 0 sehingga skor 0 (tidak bergantung pada MSRmax/BSRmax).
  const savings = per("saving", "debit"), bonusSavings = per("bonus_saving", "debit");
  const totalIncome = sum(series), totalBonus = sum(bonus);
  const monthlyRate = totalIncome > 0 ? sum(savings) / totalIncome : null;
  const bonusRate = totalBonus > 0 ? sum(bonusSavings) / totalBonus : bonusPattern === "none" ? 0 : null;
  let svScore: number | null = null, svReason = "";
  // Pendekatan bila tidak ada transaksi tabungan: kenaikan saldo bulanan (saldo akhir dikurangi saldo awal, minimal 0) dari periode rekening.
  const periodMap = new Map<string, { o: number; c: number }>();
  for (const r of statementRows(state, "borrower")) for (const p of ((r.run as any).periods || []) as any[]) if (p.opening !== null && p.closing !== null && !periodMap.has(p.month + "|" + r.run.id)) periodMap.set(p.month + "|" + r.run.id, { o: p.opening, c: p.closing });
  const growthSaving = months.map((m) => sum([...periodMap].filter(([k]) => k.startsWith(m)).map(([, v]) => Math.max(0, v.c - v.o))));
  if (sum(savings) === 0 && sum(growthSaving) > 0) {
    const mr = totalIncome > 0 ? sum(growthSaving) / totalIncome : null;
    const sv = formula("saving", { history: growthSaving, monthly_rate: mr, bonus_rate: bonusPattern === "none" ? 0 : null }, cfg("saving"));
    svScore = sv.score; svReason = sv.score === null ? sv.reason : "Tidak ada transaksi tabungan terdeteksi; memakai kenaikan saldo bulanan sebagai pendekatan pola menabung (sementara).";
    savings.splice(0, savings.length, ...growthSaving);
  }
  else if (sum(savings) === 0) { svScore = 0; svReason = "Tidak ada transaksi tabungan/deposito/investasi yang terdeteksi dan saldo tidak bertambah: dihitung 0 (sementara)."; }
  else { const sv = formula("saving", { history: savings, monthly_rate: monthlyRate, bonus_rate: bonusRate }, cfg("saving")); svScore = sv.score; svReason = sv.score === null ? sv.reason : "Tabungan = debit berketerangan tabungan/deposito/investasi."; }
  const saving: Indicative = { score: svScore, reason: svReason, breakdown: { months, savings, monthly_rate: monthlyRate, bonus_rate: bonusRate, consistency: mean(savings) > 0 ? 100 - (100 * sd(savings)) / mean(savings) : null } };

  // DTI: cicilan terlihat di mutasi (jangka pendek) bila ada; selain itu cicilan SLIK. Penghasilan: gaji di mutasi, atau profil, atau arus masuk.
  const stmtDebt = per("debt_payment", "debit").map((x, i) => x + per("card_payment", "debit")[i]);
  const slik = slikInstallments(credits, today);
  const profile: any = initialEnrichment(state).borrower;
  const profileIncome = (typeof profile.salary === "number" ? profile.salary : 0) + (typeof profile.additional === "number" ? profile.additional : 0);
  const salaryMean = hasSalary ? mean(income) : 0;
  const monthlyIncome = salaryMean > 0 ? salaryMean : profileIncome > 0 ? profileIncome : mean(inflow);
  const incomeBasis = salaryMean > 0 ? "gaji di mutasi" : profileIncome > 0 ? "penghasilan dari profil (pernyataan)" : "rata-rata arus masuk rekening";
  const useStmtDebt = sum(stmtDebt) > 0;
  const monthlyShort = useStmtDebt ? mean(stmtDebt) : slik.short;
  const annualLong = useStmtDebt ? 0 : slik.long * 12;
  const debtKnown = useStmtDebt || slik.known;
  const dtInput = { monthly_short: monthlyShort, monthly_income: monthlyIncome, annual_long: annualLong, annual_base: monthlyIncome * 12, annual_bonus: totalBonus * 2 };
  const dtv = formula("dti", dtInput, { ...cfg("dti"), share_denominator: "annual_debt_service" });
  const dti: Indicative = {
    score: debtKnown ? dtv.score : null,
    reason: !debtKnown ? "Belum ada data cicilan (mutasi maupun SLIK)." : dtv.score === null ? dtv.reason : `Penghasilan: ${incomeBasis}. Cicilan: ${useStmtDebt ? "debit berketerangan cicilan/angsuran/pinjaman di mutasi" : "estimasi cicilan fasilitas berjalan dari SLIK (kartu dan tenor ≤12 bulan jangka pendek, sisanya jangka panjang)"}.`,
    breakdown: dtInput,
  };

  // Perilaku pembayaran butuh tanggal jatuh tempo per tagihan; mutasi tidak memuatnya, jadi tidak ditebak.
  // Tanpa jatuh tempo di mutasi, pendekatan dari riwayat kolektibilitas SLIK: hanya penalti keterlambatan (kol terburuk dan kol saat ini).
  const slikPay = indicativeSlikScore(credits, today);
  const payment: Indicative = slikPay.score !== null
    ? { score: slikPay.score, reason: "Mutasi tidak memuat jatuh tempo; memakai riwayat kolektibilitas SLIK (tepat waktu = kol 1) sebagai pendekatan (sementara).", breakdown: { facilities: slikPay.items.length } }
    : none("Butuh tanggal jatuh tempo tiap tagihan atau data SLIK untuk menilai tepat waktu.");
  return { income_consistency, saving, payment, dti };
}

/** Versi ber-cache untuk tampilan (dihitung sekali per state, tanggal, dan jumlah fasilitas SLIK). */
export const indicativeStatementScores = memoByState((state: State, today: string, credits: any[] = []) => computeIndicativeStatementScores(state, today, credits), (today, credits = []) => today + "|" + credits.length + "|" + JSON.stringify(credits).length) as (state: State, today: string, credits?: any[]) => Record<IndicativeKey, Indicative>;
