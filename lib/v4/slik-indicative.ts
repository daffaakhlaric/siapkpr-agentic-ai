// Skor SLIK SEMENTARA dari data fasilitas kredit (kol saat ini, kol terburuk dan tanggalnya, status berjalan).
// Rumus resmi (slik-proposal-v4-draft) masih draf: definisi S, R, T, D, basis log, dan normalisasi A belum ditetapkan.
// Skor ini hanya agar analis melihat angka otomatis; TIDAK masuk Credit Score resmi dan tidak disimpan ke state.scores.
// TODO(BTN): SEMENTARA. Penalti di bawah (kol terburuk 0/5/15/25/40, kol saat ini 0/10/25/40/60, bobot kebaruan 1/0,6/0,3)
// adalah asumsi kerja kami, bukan ketetapan BTN. Ganti dengan rumus resmi bila sudah final.
import { facilities, writtenOff } from "./bank-detail";

export const slikIndicativeProvisional = true;
const WORST = [0, 0, 5, 15, 25, 40];
const NOW = [0, 0, 10, 25, 40, 60];
const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + (Number(to.slice(5, 7)) - Number(from.slice(5, 7)));

export type SlikIndicative = { score: number | null; reason: string; items: { org: string; penalty: number; note: string }[]; /** Jumlah penalti semua fasilitas dan hasil 100 − total sebelum dibatasi 0–100. */ totalPenalty?: number; rawScore?: number };

export function indicativeSlikScore(credits: any[], today: string): SlikIndicative {
  const list = facilities(credits || [], today);
  if (!list.length) return { score: null, reason: "Belum ada fasilitas kredit dari BI Checking.", items: [] };
  const items = list.map((f) => {
    const notes: string[] = [];
    let worstP = 0, nowP = 0;
    if (f.kolWorst && f.kolWorst > 1) {
      // Hapus buku tanpa tanggal kol terburuk: dicatat di bulan mulai pinjaman (sama seperti grid SLIK).
      const wd = f.worstDate ?? (writtenOff(f) ? f.start : null);
      const age = wd ? monthsBetween(wd, today) : null;
      const factor = age === null || age <= 12 ? 1 : age <= 36 ? 0.6 : 0.3;
      const p = WORST[f.kolWorst] * factor;
      worstP = p;
      notes.push(`kol terburuk ${f.kolWorst}${f.worstDate ? " (" + f.worstDate.slice(0, 7) + ")" : ""}: −${Math.round(p * 10) / 10}`);
    }
    if (f.active && f.kolNow && f.kolNow > 1) {
      nowP = NOW[f.kolNow];
      notes.push(`kol saat ini ${f.kolNow}: −${NOW[f.kolNow]}`);
    }
    // Kol terburuk dan kol saat ini sering peristiwa yang sama (kol 5 sekarang = kol 5 terburuk): ambil penalti terbesar, jangan dijumlah dua kali.
    const penalty = Math.max(worstP, nowP);
    if (worstP > 0 && nowP > 0) notes.push(`dihitung yang terbesar: −${Math.round(penalty * 10) / 10}`);
    return { org: f.org, penalty, note: notes.join("; ") || "lancar" };
  });
  const total = items.reduce((n, i) => n + i.penalty, 0);
  return { totalPenalty: Math.round(total * 10) / 10, rawScore: Math.round(100 - total), score: Math.max(0, Math.round(100 - total)), reason: "Dari kol saat ini dan kol terburuk tiap fasilitas. Rumus resmi masih draf.", items };
}
