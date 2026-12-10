// Verifikasi alamat (dokumen vendor "Address Verification"):
// POST {base}/openapi/verification/v2/address-verification  header X-ACCESS-TOKEN
// body { phoneNumber: "+62…", latitude: "…", longitude: "…" }  (atau address; kita selalu memakai koordinat dari peta)
// Respons data.closestDistance = pita jarak terdekat antara lokasi nomor HP dan titik: A 0–250 m … G > 4000 m.
// Penagihan: SUCCESS = PAY; PARAMETER_ERROR, NO_RECORD, UNSUPPORTED_PHONE_OPERATOR = FREE.
// Informasi pendukung analis: tidak mengubah skor geolokasi RAC (skor tetap dari pita jarak rumah–kantor).
import { createHash } from "node:crypto";
import type { AdvanceClient, VendorResult } from "./advance";

export const ADDRESS_PATH = "/openapi/verification/v2/address-verification";
export const distanceBands: Record<string, { label: string; max: number | null; tone: "green" | "amber" | "red" }> = {
  A: { label: "0 sampai 250 m", max: 250, tone: "green" },
  B: { label: "251 sampai 500 m", max: 500, tone: "green" },
  C: { label: "501 sampai 750 m", max: 750, tone: "amber" },
  D: { label: "751 sampai 1.000 m", max: 1000, tone: "amber" },
  E: { label: "1 sampai 2 km", max: 2000, tone: "amber" },
  F: { label: "2 sampai 4 km", max: 4000, tone: "red" },
  G: { label: "lebih dari 4 km", max: null, tone: "red" },
};
/** SEMENTARA (tunggu BTN): "cocok" bila pita A atau B (≤ 500 m), "perlu telaah" C–E, "tidak cocok" F–G. */
export const bandVerdict = (band: string | null | undefined): "match" | "review" | "mismatch" | null =>
  !band || !distanceBands[band] ? null : ["A", "B"].includes(band) ? "match" : ["C", "D", "E"].includes(band) ? "review" : "mismatch";
export const verdictProvisional = true;

// Awalan operator yang didukung menurut dokumen vendor (tanpa 0/62).
const prefixes = ["817","818","819","831","832","833","838","859","877","878","879","881","882","883","884","885","886","887","888","889","895","896","897","898","899","814","815","816","855","856","857","858","851","852","853","811","812","813","821","822","823"];
/** Nomor +62 dengan awalan operator yang didukung dan panjang 10–13 digit setelah +62. */
export function supportedPhone(e164: string | null): boolean {
  if (!e164 || !/^\+62\d{9,13}$/.test(e164)) return false;
  return prefixes.includes(e164.slice(3, 6));
}
export const pointHash = (org: string, phone: string, p: { lat: number; lng: number }) => createHash("sha256").update(`${org}|address|${phone}|${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).digest("hex");

export async function runAddressVerification(client: AdvanceClient, phone: string, p: { lat: number; lng: number }) {
  return client.call(ADDRESS_PATH, { phoneNumber: phone, latitude: p.lat.toFixed(6), longitude: p.lng.toFixed(6) });
}
export function addressOutcome(res: VendorResult): { status: "success" | "no_record" | "failed"; band: string | null; message: string; retryable: boolean } {
  if (res.code === "SUCCESS") {
    const band = typeof res.data?.closestDistance === "string" ? res.data.closestDistance.toUpperCase() : null;
    return { status: "success", band: band && distanceBands[band] ? band : null, message: band && distanceBands[band] ? `Lokasi nomor HP berjarak ${distanceBands[band].label} dari titik.` : "Respons tanpa pita jarak.", retryable: false };
  }
  if (res.code === "NO_RECORD") return { status: "no_record", band: null, message: "Tidak ada data lokasi untuk nomor ini (tidak ditagih).", retryable: false };
  const msg: Record<string, string> = {
    UNSUPPORTED_PHONE_OPERATOR: "Operator nomor HP belum didukung layanan (tidak ditagih).",
    PARAMETER_ERROR: "Nomor HP atau titik lokasi ditolak layanan. Periksa lalu jalankan lagi (tidak ditagih).",
    RETRY_LATER: "Layanan sibuk. Coba lagi nanti (tidak ditagih).",
    SERVICE_BUSY: "Layanan sibuk. Coba lagi nanti (tidak ditagih).",
    INSUFFICIENT_BALANCE: "Saldo layanan verifikasi habis. Hubungi admin SiapKPR.",
    IAM_FAILED: "Autentikasi layanan verifikasi gagal. Hubungi admin SiapKPR.",
  };
  return { status: "failed", band: null, message: msg[res.code] || `Verifikasi alamat gagal (${res.code}).`, retryable: ["PARAMETER_ERROR", "RETRY_LATER", "SERVICE_BUSY"].includes(res.code) };
}
/** Mode contoh: pita deterministik dari masukan, tanpa jaringan. */
export function dummyAddress(phone: string, p: { lat: number; lng: number }): VendorResult {
  const h = createHash("sha256").update(phone + p.lat.toFixed(4) + p.lng.toFixed(4)).digest();
  return { code: "SUCCESS", message: "dummy", data: { closestDistance: "ABCDEFG"[h[0] % 7] }, transactionId: "dummy-" + h.toString("hex").slice(0, 12), pricing: "FREE", retryAfter: null, httpStatus: 200 };
}
