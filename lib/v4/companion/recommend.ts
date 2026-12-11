// Jalur yang disarankan untuk prospek setelah SLIK (Fase 3B langkah 5). Aturan deterministik, bukan model.
// Ambang di bawah ini SEMENTARA: belum diputuskan pemilik dan belum bisa diatur di tab Aturan.
import { facilities } from "../bank-detail";

export type PathKey = "pelunasan" | "menabung" | "sewa" | "tim";
export const PATH_LABEL: Record<PathKey, string> = { pelunasan: "Pelunasan dulu", menabung: "Menabung untuk Miliki", sewa: "Sewa untuk Miliki", tim: "Dibahas bersama tim" };
export const RECOMMEND_DEFAULTS = { /** riwayat kredit lebih pendek dari ini (bulan) dianggap tipis */ thinHistoryMonths: 12 };

export type SlikFacts = { active: number; bad: number; badBank: number; badOnline: number; badCard: number; historyMonths: number | null };
/** Profil dari konsultasi awal; null berarti belum diketahui. */
export type Profile = { wantsToMoveSoon?: boolean | null; canPayMonthly?: boolean | null };

const kindOf = (type: string, org: string): "card" | "online" | "bank" =>
  /kartu\s*kredit|credit\s*card/i.test(type) ? "card" : /fintech|p2p|daring|online|pinjaman\s*online|kredivo|akulaku|shopee|gopay|atome|indodana|julo|adakami|kredit\s*pintar/i.test(`${type} ${org}`) ? "online" : "bank";

/** Fakta SLIK untuk pesan ke prospek: hanya jumlah, tanpa nama kreditur, nominal, atau Kol. */
export function slikFacts(raw: unknown, today: string): SlikFacts {
  const list = facilities((((raw as { credits?: unknown[] } | null)?.credits) ?? []) as never[], today);
  const active = list.filter((f) => f.active);
  const bad = active.filter((f) => typeof f.kolNow === "number" && f.kolNow >= 3);
  const starts = list.map((f) => f.start).filter((s): s is string => !!s).sort();
  const months = starts.length ? Math.max(0, Math.round((Date.parse(today) - Date.parse(starts[0])) / (30.4375 * 86_400_000))) : null;
  const n = (k: string) => bad.filter((f) => kindOf(f.type, f.org) === k).length;
  return { active: active.length, bad: bad.length, badBank: n("bank"), badOnline: n("online"), badCard: n("card"), historyMonths: months };
}

/** Urutan aturan: ada Kol 3-5 aktif lalu pelunasan; lancar dengan riwayat tipis lalu menabung; ingin segera menghuni dan mampu bayar lalu sewa; selain itu tim. */
export function recommendPath(f: SlikFacts, profile: Profile = {}, thr = RECOMMEND_DEFAULTS): PathKey {
  if (f.bad > 0) return "pelunasan";
  if (f.historyMonths === null || f.historyMonths < thr.thinHistoryMonths) return "menabung";
  if (profile.wantsToMoveSoon && profile.canPayMonthly) return "sewa";
  return "tim";
}

const MEANING: Record<PathKey, string> = {
  pelunasan: "Ada pinjaman yang masih menunggak, jadi peluang KPR paling terbantu bila itu dilunasi dulu.",
  menabung: "Riwayat kredit Kakak masih tipis, jadi peluang KPR terbantu dengan membangun kebiasaan menabung yang tercatat.",
  sewa: "Riwayat kredit Kakak lancar dan Kakak ingin segera menghuni, jadi sewa sambil menuju kepemilikan layak dipertimbangkan.",
  tim: "Riwayat kredit Kakak lancar; jalur terbaik kami bahas bersama tim sesuai tujuan Kakak.",
};
/** Variabel templat prospect_slik_result: tanpa nominal, nama kreditur, atau Kol. */
export function slikMessageVars(f: SlikFacts, path: PathKey) {
  const parts = [f.badBank ? `${f.badBank} di bank` : "", f.badOnline ? `${f.badOnline} pinjaman daring` : "", f.badCard ? `${f.badCard} kartu kredit` : ""].filter(Boolean);
  const riwayat = f.historyMonths === null ? "belum ada riwayat kredit tercatat" : f.historyMonths < 12 ? `${f.historyMonths} bulan (masih tipis)` : `${Math.floor(f.historyMonths / 12)} tahun ${f.historyMonths % 12} bulan`;
  return { status: f.bad ? "ada tunggakan" : "lancar", riwayat, aktif: String(f.active), bermasalah: f.bad ? `${f.bad} (${parts.join(", ") || "jenis belum tercatat"})` : "tidak ada", arti: MEANING[path], jalur: PATH_LABEL[path] };
}
