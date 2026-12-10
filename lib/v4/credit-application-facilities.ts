// Credit Application Score dari daftar fasilitas SLIK (cadangan bila riwayat kontrak/pengajuan lengkap tidak ada):
// Skor = 100 − U_penalty − S_penalty + S_reward.
//  - U: tiap pengajuan tanpa agunan dalam 1 tahun terakhir (disetujui atau ditolak) dikenai penalti.
//  - S_reward: tiap pengajuan beragunan DISETUJUI dalam 1 tahun terakhir mendapat imbalan; S_penalty: yang DITOLAK dikenai penalti.
// Daftar fasilitas hanya memuat pengajuan yang disetujui; pengajuan ditolak tidak tercatat (dihitung 0 dan ditandai tidak tersedia).
// SEMENTARA: jenis agunan ditebak dari jenis kredit dan nama kreditur; bobot dari simulasi (cas-contract-proxy-draft-1), belum ditetapkan BTN.
// TODO(BTN): ganti dengan data agunan dan bobot resmi.
import { facilities } from "./bank-detail";
import { applicationSimulationWeights } from "./credit-application-simulation";

const securedHint = /kpr|rumah|properti|ruko|tanah|mobil|motor|kendaraan|otomotif|auto|vehicle|agunan|hipotek|mortgage|leasing|toyota|honda|suzuki|nissan|mitsubishi|daihatsu|yamaha|adira|bfi|baf\b|federal international|wom finance|oto\b/i;

export type CasFacilityRow = { creditor: string; date: string; category: "Tanpa agunan" | "Beragunan"; points: number };

export function casFromFacilities(credits: any[], today: string) {
  const d = new Date(today + "T00:00:00Z");
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  const cutoff = d.toISOString().slice(0, 10);
  const W = applicationSimulationWeights;
  const rows: CasFacilityRow[] = [];
  for (const f of facilities(credits || [], today)) {
    if (!f.start || f.start <= cutoff || f.start > today) continue;
    const secured = securedHint.test(`${f.type} ${f.org}`);
    rows.push({ creditor: f.org, date: f.start, category: secured ? "Beragunan" : "Tanpa agunan", points: secured ? W.approval_reward : -W.unsecured_penalty });
  }
  const counts = { unsecured: rows.filter((r) => r.category === "Tanpa agunan").length, secured_approved: rows.filter((r) => r.category === "Beragunan").length, secured_rejected: 0 };
  const raw = 100 - counts.unsecured * W.unsecured_penalty - counts.secured_rejected * W.rejection_penalty + counts.secured_approved * W.approval_reward;
  return { counts, rows, raw, score: credits?.length ? Math.max(0, Math.min(100, raw)) : null, weights: W, cutoff, rejectedAvailable: false };
}
