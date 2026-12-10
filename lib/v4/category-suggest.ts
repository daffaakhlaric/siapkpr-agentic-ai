// Saran kategori transaksi rekening koran dari keterangan (kata kunci, nama pemilik, dan pola berulang).
// Saran hanya ditampilkan; masuk ke data transaksi hanya setelah petugas menerima (aksi statement-accept-suggestions, tercatat sebagai revisi).
export type TxLike = { description: string; direction: string; category?: string; date?: string; amount?: number };

const OWN_ACCOUNT = /rek(ening)? sendiri|pindah ?buku|overbooking|own account|antar rek|transfer ke diri/;
const GENERIC_WORDS = new Set(["trsf", "e-banking", "ebanking", "bi-fast", "bifast", "db", "cr", "transfer", "ke", "dr", "dari", "switching", "kr", "otomatis", "llg", "rtgs", "mybca", "tanggal", "bif", "biaya", "txn", "setoran", "tunai", "transaksi", "debit", "tgl", "bca", "pt", "bank"]);

/** Nama pemilik (huruf besar/kecil diabaikan): ada bila minimal dua kata nama yang sama muncul di keterangan. */
function mentionsHolder(d: string, holder?: string) {
  if (!holder) return false;
  const parts = holder.toLowerCase().split(/\s+/).filter((p) => p.length >= 3);
  return parts.length >= 2 && parts.filter((p) => d.includes(p)).length >= Math.min(2, parts.length);
}

/** Saran dari satu baris (tanpa konteks bulan lain). */
export function suggestCategory(t: TxLike, holder?: string): string {
  if (t.category && t.category !== "unknown") return t.category;
  const d = t.description.toLowerCase();
  const own = OWN_ACCOUNT.test(d) || mentionsHolder(d, holder);
  if (t.direction === "credit") {
    if (/gaji|salary|payroll|pay roll|upah|honor|tunjangan/.test(d)) return "income";
    if (/\bthr\b|bonus|insentif|komisi/.test(d)) return "bonus";
    if (own) return "internal_transfer";
    return "other";
  }
  if (own) return /tabung|saving|deposito|invest/.test(d) ? "saving" : "internal_transfer";
  if (/pembayaran kartu kredit|bayar kartu kredit|credit card payment|bca card|\bcc\b|kartu kredit/.test(d)) return "card_payment";
  if (/cicilan|angsuran|\bkpr\b|pinjaman|leasing|multifinance|adira|\bbaf\b|\bfif\b|\bwom\b|\bbfi\b|toyota astra|federal international|julo|kredivo|akulaku|paylater|home credit|indodana|mandiri tunas|oto finance|koperasi|kredit/.test(d)) return "debt_payment";
  if (/tabungan|deposito|investasi|reksa ?dana|bibit|bareksa|ajaib|emas|pegadaian|\bsbn\b|saham|dplk|tapera/.test(d)) return "saving";
  if (/listrik|\bpln\b|token|pdam|internet|indihome|telkom|biznet|first media|bpjs|asuransi|pajak|pbb|sekolah|spp|kuliah|sewa|kontrak|iuran|tagihan|telkomsel|indosat|smartfren|pulsa|ftfva|virtual account|biaya adm|biaya txn|biaya|koreksi bunga|admin/.test(d)) return "non_debt_payment";
  if (/flazz|topup|top up|gopay|ovo|\bdana\b|shopee|tokopedia|grab|gojek|indomaret|alfamart|qris|ftqrs|transaksi debit|tarik tunai|tarikan|\batm\b|e-?toll|parkir|spbu|pertamina|belanja|makan|resto|cafe/.test(d)) return "daily_expense";
  // Transfer keluar ke pihak lain tanpa keterangan tujuan: tujuan tidak diketahui, bukan belanja.
  if (/trsf|transfer|bi-fast|switching|kliring|llg|rtgs/.test(d)) return "other";
  return "daily_expense";
}

const normKey = (d: string) => d.toLowerCase().replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
const distinctive = (d: string) => normKey(d).split(/[^a-z#]+/).filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w) && w !== "#").length;
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/**
 * Saran kategori dengan konteks seluruh mutasi: selain kata kunci, transaksi berulang dengan keterangan yang sama
 * (nama pihak lawan ikut terbaca) dikenali: kredit berulang minimal 3 bulan dengan nominal stabil = penghasilan;
 * debit berulang minimal 3 bulan dengan nominal sama = pembayaran utang (cicilan). Tanpa nama pihak lawan, pola berulang tidak dipakai.
 * rows.key harus unik per transaksi (mis. run.id + "|" + id).
 */
export function smartCategories(rows: (TxLike & { key: string })[], holder?: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows) out.set(r.key, suggestCategory(r, holder));
  const groups = new Map<string, (TxLike & { key: string })[]>();
  for (const r of rows) {
    if (r.category && r.category !== "unknown") continue;
    if (distinctive(r.description) < 1) continue;
    const g = `${r.direction}|${normKey(r.description)}`;
    groups.set(g, [...(groups.get(g) || []), r]);
  }
  for (const [g, list] of groups) {
    const months = new Set(list.map((r) => String(r.date || "").slice(0, 7)).filter(Boolean));
    if (months.size < 3) continue;
    const amounts = list.map((r) => r.amount || 0);
    const med = median(amounts);
    if (g.startsWith("credit|")) {
      const stable = amounts.every((a) => med > 0 && Math.abs(a - med) / med <= 0.15);
      if (stable && med >= 1_000_000) for (const r of list) if (["other", "daily_expense"].includes(out.get(r.key) || "")) out.set(r.key, "income");
    } else {
      const same = amounts.every((a) => a === amounts[0]);
      if (same && med >= 100_000) for (const r of list) if (["other", "daily_expense"].includes(out.get(r.key) || "")) out.set(r.key, "debt_payment");
    }
  }
  return out;
}
