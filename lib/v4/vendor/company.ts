// Validasi perusahaan (KYB) lewat "Business Registry Verification - Pro" (advanguard-docs.advance.ai, create-business-enhanced-check):
// token: POST {base}/v1/auth/tokens (accessKey, timestamp ms, signature sha256(accessKey+secretKey+timestamp)) -> accessToken
// POST {base}/v1/business/enhanced_checks  Authorization: Bearer {accessToken}
// body { companyName, region (alpha-3), registrationNumber, mode: LIVE|CACHE|HYBRID, maxLayer }
// respons { id, status: IN_PROGRESS|DATA_AVAILABLE|NO_DATA_AVAILABLE|ERROR, verifyResult: EXIST|NO_EXIST, registrationInfos[], officersInfos[], shareholdersInfos[], boInfos[] }
// galat { requestId, error: { type, message } } (400/401/429/500). Dipetakan ke status SiapKPR lewat mapEnhancedCheck.
// Pemetaan isian SiapKPR: NIB -> registrationNumber (vendor: NIB atau NPWP bisa), nama perusahaan/usaha -> companyName, negara tetap IDN. Alamat tidak dikirim. Nomor registrasi di hasil adalah nomor AHU.
import { createHash } from "node:crypto";

export const COMPANY_PATH = "/v1/business/enhanced_checks";
/** URL lengkap layanan KYB (dokumen vendor). Bisa diganti lewat ADVANCE_KYB_API_BASE di env (hanya bagian alamat dasarnya). */
export const COMPANY_URL = "https://openapi.advance.ai" + COMPANY_PATH;
export type CompanyStatus = "PENDING_REVIEW" | "PENDING_RESUBMISSION" | "APPROVED" | "REJECTED";
export const companyStatusLabel: Record<string, string> = {
  APPROVED: "Disetujui (perusahaan terverifikasi)",
  REJECTED: "Tidak ditemukan di registri usaha",
  PENDING_REVIEW: "Menunggu tinjauan",
  PENDING_RESUBMISSION: "Perlu dikirim ulang dengan perbaikan",
};

export type CompanyInput = { companyName: string; nib: string; npwp?: string | null; address?: string | null; email?: string | null; established?: string | null; legalType?: string | null };

export function buildCompanyPayload(i: CompanyInput, live: boolean) {
  // Dokumen "Business Registry Verification - Pro": companyName, region (alpha-3), registrationNumber, mode.
  return { companyName: i.companyName, region: "IDN", registrationNumber: i.nib, mode: live ? "HYBRID" : "CACHE", maxLayer: 2 };
}
/** Ambil hasil yang belum selesai: GET {kybBase}/v1/business/checks/{id} (dokumen vendor "Get Business Check"). */
export const COMPANY_RESULT_PATH = "/v1/business/checks/";

const arr = (x: any): any[] => (Array.isArray(x) ? x : []);
/** shareRatio: dokumen vendor menyebut "0-1 decimal, or percentage depending on vendor source". Bila semua nilai ≤ 1 dan jumlahnya ≤ 1, dianggap desimal lalu dijadikan persen. */
function shareScale(holders: any[]) {
  const r = holders.map((h) => h?.shareRatio).filter((v): v is number => typeof v === "number");
  const sum = r.reduce((a, b) => a + b, 0);
  return r.length && r.every((v) => v <= 1) && sum > 0 && sum <= 1.0001 ? 100 : 1;
}

/** Bentuk respons enhanced_checks / checks/{id} -> bentuk ringkas SiapKPR (applicationId/status/subjectCompany/…) plus rincian lengkap (details). Galat diteruskan apa adanya. */
export function mapEnhancedCheck(json: any): any {
  if (!json || json.error || !json.id) return json;
  const st = String(json.status || "");
  if (st === "ERROR") return { error: { type: "api_error", message: "Layanan registri perusahaan gagal memproses." } };
  const regs = arr(json.registrationInfos);
  const reg = regs.find((r: any) => !r?.layer || r.layer === 1) || regs[0] || null;
  const inProgress = st === "IN_PROGRESS";
  const active = !reg?.companyStatus || reg.companyStatus === "ACTIVE";
  const status: CompanyStatus = inProgress ? "PENDING_REVIEW" : st === "DATA_AVAILABLE" && json.verifyResult !== "NO_EXIST" ? (active ? "APPROVED" : "PENDING_REVIEW") : st === "NO_DATA_AVAILABLE" || json.verifyResult === "NO_EXIST" ? "REJECTED" : "PENDING_REVIEW";
  const officersAll = arr(json.officersInfos);
  const officers = officersAll.filter((o: any) => o?.type !== "COMPANY");
  const holders = arr(json.shareholdersInfos);
  const k = shareScale(holders);
  const ratio = (x: any) => (typeof x?.shareRatio === "number" ? Math.round(x.shareRatio * k * 100) / 100 : null);
  const subjectNo = reg?.registrationNumber ?? null;
  // Rincian sesuai skema vendor. Data pribadi pengurus/pemegang saham perorangan (alamat, tanggal lahir) TIDAK disimpan.
  const details = {
    vendorStatus: st || null, verifyResult: json.verifyResult ?? null, requestMode: json.mode ?? null, createdAt: json.createdAt ?? null, inProgress,
    layerCalls: json.layerCalls && typeof json.layerCalls === "object" ? { live: Number(json.layerCalls.live) || 0, cache: Number(json.layerCalls.cache) || 0 } : null,
    registrations: regs.map((r: any) => ({ name: r.companyName, number: r.registrationNumber, type: r.companyType, status: r.companyStatus, date: r.registrationDate, country: r.registrationCountry, address: r.registeredCompanyAddress, layer: r.layer ?? 1, parent: r.parentNode ?? null, source: r.mode ?? null, verifyResult: r.verifyResult ?? null })),
    officers: officersAll.map((o: any) => ({ name: o.name, role: o.role, type: o.type, status: o.status, nationality: o.nationality, idType: o.idType, appointed: o.appointmentDate, layer: o.layer ?? 1, parent: o.parentNode ?? subjectNo, address: o.type === "COMPANY" ? o.address : null })),
    shareholders: holders.map((h: any) => ({ name: h.name, type: h.type, status: h.status, share: ratio(h), shareType: h.shareType, currency: h.currency, nationality: h.nationality, idType: h.idType, layer: h.layer ?? 1, parent: h.parentNode ?? subjectNo, address: h.type === "COMPANY" ? h.address : null })),
    beneficialOwners: arr(json.boInfos).map((b: any) => ({ name: b.name, type: b.type, ownership: typeof b.ownership === "number" ? b.ownership : null, nationality: b.nationality, idType: b.idType })),
  };
  return {
    applicationId: String(json.id), status,
    subjectCompany: reg ? { companyName: reg.companyName, registrationNumber: reg.registrationNumber, registeredCountry: reg.registrationCountry, registrationDate: reg.registrationDate, legalType: reg.companyType, legalAddress: reg.registeredCompanyAddress, companyStatus: reg.companyStatus, confirmed: status === "APPROVED" } : null,
    declaredCompanies: holders.filter((h: any) => h?.type === "COMPANY").map((h: any) => ({ companyName: h.name, roleType: "SHAREHOLDER", shareRatio: ratio(h) })),
    declaredIndividuals: [...officers.map((o: any) => ({ legalName: o.name, roleType: o.role, shareRatio: null })), ...holders.filter((h: any) => h?.type !== "COMPANY").map((h: any) => ({ legalName: h.name, roleType: "SHAREHOLDER", shareRatio: ratio(h) }))],
    details,
  };
}
export const companyHash = (org: string, i: CompanyInput) => createHash("sha256").update(["company", org, i.nib, i.npwp || "", i.companyName.toLowerCase()].join("|")).digest("hex");

export type CompanyResponse = { httpStatus: number; json: any };
/** Ringkasan aman untuk disimpan dan ditampilkan (tanpa data tak perlu). */
export function summarizeCompany(json: any) {
  const c = json?.subjectCompany || {};
  const pick = (v: unknown, n = 200) => (typeof v === "string" && v ? v.slice(0, n) : null);
  return {
    applicationId: pick(json?.applicationId, 80),
    status: pick(json?.status, 40),
    company: {
      name: pick(c.companyName), registrationNumber: pick(c.registrationNumber, 60), country: pick(c.registeredCountry, 10), registrationDate: pick(c.registrationDate, 20),
      legalType: pick(c.legalType, 80), address: pick(c.legalAddress, 300), taxId: pick(c.taxId, 40), email: pick(c.email, 120), phone: pick(c.phone, 40), website: pick(c.websiteUrl, 200), confirmed: c.confirmed === true,
    },
    individuals: (Array.isArray(json?.declaredIndividuals) ? json.declaredIndividuals : []).slice(0, 20).map((p: any) => ({ name: pick(p?.legalName) || [p?.firstName, p?.lastName].filter(Boolean).join(" ") || null, role: pick(p?.roleType, 40), share: typeof p?.shareRatio === "number" ? p.shareRatio : null })),
    companies: (Array.isArray(json?.declaredCompanies) ? json.declaredCompanies : []).slice(0, 20).map((p: any) => ({ name: pick(p?.companyName), role: pick(p?.roleType, 40), share: typeof p?.shareRatio === "number" ? p.shareRatio : null })),
    ...(json?.details ? { details: summarizeDetails(json.details, pick) } : {}),
  };
}
function summarizeDetails(d: any, pick: (v: unknown, n?: number) => string | null) {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const list = (x: any, n = 60) => arr(x).slice(0, n);
  return {
    vendorStatus: pick(d.vendorStatus, 30), verifyResult: pick(d.verifyResult, 20), requestMode: pick(d.requestMode, 20), createdAt: pick(d.createdAt, 40), inProgress: d.inProgress === true,
    layerCalls: d.layerCalls ? { live: num(d.layerCalls.live) ?? 0, cache: num(d.layerCalls.cache) ?? 0 } : null,
    registrations: list(d.registrations).map((r: any) => ({ name: pick(r.name), number: pick(r.number, 80), type: pick(r.type, 60), status: pick(r.status, 20), date: pick(r.date, 20), country: pick(r.country, 10), address: pick(r.address, 300), layer: num(r.layer) ?? 1, parent: pick(r.parent, 80), source: pick(r.source, 10), verifyResult: pick(r.verifyResult, 20) })),
    officers: list(d.officers).map((o: any) => ({ name: pick(o.name), role: pick(o.role, 40), type: pick(o.type, 20), status: pick(o.status, 20), nationality: pick(o.nationality, 10), idType: pick(o.idType, 40), appointed: pick(o.appointed, 30), layer: num(o.layer) ?? 1, parent: pick(o.parent, 80), address: pick(o.address, 300) })),
    shareholders: list(d.shareholders).map((h: any) => ({ name: pick(h.name), type: pick(h.type, 20), status: pick(h.status, 20), share: num(h.share), shareType: pick(h.shareType, 20), currency: pick(h.currency, 10), nationality: pick(h.nationality, 10), idType: pick(h.idType, 40), layer: num(h.layer) ?? 1, parent: pick(h.parent, 80), address: pick(h.address, 300) })),
    beneficialOwners: list(d.beneficialOwners).map((b: any) => ({ name: pick(b.name), type: pick(b.type, 20), ownership: num(b.ownership), nationality: pick(b.nationality, 10), idType: pick(b.idType, 40) })),
  };
}

const errText: Record<string, string> = {
  parameter_error: "Data usaha ditolak layanan. Periksa NIB, NPWP, dan nama usaha lalu jalankan lagi.",
  iam_failed: "Autentikasi layanan verifikasi gagal untuk layanan bisnis (kunci atau akses KYB belum aktif). Hubungi admin SiapKPR.",
  authentication_error: "Autentikasi layanan KYB ditolak (token tidak sah atau tanda tangan kunci tidak cocok, atau kunci ini bukan kunci AdvanGuard/KYB). Isi ADVANCE_KYB_ACCESS_KEY dan ADVANCE_KYB_SECRET_KEY dengan kunci AdvanGuard dari Advance AI.",
  invalid_request_error: "Permintaan ditolak layanan (isian tidak lengkap atau format salah). Periksa NIB dan nama badan usaha lalu jalankan lagi.",
  invalid_json: "Permintaan ke layanan KYB tidak terbaca. Hubungi admin SiapKPR.",
  rate_limit_error: "Batas permintaan layanan KYB tercapai. Coba lagi beberapa saat lagi.",
  api_error: "Layanan registri perusahaan sedang galat. Coba lagi nanti.",
  internal_error: "Layanan registri perusahaan sedang galat. Coba lagi nanti.",
  service_unavailable: "Layanan registri perusahaan sedang tidak tersedia. Coba lagi nanti.",
  insufficient_balance: "Saldo akun layanan KYB tidak cukup. Hubungi admin SiapKPR untuk isi ulang.",
  insufficient_balance_error: "Saldo akun layanan KYB tidak cukup. Hubungi admin SiapKPR untuk isi ulang.",
  test_quota_exceeded: "Kuota uji akun layanan KYB habis.",
  permission_error: "Akun layanan belum punya izin untuk produk Business Registry Verification Pro.",
  over_query_limit_error: "Batas pemakaian akun layanan KYB tercapai.",
  not_found: "Pemeriksaan tidak ditemukan di layanan KYB.",
  route_not_found: "Alamat layanan KYB tidak dikenal (route_not_found). Periksa ADVANCE_KYB_API_BASE (sesuai dokumen: https://openapi.advance.ai).",
  service_busy: "Layanan sibuk. Coba lagi nanti.",
  error: "Layanan verifikasi perusahaan mengalami galat. Coba lagi nanti.",
};
export function companyOutcome(res: CompanyResponse): { status: "success" | "pending" | "failed"; message: string; retryable: boolean } {
  const j = res.json;
  // IN_PROGRESS: layanan belum selesai; hasil diambil lagi lewat GET checks/{id}, bukan panggilan baru.
  if (res.httpStatus >= 200 && res.httpStatus < 300 && j?.applicationId && j?.details?.inProgress) return { status: "pending", message: "Layanan registri masih memproses. Hasil diambil otomatis saat tombol ditekan lagi (tanpa biaya tambahan).", retryable: true };
  if (res.httpStatus >= 200 && res.httpStatus < 300 && j?.applicationId) return { status: "success", message: companyStatusLabel[j.status] || "Selesai.", retryable: false };
  const t = String(j?.error?.type || "");
  const vendorMsg = typeof j?.error?.message === "string" ? j.error.message.replace(/\d{9,}/g, "•••").slice(0, 160) : "";
  return { status: "failed", message: (errText[t] || `Validasi perusahaan gagal (${res.httpStatus}${t ? ", " + t : ""}).`) + (vendorMsg && ["parameter_error", "authentication_error", "invalid_request_error", "permission_error"].includes(t) ? ` Pesan layanan: ${vendorMsg}` : vendorMsg && !errText[t] ? ` ${vendorMsg}` : ""), retryable: ["service_busy", "rate_limit_error", "api_error", "internal_error", "service_unavailable"].includes(t) || res.httpStatus === 429 || res.httpStatus >= 500 };
}

/** Mode contoh: respons deterministik dengan bentuk yang sama seperti dokumen, jelas bertanda data contoh. */
export function dummyCompany(i: CompanyInput): CompanyResponse {
  const h = createHash("sha256").update("company" + i.nib + i.companyName).digest();
  const status: CompanyStatus = h[0] % 5 === 0 ? "PENDING_REVIEW" : "APPROVED";
  return {
    httpStatus: 200,
    json: {
      applicationId: "DUMMY-" + h.toString("hex").slice(0, 10), status,
      subjectCompany: { companyName: i.companyName, registrationNumber: i.nib, registeredCountry: "IDN", registrationDate: "2019-03-12", legalType: "PRIVATE_LIMITED_LIABILITY_COMPANY", legalAddress: i.address || null, taxId: i.npwp || null, confirmed: status === "APPROVED" },
      declaredCompanies: [],
      declaredIndividuals: [{ legalName: "Contoh Direktur", roleType: "DIRECTOR", shareRatio: null }, { legalName: "Contoh Pemegang Saham", roleType: "SHAREHOLDER", shareRatio: 60 }],
      details: {
        vendorStatus: status === "APPROVED" ? "DATA_AVAILABLE" : "IN_PROGRESS", verifyResult: status === "APPROVED" ? "EXIST" : null, requestMode: "HYBRID", createdAt: null, inProgress: false, layerCalls: null,
        registrations: [{ name: i.companyName, number: i.nib, type: "PRIVATE_LIMITED_LIABILITY_COMPANY", status: "ACTIVE", date: "2019-03-12", country: "IDN", address: i.address || null, layer: 1, parent: null, source: "CACHE", verifyResult: "EXIST" }],
        officers: [{ name: "Contoh Direktur", role: "DIRECTOR", type: "INDIVIDUAL", status: "ACTIVE", nationality: "IDN", idType: null, appointed: null, layer: 1, parent: i.nib, address: null }],
        shareholders: [{ name: "Contoh Pemegang Saham", type: "INDIVIDUAL", status: "ACTIVE", share: 60, shareType: "ORDINARY", currency: "IDR", nationality: "IDN", idType: null, layer: 1, parent: i.nib, address: null }],
        beneficialOwners: [{ name: "Contoh Pemegang Saham", type: "INDIVIDUAL", ownership: 60, nationality: "IDN", idType: null }],
      },
    },
  };
}
