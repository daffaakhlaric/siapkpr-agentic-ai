// Paket pemeriksaan SiapKPR. Satu paket per pengajuan, dipilih di langkah 1
// karena menentukan isian form. Draf gratis; token dipotong sekali saat "Jalankan" di langkah 8.
// Server yang menghitung harga dari katalog ini. Angka dari klien tidak dipakai.
export type CheckPackage = "standard" | "kyb" | "ots" | "full";

export const packageCatalog: Record<CheckPackage, { label: string; tokens: number; kyb: boolean; ots: boolean; description: string; fieldsNote: string }> = {
  standard: { label: "Standar", tokens: 1, kyb: false, ots: false, description: "Profiling, BI Checking, Credit Score dan Profile Score, resume", fieldsNote: "Form biasa tanpa isian tambahan." },
  kyb: { label: "Standar + KYB", tokens: 2, kyb: true, ots: false, description: "Sudah termasuk Standar, ditambah profil dan legalitas usaha. Untuk debitur pemilik usaha.", fieldsNote: "Menambah isian data usaha: NIB, akta, dan NPWP badan." },
  ots: { label: "Standar + OTS", tokens: 2, kyb: false, ots: true, description: "Sudah termasuk Standar, ditambah verifikasi lapangan oleh surveyor.", fieldsNote: "Menambah isian titik lokasi dan kontak di lokasi untuk surveyor." },
  full: { label: "Lengkap", tokens: 4, kyb: true, ots: true, description: "Standar + KYB + OTS dalam satu paket.", fieldsNote: "Menambah isian data usaha serta titik lokasi dan kontak di lokasi." },
};
export const packageKeys = Object.keys(packageCatalog) as CheckPackage[];

export function isCheckPackage(v: unknown): v is CheckPackage {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(packageCatalog, v);
}

export function packageTokens(p: CheckPackage) {
  return packageCatalog[p].tokens;
}

export type PackageField = "nib" | "akta_usaha" | "npwp_badan" | "company_name" | "company_established" | "company_legal_type" | "company_address" | "location_point" | "onsite_contact";
/** Bentuk badan hukum: nilai CompanyLegalTypeEnum dari dokumen KYB vendor. */
export const companyLegalTypes: [string, string][] = [["PRIVATE_LIMITED_LIABILITY_COMPANY", "PT (perseroan terbatas)"], ["PUBLIC_LIMITED_LIABILITY_COMPANY", "PT Terbuka (Tbk)"], ["LIMITED_PARTNERSHIP", "CV"], ["GENERAL_PARTNERSHIP", "Firma"], ["COOPERATIVE", "Koperasi"], ["FOUNDATION", "Yayasan"], ["SOLE_PROPRIETORSHIP", "Usaha perorangan"], ["OTHERS", "Lainnya"]];
/** Isian tambahan: label, langkah di mockup 8 langkah (KYB langkah 4, OTS langkah 3 dan 7), dan contoh format.
 *  Form aplikasi saat ini 4 langkah; isian paket muncul di langkah "Simpan nasabah" dan di detail lead. */
export const packageFieldInfo: Record<PackageField, { label: string; step: number; hint: string }> = {
  nib: { label: "NIB (Nomor Induk Berusaha)", step: 4, hint: "13 digit dari OSS" },
  akta_usaha: { label: "Nomor akta pendirian usaha", step: 4, hint: "Contoh: 12/2020" },
  npwp_badan: { label: "NPWP badan", step: 4, hint: "15 atau 16 digit" },
  company_name: { label: "Nama badan usaha", step: 4, hint: "Sesuai NIB. Kosong = memakai Nama perusahaan / usaha dari langkah 4" },
  company_established: { label: "Tanggal pendirian", step: 4, hint: "Opsional, sesuai akta pendirian" },
  company_legal_type: { label: "Bentuk badan hukum", step: 4, hint: "Opsional" },
  company_address: { label: "Alamat terdaftar badan usaha", step: 4, hint: "Opsional, sesuai NIB" },
  location_point: { label: "Titik lokasi survei", step: 3, hint: "Lintang dan bujur, contoh -6.2, 106.8" },
  onsite_contact: { label: "Kontak di lokasi", step: 7, hint: "Nama dan nomor HP yang ditemui surveyor" },
};

// Isian tambahan per paket. KYB: data usaha (langkah 4). OTS: titik lokasi dan kontak di lokasi (langkah 3 dan 7).
export function packageRequiredFields(p: CheckPackage): PackageField[] {
  const c = packageCatalog[p];
  return [
    ...(c.kyb ? (["nib", "akta_usaha", "npwp_badan"] as const) : []),
    ...(c.ots ? (["location_point", "onsite_contact"] as const) : []),
  ];
}

/** Isian opsional KYB (dikirim ke layanan bila diisi). */
export function packageOptionalFields(p: CheckPackage): PackageField[] {
  return packageCatalog[p].kyb ? ["company_name", "company_established", "company_legal_type", "company_address"] : [];
}

export type PackageFields = Partial<{
  company_name: string;
  company_established: string;
  company_legal_type: string;
  company_address: string;
  nib: string;
  akta_usaha: string;
  npwp_badan: string;
  location_point: { lat: number; lng: number };
  onsite_contact: { name: string; phone: string };
}>;

const digits = (v: unknown) => (typeof v === "string" ? v.replace(/[\s.\-]/g, "") : "");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Periksa satu isian. Kembalikan nilai bersih, atau pesan galat. */
function checkField(key: PackageField, v: unknown): { value: unknown } | { error: string } {
  if (v === undefined || v === null || v === "") return { error: `${packageFieldInfo[key].label} wajib diisi untuk paket ini.` };
  switch (key) {
    case "nib":
      return /^\d{13}$/.test(digits(v)) ? { value: digits(v) } : { error: "NIB harus 13 digit." };
    case "npwp_badan":
      return /^\d{15,16}$/.test(digits(v)) ? { value: digits(v) } : { error: "NPWP badan harus 15 atau 16 digit." };
    case "akta_usaha": {
      const t = text(v, 100);
      return t.length >= 2 ? { value: t } : { error: "Nomor akta usaha belum diisi." };
    }
    case "company_name": {
      const x = text(v, 150);
      return x.length >= 2 ? { value: x } : { error: "Nama badan usaha terlalu pendek." };
    }
    case "company_established": {
      const x = text(v, 10);
      const d = /^\d{4}-\d{2}-\d{2}$/.test(x) ? new Date(x + "T00:00:00Z") : null;
      return d && !Number.isNaN(d.getTime()) && d.getTime() <= Date.now() && x >= "1900-01-01" ? { value: x } : { error: "Tanggal pendirian harus tanggal yang sah dan tidak di masa depan." };
    }
    case "company_legal_type":
      return companyLegalTypes.some(([k]) => k === v) ? { value: v } : { error: "Bentuk badan hukum tidak dikenal." };
    case "company_address": {
      const x = text(v, 200);
      return x.length >= 5 ? { value: x } : { error: "Alamat badan usaha terlalu pendek." };
    }
    case "location_point": {
      const o = v as { lat?: unknown; lng?: unknown };
      const lat = Number(o?.lat), lng = Number(o?.lng);
      return typeof o === "object" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)
        ? { value: { lat, lng } }
        : { error: "Titik lokasi harus berisi lintang (-90 sampai 90) dan bujur (-180 sampai 180)." };
    }
    case "onsite_contact": {
      const o = v as { name?: unknown; phone?: unknown };
      const name = text(o?.name, 120), phone = digits(o?.phone).replace(/^\+/, "");
      return typeof o === "object" && name.length >= 2 && /^(62|0)\d{8,13}$/.test(phone)
        ? { value: { name, phone } }
        : { error: "Kontak di lokasi butuh nama dan nomor HP Indonesia yang valid." };
    }
  }
}

/** Validasi isian per paket (dipakai server). Isian di luar paket dibuang. complete = semua isian wajib sah. */
export function validatePackageFields(p: CheckPackage, input: unknown, opts: { partial?: boolean } = {}) {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const values: PackageFields = {};
  const errors: Partial<Record<PackageField, string>> = {};
  const missing: PackageField[] = [];
  for (const key of packageRequiredFields(p)) {
    const raw = src[key];
    const empty = raw === undefined || raw === null || raw === "";
    if (empty) {
      missing.push(key);
      if (!opts.partial) errors[key] = `${packageFieldInfo[key].label} wajib diisi untuk paket ini.`;
      continue;
    }
    const r = checkField(key, raw);
    if ("error" in r) errors[key] = r.error;
    else (values as Record<string, unknown>)[key] = r.value;
  }
  for (const key of packageOptionalFields(p)) {
    const raw = src[key];
    if (raw === undefined || raw === null || raw === "") continue;
    const r = checkField(key, raw);
    if ("error" in r) errors[key] = r.error;
    else (values as Record<string, unknown>)[key] = r.value;
  }
  return { ok: Object.keys(errors).length === 0, complete: missing.length === 0 && Object.keys(errors).length === 0, values, errors, missing };
}

/** Paket yang isiannya berlaku untuk lead ini. Akun tanpa token (admin SiapKPR) selalu boleh mengisi dan menguji KYB,
 *  walau paket lead tidak memuatnya; akun bertoken tetap mengikuti paket yang dibeli. */
export function packagesFor(pkg: unknown, unmetered: boolean): CheckPackage[] {
  const own = isCheckPackage(pkg) ? [pkg] : [];
  return unmetered && !own.some((p) => packageCatalog[p].kyb) ? [...own, "kyb"] : own;
}
export const hasKyb = (pkgs: CheckPackage[]) => pkgs.some((p) => packageCatalog[p].kyb);

/** Validasi gabungan beberapa paket sekaligus (isian tiap paket tidak saling membuang). */
export function validateAll(pkgs: CheckPackage[], input: unknown, opts: { partial?: boolean } = {}) {
  const parts = pkgs.map((p) => validatePackageFields(p, input, opts));
  return {
    ok: parts.every((r) => r.ok),
    complete: parts.every((r) => r.complete),
    values: Object.assign({}, ...parts.map((r) => r.values)) as PackageFields,
    errors: Object.assign({}, ...parts.map((r) => r.errors)) as Partial<Record<PackageField, string>>,
    missing: [...new Set(parts.flatMap((r) => r.missing))],
    required: [...new Set(pkgs.flatMap(packageRequiredFields))],
  };
}

// SEMENTARA (TODO): naik paket membayar selisih. Belum ditetapkan di penawaran BTN.
// Turun paket tidak boleh (paket tujuan harus memuat semua pemeriksaan paket asal).
export const upgradePricingProvisional = true;
export function upgradeCost(from: CheckPackage, to: CheckPackage): number | null {
  const diff = packageTokens(to) - packageTokens(from);
  const c = packageCatalog[from], t = packageCatalog[to];
  if (diff <= 0 || (c.kyb && !t.kyb) || (c.ots && !t.ots)) return null;
  return diff;
}

export function upgradeOptions(from: CheckPackage) {
  return packageKeys
    .map((to) => ({ to, cost: upgradeCost(from, to) }))
    .filter((o): o is { to: CheckPackage; cost: number } => o.cost !== null);
}

export function chargeForPackage(balance: number, p: CheckPackage) {
  const cost = packageTokens(p);
  return balance >= cost ? { ok: true as const, cost, balance: balance - cost } : { ok: false as const, cost, balance, shortBy: cost - balance };
}

/** Rencana naik paket di server: tolak turun paket atau paket sama, lalu hitung selisih dan saldo sesudah. */
export function planUpgrade(balance: number, from: CheckPackage, to: CheckPackage) {
  const cost = upgradeCost(from, to);
  if (cost === null) return { ok: false as const, reason: "Paket hanya bisa dinaikkan ke paket yang memuat semua pemeriksaan paket sekarang." };
  if (balance < cost) return { ok: false as const, reason: `Saldo token kurang. Butuh ${cost}, saldo ${balance}.`, cost, shortBy: cost - balance };
  return { ok: true as const, cost, balance: balance - cost };
}

/** Pesan galat dari fungsi database (TOKEN_SHORT:butuh:saldo dan lain-lain) dalam bahasa Indonesia. */
export function tokenErrorMessage(message: string) {
  const short = /TOKEN_SHORT:(\d+):(\d+)/.exec(message);
  if (short) return `Saldo token kurang. Butuh ${short[1]} token, saldo ${short[2]}. Minta tambah token ke admin SiapKPR.`;
  if (message.includes("TOKEN_ACCOUNT_MISSING")) return "Organisasi ini belum punya akun token.";
  const changed = /PACKAGE_CHANGED:(\w+)/.exec(message);
  if (changed) return `Paket lead sudah berubah (${isCheckPackage(changed[1]) ? packageCatalog[changed[1]].label : "belum ada paket"}). Muat ulang halaman.`;
  if (message.includes("LEAD_NOT_FOUND")) return "Lead tidak ditemukan.";
  if (message.includes("NOT_CHARGED")) return "Pengajuan belum dijalankan. Ganti paket di langkah 1 tanpa biaya.";
  if (message.includes("REQUEST_REUSED")) return "Kunci permintaan sudah dipakai untuk pengajuan lain. Muat ulang halaman.";
  return null;
}

export type LedgerRow = { id: string; lead_id: string | null; package: CheckPackage | null; from_package: CheckPackage | null; amount: number; balance_after: number; reason: "topup" | "package" | "upgrade" | "refund"; note?: string | null; created_at: string };
/** Pemakaian per paket: token terpakai dan jumlah pengajuan. Naik paket dihitung ke paket tujuan, tanpa menambah jumlah
 *  pengajuan. Refund (pemeriksaan gagal) mengurangi token dan jumlah pengajuan paket itu. */
export function usageByPackage(rows: LedgerRow[]) {
  const out = Object.fromEntries(packageKeys.map((k) => [k, { tokens: 0, applications: 0 }])) as Record<CheckPackage, { tokens: number; applications: number }>;
  for (const r of rows) {
    if (r.reason === "topup" || !r.package) continue;
    out[r.package].tokens += -r.amount;
    if (r.reason === "package") out[r.package].applications += 1;
    if (r.reason === "refund") out[r.package].applications -= 1;
  }
  const used = packageKeys.reduce((s, k) => s + out[k].tokens, 0);
  const applications = packageKeys.reduce((s, k) => s + out[k].applications, 0);
  return { byPackage: out, used, applications };
}
/** Total token satu lead: potongan awal ditambah semua naik paket. */
export function leadTokens(rows: LedgerRow[], leadId: string) {
  return rows.filter((r) => r.lead_id === leadId && r.reason !== "topup").reduce((s, r) => s - r.amount, 0);
}
