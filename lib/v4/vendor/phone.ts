// True Phone Check (dokumen vendor "True Phone Check"): kecocokan NIK dengan nomor HP dan usia nomor dari operator.
// Endpoint: POST {base}/openapi/luban/api/v1/telecom/verify  body { idNumber, phoneNumber }
// Penagihan: SUCCESS = PAY; NO_RECORD, PARAMETER_ERROR, RETRY_LATER = FREE. Hasil PAY tidak diulang otomatis.
// Yang disimpan hanya ringkasan angka; NIK dan nomor HP mentah tidak pernah disimpan.
import { createHash } from "node:crypto";
import type { AdvanceClient, VendorResult } from "./advance";

export const TRUE_PHONE_PATH = "/openapi/luban/api/v1/telecom/verify";
export const phoneHash = (org: string, nik: string, phone: string) => createHash("sha256").update(`${org}|phone|${nik}|${phone}`).digest("hex");

export type PhoneMatch = "match" | "historical" | "no_match" | null;
export type PhoneSummary = {
  match: PhoneMatch;
  /** Hari sejak nomor pertama kali terdaftar atas NIK mana pun. */
  tenureDays: number | null;
  /** Hari nomor terdaftar atas NIK pemohon (hanya bila cocok). */
  tenureOnNikDays: number | null;
  /** Jumlah NIK berbeda yang pernah terdaftar di nomor ini. */
  registeredIdCount: number | null;
  daysSinceDeregistered: number | null;
  registeredOn: string | null;
  noRecord?: boolean;
};
const int = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN; return Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };

export function summarizePhone(data: Record<string, unknown> | null | undefined): PhoneSummary {
  const tag = String(data?.matchResultTag ?? "");
  const date = typeof data?.registrationDateOnInputNik === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.registrationDateOnInputNik) ? data.registrationDateOnInputNik : null;
  return {
    match: tag === "1" ? "match" : tag === "2" ? "historical" : tag === "0" ? "no_match" : null,
    tenureDays: int(data?.phoneTenure),
    tenureOnNikDays: int(data?.phoneTenureOnNik),
    registeredIdCount: int(data?.registeredIdCount),
    daysSinceDeregistered: int(data?.daysSinceNikDeregistered),
    registeredOn: date,
  };
}

/** Status hasil -> status pemeriksaan. Hanya SUCCESS yang ditagih. */
export function phoneOutcome(res: VendorResult): { status: "success" | "no_record" | "failed"; message: string } {
  if (res.code === "SUCCESS") return { status: "success", message: "Selesai." };
  if (res.code === "NO_RECORD") return { status: "no_record", message: "Operator tidak punya data untuk nomor ini (tidak ditagih)." };
  const msg: Record<string, string> = {
    PARAMETER_ERROR: "NIK atau nomor HP ditolak layanan. Periksa lalu jalankan lagi (tidak ditagih).",
    RETRY_LATER: "Layanan sibuk. Coba lagi nanti (tidak ditagih).",
    SERVICE_BUSY: "Layanan sibuk. Coba lagi nanti.",
    OVER_QUERY_LIMIT: "Batas permintaan layanan tercapai. Coba lagi nanti.",
    INSUFFICIENT_BALANCE: "Saldo layanan verifikasi habis. Hubungi admin SiapKPR.",
    IAM_FAILED: "Autentikasi layanan verifikasi gagal. Hubungi admin SiapKPR.",
    ACCOUNT_DISABLED: "Akun layanan verifikasi nonaktif. Hubungi admin SiapKPR.",
  };
  return { status: "failed", message: msg[res.code] || `Pemeriksaan gagal (${res.code}).` };
}

export async function runTruePhone(client: AdvanceClient, nik: string, phone: string) {
  return client.call(TRUE_PHONE_PATH, { idNumber: nik, phoneNumber: phone });
}

/** Mode dummy: hasil deterministik, jelas bertanda data contoh. Selalu berisi data agar tampilan bisa dilihat. Tidak memanggil jaringan. */
export function dummyTruePhone(nik: string, phone: string): VendorResult {
  const h = createHash("sha256").update("phone" + nik + phone).digest();
  const trx = "dummy-" + h.toString("hex").slice(0, 12);
  const tag = h[1] % 6 === 0 ? "0" : h[1] % 6 === 1 ? "2" : "1";
  const tenure = 200 + (h[2] * 13) % 3000;
  return { code: "SUCCESS", message: "dummy", transactionId: trx, pricing: "FREE", retryAfter: null, httpStatus: 200, data: { matchResultTag: tag, phoneTenure: String(tenure), registeredIdCount: String(1 + (h[3] % 3)), phoneTenureOnNik: tag === "1" ? String(tenure - (h[4] % 100)) : null, daysSinceNikDeregistered: tag === "2" ? String(30 + h[5]) : null, registrationDateOnInputNik: tag === "0" ? null : "2020-01-15" } };
}

export { phoneAgePoints, phoneAgeProvisional, yearsText } from "./phone-text";
