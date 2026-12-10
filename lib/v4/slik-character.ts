// Analisa karakter debitur dari data SLIK: apakah peminjam berulang ("tukang utang"), menumpuk pinjaman konsumtif, atau punya riwayat tunggakan.
// Hasil berupa label (Baik, Cukup, Waspada, Buruk), warna, dan rincian sinyal berpoin. SEMENTARA: ambang dan poin adalah asumsi kerja
// (TODO BTN: ganti dengan kebijakan resmi). Tidak masuk skor RAC resmi; dipakai sebagai peringatan untuk analis.
import { facilities, writtenOff } from "./bank-detail";

export const slikCharacterProvisional = true;
export type CharacterLevel = "good" | "fair" | "watch" | "bad";
export const characterInfo: Record<CharacterLevel, { label: string; color: string; bg: string; hint: string }> = {
  good: { label: "Baik", color: "#146c43", bg: "#dff3e6", hint: "Pinjaman wajar dan riwayat bayar bersih." },
  fair: { label: "Cukup", color: "#8a6100", bg: "#fdf0c8", hint: "Ada beberapa tanda pinjaman berulang; masih dalam batas wajar." },
  watch: { label: "Waspada", color: "#b45309", bg: "#ffe3c4", hint: "Pola meminjam sering atau menumpuk; telaah lebih dalam." },
  bad: { label: "Buruk", color: "#b42318", bg: "#fde0dd", hint: "Pola peminjam berulang atau riwayat tunggakan serius." },
};

const monthsAgo = (iso: string | null, today: string) => (iso ? (Number(today.slice(0, 4)) - Number(iso.slice(0, 4))) * 12 + (Number(today.slice(5, 7)) - Number(iso.slice(5, 7))) : null);
/** Pinjaman konsumtif atau tanpa agunan: cash loan, paylater/BNPL, kartu kredit, pinjaman online, multiguna. */
const consumptive = (type: string) => /cash loan|pay ?later|bnpl|credit card|kartu kredit|multiguna|tanpa agunan|fintech|p2p|pinjaman online|channeling/i.test(type);

export type CharacterSignal = { key: string; label: string; value: string; points: number; note: string };
export type SlikCharacter = { level: CharacterLevel | null; label: string; points: number; signals: CharacterSignal[]; summary: string; override: string | null };

export function slikCharacter(credits: any[], today: string, income?: number | null): SlikCharacter {
  const list = facilities(credits || [], today);
  if (!list.length) return { level: null, label: "Belum ada data", points: 0, signals: [], summary: "Belum ada fasilitas kredit dari BI Checking.", override: null };
  const active = list.filter((f) => f.active);
  const age = (f: { start: string | null }) => monthsAgo(f.start, today);
  const new12 = list.filter((f) => (age(f) ?? 999) <= 12).length, new3 = list.filter((f) => (age(f) ?? 999) <= 3).length, new6 = list.filter((f) => (age(f) ?? 999) <= 6).length;
  const lenders = new Set(active.map((f) => f.org.toLowerCase())).size;
  const cons = active.filter((f) => consumptive(f.type)).length;
  const consShare = active.length ? cons / active.length : 0;
  const lateNow = active.filter((f) => (f.kolNow ?? 0) >= 3);
  const late24 = list.filter((f) => (f.kolWorst ?? 0) >= 3 && (monthsAgo(f.worstDate ?? f.start, today) ?? 999) <= 24).length;
  const everLate2 = list.filter((f) => (f.kolWorst ?? 0) === 2).length;
  const off = list.filter((f) => writtenOff(f)).length;
  const installments = active.reduce((a, f) => a + (f.cicilan ?? 0), 0);
  const ratio = income && income > 0 ? installments / income : null;

  const s: CharacterSignal[] = [];
  const add = (key: string, label: string, value: string, points: number, note: string) => s.push({ key, label, value, points, note });
  add("history", "Riwayat jumlah pinjaman", `${list.length} fasilitas tercatat`, list.length >= 100 ? 2 : list.length >= 30 ? 1 : 0, "Seberapa sering debitur meminjam sepanjang riwayat SLIK: ≥ 100 = 2 poin, ≥ 30 = 1 poin.");
  add("new12", "Pinjaman baru 12 bulan terakhir", `${new12} pinjaman`, new12 >= 10 ? 3 : new12 >= 5 ? 2 : new12 >= 3 ? 1 : 0, "≥ 10 = 3 poin, ≥ 5 = 2 poin, ≥ 3 = 1 poin.");
  add("stack", "Menumpuk pinjaman (3 bulan terakhir)", `${new3} pinjaman baru (${new6} dalam 6 bulan)`, new3 >= 3 ? 2 : new3 >= 2 ? 1 : 0, "Gali lubang tutup lubang: ≥ 3 pinjaman baru dalam 3 bulan = 2 poin, 2 pinjaman = 1 poin.");
  add("lenders", "Jumlah kreditur aktif", `${lenders} kreditur · ${active.length} fasilitas aktif`, lenders >= 8 ? 2 : lenders >= 5 ? 1 : 0, "≥ 8 kreditur = 2 poin, ≥ 5 = 1 poin.");
  add("consumptive", "Porsi pinjaman konsumtif aktif", active.length ? `${Math.round(consShare * 100)}% (${cons} dari ${active.length})` : "tidak ada fasilitas aktif", active.length >= 4 && consShare >= 0.7 ? 2 : active.length >= 3 && consShare >= 0.5 ? 1 : 0, "Cash loan, paylater/BNPL, kartu kredit, pinjaman online. ≥ 70% = 2 poin, ≥ 50% = 1 poin.");
  add("late", "Riwayat tunggakan", off ? `${off} hapus buku` : lateNow.length ? `${lateNow.length} fasilitas aktif Kol 3+` : late24 ? `${late24} fasilitas Kol 3+ dalam 24 bulan` : everLate2 ? `${everLate2} fasilitas pernah Kol 2` : "bersih", off || lateNow.length ? 4 : late24 ? 2 : everLate2 ? 1 : 0, "Hapus buku atau Kol 3+ berjalan = 4 poin, Kol 3+ dalam 24 bulan = 2 poin, pernah Kol 2 = 1 poin.");
  if (ratio !== null) add("ratio", "Cicilan aktif terhadap penghasilan", `${Math.round(ratio * 100)}% (${Math.round(installments / 1e5) / 10} jt per bulan)`, ratio > 1 ? 3 : ratio > 0.6 ? 2 : ratio > 0.4 ? 1 : 0, "> 100% = 3 poin, > 60% = 2 poin, > 40% = 1 poin.");

  const points = s.reduce((a, x) => a + x.points, 0);
  // Penentu otomatis Buruk: hapus buku, atau tunggakan Kol 3+ yang sedang berjalan.
  const override = off ? "Ada pinjaman hapus buku (kredit macet)." : lateNow.length ? "Ada fasilitas aktif dengan tunggakan Kol 3 atau lebih." : null;
  const level: CharacterLevel = override || points >= 9 ? "bad" : points >= 6 ? "watch" : points >= 3 ? "fair" : "good";
  const top = [...s].filter((x) => x.points > 0).sort((a, b) => b.points - a.points).slice(0, 3).map((x) => `${x.label.toLowerCase()}: ${x.value}`);
  const summary = override ? override + (top.length ? " Juga: " + top.join("; ") + "." : "") : top.length ? `${characterInfo[level].hint} Sorotan: ${top.join("; ")}.` : characterInfo[level].hint;
  return { level, label: characterInfo[level].label, points, signals: s, summary, override };
}
