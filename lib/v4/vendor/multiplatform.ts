// Multiplatform detection (v11): jumlah penanya NIK dan nomor HP di platform lain.
// Endpoint: POST {base}/openapi/default-detection/v11/multi-platform  body { idNumber, phoneNumber(+628...), includeSelf? }
// Hasil = 60 fitur GD_X_1..GD_X_60 (1-30 NIK, 31-60 nomor HP).
// Informasi pendukung analis saja: TIDAK masuk skor RAC dan tidak memicu keputusan otomatis.
import { createHash } from "node:crypto";
import type { AdvanceClient, VendorResult } from "./advance";

export const MULTIPLATFORM_PATH = "/openapi/default-detection/v11/multi-platform";

/** Normalisasi nomor HP Indonesia ke +628xxxxxxxxx. null bila tidak valid (cek lokal, gratis). */
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let d = raw.replace(/[\s.\-()]/g, "");
  if (d.startsWith("+62")) d = d.slice(3);
  else if (d.startsWith("62")) d = d.slice(2);
  else if (d.startsWith("0")) d = d.slice(1);
  if (!/^8\d{8,12}$/.test(d)) return null;
  return "+62" + d;
}
export const validNik = (raw: unknown): raw is string => typeof raw === "string" && /^[1-9]\d{15}$/.test(raw);
export const maskPhone = (p: string) => (p.length > 7 ? p.slice(0, 5) + "•".repeat(p.length - 8) + p.slice(-3) : "•••");
/** Hash masukan untuk idempotensi; nilai mentah tidak disimpan. */
export const inputHash = (org: string, nik: string, phone: string) => createHash("sha256").update(`${org}|multiplatform|${nik}|${phone}`).digest("hex");

// Pemetaan fitur dari dua contoh resmi di spesifikasi (GD_X_9 = MULTI_FINANCE 24 jam NIK, GD_X_33 = P2P 24 jam nomor HP):
// per sisi (NIK offset 0, HP offset 30): 1 = jam sejak pertama ditanya, 2 = jam sejak terakhir ditanya,
// lalu empat segmen berurutan (P2P 3..8, MULTI_FINANCE 9..14, LOAN_SUPERMARKET 15..20, OTHER 21..26),
// tiap segmen enam jendela (24 jam, 7, 30, 90, 180, 360 hari); 27..30 persentil.
// TODO: konfirmasi pemetaan ini dengan tabel fitur lengkap di dokumen vendor sebelum dipakai resmi.
export const segments = ["P2P", "MULTI_FINANCE", "LOAN_SUPERMARKET", "OTHER"] as const;
export const windows = ["24h", "7d", "30d", "90d", "180d", "360d"] as const;
export const mappingProvisional = true;
export function featureIndex(side: "nik" | "phone", segment: (typeof segments)[number], window: (typeof windows)[number]) {
  return (side === "phone" ? 30 : 0) + 3 + segments.indexOf(segment) * 6 + windows.indexOf(window);
}
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);

/** SEMENTARA (TODO, tunggu BTN): "banyak pengajuan di platform lain" bila 7 hari > 3 atau 30 hari > 5 (NIK atau HP). */
export const multiplatformThresholds = { d7: 3, d30: 5 } as const;
export const thresholdsProvisional = true;

export type MultiplatformSummary = {
  nik: Record<"d7" | "d30" | "d90", number | null>;
  phone: Record<"d7" | "d30" | "d90", number | null>;
  bySegment30d: Record<string, { nik: number | null; phone: number | null }>;
  flagged: boolean;
  noRecord: boolean;
};
export function summarize(data: Record<string, unknown> | null | undefined, noRecord = false): MultiplatformSummary {
  const g = (i: number) => num(data?.[`GD_X_${i}`]);
  const total = (side: "nik" | "phone", w: (typeof windows)[number]) => {
    const v = segments.map((s) => g(featureIndex(side, s, w)));
    return v.every((x) => x === null) ? (noRecord ? 0 : null) : v.reduce<number>((a, x) => a + (x ?? 0), 0);
  };
  const side = (s: "nik" | "phone") => ({ d7: total(s, "7d"), d30: total(s, "30d"), d90: total(s, "90d") });
  const nik = side("nik"),
    phone = side("phone");
  const over = (x: { d7: number | null; d30: number | null }) => (x.d7 ?? 0) > multiplatformThresholds.d7 || (x.d30 ?? 0) > multiplatformThresholds.d30;
  return {
    nik,
    phone,
    bySegment30d: Object.fromEntries(segments.map((s) => [s, { nik: g(featureIndex("nik", s, "30d")), phone: g(featureIndex("phone", s, "30d")) }])),
    flagged: over(nik) || over(phone),
    noRecord,
  };
}

/** Status hasil vendor -> status pemeriksaan. PAY: SUCCESS dan NO_QUERY_RECORD (ditagih, jangan diulang otomatis). */
export function outcome(res: VendorResult): { status: "success" | "no_record" | "failed"; billed: boolean; retryable: boolean; message: string } {
  if (res.code === "SUCCESS") return { status: "success", billed: true, retryable: false, message: "Selesai." };
  if (res.code === "NO_QUERY_RECORD") return { status: "no_record", billed: true, retryable: false, message: "Tidak ada riwayat pengajuan di platform lain." };
  const msg: Record<string, string> = {
    PARAMETER_ERROR: "Data NIK atau nomor HP ditolak layanan. Periksa lalu jalankan lagi (tidak ditagih).",
    RETRY_LATER: "Layanan sibuk. Coba lagi nanti (tidak ditagih).",
    SERVICE_BUSY: "Layanan sibuk. Coba lagi nanti.",
    OVER_QUERY_LIMIT: "Batas permintaan layanan tercapai. Coba lagi nanti.",
    INSUFFICIENT_BALANCE: "Saldo layanan verifikasi habis. Hubungi admin SiapKPR.",
    IAM_FAILED: "Autentikasi layanan verifikasi gagal. Hubungi admin SiapKPR.",
    ACCOUNT_DISABLED: "Akun layanan verifikasi nonaktif. Hubungi admin SiapKPR.",
  };
  return { status: "failed", billed: res.pricing === "PAY", retryable: ["PARAMETER_ERROR", "RETRY_LATER", "SERVICE_BUSY", "OVER_QUERY_LIMIT"].includes(res.code), message: msg[res.code] || `Pemeriksaan gagal (${res.code}).` };
}

export async function runMultiplatform(client: AdvanceClient, nik: string, phone: string) {
  return client.call(MULTIPLATFORM_PATH, { idNumber: nik, phoneNumber: phone, includeSelf: "exclude" });
}

/** Mode dummy: hasil deterministik dari masukan, jelas bertanda data contoh. Tidak memanggil jaringan. */
export function dummyMultiplatform(nik: string, phone: string): VendorResult {
  const h = createHash("sha256").update(nik + phone).digest();
  if (h[0] % 5 === 0) return { code: "NO_QUERY_RECORD", message: "dummy", data: null, transactionId: "dummy-" + h.toString("hex").slice(0, 12), pricing: "FREE", retryAfter: null, httpStatus: 200 };
  const data: Record<string, number> = {};
  for (let i = 1; i <= 60; i++) data[`GD_X_${i}`] = h[i % 32] % 4;
  return { code: "SUCCESS", message: "dummy", data, transactionId: "dummy-" + h.toString("hex").slice(0, 12), pricing: "FREE", retryAfter: null, httpStatus: 200 };
}
