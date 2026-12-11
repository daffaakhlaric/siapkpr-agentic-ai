// Hitungan program pembayaran DP untuk nasabah (admin SiapKPR). Fungsi murni, bilangan bulat rupiah (BigInt), tanpa AI.
// Mengikuti contoh Excel pemilik (harga 700 juta, 12 bulan): DP 5% dan fee SiapKPR 2% dari harga; nasabah hanya membayar cicilan
// bulanan (DP + fee). Rincian pajak hanya untuk admin:
//   PPN 11% dari DP (harga sudah termasuk PPN)  = DP x 11/111
//   PPh final 2,5% dari DP                       -> Net DP ke developer = DP - PPN - PPh final
//   PPh 23 2% dari fee                           -> Net fee SiapKPR   = fee - PPh 23
// Pembagian per bulan memakai allocate() yang sama dengan mesin Save to Own: bulan terakhir menyerap sisa, jumlah tepat sampai rupiah.
import { allocate } from "./finance";

export type ProjectKind = "commercial" | "subsidy";
export const PROJECT_KIND_LABEL: Record<ProjectKind, string> = { commercial: "Komersil", subsidy: "Subsidi" };
/** Pilihan lama program per jenis proyek: komersil 6 atau 12 bulan, subsidi 3 atau 6 bulan. */
export const PERIODS_BY_KIND: Record<ProjectKind, readonly (3 | 6 | 12)[]> = { commercial: [6, 12], subsidy: [3, 6] };
export const periodsFor = (kind: ProjectKind | undefined | null): readonly (3 | 6 | 12)[] => PERIODS_BY_KIND[kind === "subsidy" ? "subsidy" : "commercial"];
export const periodAllowed = (kind: ProjectKind | undefined | null, period: number) => (periodsFor(kind) as readonly number[]).includes(period);
/** Perkiraan tabungan bulanan program subsidi (menabung di bank), hanya catatan; bukan angka hitungan. */
export const SUBSIDY_SAVING_HINT = 1_500_000;

export const DP_PERCENT = 5n, FEE_PERCENT = 2n;
const div = (num: bigint, den: bigint) => (num * 2n + den) / (den * 2n); // pembulatan setengah ke atas, nilai tidak negatif

export type DpRow = { month: number; dp: number; ppn: number; pphFinal: number; netDp: number; fee: number; pph23: number; netFee: number; /** yang dibayar nasabah */ customer: number };
export type DpProgram = {
  kind: ProjectKind;
  price: number;
  period: number;
  dp: number;
  ppn: number;
  pphFinal: number;
  netDp: number;
  fee: number;
  pph23: number;
  netFee: number;
  /** DP + fee: total yang dibayar nasabah selama program */
  customerTotal: number;
  rows: DpRow[];
};

export function dpProgram(input: { price: number; period: number; kind?: ProjectKind }): DpProgram {
  const { price, period } = input;
  if (!Number.isSafeInteger(price) || price <= 0) throw new Error("Harga rumah harus bilangan bulat rupiah lebih dari 0.");
  if (!Number.isInteger(period) || period < 1 || period > 36) throw new Error("Periode tidak valid.");
  const kind: ProjectKind = input.kind === "subsidy" ? "subsidy" : "commercial";
  const p = BigInt(price);
  const dp = div(p * DP_PERCENT, 100n);
  const ppn = div(dp * 11n, 111n);
  const pphFinal = div(dp * 25n, 1000n);
  const netDp = dp - ppn - pphFinal;
  const fee = div(p * FEE_PERCENT, 100n);
  const pph23 = div(fee * 2n, 100n);
  const netFee = fee - pph23;
  const n = (v: bigint) => Number(v);
  const [aDp, aPpn, aPph, aNetDp, aFee, aPph23, aNetFee] = [dp, ppn, pphFinal, netDp, fee, pph23, netFee].map((v) => allocate(n(v), period));
  const rows: DpRow[] = Array.from({ length: period }, (_, i) => ({ month: i + 1, dp: aDp[i], ppn: aPpn[i], pphFinal: aPph[i], netDp: aNetDp[i], fee: aFee[i], pph23: aPph23[i], netFee: aNetFee[i], customer: aDp[i] + aFee[i] }));
  return { kind, price, period, dp: n(dp), ppn: n(ppn), pphFinal: n(pphFinal), netDp: n(netDp), fee: n(fee), pph23: n(pph23), netFee: n(netFee), customerTotal: n(dp + fee), rows };
}
