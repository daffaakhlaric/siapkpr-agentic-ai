import { phoneAgePoints, yearsText } from "./vendor/phone-text";
// Angka halaman detail lead Bank BTN (mockup BankDetail). Semua dari data nyata; yang belum ada bernilai null.
import type { State } from "./engine";
import { initialEnrichment } from "./enrichment";
import { racDashboard } from "./rac-dashboard";
import { riskClass, riskLabels, type RiskKey } from "./bank-queue";
import type { LedgerRow } from "./check-packages";

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const sum = (...v: (number | null)[]) => (v.every((x) => x === null) ? null : v.reduce<number>((a, x) => a + (x ?? 0), 0));

/** Kemampuan bayar: penghasilan pemohon, pasangan, cicilan berjalan, estimasi cicilan KPR, dan DTI gabungan. */
export function affordability(state: State, source: any, maxDbr: number | null) {
  const e = initialEnrichment(state);
  const applicant = sum(n(e.borrower.salary), n(e.borrower.additional));
  const spouse = e.application === "joint" ? n(e.co_borrower.salary) : null;
  const combined = sum(applicant, spouse);
  const current = n(source?.visible_summary?.estimasi_cicilan_berjalan);
  // Estimasi SkorPintar; bila tidak ada, cicilan KPR usulan yang diisi petugas di langkah 7.
  // Prioritas: cicilan yang diisi petugas di wizard; lalu estimasi SkorPintar. Nilai 0 dianggap belum ada.
  const pos = (v: number | null) => (v !== null && v > 0 ? v : null);
  const kpr = pos(n(e.property.installment)) ?? pos(n(source?.kpr_installment_estimate_idr));
  const dti = combined && combined > 0 && current !== null && kpr !== null ? Math.round(((current + kpr) / combined) * 1000) / 10 : null;
  // Batas RPC khusus BTN (arahan BTN): pegawai atau fix income maks 60% dari penghasilan, wirausaha maks 35%. Total angsuran (berjalan + KPR) tidak boleh melebihi batas ini.
  // Pengaturan batas lama di Aturan & pengaturan tidak dipakai lagi untuk BTN.
  const business = e.borrower.employee_type === "business" || /usaha|wiraswasta|business/i.test(String((e.borrower as any).employment || ""));
  void maxDbr;
  const limit = business ? 35 : 60;
  return { applicant, spouse, spouseName: e.application === "joint" ? e.co_borrower.name || null : null, combined, current, kpr, dti, limit, overLimit: dti !== null && limit !== null ? dti > limit : null, joint: e.application === "joint" };
}

/** Kartu skor: skor sementara (indikatif), skor parsial dan cakupan, kelas risiko, kelompok, kontribusi vs bobot, alasan utama. */
export function scoreCard(state: State, source: any, today: string) {
  const m = racDashboard(state, source, today);
  const latest: any = state.scores.at(-1);
  const partial = latest ? (typeof latest.partial === "number" ? latest.partial : m.rows.reduce((a, r) => a + (r.contribution ?? 0), 0)) : null;
  const coverage = latest && typeof latest.coverage === "number" ? latest.coverage : m.rows.filter((r) => r.score !== null).reduce((a, r) => a + r.weight, 0);
  const official = typeof latest?.score === "number" ? latest.score : null;
  // Skor sementara = skor parsial dinormalisasi ke cakupan, hanya untuk indikasi. Tidak dipakai sebagai skor resmi.
  const indicative = partial !== null && coverage > 0 ? Math.round((partial / coverage) * 1000) / 10 : null;
  const risk: RiskKey = riskClass(official ?? indicative);
  const groupOf = (key: string) => (["income_consistency", "saving", "payment", "dti"].includes(key) ? "bank" : key === "slik" ? "slik" : "other");
  const groups = (["bank", "slik", "other"] as const).map((g) => {
    const rows = m.rows.filter((r) => groupOf(r.key) === g);
    const weight = rows.reduce((a, r) => a + r.weight, 0);
    const scored = rows.filter((r) => r.score !== null);
    const covered = scored.reduce((a, r) => a + r.weight, 0);
    const points = scored.reduce((a, r) => a + (r.contribution ?? 0), 0);
    return {
      key: g,
      label: g === "bank" ? "Rekening koran" : g === "slik" ? "SLIK" : "Profil dan perilaku",
      weight,
      points: scored.length ? Math.round(points * 10) / 10 : null,
      score: covered > 0 ? Math.round((points / covered) * 1000) / 10 : null,
      covered,
    };
  });
  const low = m.rows.filter((r) => r.score !== null && r.score < 60).sort((a, b) => (a.score ?? 0) - (b.score ?? 0));
  const reasons = [
    ...low.slice(0, 3).map((r) => `${r.label} rendah (${Math.round(r.score!)})`),
    ...(groups.find((g) => g.key === "slik")!.points === null ? ["SLIK belum dihitung"] : []),
  ];
  return {
    official,
    indicative,
    partial: partial === null ? null : Math.round(partial * 10) / 10,
    coverage,
    risk,
    riskLabel: riskLabels[risk],
    groups,
    slikMissing: groups.find((g) => g.key === "slik")!.points === null ? groups.find((g) => g.key === "slik")!.weight : 0,
    reasons,
    calculatedAt: latest?.calculated_at || null,
    calculated: m.calculated,
  };
}

/** Alur pemeriksaan lima tahap dengan waktu dari data (null = belum). */
export function reviewFlow(input: { createdAt?: string | null; ledger: LedgerRow[]; leadId: string; lastCheckedAt?: string | null; state: State }) {
  const charge = input.ledger.find((r) => r.lead_id === input.leadId && r.reason === "package");
  const score: any = input.state.scores.at(-1);
  const scoredAt = score?.calculated_at || null;
  return [
    { label: "Pengajuan masuk", detail: "Dijalankan dari form pengajuan", at: charge?.created_at || input.createdAt || null },
    { label: "Profiling otomatis", detail: "Identitas, kontak, alamat, SLIK", at: input.lastCheckedAt || null },
    { label: "Scoring dan kelas risiko", detail: "RAC 14 indikator", at: scoredAt },
    { label: "Rekomendasi ke analis", detail: "Skor, kelas risiko, alasan utama", at: scoredAt },
    { label: "Analisa lanjut", detail: "Ditindaklanjuti analis bank", at: null as string | null },
  ];
}

/* ---------- SLIK (tab SLIK) ---------- */
const MONTHS: Record<string, number> = { jan: 1, januari: 1, january: 1, feb: 2, februari: 2, february: 2, mar: 3, maret: 3, march: 3, apr: 4, april: 4, mei: 5, may: 5, jun: 6, juni: 6, june: 6, jul: 7, juli: 7, july: 7, agu: 8, agt: 8, agustus: 8, aug: 8, august: 8, sep: 9, september: 9, okt: 10, oktober: 10, oct: 10, october: 10, nov: 11, november: 11, des: 12, desember: 12, dec: 12, december: 12 };
const iso = (y: number, m: number, d = 1) => (y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);
/** Ambil tanggal dari teks bebas ("2022-02-10 s.d. 2024-12-10", "10/02/2022", "10 Feb 2022"). Urutan dipertahankan. */
export function parseDates(text: unknown): string[] {
  if (typeof text !== "string") return [];
  const out: string[] = [];
  const re = /(\d{4})-(\d{1,2})(?:-(\d{1,2}))?|(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})|(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})|([A-Za-z]{3,9})\s+(\d{4})/g;
  for (const m of text.matchAll(re)) {
    const v = m[1] ? iso(+m[1], +m[2], m[3] ? +m[3] : 1) : m[6] ? iso(+m[6], +m[5], +m[4]) : m[9] ? iso(+m[9], MONTHS[m[8].toLowerCase()] ?? 0, +m[7]) : m[11] ? iso(+m[11], MONTHS[m[10].toLowerCase()] ?? 0) : null;
    if (v) out.push(v);
  }
  return out;
}
export const kolNum = (v: unknown) => { const k = Number(String(v ?? "").replace(/\D/g, "")); return k >= 1 && k <= 5 ? k : null; };
const closedStatus = (s: unknown) => /paid|lunas|closed|tutup|selesai|settled/i.test(String(s || ""));

export type Facility = { id: string; org: string; type: string; start: string | null; end: string | null; active: boolean; kolNow: number | null; kolWorst: number | null; worstDate: string | null; plafon: number | null; baki: number | null; cicilan: number | null; status: string; overdue: number | null; raw: Record<string, unknown> };
/** Hapus buku dengan kol saat ini 5. */
export const writtenOff = (f: { status: string; kolNow: number | null }) => /written\s*off|hapus\s*buku/i.test(f.status) && f.kolNow === 5;
export function facilities(credits: any[], today: string): Facility[] {
  return (credits || []).filter((c) => c && c.is_visible !== false).map((c, i) => {
    const [start, end] = parseDates(c.waktu_pinjam);
    const closed = closedStatus(c.status);
    return {
      id: String(c.credit_id ?? i), org: String(c.organisasi || "Kreditur tidak tercatat"), type: String(c.jenis_kredit || c.kegunaan || c.sektor || "Fasilitas kredit"),
      start: start ?? null, end: end ?? null, active: !closed && (!end || end >= today || (n(c.baki_debit) ?? 0) > 0 || (kolNum(c.kolektabilitas) ?? 0) >= 3), kolNow: kolNum(c.kolektabilitas), kolWorst: kolNum(c.kol_terburuk),
      worstDate: parseDates(c.tgl_kol_terburuk)[0] ?? null, plafon: n(c.plafon_awal), baki: n(c.baki_debit), cicilan: n(c.estimasi_cicilan), status: String(c.status || "—"),
      overdue: sum(n(c.tunggakan_bunga), n(c.denda)), raw: c,
    };
  });
}
/** Ringkasan tab SLIK. Riwayat kol per bulan tidak diberikan sumber: hanya titik yang diketahui (kol terburuk + tanggalnya, kol saat ini). */
export function slikView(credits: any[], summary: any, today: string) {
  const list = facilities(credits, today);
  const year = Number(today.slice(0, 4)), month = Number(today.slice(5, 7));
  const years = [year - 4, year - 3, year - 2, year - 1, year];
  const yOf = (d: string | null) => (d ? Number(d.slice(0, 4)) : null);
  const activeIn = (f: Facility, y: number) => { const s = yOf(f.start), e = f.active ? year : yOf(f.end) ?? (f.active ? year : null); return s !== null && s <= y && (e ?? s) >= y; };
  const perYear = years.map((y) => {
    const act = list.filter((f) => activeIn(f, y));
    const fresh = list.filter((f) => yOf(f.start) === y);
    return { year: y, active: act.length, lenders: new Set(act.map((f) => f.org.toLowerCase())).size, newJt: fresh.length ? Math.round(fresh.reduce((a, f) => a + (f.plafon ?? 0), 0) / 1e5) / 10 : 0 };
  });
  const cell = (f: Facility, y: number): number | "unknown" | null => {
    if (!activeIn(f, y)) return null;
    if (writtenOff(f) && yOf(f.start) === y) return 5;
    if (f.kolWorst !== null && yOf(f.worstDate) === y) return f.kolWorst;
    if (y === year && f.active && f.kolNow !== null) return f.kolNow;
    if (f.kolWorst === 1) return 1; // kol terburuk 1 berarti selalu lancar
    return "unknown";
  };
  // Grid bulanan: kol terburuk yang DIKETAHUI di antara fasilitas berjalan bulan itu. Bila ada fasilitas berjalan tanpa data kol bulan itu,
  // sel diberi tanda sebagian (gridPartial): angka benar untuk fasilitas yang diketahui, bukan jaminan semua fasilitas.
  // Hapus buku (written off) dengan kol saat ini 5: bulan mulai pinjaman ditandai Kol 5 (permintaan petugas; sumber hanya memberi tanggal kol terburuk). Asumsi bertanda di UI.
  const kolAt = (f: Facility, key: string, isNow: boolean): number | null => {
    if (writtenOff(f) && f.start && key === f.start.slice(0, 7)) return 5;
    if (f.kolWorst === 1 && (f.kolNow === 1 || f.kolNow === null)) return 1; // kol terburuk 1: selalu lancar
    if (f.kolWorst !== null && f.worstDate?.slice(0, 7) === key) return f.kolWorst;
    if (isNow && f.active && f.kolNow !== null) return f.kolNow;
    return null;
  };
  const gridPartial: boolean[][] = [];
  const grid = years.map((y) => {
    const partialRow: boolean[] = [];
    const row = Array.from({ length: 12 }, (_, m) => {
      partialRow.push(false);
      if (y === year && m + 1 > month) return null;
      const key = `${y}-${String(m + 1).padStart(2, "0")}`;
      const act = list.filter((f) => f.start && f.start.slice(0, 7) <= key && (f.active || !f.end || f.end.slice(0, 7) >= key));
      if (!act.length) return null;
      const known = act.map((f) => kolAt(f, key, y === year && m + 1 === month)).filter((k): k is number => k !== null);
      if (!known.length) return "unknown";
      partialRow[m] = known.length < act.length;
      return Math.max(...known);
    });
    gridPartial.push(partialRow);
    return row;
  });
  const worstF = [...list].sort((a, b) => (b.kolWorst ?? 0) - (a.kolWorst ?? 0))[0];
  const active = list.filter((f) => f.active);
  return {
    list, years, perYear, cell, grid, gridPartial,
    kolNow: kolNum(summary?.kolektabilitas), kolWorst: kolNum(summary?.historical_worst_kol) ?? worstF?.kolWorst ?? null,
    worstFacility: worstF && worstF.kolWorst !== null && worstF.kolWorst > 1 ? worstF : null,
    activeTotal: n(summary?.total_pinjaman_aktif) ?? (list.length ? active.reduce((a, f) => a + (f.baki ?? 0), 0) : null),
    activeCount: active.length, lenders: new Set(active.map((f) => f.org.toLowerCase())).size,
    installments: n(summary?.estimasi_cicilan_berjalan),
    npl: list.length ? active.filter((f) => (f.kolNow ?? 0) >= 3).reduce((a, f) => a + (f.baki ?? 0), 0) : null,
    badDebt: n(summary?.total_bad_debt_idr),
  };
}

/* ---------- Profil keuangan (rekening koran) ---------- */
export type CashMonth = { month: string; inn: number; out: number; own: number; low: number | null; avg: number | null; end: number | null; count: number; confidence: number | null; check: number; source: "transaksi" | "dokumen" };
const ownMove = (c: string) => ["saving", "bonus_saving", "internal_transfer"].includes(c);
/** Arus kas per bulan dari mutasi yang dibaca. Bila mutasi belum ada, pakai angka ringkasan pada dokumen rekening. */
export function cashMonths(rows: { date: string; amount: number; direction: string; category: string; balance?: number | null; excluded?: boolean; parsing_confidence?: number }[], docs: { month: string; incoming?: number | null; outgoing?: number | null; closing?: number | null }[] = []): CashMonth[] {
  const live = rows.filter((r) => !r.excluded);
  const map = new Map<string, typeof live>();
  for (const r of [...live].sort((a, b) => a.date.localeCompare(b.date))) map.set(r.date.slice(0, 7), [...(map.get(r.date.slice(0, 7)) || []), r]);
  const out: CashMonth[] = [...map.entries()].map(([month, list]) => {
    const own = list.filter((r) => r.direction === "debit" && ownMove(r.category)).reduce((a, r) => a + r.amount, 0);
    const days = new Map<string, number>();
    for (const r of list) if (typeof r.balance === "number") days.set(r.date, r.balance);
    const bal = [...days.values()];
    const conf = list.map((r) => r.parsing_confidence).filter((x): x is number => typeof x === "number");
    return {
      month, inn: list.filter((r) => r.direction === "credit").reduce((a, r) => a + r.amount, 0), out: list.filter((r) => r.direction === "debit").reduce((a, r) => a + r.amount, 0) - own, own,
      low: bal.length ? Math.min(...bal) : null, avg: bal.length ? Math.round(bal.reduce((a, x) => a + x, 0) / bal.length) : null, end: bal.length ? bal.at(-1)! : null,
      count: list.length, confidence: conf.length ? Math.round((conf.reduce((a, x) => a + x, 0) / conf.length) * 100) : null, check: list.filter((r) => r.category === "unknown").length, source: "transaksi",
    };
  });
  for (const d of docs) if (!map.has(d.month) && typeof d.incoming === "number" && typeof d.outgoing === "number")
    out.push({ month: d.month, inn: d.incoming, out: d.outgoing, own: 0, low: null, avg: null, end: d.closing ?? null, count: 0, confidence: null, check: 0, source: "dokumen" });
  return out.sort((a, b) => a.month.localeCompare(b.month));
}
export function cashSummary(months: CashMonth[]) {
  if (!months.length) return null;
  const avg = (f: (m: CashMonth) => number | null) => { const v = months.map(f).filter((x): x is number => x !== null); return v.length ? Math.round(v.reduce((a, x) => a + x, 0) / v.length) : null; };
  const inn = avg((m) => m.inn)!, out = avg((m) => m.out)!;
  const lows = months.map((m) => m.low).filter((x): x is number => x !== null);
  return { months: months.length, inn, out, margin: inn - out, ratio: inn > 0 ? Math.round(((inn - out) / inn) * 100) : null, balance: avg((m) => m.avg), neverZero: lows.length ? lows.every((x) => x > 0) : null, own: avg((m) => m.own) };
}
/** Transaksi berulang: keterangan yang sama (tanpa angka) muncul di minimal 3 bulan. */
export function recurring(rows: { date: string; amount: number; direction: string; category: string; description: string; excluded?: boolean }[], minMonths = 3) {
  const totalMonths = new Set(rows.map((r) => r.date.slice(0, 7))).size;
  const groups = new Map<string, typeof rows>();
  for (const r of rows.filter((r) => !r.excluded)) {
    const key = r.direction + "|" + r.description.toLowerCase().replace(/[0-9/.:,-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 48);
    if (key.length > 3) groups.set(key, [...(groups.get(key) || []), r]);
  }
  return [...groups.values()].map((list) => {
    const months = new Set(list.map((r) => r.date.slice(0, 7)));
    const days = list.map((r) => Number(r.date.slice(8, 10)));
    const cats = list.map((r) => r.category);
    const category = cats.sort((a, b) => cats.filter((x) => x === b).length - cats.filter((x) => x === a).length)[0];
    return { label: list[0].description.slice(0, 60), category, direction: list[0].direction === "credit" ? "Masuk" : ownMove(category) ? "Pindah buku" : "Keluar", monthly: Math.round(list.reduce((a, r) => a + r.amount, 0) / months.size), months: months.size, of: totalMonths, dayFrom: Math.min(...days), dayTo: Math.max(...days) };
  }).filter((g) => g.months >= minMonths).sort((a, b) => b.monthly - a.monthly).slice(0, 10);
}

/* ---------- Skor (Credit Score dan Profile Score) ---------- */
export const creditScoreParts = [
  ["slik", "Skor kredit (tunggakan)"],
  ["recent_credit", "Credit Application Score"],
  ["income_consistency", "Konsistensi pendapatan"],
  ["dti", "Skor RPC"],
  ["saving", "Pola menabung"],
  ["payment", "Perilaku pembayaran"],
] as const;
type RacRow = { key: string; weight: number; score: number | null; contribution: number | null; reason: string; breakdown?: any; raw?: any };
/** Credit Score: rata-rata berbobot enam komponen yang sudah terhitung (poin tersedia saja, tidak diisi nol diam-diam). */
export function creditScore(rows: RacRow[]) {
  const items = creditScoreParts.map(([key, label]) => { const r = rows.find((x) => x.key === key); return { key, label, weight: r?.weight ?? 0, score: r?.score ?? null, reason: r?.reason || "Belum tersedia", breakdown: r?.breakdown ?? null, raw: r?.raw ?? null }; });
  const done = items.filter((i) => i.score !== null);
  const w = done.reduce((a, i) => a + i.weight, 0);
  const total = items.reduce((a, i) => a + i.weight, 0);
  return { items, score: w > 0 ? Math.round((done.reduce((a, i) => a + i.score! * i.weight, 0) / w) * 10) / 10 : null, coverage: total ? Math.round((w / total) * 100) : 0 };
}
export const profileChecks = [
  ["identity", "Verifikasi identitas (NIK cocok dengan KTP)", 30, "Cocok 30, tidak cocok 0"],
  ["nik_phone", "Kecocokan NIK dan nomor HP", 20, "Cocok 20, tidak cocok 0"],
  ["phone_age", "Usia nomor HP", 10, "5 th ke atas 10, 2 sampai 5 th 6, kurang dari 2 th 2"],
  ["company", "Validasi perusahaan (KYB)", 20, "Terverifikasi 20, ditolak 0"],
  ["address", "Verifikasi alamat", 10, "Cocok 10, tidak cocok 0"],
] as const;
/** Profile Score dari hasil verifikasi data. Cek yang belum ada hasilnya tidak dihitung (bobotnya belum masuk penyebut). */
type SvcIn = { status: string; summary?: any; sample?: boolean } | null | undefined;
/** slikFound: BI Checking (SLIK) berhasil mengembalikan data atas NIK pemohon, berarti NIK valid. domicileSame: domisili sama dengan KTP (ditandai petugas). */
export function profileScore(input: { address?: SvcIn; phone?: SvcIn; company?: SvcIn; slikFound?: boolean; domicileSame?: boolean | null }) {
  const ad = input.address, ph = input.phone;
  const pr = ph?.status === "done" ? ph.summary : null, tag = ph?.sample ? " (data contoh)" : "";
  const items = profileChecks.map(([key, label, weight, rule]) => {
    let points: number | null = null, result = "Belum tersambung ke layanan";
    if (key === "identity") {
      if (input.slikFound) { points = weight; result = "NIK terverifikasi: BI Checking (SLIK) mengembalikan data atas NIK ini"; }
      else result = "Menunggu BI Checking (SLIK)";
    }
    if (key === "nik_phone") {
      if (pr?.match === "match") { points = weight; result = `NIK cocok dengan pemilik nomor${tag}`; }
      else if (pr?.match === "no_match") { points = 0; result = `NIK tidak cocok dengan nomor${tag}`; }
      else if (pr?.match === "historical") result = `NIK pernah terdaftar di nomor ini, bukan pemilik terbaru: perlu telaah analis${tag}`;
      else if (ph?.status === "no_record") result = "Operator tidak punya data nomor ini";
      else result = "Menunggu cek nomor HP";
    }
    if (key === "phone_age") {
      const p = pr?.match === "match" ? phoneAgePoints(pr.tenureOnNikDays ?? null) : null;
      if (p !== null) { points = p; result = `Terdaftar atas NIK pemohon ${yearsText(pr.tenureOnNikDays)}${tag} (sementara)`; }
      else result = pr ? "Usia atas NIK pemohon hanya ada bila NIK cocok" : ph?.status === "no_record" ? "Operator tidak punya data nomor ini" : "Menunggu cek nomor HP";
    }
    if (key === "company") {
      const cs = input.company?.status === "done" ? (input.company.summary as any)?.status : null, tagC = input.company?.sample ? " (data contoh)" : "";
      if (cs === "APPROVED") { points = weight; result = `Perusahaan terverifikasi layanan KYB${tagC}`; }
      else if (cs === "REJECTED") { points = 0; result = `Perusahaan ditolak layanan KYB${tagC}`; }
      else if (cs) result = `Validasi perusahaan ${cs === "PENDING_REVIEW" ? "menunggu tinjauan layanan" : "perlu dikirim ulang"}: belum diberi poin${tagC}`;
      else result = input.company?.status === "not_in_package" ? "Paket tidak memuat KYB" : "Menunggu validasi perusahaan (KYB)";
    }
    if (key === "address") {
      // Tiga pemeriksaan alamat: rumah dan kantor (lokasi nomor HP), serta domisili sama dengan KTP. Hanya yang sudah ada hasil pasti yang dihitung.
      const sm = ad?.summary, tagA = ad?.sample ? " (data contoh)" : "";
      const parts: { name: string; v: "match" | "mismatch" | "review" | null }[] = [
        { name: "rumah" + (sm?.home?.band ? " pita " + sm.home.band : ""), v: sm?.home?.verdict ?? null },
        { name: "kantor" + (sm?.office?.band ? " pita " + sm.office.band : ""), v: sm?.office?.verdict ?? null },
        { name: "domisili sama KTP", v: input.domicileSame ? "match" : null },
      ];
      const decided = parts.filter((x) => x.v === "match" || x.v === "mismatch");
      if (decided.length) {
        const ok = decided.filter((x) => x.v === "match").length;
        points = Math.round((weight * ok) / decided.length * 10) / 10;
        result = decided.length + " pemeriksaan: " + decided.map((x) => x.name + (x.v === "match" ? " cocok" : " tidak cocok")).join(", ") + tagA;
      } else result = parts.some((x) => x.v === "review") ? "Perlu telaah analis" : "Menunggu verifikasi alamat";
    }
    return { key, label, weight, rule, points, result };
  });
  const avail = items.filter((i) => i.points !== null);
  const max = avail.reduce((a, i) => a + i.weight, 0), got = avail.reduce((a, i) => a + i.points!, 0);
  return { items, earned: got, available: max, score: max > 0 ? Math.round((got / max) * 1000) / 10 : null };
}
export const scoreLabel = (v: number | null) => (v === null ? "Belum ada" : v >= 80 ? "Baik" : v >= 60 ? "Cukup" : "Rendah");

/* ---------- Simulasi ---------- */
export function annuity(principal: number, years: number, ratePct: number) {
  const i = ratePct / 100 / 12, k = years * 12;
  return k <= 0 ? 0 : i === 0 ? principal / k : (principal * i) / (1 - Math.pow(1 + i, -k));
}
/** Bunga KPR bawaan (% per tahun) bila admin belum mengisi bunga bank. */
export const DEFAULT_KPR_RATE = 7;
type KprTerms = { kpr?: number | null; tenor_years?: number | null; rate_pct?: number | null; installment?: number | null };
/** Estimasi cicilan KPR per bulan dari plafon, tenor, dan bunga bank (anuitas). Null bila plafon/tenor kosong. */
export function kprInstallment(p: KprTerms): number | null {
  if (!p.kpr || !p.tenor_years) return null;
  return Math.round(annuity(p.kpr, p.tenor_years, p.rate_pct ?? DEFAULT_KPR_RATE));
}
/** Terapkan perubahan isian properti; bila plafon, tenor, atau bunga berubah, estimasi cicilan dihitung ulang otomatis. */
export function withAutoInstallment<T extends KprTerms>(prev: T, patch: Partial<T>): T {
  const next = { ...prev, ...patch };
  if (!("kpr" in patch || "tenor_years" in patch || "rate_pct" in patch)) return next;
  const auto = kprInstallment(next);
  return auto === null ? next : { ...next, installment: auto };
}
/** Plafon maksimum agar (cicilan berjalan + KPR) / penghasilan <= batas. */
export function maxPlafon(income: number, existing: number, limitPct: number, years: number, ratePct: number) {
  const room = (limitPct / 100) * income - existing;
  return room <= 0 ? 0 : Math.floor(room / annuity(1, years, ratePct));
}
