// Status layanan verifikasi per lead untuk UI (langkah 8 dan Detail lead > Verifikasi data).
// Nama fitur di UI: "Cek nomor HP", "Profil perusahaan pemberi kerja", "Verifikasi alamat".
import { normalizePhone } from "./multiplatform";
import type { MultiplatformSummary } from "./multiplatform";

export type ServiceKey = "multiplatform" | "phone" | "company" | "address";
export type ServiceStatus = "done" | "no_record" | "running" | "pending" | "not_connected" | "failed" | "uncertain" | "not_in_package" | "local_only";
export type ServiceView = { key: ServiceKey; label: string; status: ServiceStatus; detail: string; sample: boolean; summary?: MultiplatformSummary | Record<string, unknown> | null; at?: string | null; pricing?: string | null };
export type CheckRow = { kind: string; status: string; vendor_code: string | null; pricing: string | null; summary: any; mode: string; superseded: boolean; created_at: string; updated_at?: string };

export const serviceLabels: Record<ServiceKey, string> = {
  multiplatform: "Multiplatform detection",
  phone: "Cek nomor HP (kecocokan NIK dan usia nomor)",
  company: "Validasi perusahaan (KYB)",
  address: "Verifikasi alamat",
};

/** Validasi nomor HP: saat ini hanya cek format lokal (gratis). Endpoint kepemilikan nomor belum ada di dokumen vendor. */
export interface PhoneValidator {
  validate(phone: string): Promise<{ status: "valid" | "invalid" | "unknown"; detail: string }>;
}
export const localPhoneValidator: PhoneValidator = {
  async validate(phone) {
    return normalizePhone(phone) ? { status: "unknown", detail: "Format nomor valid. Kepemilikan nomor belum bisa dicek (layanan belum tersambung)." } : { status: "invalid", detail: "Format nomor HP tidak valid." };
  },
};

export function serviceViews(input: { checks: CheckRow[]; phone?: string | null; addressCheck?: { dummy?: boolean; status?: string } | null; charged: boolean; identityConfirmed: boolean; kyb?: boolean; kybReady?: boolean }): ServiceView[] {
  const phoneOk = input.phone ? normalizePhone(input.phone) : null;
  const pc = input.checks.filter((c) => c.kind === "phone" && !c.superseded).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const matchText: Record<string, string> = { match: "NIK cocok dengan pemilik nomor saat ini", historical: "NIK pernah terdaftar di nomor ini, bukan pemilik saat ini", no_match: "NIK tidak cocok dengan nomor ini" };
  const phone: ServiceView = pc
    ? { key: "phone", label: serviceLabels.phone, sample: pc.mode === "dummy", status: ({ success: "done", no_record: "no_record", running: "running", uncertain: "uncertain" } as Record<string, ServiceStatus>)[pc.status] || "failed", summary: pc.summary, at: pc.updated_at || pc.created_at, pricing: pc.pricing,
        detail: pc.status === "success" ? matchText[pc.summary?.match] || "Selesai." : pc.status === "no_record" ? "Operator tidak punya data untuk nomor ini." : pc.status === "running" ? "Sedang berjalan." : pc.status === "uncertain" ? "Hasil belum pasti. Rekonsiliasi sebelum mengulang." : pc.summary?.message || `Gagal (${pc.vendor_code || "galat"}).` }
    : { key: "phone", label: serviceLabels.phone, sample: false, status: input.phone ? (phoneOk ? "pending" : "failed") : "pending", detail: !input.phone ? "Nomor HP belum diisi (langkah 3)." : !phoneOk ? "Format nomor HP tidak valid." : !input.identityConfirmed ? "NIK belum terbaca dari KTP (langkah 1)." : !input.charged ? "Dijalankan setelah pemeriksaan dijalankan di langkah 8." : "Belum dijalankan. Tekan Jalankan cek nomor HP." };
  const cc = input.checks.filter((c) => c.kind === "company" && !c.superseded).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
  const coLabel: Record<string, string> = { APPROVED: "Perusahaan terverifikasi", REJECTED: "Perusahaan ditolak layanan", PENDING_REVIEW: "Menunggu tinjauan layanan", PENDING_RESUBMISSION: "Perlu dikirim ulang dengan perbaikan" };
  const company: ServiceView = cc
    ? { key: "company", label: serviceLabels.company, sample: cc.mode === "dummy", status: ({ success: "done", no_record: "no_record", running: "running", uncertain: "uncertain" } as Record<string, ServiceStatus>)[cc.status] || "failed", summary: cc.summary, at: cc.updated_at || cc.created_at, pricing: cc.pricing,
        detail: cc.status === "success" ? coLabel[cc.summary?.status] || "Selesai." : cc.status === "running" ? "Sedang berjalan." : cc.status === "uncertain" ? "Hasil belum pasti. Rekonsiliasi sebelum mengulang." : cc.summary?.message || "Gagal." }
    : !input.kyb
      ? { key: "company", label: serviceLabels.company, sample: false, status: "not_in_package", detail: "Paket ini tidak memuat KYB. Naik ke paket Standar + KYB untuk validasi perusahaan." }
      : { key: "company", label: serviceLabels.company, sample: false, status: "pending", detail: !input.kybReady ? "Lengkapi isian KYB (NIB, akta, NPWP badan) dan Nama perusahaan / usaha di langkah 4." : !input.charged ? "Dijalankan setelah pemeriksaan dijalankan di langkah 8." : "Belum dijalankan. Tekan Jalankan validasi perusahaan." };
  const a = input.addressCheck;
  const av = input.checks.filter((c) => c.kind === "address" && !c.superseded).sort((x, y) => y.created_at.localeCompare(x.created_at))[0];
  const bandText = (x: any) => (x?.band ? `pita ${x.band}` : x?.status === "no_record" ? "tanpa data" : x?.status === "failed" ? "gagal" : "—");
  const address: ServiceView = av
    ? { key: "address", label: serviceLabels.address, sample: av.mode === "dummy", status: av.status === "success" ? "done" : av.status === "uncertain" ? "uncertain" : av.status === "running" ? "running" : av.status === "no_record" ? "no_record" : "failed", detail: `Rumah: ${bandText(av.summary?.home)} · Kantor: ${bandText(av.summary?.office)}`, summary: av.summary, at: av.updated_at || av.created_at, pricing: av.pricing }
    : { key: "address", label: serviceLabels.address, sample: !!a?.dummy, status: "pending", detail: !a ? "Pilih titik rumah dan kantor di peta (langkah 3 dan 4)." : !input.charged ? "Jarak sudah dihitung. Pencocokan lokasi nomor HP dijalankan setelah pemeriksaan dijalankan." : "Belum dijalankan." };
  return [phone, company, address];
}
