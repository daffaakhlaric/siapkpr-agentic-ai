// Perhitungan "Ringkasan Hasil SLIK" versi SiapKPR. Fungsi murni: tidak membaca database, jam, atau berkas; PDF digambar di slik-report-pdf.ts.
// Sumber: daftar kredit mentah SkorPintar (credits-borrower). Langkah 0 (diperiksa pada 794 fasilitas): `baki_debit` adalah POKOK dan
// `total_outstanding` adalah pokok + tunggakan bunga + denda. Total tagihan di sini dihitung dari pokok + bunga + denda, lalu dicocokkan dengan total_outstanding.
import { kolNum, parseDates, slikView } from "./bank-detail";
import { indicativeSlikScore, type SlikIndicative } from "./slik-indicative";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agt", "Sep", "Okt", "Nov", "Des"];
export const dateId = (iso: string | null | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "-");
export const rupiah = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "-" : "Rp " + Math.round(v).toLocaleString("id-ID"));
export const plain = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "-" : Math.round(v).toLocaleString("id-ID"));
const pct = (v: number) => `${String(Math.round(v * 10) / 10).replace(".", ",")}%`;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / DAY);
const list = (xs: (string | number)[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} dan ${xs.at(-1)}`);
const listAnd = (xs: (string | number)[]) => (xs.length < 3 ? list(xs) : `${xs.slice(0, -1).join(", ")}, dan ${xs.at(-1)}`);

/** Nomor cek: tanggal cek (WIB) dan 8 karakter id pemeriksaan; sama untuk PDF unduhan dan PDF yang dikirim ke nasabah. */
export const slikCheckNo = (createdAt: string, runId?: string | null) => {
  const wib = new Date(new Date(createdAt).getTime() + 7 * 3_600_000).toISOString().slice(0, 10).replaceAll("-", "");
  return `SLIK-${wib}-${String(runId ?? createdAt).replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase()}`;
};

export type Lender = "bank" | "fintech" | "multifinance" | "lainnya";
export type StatusKey = "lunas" | "hapus_buku" | "aktif" | "lain";
export type ReportFacility = {
  no: number; org: string; typeLabel: string; lender: Lender; status: string; statusKey: StatusKey;
  kolNow: number | null; kolWorst: number | null; worstDate: string | null; start: string | null; end: string | null;
  plafon: number | null; pokok: number; bungaTunggak: number; denda: number; total: number; rate: number | null;
  cicilan: number | null; macet: string | null; freq: number | null; restruk: number | null; restrukSince: string | null;
  /** aktif tetapi sudah lewat jatuh tempo pada tanggal cek */ overdue: boolean; actionable: boolean; action: "Lunasi" | "Opsional" | "-";
  reason: string; priorityReason: string; reportedTotal: number | null;
};
export type PathKey = "pelunasan" | "menabung";
export const REPORT_PATH_LABEL: Record<PathKey, string> = { pelunasan: "Program Pelunasan dulu, lalu menabung DP", menabung: "Program Menabung untuk Miliki (Save to Own)" };

export type SlikReport = {
  checkNo: string; printDate: string; checkDate: string; name: string; age: number | null; source: string;
  title: string; lead: string; empty: boolean;
  kol: { now: number | null; worst: number | null; headline: string; detail: string };
  totals: { facilities: number; lenders: number; actionable: number; settle: number; pokokActionable: number; pokok: number; bunga: number; denda: number; bungaDenda: number; installment: number; installmentCount: number; plafon: number };
  statusCounts: { lunas: number; hapus_buku: number; aktif: number; lain: number };
  perLender: { key: Lender; label: string; total: number }[];
  path: PathKey; pathLabel: string; pathProvisional: true;
  repayOrder: { no: number; org: string; total: number; reason: string }[];
  /** semua fasilitas, urutan tampilan: perlu tindakan (urutan pelunasan), aktif tanpa sisa, lalu lainnya menurut nomor */
  facilities: ReportFacility[];
  actionable: ReportFacility[];
  clear: ReportFacility[];
  notes: string[];
  rpc: string;
  /** Skor SLIK sementara (sama dengan layar detail): rumus resmi masih draf. */
  score: SlikIndicative;
  /** Kol per bulan 5 tahun terakhir (sama dengan layar detail). */
  kolGrid: { years: number[]; cells: (number | "unknown" | null)[][]; partial: boolean[][] };
};

const LENDER_LABEL: Record<Lender, string> = { fintech: "Pinjaman daring (fintech)", bank: "Bank", multifinance: "Pembiayaan (multifinance)", lainnya: "Lainnya" };

const statusOf = (s: unknown): { label: string; key: StatusKey } => {
  const t = String(s ?? "");
  if (/paid\s*off|lunas|closed|tutup|settled/i.test(t)) return { label: "Lunas", key: "lunas" };
  if (/written\s*off|hapus\s*buku/i.test(t)) return { label: "Hapus buku", key: "hapus_buku" };
  if (/active|aktif/i.test(t)) return { label: "Aktif", key: "aktif" };
  if (/transferred|sold|dialih/i.test(t)) return { label: "Dialihkan", key: "lain" };
  return { label: t || "-", key: "lain" };
};
const lenderOf = (jenis: string, org: string): Lender =>
  /fintech/i.test(jenis) && !/non[\s-]*fintech/i.test(jenis) ? "fintech" : /multi\s*finance|pembiayaan|\bfinance\b|leasing/i.test(org) ? "multifinance" : /\bbank\b|banks/i.test(`${jenis} ${org}`) ? "bank" : "lainnya";
const typeLabel = (jenis: string, sektor: string, lender: Lender) =>
  /credit\s*card|kartu\s*kredit/i.test(jenis) ? "Kartu kredit"
  : /bnpl|buy\s*now/i.test(jenis) ? "Paylater"
  : lender === "fintech" ? "Pinjaman daring"
  : /motorcycle|sepeda\s*motor/i.test(sektor) ? "Pembiayaan motor"
  : /vehicle|car|mobil|kendaraan/i.test(sektor) ? "Pembiayaan kendaraan"
  : /\b(housing|property|rumah|kpr|mortgage)\b/i.test(`${jenis} ${sektor}`) ? "Kredit rumah"
  : /cash\s*loan/i.test(jenis) ? (lender === "bank" ? "Pinjaman tunai bank" : "Pinjaman tunai")
  : "Lainnya";

export type ReportInput = { credits: unknown[]; checkDate: string; printDate?: string; checkNo?: string; name?: string; birthDate?: string | null; rpcText?: string | null };

export function buildSlikReport(input: ReportInput): SlikReport {
  const check = input.checkDate.slice(0, 10);
  const raw = (input.credits as Record<string, unknown>[]).filter((c) => c && c.is_visible !== false);
  const base = raw.map((c, i) => {
    const [start, end] = parseDates(c.waktu_pinjam);
    const st = statusOf(c.status);
    const jenis = String(c.jenis_kredit ?? ""), org = String(c.organisasi || "Kreditur tidak tercatat");
    const lender = lenderOf(jenis, org);
    const pokok = num(c.baki_debit) ?? 0, bunga = num(c.tunggakan_bunga) ?? 0, denda = num(c.denda) ?? 0;
    const total = pokok + bunga + denda;
    const kolNow = kolNum(c.kolektabilitas);
    const overdue = st.key === "aktif" && !!end && end < check && total > 0;
    const arrears = bunga + denda > 0;
    const actionable = st.key !== "lunas" && (st.key === "hapus_buku" || (kolNow ?? 1) >= 2 || (total > 0 && arrears) || overdue);
    const f: ReportFacility = {
      no: i + 1, org, typeLabel: typeLabel(jenis, String(c.sektor ?? ""), lender), lender, status: st.label, statusKey: st.key,
      kolNow, kolWorst: kolNum(c.kol_terburuk), worstDate: parseDates(c.tgl_kol_terburuk)[0] ?? null, start: start ?? null, end: end ?? null,
      plafon: num(c.plafon_awal), pokok, bungaTunggak: bunga, denda, total, rate: num(c.bunga), cicilan: num(c.estimasi_cicilan),
      macet: parseDates(c.tgl_macet)[0] ?? null, freq: num(c.frek_tunggakan), restruk: num(c.frek_restrukturisasi), restrukSince: parseDates(c.tgl_restrukturisasi_awal)[0] ?? null,
      overdue, actionable, action: actionable ? "Lunasi" : st.key === "aktif" ? "Opsional" : "-", reason: "", priorityReason: "", reportedTotal: num(c.total_outstanding),
    };
    return f;
  });

  // Urutan pelunasan: hapus buku dulu, lalu Kol tertinggi, lalu total tagihan terbesar; bila sama, bunga tertinggi.
  const order = base.filter((f) => f.actionable).sort((a, b) =>
    Number(b.statusKey === "hapus_buku") - Number(a.statusKey === "hapus_buku") || (b.kolNow ?? 0) - (a.kolNow ?? 0) || b.total - a.total || (b.rate ?? 0) - (a.rate ?? 0) || a.no - b.no);
  order.forEach((f, i) => {
    f.priorityReason = priorityReason(f);
    f.reason = detailReason(f, i === 0);
  });
  const clear = base.filter((f) => !f.actionable).sort((a, b) => a.no - b.no);
  const facilities = [...order, ...clear.filter((f) => f.statusKey === "aktif"), ...clear.filter((f) => f.statusKey !== "aktif")];

  const sum = (xs: ReportFacility[], k: "pokok" | "bungaTunggak" | "denda" | "total") => xs.reduce((a, f) => a + f[k], 0);
  const withInstallment = base.filter((f) => f.statusKey !== "lunas" && (f.cicilan ?? 0) > 0);
  const totals = {
    facilities: base.length, lenders: new Set(base.map((f) => f.org.toLowerCase())).size, actionable: order.length,
    settle: sum(order, "total"), pokokActionable: sum(order, "pokok"), pokok: sum(order, "pokok"), bunga: sum(order, "bungaTunggak"), denda: sum(order, "denda"),
    bungaDenda: sum(order, "bungaTunggak") + sum(order, "denda"), installment: withInstallment.reduce((a, f) => a + (f.cicilan ?? 0), 0), installmentCount: withInstallment.length,
    plafon: base.reduce((a, f) => a + (f.plafon ?? 0), 0),
  };
  const statusCounts = { lunas: 0, hapus_buku: 0, aktif: 0, lain: 0 };
  for (const f of base) statusCounts[f.statusKey]++;
  const perLender = (["fintech", "bank", "multifinance", "lainnya"] as Lender[])
    .map((key) => ({ key, label: LENDER_LABEL[key], total: sum(base.filter((f) => f.lender === key), "total") }))
    .filter((r) => r.key !== "lainnya" || r.total > 0)
    .sort((a, b) => b.total - a.total);

  const nowKols = base.filter((f) => f.statusKey !== "lunas").map((f) => f.kolNow).filter((k): k is number => k !== null);
  const kolNowMax = base.length ? (nowKols.length ? Math.max(...nowKols) : 1) : null;
  const worstKols = base.map((f) => f.kolWorst).filter((k): k is number => k !== null);
  const kolWorstMax = worstKols.length ? Math.max(...worstKols) : null;
  const path: PathKey = order.length ? "pelunasan" : "menabung";

  const birth = input.birthDate?.slice(0, 10);
  const age = birth && /^\d{4}-\d{2}-\d{2}$/.test(birth) ? Math.floor((Date.parse(check) - Date.parse(birth)) / (365.2425 * DAY)) : null;
  const small = totals.settle > 0 && totals.settle <= SMALL_SETTLE;
  const title = !base.length ? "Tidak ada riwayat kredit tercatat." : order.length ? `Ada ${order.length} pinjaman yang perlu diselesaikan sebelum mengajukan KPR.` : "Riwayat kredit lancar, tidak ada pinjaman yang perlu diselesaikan.";
  const lead = !base.length ? "SLIK belum mencatat pinjaman atas nama nasabah. Jalur menabung membantu membangun riwayat kredit yang tercatat."
    : order.length ? `Total yang perlu dibayar ${rupiah(totals.settle)}, termasuk bunga dan denda tertunggak.${small ? " Jumlahnya kecil, jadi jalur pelunasan bisa diselesaikan lebih dulu." : " Rencana pelunasan disusun bersama tim."}`
    : "Semua fasilitas lancar atau sudah lunas. Jalur berikutnya disesuaikan dengan tujuan nasabah.";

  const visible = raw as Record<string, unknown>[];
  const view = slikView(visible, null, check);
  return {
    score: indicativeSlikScore(visible, check),
    kolGrid: { years: view.years, cells: view.grid as (number | "unknown" | null)[][], partial: view.gridPartial },
    checkNo: input.checkNo || "-", printDate: (input.printDate ?? check).slice(0, 10), checkDate: check, name: input.name?.trim() || "Nasabah", age, source: "SLIK OJK via mitra",
    title, lead, empty: !base.length,
    kol: { now: kolNowMax, worst: kolWorstMax, headline: kolHeadline(kolNowMax), detail: kolDetail(base, statusCounts) },
    totals, statusCounts, perLender, path, pathLabel: REPORT_PATH_LABEL[path], pathProvisional: true,
    repayOrder: order.map((f) => ({ no: f.no, org: f.org, total: f.total, reason: f.priorityReason })),
    facilities, actionable: order, clear, notes: dataNotes(base),
    rpc: input.rpcText?.trim() || "Belum dihitung. Penghasilan akan dilengkapi setelah tahap ini.",
  };
}

/** Batas "jumlahnya kecil" untuk kalimat pembuka. SEMENTARA: belum diputuskan pemilik. */
export const SMALL_SETTLE = 5_000_000;
const HIGH_RATE = 60;

function priorityReason(f: ReportFacility) {
  if (f.statusKey === "hapus_buku") {
    const parts = ["Hapus buku"];
    if (f.rate !== null && f.rate >= HIGH_RATE) parts.push(`bunga ${pct(f.rate)}`);
    if (f.denda > 0) parts.push(`denda ${rupiah(f.denda)}`);
    return parts.length > 1 ? parts.join(", ") + "." : f.macet ? `Hapus buku sejak ${dateId(f.macet)}.` : "Hapus buku.";
  }
  const parts = ["Masih aktif"];
  if (f.overdue && f.end) parts.push(`sudah lewat jatuh tempo ${dateId(f.end)}`);
  else if ((f.kolNow ?? 1) >= 2) parts.push(`Kol ${f.kolNow}`);
  if ((f.freq ?? 0) > 0) parts.push(`tunggakan ${f.freq} kali`);
  return parts.join(", ") + ".";
}
function detailReason(f: ReportFacility, first: boolean) {
  const out: string[] = [];
  if (f.macet && f.start && f.statusKey === "hapus_buku") {
    const d = days(f.start, f.macet);
    if (d >= 0 && d <= 30) out.push(`Macet sejak ${d} hari setelah pinjaman dimulai.`);
  }
  if (f.statusKey === "hapus_buku" && f.denda > 0 && f.pokok > 0 && f.denda / f.pokok >= 0.25) out.push(`Denda sudah ${Math.round((f.denda / f.pokok) * 100)}% dari pokok${first ? ", jadi ini prioritas pertama" : ""}.`);
  if (f.statusKey === "hapus_buku" && f.lender === "bank" && !out.length) out.push(`Pinjaman bank yang macet. ${f.total <= 1_000_000 ? "Sisa kecil, dan " : ""}pelunasan bisa langsung diminta konfirmasinya ke bank.`);
  if (f.statusKey === "aktif" && f.overdue) {
    out.push(`Status saat ini Kol ${f.kolNow ?? "-"}, tetapi sudah lewat jatuh tempo${(f.kolWorst ?? 1) >= 5 ? " dan pernah Kol 5" : ""}.${f.plafon !== null && f.pokok > f.plafon ? " Pokok tersisa lebih besar dari plafon awal karena tunggakan terus berjalan." : ""}`);
  }
  if (!out.length) out.push(f.statusKey === "hapus_buku" ? "Hapus buku: kewajiban tetap tercatat di SLIK sampai diselesaikan." : `Masih ada tunggakan ${rupiah(f.bungaTunggak + f.denda)}; minta rincian tagihan ke lembaga.`);
  return out.join(" ");
}
function kolHeadline(k: number | null) {
  if (k === null) return "Belum ada fasilitas dengan Kol tercatat.";
  if (k >= 5) return "Kolektibilitas terburuk Kol 5 (macet). Bank umumnya tidak memproses KPR selama status ini belum diselesaikan.";
  if (k === 4) return "Kolektibilitas Kol 4 (diragukan). Bank umumnya menolak KPR sampai tunggakan diselesaikan.";
  if (k === 3) return "Kolektibilitas Kol 3 (kurang lancar). Tunggakan perlu diselesaikan sebelum pengajuan KPR.";
  if (k === 2) return "Kolektibilitas Kol 2 (dalam perhatian khusus). Sebaiknya dilancarkan dulu sebelum mengajukan KPR.";
  return "Kolektibilitas Kol 1 (lancar). Riwayat kredit tidak menghalangi pengajuan KPR.";
}
function kolDetail(fs: ReportFacility[], c: { lunas: number }) {
  const wo = fs.filter((f) => f.statusKey === "hapus_buku").length;
  const act = fs.filter((f) => f.statusKey === "aktif" && f.actionable).length;
  const parts: string[] = [];
  if (wo) parts.push(`${wo} fasilitas berstatus hapus buku`);
  if (act) parts.push(`${act} fasilitas aktif masih punya tunggakan${fs.some((f) => f.statusKey === "aktif" && f.actionable && f.bungaTunggak + f.denda > 0) ? " bunga dan denda" : ""}`);
  const first = parts.length ? list(parts) + "." : "";
  return [first, c.lunas ? `${c.lunas} fasilitas lain sudah lunas.` : ""].filter(Boolean).join(" ");
}

/** Catatan pemeriksaan data. Aturan serupa digabung per jenis (satu butir mencantumkan semua fasilitas), supaya laporan tetap ringkas. */
function dataNotes(fs: ReportFacility[]): string[] {
  const notes: string[] = [];
  const late = fs.filter((f) => f.statusKey === "lunas" && f.worstDate && f.end && f.worstDate > f.end && (f.kolWorst ?? 1) >= 2);
  if (late.length) notes.push(`Fasilitas ${list(late.map((f) => f.no))} berstatus lunas, tetapi Kol terburuknya tercatat pada tanggal setelah lunas (${list(late.map((f) => dateId(f.worstDate)))}). Bisa jadi data pelaporan lembaga terlambat diperbarui.`);
  const diff = fs.filter((f) => f.reportedTotal !== null && Math.round(f.reportedTotal) !== Math.round(f.pokok));
  if (diff.length) {
    const same = diff.every((f) => Math.round(f.reportedTotal!) === Math.round(f.total));
    notes.push(`Pada fasilitas ${listAnd(diff.map((f) => f.no))}, baki debit di tabel ringkasan berbeda dengan detail. ${same ? "Selisihnya sama dengan tunggakan bunga ditambah denda, jadi laporan ini memakai keduanya: pokok dan total tagihan." : "Selisihnya tidak sama dengan tunggakan bunga ditambah denda; angka perlu dicek tim sebelum dipakai."}`);
  }
  for (const f of fs) {
    const c: string[] = [];
    if (f.overdue) c.push("masih aktif setelah jatuh tempo");
    if (f.plafon !== null && f.pokok > f.plafon) c.push("pokoknya lebih besar dari plafon awal");
    if (f.kolNow === 1 && (f.freq ?? 0) >= 6) c.push(`berstatus Kol 1 padahal tunggakan tercatat ${f.freq} kali`);
    if (c.length) notes.push(`Fasilitas ${f.no} ${listAnd(c)}.`);
  }
  return notes;
}
