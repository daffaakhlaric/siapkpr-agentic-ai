import test from "node:test";
import assert from "node:assert/strict";
import { COMPANY_RESULT_PATH, buildCompanyPayload, companyOutcome, mapEnhancedCheck, summarizeCompany, dummyCompany } from "../lib/v4/vendor/company";
import { AdvanceClient, advanceConfigFromEnv } from "../lib/v4/vendor/advance";

// Bentuk mengikuti skema EnhancedCheckResult di dokumen vendor (advanguard-docs.advance.ai/reference/create-business-enhanced-check). Data contoh.
const full = {
  id: "KYBC-9", status: "DATA_AVAILABLE", mode: "HYBRID", verifyResult: "EXIST", createdAt: "2026-12-10T02:00:00Z",
  registrationInfos: [
    { companyName: "PT CONTOH MAJU", companyType: "PRIVATE_LIMITED_LIABILITY_COMPANY", companyStatus: "ACTIVE", registrationDate: "2019-03-12", registrationNumber: "AHU-1", registrationCountry: "IDN", registeredCompanyAddress: "JALAN CONTOH 1", layer: 1, parentNode: null, mode: "LIVE", verifyResult: "EXIST" },
    { companyName: "PT INDUK CONTOH", companyType: "PRIVATE_LIMITED_LIABILITY_COMPANY", companyStatus: "ACTIVE", registrationDate: "2010-01-01", registrationNumber: "AHU-2", registrationCountry: "IDN", registeredCompanyAddress: "JALAN INDUK 2", layer: 2, parentNode: "AHU-1", mode: "CACHE", verifyResult: "EXIST" },
  ],
  officersInfos: [
    { name: "DIREKTUR A", role: "MANAGING_DIRECTOR", type: "INDIVIDUAL", status: "ACTIVE", nationality: "IDN", idType: "PERSON_NATIONAL_ID", address: "RUMAH PRIBADI", dateOfBirth: "1980-01-01", appointmentDate: "2020-05-01", layer: 1, parentNode: "AHU-1" },
    { name: "PT WAKIL", role: "CORPORATE_REPRESENTATIVE", type: "COMPANY", status: "ACTIVE", nationality: "IDN", address: "KANTOR WAKIL", layer: 1, parentNode: "AHU-1" },
  ],
  shareholdersInfos: [
    { name: "PT INDUK CONTOH", type: "COMPANY", status: "ACTIVE", shareRatio: 0.7, shareType: "ORDINARY", currency: "IDR", nationality: "IDN", address: "JALAN INDUK 2", layer: 1, parentNode: "AHU-1" },
    { name: "PEMEGANG B", type: "INDIVIDUAL", status: "ACTIVE", shareRatio: 0.3, shareType: "ORDINARY", currency: "IDR", nationality: "IDN", address: "RUMAH B", layer: 1, parentNode: "AHU-1" },
  ],
  boInfos: [{ name: "PEMILIK C", type: "INDIVIDUAL", ownership: 70, nationality: "IDN", idType: "PERSON_NATIONAL_ID", address: "RUMAH C" }],
  layerCalls: { live: 1, cache: 1 },
};

test("payload Pro: field wajib dokumen (companyName, region alpha-3, registrationNumber, mode)", () => {
  const b: any = buildCompanyPayload({ companyName: "PT X", nib: "123" }, true);
  assert.deepEqual(Object.keys(b).sort(), ["companyName", "maxLayer", "mode", "region", "registrationNumber"]);
  assert.equal(b.region, "IDN");
  assert.equal(b.mode, "HYBRID");
  assert.ok(b.maxLayer >= 2 && b.maxLayer <= 10);
});

test("rincian lengkap disimpan: status perusahaan, hasil verifikasi, semua lapis registri, pengurus, pemegang saham, pemilik manfaat, layerCalls", () => {
  const s: any = summarizeCompany(mapEnhancedCheck(full));
  assert.equal(s.status, "APPROVED");
  const d = s.details;
  assert.equal(d.verifyResult, "EXIST");
  assert.equal(d.vendorStatus, "DATA_AVAILABLE");
  assert.deepEqual(d.layerCalls, { live: 1, cache: 1 });
  assert.equal(d.registrations.length, 2);
  assert.equal(d.registrations[0].status, "ACTIVE");
  assert.equal(d.registrations[1].parent, "AHU-1");
  assert.equal(d.registrations[0].source, "LIVE");
  assert.equal(d.officers.length, 2, "pengurus berbentuk badan usaha ikut");
  assert.equal(d.officers[0].appointed, "2020-05-01");
  assert.equal(d.beneficialOwners[0].name, "PEMILIK C");
  assert.equal(d.beneficialOwners[0].ownership, 70);
});

test("data pribadi pengurus/pemegang saham perorangan (alamat, tanggal lahir) tidak disimpan; alamat badan usaha disimpan", () => {
  const s: any = summarizeCompany(mapEnhancedCheck(full));
  const text = JSON.stringify(s);
  for (const x of ["RUMAH PRIBADI", "1980-01-01", "RUMAH B", "RUMAH C"]) assert.ok(!text.includes(x), x);
  assert.equal(s.details.officers[1].address, "KANTOR WAKIL");
  assert.equal(s.details.shareholders[0].address, "JALAN INDUK 2");
});

test("shareRatio desimal (0–1) dijadikan persen; persen tetap persen", () => {
  const s: any = summarizeCompany(mapEnhancedCheck(full));
  assert.deepEqual(s.details.shareholders.map((h: any) => h.share), [70, 30]);
  const pct: any = summarizeCompany(mapEnhancedCheck({ ...full, shareholdersInfos: [{ name: "X", type: "INDIVIDUAL", shareRatio: 60 }, { name: "Y", type: "INDIVIDUAL", shareRatio: 40 }] }));
  assert.deepEqual(pct.details.shareholders.map((h: any) => h.share), [60, 40]);
});

test("perusahaan tidak aktif: bukan Disetujui; NO_DATA_AVAILABLE: tidak ditemukan", () => {
  const inactive = mapEnhancedCheck({ ...full, registrationInfos: [{ ...full.registrationInfos[0], companyStatus: "INACTIVE" }] });
  assert.equal(inactive.status, "PENDING_REVIEW");
  const none = mapEnhancedCheck({ id: "KYBC-0", status: "NO_DATA_AVAILABLE", verifyResult: "NO_EXIST" });
  assert.equal(none.status, "REJECTED");
  assert.match(companyOutcome({ httpStatus: 200, json: none }).message, /Tidak ditemukan/);
});

test("IN_PROGRESS: hasil belum ada, outcome pending (bukan sukses), diambil lewat GET checks/{id}", () => {
  const m = mapEnhancedCheck({ id: "KYBC-5", status: "IN_PROGRESS", mode: "HYBRID", createdAt: "2026-12-10T02:00:00Z", layerCalls: null });
  assert.equal(m.details.inProgress, true);
  const o = companyOutcome({ httpStatus: 200, json: m });
  assert.equal(o.status, "pending");
  assert.equal(COMPANY_RESULT_PATH, "/v1/business/checks/");
});

test("ERROR dari layanan dan jenis galat dokumen dipetakan ke pesan yang jelas", () => {
  assert.equal(companyOutcome({ httpStatus: 200, json: mapEnhancedCheck({ id: "KYBC-E", status: "ERROR" }) }).status, "failed");
  const bad = companyOutcome({ httpStatus: 400, json: { error: { type: "invalid_request_error", message: "maxLayer out of range" }, requestId: "r" } });
  assert.equal(bad.status, "failed");
  assert.match(bad.message, /Permintaan ditolak layanan/);
  assert.equal(companyOutcome({ httpStatus: 429, json: { error: { type: "rate_limit_error", message: "" } } }).retryable, true);
  assert.match(companyOutcome({ httpStatus: 401, json: { error: { type: "authentication_error", message: "" } } }).message, /ADVANCE_KYB/);
  assert.match(companyOutcome({ httpStatus: 402, json: { error: { type: "insufficient_balance", message: "" } } }).message, /Saldo/);
});

test("klien KYB: GET checks/{id} memakai Bearer token tanpa body; POST tetap JSON", async () => {
  const sent: { url: string; init: any }[] = [];
  const cfg = {
    ...advanceConfigFromEnv({ ADVANCE_MODE: "live", ADVANCE_ACCESS_KEY: "k", ADVANCE_SECRET_KEY: "s" }), now: () => 1000,
    fetch: (async (url: string, init: any) => {
      sent.push({ url, init });
      const json = url.endsWith("/v1/auth/tokens") ? { accessToken: "tok", expiresIn: 3600 } : { id: "KYBC-5", status: "DATA_AVAILABLE", verifyResult: "EXIST" };
      return { status: 200, headers: { get: () => null }, json: async () => json };
    }) as any,
  };
  const client = new AdvanceClient(cfg);
  const r = await client.business(COMPANY_RESULT_PATH + "KYBC-5", null, "GET");
  assert.equal(r.httpStatus, 200);
  const get = sent.find((x) => x.url.includes("/v1/business/checks/KYBC-5"))!;
  assert.equal(get.init.method, "GET");
  assert.equal(get.init.headers.Authorization, "Bearer tok");
  assert.equal(get.init.body, undefined);
  await client.business("/v1/business/enhanced_checks", { a: 1 });
  const post = sent.filter((x) => x.url.includes("enhanced_checks"))[0];
  assert.equal(post.init.method, "POST");
  assert.equal(post.init.body, JSON.stringify({ a: 1 }));
});

test("data contoh tetap berbentuk sama dan punya rincian (tanpa nama sungguhan)", () => {
  const s: any = summarizeCompany(dummyCompany({ companyName: "PT Contoh", nib: "1" }).json);
  assert.ok(s.details.officers.length && s.details.beneficialOwners.length);
  assert.ok(s.applicationId.startsWith("DUMMY-"));
});

test("alamat KYB bawaan sesuai dokumen (openapi.advance.ai), dikonfirmasi Advance AI", () => {
  assert.equal(advanceConfigFromEnv({ ADVANCE_MODE: "live" }).kybBase, "https://openapi.advance.ai");
});

// Bentuk persis sampel respons LIVE dari Advance AI (10 Des 2026); nama dan nomor diganti contoh.
const vendorSample = {
  id: "KYBC-1", status: "DATA_AVAILABLE", mode: "LIVE", verifyResult: "EXIST", createdAt: "2026-12-07T08:40:22Z",
  registrationInfos: [{ companyName: "PT CONTOH AGRO", companyType: "OTHERS", companyStatus: "ACTIVE", registrationDate: "", registrationNumber: "AHU-0000001.AH.01.02.TAHUN.2026", registrationCountry: "IDN", registeredCompanyAddress: "JALAN CONTOH 1, JAKARTA TIMUR", layer: 1, parentNode: null, mode: "LIVE", verifyResult: "EXIST" }],
  officersInfos: [
    { id: "", name: "DIREKSI SATU", idType: "UNKNOWN_OR_UNDOCUMENTED", role: "MANAGING_DIRECTOR", type: null, status: "ACTIVE", address: "DKI JAKARTA JAKARTA TIMUR", nationality: null, dateOfBirth: null, appointmentDate: "", layer: 2, parentNode: "AHU-0000001.AH.01.02.TAHUN.2026" },
    { id: "", name: "DIREKSI DUA", idType: "UNKNOWN_OR_UNDOCUMENTED", role: "DIRECTOR", type: null, status: "ACTIVE", address: "DKI JAKARTA JAKARTA SELATAN", nationality: null, dateOfBirth: null, appointmentDate: "", layer: 2, parentNode: "AHU-0000001.AH.01.02.TAHUN.2026" },
  ],
  shareholdersInfos: [
    { id: "", idType: "UNKNOWN_OR_UNDOCUMENTED", name: "DIREKSI DUA", status: "ACTIVE", type: "INDIVIDUAL", address: "DKI JAKARTA JAKARTA SELATAN", currency: "IDR", shareType: "OTHER", shareRatio: 90.9, nationality: null, layer: 2, parentNode: "AHU-0000001.AH.01.02.TAHUN.2026" },
    { id: "", idType: "UNKNOWN_OR_UNDOCUMENTED", name: "PEMEGANG TIGA", status: "ACTIVE", type: "INDIVIDUAL", address: "DKI JAKARTA JAKARTA TIMUR", currency: "IDR", shareType: "OTHER", shareRatio: 9.1, nationality: null, layer: 2, parentNode: "AHU-0000001.AH.01.02.TAHUN.2026" },
  ],
  boInfos: [], layerCalls: { live: 1, cache: 0 },
};

test("sampel respons LIVE Advance AI: disetujui, semua pengurus dan pemegang saham tersimpan, persen tetap, tanggal kosong jadi kosong", () => {
  const s: any = summarizeCompany(mapEnhancedCheck(vendorSample));
  assert.equal(s.status, "APPROVED");
  assert.equal(s.applicationId, "KYBC-1");
  assert.equal(s.company.registrationNumber, "AHU-0000001.AH.01.02.TAHUN.2026");
  assert.equal(s.company.registrationDate, null);
  assert.equal(s.details.officers.length, 2);
  assert.equal(s.details.officers[0].role, "MANAGING_DIRECTOR");
  assert.equal(s.details.officers[0].appointed, null);
  assert.equal(s.details.officers[0].address, null, "alamat pengurus perorangan/tanpa jenis tidak disimpan");
  assert.deepEqual(s.details.shareholders.map((h: any) => h.share), [90.9, 9.1]);
  assert.equal(s.details.shareholders[0].parent, "AHU-0000001.AH.01.02.TAHUN.2026");
  assert.deepEqual(s.details.layerCalls, { live: 1, cache: 0 });
  assert.equal(s.details.registrations[0].source, "LIVE");
});

test("route_not_found tampil sebagai galat yang jelas (alamat layanan), bukan hasil", () => {
  const o = companyOutcome({ httpStatus: 404, json: { error: { type: "route_not_found", message: "The requested URL does not exist" }, requestId: "r" } });
  assert.equal(o.status, "failed");
  assert.match(o.message, /ADVANCE_KYB_API_BASE/);
});
