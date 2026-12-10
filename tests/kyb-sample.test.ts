import test from "node:test";
import assert from "node:assert/strict";
import { buildCompanyPayload, mapEnhancedCheck, summarizeCompany } from "../lib/v4/vendor/company";
import { AdvanceClient, advanceConfigFromEnv, signature } from "../lib/v4/vendor/advance";

// Bentuk mengikuti sampel Business Registry Verification Pro dari vendor (nama dan nomor diganti contoh).
const node = (name: string, extra: object) => ({ id: "", name, status: "ACTIVE", layer: 2, parentNode: "AHU-0000000.AH.01.02.TAHUN.2026", ...extra });
const sample = {
  id: "KYBC-1", status: "DATA_AVAILABLE", mode: "LIVE", verifyResult: "EXIST",
  registrationInfos: [{ companyName: "PT CONTOH", companyType: "OTHERS", companyStatus: "ACTIVE", registrationDate: "", registrationNumber: "AHU-0000000.AH.01.02.TAHUN.2026", registrationCountry: "IDN", registeredCompanyAddress: "JALAN CONTOH", layer: 1 }],
  officersInfos: [node("DIREKSI A", { role: "MANAGING_DIRECTOR", type: null })],
  shareholdersInfos: [node("SAHAM B", { type: "INDIVIDUAL", shareRatio: 99.5 }), node("SAHAM C", { type: "INDIVIDUAL", shareRatio: 0.5 })],
  boInfos: [],
};

test("payload meminta dua lapis agar direksi dan pemegang saham ikut", () => {
  assert.equal((buildCompanyPayload({ companyName: "PT CONTOH", nib: "1" }, true) as any).maxLayer, 2);
});

test("hasil sampel vendor: shareRatio sudah persen, tanggal kosong tetap kosong", () => {
  const s = summarizeCompany(mapEnhancedCheck(sample));
  assert.equal(s.status, "APPROVED");
  assert.equal(s.company.registrationNumber, "AHU-0000000.AH.01.02.TAHUN.2026");
  assert.equal(s.company.registrationDate, null);
  assert.deepEqual(s.individuals.map((p: any) => [p.name, p.role, p.share]), [["DIREKSI A", "MANAGING_DIRECTOR", null], ["SAHAM B", "SHAREHOLDER", 99.5], ["SAHAM C", "SHAREHOLDER", 0.5]]);
});

test("kunci KYB terpisah dipakai untuk token KYB bila diisi, kalau tidak pakai kunci umum", async () => {
  const run = async (env: Record<string, string>) => {
    let sent: any;
    const cfg = { ...advanceConfigFromEnv({ ADVANCE_MODE: "live", ADVANCE_ACCESS_KEY: "umum", ADVANCE_SECRET_KEY: "rahasia-umum", ...env }), now: () => 1000, fetch: (async (_u: string, i: any) => { sent = JSON.parse(i.body); return { status: 200, headers: { get: () => null }, json: async () => ({ accessToken: "t", expiresIn: 3600 }) }; }) as any };
    await new AdvanceClient(cfg).getKybToken();
    return sent;
  };
  const own = await run({ ADVANCE_KYB_ACCESS_KEY: "kyb", ADVANCE_KYB_SECRET_KEY: "rahasia-kyb" });
  assert.equal(own.accessKey, "kyb");
  assert.equal(own.signature, signature("kyb", "rahasia-kyb", 1000));
  const half = await run({ ADVANCE_KYB_ACCESS_KEY: "kyb" });
  assert.equal(half.accessKey, "umum");
});
