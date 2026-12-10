import test from "node:test";
import assert from "node:assert/strict";
process.env.INTEGRATION_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");
import { credentialSource, envAccount, loadOrgCredentials, openPassword, sealPassword, sessionScope } from "../lib/v2/skorpintar-credentials";

const db = (row: any, error: any = null): any => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error }) }) }) }) });
const env = { SKORPINTAR_AUTH_EMAIL: "a@x.id", SKORPINTAR_AUTH_PASSWORD: "p", SKORPINTAR_ORGANIZATION_ID: "siap, btn" };

test("kata sandi disegel dan dibuka kembali", () => {
  const c = sealPassword("rahasia-sekali");
  assert.ok(!c.includes("rahasia"));
  assert.equal(openPassword(c), "rahasia-sekali");
});
test("memuat kredensial organisasi", async () => {
  assert.equal(await loadOrgCredentials(db(null), "o"), null);
  assert.deepEqual(await loadOrgCredentials(db({ origin: "https://x", email: "e@x.id", password_cipher: sealPassword("s") }), "o"), { origin: "https://x", email: "e@x.id", password: "s" });
  // tabel belum dimigrasikan: pakai cadangan env; galat lain: gagal tertutup, jangan memakai akun organisasi lain
  assert.equal(await loadOrgCredentials(db(null, { code: "PGRST205" }), "o"), null);
  await assert.rejects(loadOrgCredentials(db(null, { code: "08006" }), "o"));
});
test("sumber kredensial dan akun bersama", () => {
  assert.deepEqual(credentialSource(true, "btn", env), { source: "organization", shared: false });
  assert.deepEqual(credentialSource(false, "siap", env), { source: "environment", shared: false });
  assert.deepEqual(credentialSource(false, "btn", env), { source: "environment", shared: true });
  assert.deepEqual(credentialSource(false, "lain", env), { source: "none", shared: false });
});
test("sandi atau organisasi berbeda memakai sesi berbeda", () => {
  const a = sessionScope("o1", "https://x", "e", "p1");
  assert.notEqual(a, sessionScope("o1", "https://x", "e", "p2"));
  assert.notEqual(a, sessionScope("o2", "https://x", "e", "p1"));
});

test("akun sendiri yang ternyata akun env milik organisasi lain tetap dianggap menumpang", () => {
  assert.equal(credentialSource(true, "btn", env, "A@x.id ").shared, true);
  assert.equal(credentialSource(true, "siap", env, "a@x.id").shared, false);
  assert.equal(credentialSource(true, "btn", env, "btn@x.id").shared, false);
});

test("akun env khusus SiapKPR: dipakai hanya oleh SiapKPR, BTN tetap di akun env utama", () => {
  const two = { ...env, SKORPINTAR_SIAPKPR_ORGANIZATION_ID: "siap", SKORPINTAR_SIAPKPR_AUTH_EMAIL: " s@x.id ", SKORPINTAR_SIAPKPR_AUTH_PASSWORD: "ps" };
  assert.deepEqual(envAccount("siap", two), { email: "s@x.id", password: "ps", owner: "siap", dedicated: true });
  assert.deepEqual(envAccount("btn", two), { email: "a@x.id", password: "p", owner: "siap", dedicated: false });
  assert.deepEqual(credentialSource(false, "siap", two), { source: "environment", shared: false });
  assert.deepEqual(credentialSource(false, "btn", two), { source: "environment", shared: true });
  // tetap jalan walau SiapKPR tidak ada di daftar organisasi akun utama
  assert.deepEqual(credentialSource(false, "siap", { ...two, SKORPINTAR_ORGANIZATION_ID: "btn" }), { source: "environment", shared: false });
  // belum diisi lengkap, atau emailnya sama dengan akun utama: belum dianggap terpisah
  assert.equal(envAccount("siap", { ...two, SKORPINTAR_SIAPKPR_AUTH_PASSWORD: "" })!.dedicated, false);
  assert.equal(envAccount("siap", { ...two, SKORPINTAR_SIAPKPR_AUTH_EMAIL: "A@x.id" })!.dedicated, false);
  assert.equal(envAccount("lain", two), null);
});
