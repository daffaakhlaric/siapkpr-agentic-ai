// Akun SkorPintar per organisasi (tabel skorpintar_credentials, hanya service role). Env lama menjadi cadangan.
// Berkas ini hanya dipakai di server; kata sandi tidak pernah dikirim ke klien atau ditulis ke log.
import { createHmac } from "node:crypto";
import { decrypt, encrypt } from "./crypto";

export type OrgCredentials = { origin: string; email: string; password: string };
export const sealPassword = (password: string) => encrypt(password);
export const openPassword = (cipher: string) => decrypt<string>(cipher);

export async function loadOrgCredentials(db: any, org: string): Promise<OrgCredentials | null> {
  const { data, error } = await db.from("skorpintar_credentials").select("origin,email,password_cipher").eq("organization_id", org).maybeSingle();
  if (error) {
    // Migrasi belum diterapkan: perilaku lama. Galat lain gagal tertutup supaya tidak memakai akun organisasi lain.
    if (["42P01", "PGRST205"].includes(error.code)) return null;
    throw new Error("Kredensial SkorPintar organisasi gagal dibaca.");
  }
  return data ? { origin: data.origin, email: data.email, password: openPassword(data.password_cipher) } : null;
}

const same = (a?: string, b?: string) => !!a && a.trim().toLowerCase() === b?.trim().toLowerCase();

/** Akun env untuk satu organisasi. SKORPINTAR_SIAPKPR_* = akun khusus admin SiapKPR (dedicated);
 *  SKORPINTAR_AUTH_* = akun utama untuk organisasi di SKORPINTAR_ORGANIZATION_ID. */
export function envAccount(org: string, env: Record<string, string | undefined>): { email: string; password: string; owner: string; dedicated: boolean } | null {
  const email = env.SKORPINTAR_SIAPKPR_AUTH_EMAIL?.trim(),
    password = env.SKORPINTAR_SIAPKPR_AUTH_PASSWORD;
  if (org === env.SKORPINTAR_SIAPKPR_ORGANIZATION_ID?.trim() && email && password && !same(email, env.SKORPINTAR_AUTH_EMAIL))
    return { email, password, owner: org, dedicated: true };
  const orgs = (env.SKORPINTAR_ORGANIZATION_ID || "").split(",").map((v) => v.trim()).filter(Boolean);
  const main = env.SKORPINTAR_AUTH_EMAIL?.trim();
  return orgs.includes(org) && main && env.SKORPINTAR_AUTH_PASSWORD ? { email: main, password: env.SKORPINTAR_AUTH_PASSWORD, owner: orgs[0], dedicated: false } : null;
}

/** Dari mana organisasi mengambil akun SkorPintar, dan apakah ia menumpang akun organisasi lain. */
export function credentialSource(hasOwn: boolean, org: string, env: Record<string, string | undefined>, ownEmail?: string): { source: "organization" | "environment" | "none"; shared: boolean } {
  const orgs = (env.SKORPINTAR_ORGANIZATION_ID || "").split(",").map((v) => v.trim()).filter(Boolean);
  // Akun "sendiri" yang sebenarnya akun env milik organisasi lain tetap diperlakukan sebagai menumpang.
  if (hasOwn) return { source: "organization", shared: (same(ownEmail, env.SKORPINTAR_AUTH_EMAIL) && orgs[0] !== org) || (same(ownEmail, env.SKORPINTAR_SIAPKPR_AUTH_EMAIL) && env.SKORPINTAR_SIAPKPR_ORGANIZATION_ID?.trim() !== org) };
  if (envAccount(org, env)?.dedicated) return { source: "environment", shared: false };
  const configured = !!(env.SKORPINTAR_API_TOKEN?.trim() || (env.SKORPINTAR_AUTH_EMAIL?.trim() && env.SKORPINTAR_AUTH_PASSWORD));
  if (configured && orgs.includes(org)) return { source: "environment", shared: orgs[0] !== org };
  return { source: "none", shared: false };
}

/** Kunci sesi login bersama: berubah bila organisasi, alamat, email, atau kata sandi berubah. */
export function sessionScope(owner: string, origin: string, email: string, password: string) {
  const key = process.env.INTEGRATION_ENCRYPTION_KEY;
  if (!key) throw new Error("Kunci enkripsi integrasi belum tersedia.");
  return createHmac("sha256", key).update(JSON.stringify([owner, origin, email, password])).digest("hex");
}
