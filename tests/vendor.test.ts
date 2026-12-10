// Tes layanan verifikasi dengan fixture. Tidak ada panggilan jaringan.
import test from "node:test";
import assert from "node:assert/strict";
import { AdvanceClient, VendorConfigError, VendorUncertainError, advanceConfigFromEnv, liveReady, signature, type FetchLike } from "../lib/v4/vendor/advance";
import { dummyMultiplatform, featureIndex, inputHash, maskPhone, normalizePhone, outcome, runMultiplatform, summarize, validNik } from "../lib/v4/vendor/multiplatform";
import { serviceViews } from "../lib/v4/vendor/services";

const KEY = "sampleaccesskey",
  SECRET = "samplesecretkey-RAHASIA";
type Reply = { status?: number; body?: any; headers?: Record<string, string>; throws?: boolean };
function fakeFetch(replies: Record<string, Reply[]>) {
  const calls: { path: string; headers: Record<string, string>; body: any }[] = [];
  const fn: FetchLike = async (url, init) => {
    const path = url.replace("https://api.advance.ai", "");
    calls.push({ path, headers: init.headers, body: JSON.parse(init.body) });
    const q = replies[path];
    const r = q?.length ? (q.length > 1 ? q.shift()! : q[0]) : { status: 404, body: { code: "CLIENT_ERROR" } };
    if (r.throws) throw new Error("network down");
    return { status: r.status ?? 200, headers: { get: (n: string) => r.headers?.[n] ?? null }, json: async () => r.body };
  };
  return { fn, calls };
}
const tokenOk = (exp: number) => ({ body: { code: "SUCCESS", data: { token: "tok-" + exp, expiredTime: exp }, pricingStrategy: "FREE" } });
const client = (f: FetchLike, now = () => 1_700_000_000_000) => new AdvanceClient({ mode: "live", accessKey: KEY, secretKey: SECRET, base: "https://api.advance.ai", fetch: f, now });
const TOKEN = "/openapi/auth/ticket/v1/generate-token",
  MP = "/openapi/default-detection/v11/multi-platform";

test("tanda tangan token sesuai contoh dokumen vendor", () => {
  assert.equal(signature("sampleaccesskey", "samplesecretkey", 1665993522952), "02209bbeaf0d0a3dd587f6a1ba22f84c98d142e3b545e77db7e4906ca56349f5");
});
test("mode bawaan dummy; live hanya bila kunci lengkap", async () => {
  assert.equal(advanceConfigFromEnv({}).mode, "dummy");
  assert.equal(liveReady(advanceConfigFromEnv({ ADVANCE_MODE: "live", ADVANCE_ACCESS_KEY: "a" })), false);
  assert.equal(liveReady(advanceConfigFromEnv({ ADVANCE_MODE: "live", ADVANCE_ACCESS_KEY: "a", ADVANCE_SECRET_KEY: "b" })), true);
  await assert.rejects(() => new AdvanceClient({ mode: "dummy", base: "x" }).getToken(), VendorConfigError);
});
test("token dipakai ulang, satu permintaan token bersamaan, diperbarui 60 detik sebelum kedaluwarsa", async () => {
  let now = 1_700_000_000_000;
  const { fn, calls } = fakeFetch({ [TOKEN]: [tokenOk(now + 3_600_000)] });
  const c = client(fn, () => now);
  const [a, b] = await Promise.all([c.getToken(), c.getToken()]);
  assert.equal(a, b);
  assert.equal(calls.filter((x) => x.path === TOKEN).length, 1, "single flight");
  assert.equal(calls[0].body.signature, signature(KEY, SECRET, now));
  assert.equal(String(calls[0].body.timestamp).length, 13);
  now += 3_600_000 - 59_000;
  await c.getToken();
  assert.equal(calls.filter((x) => x.path === TOKEN).length, 2, "token baru menjelang kedaluwarsa");
});
test("multiplatform: header token, body +628, SUCCESS ditagih dan tidak diulang", async () => {
  const data: Record<string, number> = { GD_X_9: 2, [`GD_X_${featureIndex("nik", "P2P", "7d")}`]: 3, [`GD_X_${featureIndex("phone", "P2P", "30d")}`]: 6, GD_X_33: 1 };
  const { fn, calls } = fakeFetch({ [TOKEN]: [tokenOk(1_700_003_600_000)], [MP]: [{ body: { code: "SUCCESS", data, transactionId: "trx-1", pricingStrategy: "PAY" } }] });
  const res = await runMultiplatform(client(fn), "3100000000000001", "+6281200000000");
  assert.equal(res.pricing, "PAY");
  assert.equal(res.transactionId, "trx-1");
  const mp = calls.filter((x) => x.path === MP);
  assert.equal(mp.length, 1);
  assert.equal(mp[0].headers["X-ACCESS-TOKEN"], "tok-1700003600000");
  assert.deepEqual(mp[0].body, { idNumber: "3100000000000001", phoneNumber: "+6281200000000", includeSelf: "exclude" });
  const o = outcome(res);
  assert.deepEqual([o.status, o.billed, o.retryable], ["success", true, false]);
  const s = summarize(res.data);
  assert.equal(s.nik.d7, 3);
  assert.equal(s.phone.d30, 6);
  assert.equal(s.flagged, true, "30 hari > 5");
});
test("IAM_FAILED: minta token baru sekali lalu ulangi; tidak berulang tanpa batas", async () => {
  const { fn, calls } = fakeFetch({ [TOKEN]: [tokenOk(1_700_003_600_000)], [MP]: [{ body: { code: "IAM_FAILED", pricingStrategy: "FREE" } }, { body: { code: "IAM_FAILED", pricingStrategy: "FREE" } }] });
  const res = await runMultiplatform(client(fn), "3100000000000001", "+6281200000000");
  assert.equal(res.code, "IAM_FAILED");
  assert.equal(calls.filter((x) => x.path === MP).length, 2);
  assert.equal(calls.filter((x) => x.path === TOKEN).length, 2);
});
test("status gratis dan kegagalan: tanpa rekaman, parameter salah, retry, saldo habis", () => {
  const r = (code: string, pricing: "FREE" | "PAY" = "FREE") => ({ code, message: "", data: null, transactionId: "t", pricing, retryAfter: code === "RETRY_LATER" ? 30 : null, httpStatus: 200 });
  assert.deepEqual([outcome(r("NO_QUERY_RECORD", "PAY")).status, outcome(r("NO_QUERY_RECORD", "PAY")).billed], ["no_record", true]);
  assert.deepEqual([outcome(r("PARAMETER_ERROR")).status, outcome(r("PARAMETER_ERROR")).billed, outcome(r("PARAMETER_ERROR")).retryable], ["failed", false, true]);
  assert.equal(outcome(r("RETRY_LATER")).retryable, true);
  assert.match(outcome(r("INSUFFICIENT_BALANCE")).message, /Saldo layanan verifikasi habis/);
  assert.equal(summarize(null, true).nik.d30, 0);
  assert.equal(summarize(null, true).flagged, false);
});
test("Retry-After dibaca; jaringan putus = hasil tidak pasti; kunci tidak bocor di galat atau log", async () => {
  const logs: string[] = [];
  const orig = [console.log, console.error, console.warn];
  console.log = console.error = console.warn = (...a: unknown[]) => void logs.push(a.join(" "));
  try {
    const { fn } = fakeFetch({ [TOKEN]: [tokenOk(1_700_003_600_000)], [MP]: [{ body: { code: "RETRY_LATER", pricingStrategy: "FREE" }, headers: { "Retry-After": "30" } }] });
    assert.equal((await runMultiplatform(client(fn), "3100000000000001", "+6281200000000")).retryAfter, 30);
    const down = fakeFetch({ [TOKEN]: [tokenOk(1_700_003_600_000)], [MP]: [{ throws: true }] });
    const err = await runMultiplatform(client(down.fn), "3100000000000001", "+6281200000000").catch((e) => e);
    assert.ok(err instanceof VendorUncertainError);
    const bad = fakeFetch({ [TOKEN]: [{ body: { code: "PARAMETER_ERROR", message: "Signature error" } }] });
    const e2 = await client(bad.fn).getToken().catch((e) => e);
    assert.ok(e2 instanceof VendorConfigError);
    for (const text of [String(err), String(e2), err.message, e2.message, ...logs]) {
      assert.equal(text.includes(SECRET), false);
      assert.equal(text.includes(KEY), false);
    }
  } finally {
    [console.log, console.error, console.warn] = orig;
  }
});
test("normalisasi dan validasi lokal (gratis), penyamaran, hash masukan", () => {
  assert.equal(normalizePhone("0812-0000-0000"), "+6281200000000");
  assert.equal(normalizePhone("6281200000000"), "+6281200000000");
  assert.equal(normalizePhone("+62 812 0000 0000"), "+6281200000000");
  for (const bad of ["0212345678", "08123", "+6571234567", "", null]) assert.equal(normalizePhone(bad as any), null);
  assert.equal(validNik("3100000000000001"), true);
  assert.equal(validNik("0100000000000001"), false);
  assert.equal(maskPhone("+6281200000000").includes("1200000"), false);
  const h = inputHash("org", "3100000000000001", "+6281200000000");
  assert.equal(h.includes("3100000000000001"), false);
  assert.equal(h, inputHash("org", "3100000000000001", "+6281200000000"));
});
test("mode dummy deterministik dan bertanda contoh; status layanan untuk UI", () => {
  const a = dummyMultiplatform("3100000000000001", "+6281200000000");
  assert.deepEqual(a, dummyMultiplatform("3100000000000001", "+6281200000000"));
  assert.equal(a.pricing, "FREE");
  // Multiplatform dihapus dari tampilan: hasil lama di tabel tidak ditampilkan lagi.
  const v = serviceViews({ checks: [{ kind: "multiplatform", status: "success", vendor_code: "SUCCESS", pricing: "FREE", summary: { flagged: false }, mode: "dummy", superseded: false, created_at: "2026-12-03" }], phone: "081200000000", addressCheck: { dummy: true }, charged: true, identityConfirmed: true });
  assert.deepEqual(v.map((x) => x.key), ["phone", "company", "address"]);
  assert.deepEqual(v.map((x) => x.status), ["pending", "not_in_package", "pending"]);
  const withAddr = serviceViews({ checks: [{ kind: "address", status: "success", vendor_code: "SUCCESS", pricing: "PAY", summary: { home: { band: "A" }, office: { band: "F" } }, mode: "live", superseded: false, created_at: "2026-12-03" }], phone: "081200000000", addressCheck: null, charged: true, identityConfirmed: true });
  assert.equal(withAddr[2].status, "done");
  assert.match(withAddr[2].detail, /Rumah: pita A · Kantor: pita F/);
  assert.equal(v[2].sample, true);
  const none = serviceViews({ checks: [], phone: null, addressCheck: null, charged: false, identityConfirmed: false });
  assert.match(none[0].detail, /Nomor HP belum diisi/);
  assert.equal(JSON.stringify(v).toLowerCase().includes("advance"), false, "nama vendor tidak tampil");
});

import { ADDRESS_PATH, addressOutcome, bandVerdict, dummyAddress, runAddressVerification, supportedPhone } from "../lib/v4/vendor/address";
test("verifikasi alamat: body sesuai dokumen, pita A–G, penagihan, operator", async () => {
  const { fn, calls } = fakeFetch({ [TOKEN]: [tokenOk(1_700_003_600_000)], [ADDRESS_PATH]: [{ body: { code: "SUCCESS", data: { closestDistance: "B" }, transactionId: "t-2", pricingStrategy: "PAY" } }] });
  const res = await runAddressVerification(client(fn), "+6281200000000", { lat: -6.2, lng: 106.8 });
  assert.deepEqual(calls.find((c) => c.path === ADDRESS_PATH)!.body, { phoneNumber: "+6281200000000", latitude: "-6.200000", longitude: "106.800000" });
  const o = addressOutcome(res);
  assert.deepEqual([o.status, o.band], ["success", "B"]);
  assert.equal(bandVerdict("B"), "match");
  assert.equal(bandVerdict("D"), "review");
  assert.equal(bandVerdict("G"), "mismatch");
  assert.equal(addressOutcome({ code: "NO_RECORD", message: "", data: null, transactionId: null, pricing: "FREE", retryAfter: null, httpStatus: 200 }).status, "no_record");
  assert.match(addressOutcome({ code: "UNSUPPORTED_PHONE_OPERATOR", message: "", data: null, transactionId: null, pricing: "FREE", retryAfter: null, httpStatus: 200 }).message, /Operator/);
  assert.equal(supportedPhone("+6281200000000"), true);
  assert.equal(supportedPhone("+6280000000000"), false, "awalan 800 tidak didukung");
  assert.equal(supportedPhone(null), false);
  assert.deepEqual(dummyAddress("+6281200000000", { lat: -6.2, lng: 106.8 }), dummyAddress("+6281200000000", { lat: -6.2, lng: 106.8 }));
});
test("geokode OpenStreetMap: cache, pembatasan, User-Agent umum", async () => {
  const { geocode } = await import("../lib/v4/geocode");
  const seen: { url: string; ua: string }[] = [];
  const f = (async (url: string, init: any) => { seen.push({ url, ua: init.headers["User-Agent"] }); return { ok: true, status: 200, json: async () => [{ lat: "-6.2", lon: "106.8", display_name: "Contoh, Jakarta" }] }; }) as any;
  const a = await geocode("Jl. Contoh Sintetis 12 Jakarta", f);
  const b = await geocode("jl. contoh sintetis 12 jakarta", f);
  assert.deepEqual(a, [{ lat: -6.2, lng: 106.8, label: "Contoh, Jakarta" }]);
  assert.deepEqual(a, b);
  assert.equal(seen.length, 1, "hasil di-cache");
  assert.match(seen[0].url, /countrycodes=id/);
  assert.equal(seen[0].ua, "SiapKPR-geocoder/1.0");
  assert.deepEqual(await geocode("abc", f), []);
});

test("True Phone Check: ringkasan dari contoh dokumen, penagihan hanya SUCCESS, dummy bertanda contoh", async () => {
  const { summarizePhone, phoneOutcome, dummyTruePhone, phoneHash, phoneAgePoints, TRUE_PHONE_PATH } = await import("../lib/v4/vendor/phone");
  assert.equal(TRUE_PHONE_PATH, "/openapi/luban/api/v1/telecom/verify");
  const s = summarizePhone({ matchResultTag: "1", phoneTenure: "3089", registeredIdCount: "1", phoneTenureOnNik: "3089", daysSinceNikDeregistered: null, registrationDateOnInputNik: "2018-01-15" });
  assert.deepEqual(s, { match: "match", tenureDays: 3089, tenureOnNikDays: 3089, registeredIdCount: 1, daysSinceDeregistered: null, registeredOn: "2018-01-15" });
  assert.equal(summarizePhone({ matchResultTag: "2", daysSinceNikDeregistered: "40" }).match, "historical");
  assert.equal(summarizePhone({ matchResultTag: "0" }).match, "no_match");
  assert.equal(summarizePhone(null).match, null);
  const r = (code: string, pricing: "PAY" | "FREE") => ({ code, message: "", data: null, transactionId: "t", pricing, retryAfter: null, httpStatus: 200 });
  assert.equal(phoneOutcome(r("SUCCESS", "PAY")).status, "success");
  assert.equal(phoneOutcome(r("NO_RECORD", "FREE")).status, "no_record");
  assert.equal(phoneOutcome(r("PARAMETER_ERROR", "FREE")).status, "failed");
  const d = dummyTruePhone("3171000000000001", "+6281200000000");
  assert.equal(d.pricing, "FREE");
  assert.ok(d.transactionId?.startsWith("dummy-"));
  assert.notEqual(phoneHash("o", "1", "2"), phoneHash("o", "1", "3"));
  assert.equal(phoneAgePoints(3089), 10);
  assert.equal(phoneAgePoints(365 * 3), 6);
  assert.equal(phoneAgePoints(100), 2);
  assert.equal(phoneAgePoints(null), null);
});

test("validasi perusahaan (KYB): payload sesuai dokumen, hasil contoh berbentuk sama, status layanan dan poin profil", async () => {
  const { buildCompanyPayload, companyOutcome, dummyCompany, summarizeCompany, companyHash } = await import("../lib/v4/vendor/company");
  const input = { companyName: "PT Contoh Maju", nib: "1234567890123", npwp: "012345678901234", address: "Jl. Contoh No 1" };
  const body: any = buildCompanyPayload(input, true);
  assert.equal(body.companyName, "PT Contoh Maju");
  assert.equal(body.registrationNumber, "1234567890123");
  assert.equal(body.region, "IDN");
  assert.equal(body.mode, "HYBRID");
  const { mapEnhancedCheck } = await import("../lib/v4/vendor/company");
  const m: any = mapEnhancedCheck({ id: "KYBC-1", status: "DATA_AVAILABLE", verifyResult: "EXIST", registrationInfos: [{ layer: 1, companyName: "PT X", registrationNumber: "1", registrationCountry: "IDN", companyStatus: "ACTIVE" }], officersInfos: [{ name: "A", role: "DIRECTOR", type: "INDIVIDUAL" }], shareholdersInfos: [{ name: "B", type: "INDIVIDUAL", shareRatio: 60 }] });
  assert.equal(m.status, "APPROVED");
  assert.equal(m.declaredIndividuals.length, 2);
  assert.equal(m.declaredIndividuals[1].shareRatio, 60);
  assert.equal(mapEnhancedCheck({ id: "K", status: "NO_DATA_AVAILABLE", verifyResult: "NO_EXIST" }).status, "REJECTED");
  assert.equal(mapEnhancedCheck({ error: { type: "authentication_error" } }).error.type, "authentication_error");
  assert.equal(companyHash("o", input), companyHash("o", { ...input }));
  const d = dummyCompany(input);
  const o = companyOutcome(d);
  assert.equal(o.status, "success");
  const sm: any = summarizeCompany(d.json);
  assert.equal(sm.company.registrationNumber, "1234567890123");
  assert.ok(sm.individuals.length >= 1);
  assert.equal(companyOutcome({ httpStatus: 400, json: { error: { type: "parameter_error", message: "companyName cannot be empty" } } }).status, "failed");
  assert.equal(companyOutcome({ httpStatus: 429, json: { error: { type: "service_busy", message: "" } } }).retryable, true);
  const { profileScore } = await import("../lib/v4/bank-detail");
  const ok = profileScore({ company: { status: "done", summary: { status: "APPROVED" } } });
  assert.equal(ok.earned, 20);
  const pend = profileScore({ company: { status: "done", summary: { status: "PENDING_REVIEW" } } });
  assert.equal(pend.available, 0);
  const { serviceViews } = await import("../lib/v4/vendor/services");
  const v = serviceViews({ checks: [{ kind: "company", status: "success", vendor_code: "APPROVED", pricing: null, summary: { status: "APPROVED" }, mode: "dummy", superseded: false, created_at: "2026-12-07T01:00:00Z" }], charged: true, identityConfirmed: true, kyb: true, kybReady: true });
  assert.equal(v.find((x) => x.key === "company")!.status, "done");
});

test("isian KYB opsional (nama, tanggal pendirian, bentuk badan hukum, alamat) divalidasi dan tidak wajib", async () => {
  const { validatePackageFields } = await import("../lib/v4/check-packages");
  const base = { nib: "1234567890123", akta_usaha: "12/2020", npwp_badan: "012345678901234" };
  const ok = validatePackageFields("kyb", base);
  assert.equal(ok.complete, true);
  const full: any = validatePackageFields("kyb", { ...base, company_name: "PT Contoh Maju", company_established: "2019-03-12", company_legal_type: "PRIVATE_LIMITED_LIABILITY_COMPANY", company_address: "Jl. Contoh No 1, Jakarta" });
  assert.equal(full.complete, true);
  assert.equal(full.values.company_name, "PT Contoh Maju");
  assert.equal(full.values.company_legal_type, "PRIVATE_LIMITED_LIABILITY_COMPANY");
  assert.equal(validatePackageFields("kyb", { ...base, company_established: "2999-01-01" }).ok, false);
  assert.equal(validatePackageFields("kyb", { ...base, company_legal_type: "XYZ" }).ok, false);
  assert.equal(validatePackageFields("standard", { company_name: "PT X" }).values.company_name, undefined);
});

test("cadangan demo: layanan live gagal, sibuk, atau galat memakai hasil contoh bertanda; bisa dimatikan", async () => {
  const { liveOrSample } = await import("../lib/v4/vendor/advance");
  delete process.env.ADVANCE_FALLBACK_DUMMY;
  const a = await liveOrSample(true, async () => "gagal", (r) => (r === "gagal" ? "layanan sibuk" : null), () => "contoh");
  assert.deepEqual(a, { res: "contoh", fell: "layanan sibuk", liveRes: "gagal" });
  const b = await liveOrSample(true, async () => { throw new Error("timeout"); }, () => null, () => "contoh");
  assert.equal(b.res, "contoh");
  assert.equal(b.fell, "timeout");
  const c = await liveOrSample(true, async () => "ok", () => null, () => "contoh");
  assert.deepEqual(c, { res: "ok", fell: null, liveRes: "ok" });
  const d = await liveOrSample(false, async () => "ok", () => null, () => "contoh");
  assert.deepEqual(d, { res: "contoh", fell: null, liveRes: null });
  process.env.ADVANCE_FALLBACK_DUMMY = "false";
  await assert.rejects(() => liveOrSample(true, async () => { throw new Error("x"); }, () => null, () => "contoh"));
  const e = await liveOrSample(true, async () => "gagal", (r) => (r === "gagal" ? "sibuk" : null), () => "contoh");
  assert.deepEqual(e, { res: "gagal", fell: null, liveRes: "gagal" });
  delete process.env.ADVANCE_FALLBACK_DUMMY;
});
