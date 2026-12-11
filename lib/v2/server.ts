import {SkorPintarAuthManager} from "./skorpintar-auth";
import "server-only";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { decrypt, encrypt } from "./crypto";
import { SkorPintar } from "./skorpintar";
import { credentialSource, envAccount, loadOrgCredentials, sessionScope } from "./skorpintar-credentials";
export type Context = {
  db: SupabaseClient;
  org: string;
  user: string;
  role: string;
};
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function context(req: Request): Promise<Context> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL,
    key =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    service =
      process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !service)
    throw new HttpError(
      503,
      "Konfigurasi Supabase server belum lengkap. Isi .env.local dan restart aplikasi.",
    );
  const token = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (!token) throw new HttpError(401, "Silakan masuk.");
  const client = createClient(url, key, { auth: { persistSession: false } });
  const {
    data: { user },
    error,
  } = await client.auth.getUser(token);
  if (error || !user)
    throw new HttpError(401, "Sesi berakhir. Silakan masuk kembali.");
  const db = createClient(url, service, { auth: { persistSession: false } });
  const requested = req.headers.get("x-organization-id");
  let q = db
    .from("organization_members")
    .select("organization_id,role")
    .eq("user_id", user.id);
  if (requested) q = q.eq("organization_id", requested);
  const { data: member, error: me } = await q
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (me || !member)
    throw new HttpError(403, "Akun belum memiliki keanggotaan organisasi.");
  const { data: allowed, error: rateError } = await db.rpc("v2_rate_limit", {
    p_org: member.organization_id,
    p_user: user.id,
  });
  if (rateError)
    throw new HttpError(
      503,
      "Migrasi V2 belum tersedia. Terapkan migrasi Supabase terlebih dahulu.",
    );
  if (!allowed)
    throw new HttpError(429, "Terlalu banyak permintaan. Tunggu satu menit.");
  return { db, org: member.organization_id, user: user.id, role: member.role };
}
export function write(c: Context) {
  if (c.role === "auditor")
    throw new HttpError(403, "Auditor memiliki akses baca saja.");
}
export function verify(c: Context) {
  if (!["super_admin", "organization_admin", "case_manager", "bank_admin"].includes(c.role))
    throw new HttpError(
      403,
      "Verifikasi memerlukan case manager atau administrator.",
    );
}
export function admin(c: Context) {
  if (!["super_admin", "organization_admin", "bank_admin"].includes(c.role))
    throw new HttpError(403, "Konfigurasi memerlukan administrator.");
}
export async function lead(c: Context, id: string) {
  const { data, error } = await c.db
    .from("leads")
    .select("*")
    .eq("organization_id", c.org)
    .eq("id", id)
    .single();
  if (error || !data) throw new HttpError(404, "Lead tidak ditemukan.");
  return data;
}
export async function insert(
  c: Context,
  table: string,
  data: Record<string, unknown>,
) {
  const { data: row, error } = await c.db
    .from(table)
    .insert({ ...data, organization_id: c.org })
    .select()
    .single();
  // Pesan ke pengguna tetap umum; penyebab sebenarnya (kode dan pesan Postgres) hanya masuk log server.
  if (error) console.error(`insert ${table} gagal: ${error.code ?? "-"} ${error.message}`);
  if (error)
    throw new HttpError(
      409,
      "Data gagal disimpan. Periksa relasi atau permintaan duplikat.",
    );
  return row;
}
export async function update(
  c: Context,
  table: string,
  id: string,
  patch: Record<string, unknown>,
) {
  const { data, error } = await c.db
    .from(table)
    .update(patch)
    .eq("id", id)
    .eq("organization_id", c.org)
    .select()
    .single();
  if (error || !data)
    throw new HttpError(
      409,
      "Perubahan gagal disimpan. Muat ulang dan coba kembali.",
    );
  return data;
}
export async function audit(
  c: Context,
  action: string,
  lead_id?: string,
  entity_id?: string,
) {
  const { error } = await c.db.from("v2_audit_logs").insert({
    organization_id: c.org,
    lead_id,
    entity_id,
    actor_id: c.user,
    action,
  });
  if (error) throw new HttpError(500, "Pencatatan audit gagal.");
}
/** Organisasi yang memakai koneksi SkorPintar dari environment. SKORPINTAR_ORGANIZATION_ID boleh berisi
 *  beberapa ID dipisah koma. ID pertama = pemilik akun (SiapKPR); sesi login SkorPintar dipakai bersama.
 *  Organisasi lain (misalnya Bank BTN) hanya melihat lead SkorPintar yang ia buat sendiri. */
export function environmentOrganizations() {
  return (process.env.SKORPINTAR_ORGANIZATION_ID || "").split(",").map((v) => v.trim()).filter(Boolean);
}
/** true bila organisasi ini menumpang akun SkorPintar milik organisasi lain. Organisasi dengan akun sendiri tidak menumpang. */
export async function sharedProvider(c: Context) {
  const own = await loadOrgCredentials(c.db, c.org);
  return credentialSource(!!own, c.org, process.env, own?.email).shared;
}
/** Klien SkorPintar dengan login otomatis; sesi disimpan bersama per (pemilik, alamat, akun). */
function loginClient(c: Context, owner: string, rawOrigin: string, email: string, password: string) {
  // Validate allowed origin before any credential-bearing request.
  new SkorPintar(rawOrigin, 'validation-only');
  const origin = new URL(rawOrigin).origin;
  if (!process.env.INTEGRATION_ENCRYPTION_KEY) throw new HttpError(503, 'Kunci enkripsi integrasi belum tersedia.');
  const scope = sessionScope(owner, origin, email, password);
  const manager = new SkorPintarAuthManager(async(op,args)=>{
    const {data,error}=await c.db.rpc('skorpintar_auth_transition',{p_scope:scope,p_op:op,...args});
    if(error || !data?.[0]) throw new Error('Shared authentication store unavailable');
    return data[0];
  },origin,email,password);
  return new SkorPintar(origin,manager);
}
export function environmentConnection(c: Context) {
  if (!envAccount(c.org, process.env) && !(process.env.SKORPINTAR_API_TOKEN?.trim() && environmentOrganizations().includes(c.org)))
    return null;
  return {
    origin:
      process.env.SKORPINTAR_API_BASE_URL?.trim() ||
      process.env.SKORPINTAR_BASE_URL?.trim() ||
      "https://api.beta.skorpintar.com",
    source: "environment" as const,
  };
}
export async function connector(c: Context) {
  // Urutan: akun organisasi di database, lalu akun env (khusus SiapKPR atau akun utama).
  const own = await loadOrgCredentials(c.db, c.org);
  if (own) return loginClient(c, c.org, own.origin, own.email, own.password);
  const environment = environmentConnection(c);
  const account = envAccount(c.org, process.env);
  if (environment && account)
    // Satu sesi login per akun env (dikunci ke organisasi pemilik akun itu).
    return loginClient(c, account.owner, environment.origin, account.email, account.password);
  if (environment)
    return new SkorPintar(
      environment.origin,
      process.env.SKORPINTAR_API_TOKEN!.trim(),
    );
  const { data, error } = await c.db
    .from("skorpintar_connections")
    .select("origin,token_cipher")
    .eq("organization_id", c.org)
    .single();
  if (error || !data)
    throw new HttpError(
      503,
      "Koneksi SkorPintar belum dikonfigurasi administrator.",
    );
  return new SkorPintar(data.origin, decrypt<string>(data.token_cipher));
}
export async function snapshot(
  c: Context,
  id: string,
  kind: string,
  value: unknown,
) {
  return insert(c, "provider_snapshots", {
    lead_id: id,
    kind,
    ciphertext: encrypt(value),
  });
}
export async function latestSnapshot(c: Context, id: string, kind: string) {
  const { data, error } = await c.db
    .from("provider_snapshots")
    .select("ciphertext,created_at")
    .eq("organization_id", c.org)
    .eq("lead_id", id)
    .eq("kind", kind)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new HttpError(500, "Snapshot gagal dibaca.");
  return data
    ? { value: decrypt(data.ciphertext), created_at: data.created_at }
    : null;
}
export async function consent(c: Context, id: string, party: string) {
  const { data } = await c.db
    .from("customer_consents")
    .select("id")
    .eq("organization_id", c.org)
    .eq("lead_id", id)
    .eq("subject_type", party)
    .eq("data_processing", true)
    .eq("credit_check", true)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .limit(1)
    .maybeSingle();
  if (!data)
    throw new HttpError(
      422,
      "Persetujuan nasabah yang masih berlaku wajib tersedia.",
    );
}
export async function evidence(c: Context, id: string, path: string) {
  const { data } = await c.db
    .from("v2_documents")
    .select("id")
    .eq("organization_id", c.org)
    .eq("lead_id", id)
    .eq("path", path)
    .maybeSingle();
  if (!data)
    throw new HttpError(422, "Bukti harus berasal dari dokumen lead ini.");
}

// Read access to spouse credit is separate from authorization for a new paid inquiry.
export async function spouseCreditAccess(c: Context, id: string) {
  const { data, error } = await c.db
    .from("customer_consents")
    .select("id")
    .eq("organization_id", c.org)
    .eq("lead_id", id)
    .eq("subject_type", "co_borrower")
    .eq("data_processing", true)
    .eq("credit_check", true)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .limit(1)
    .maybeSingle();
  if (error) throw new HttpError(503, "Persetujuan pasangan gagal dimuat");
  if (data) return;
  const { data: row, error: stateError } = await c.db
    .from("v4_journeys")
    .select("ciphertext")
    .eq("organization_id", c.org)
    .eq("lead_id", id)
    .maybeSingle();
  if (stateError) throw new HttpError(503, "Persetujuan pasangan gagal dimuat");
  const state = row
    ? (decrypt(row.ciphertext) as import("../v4/engine").State)
    : null;
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Asia/Jakarta",
  });
  if (
    state?.declarations?.some(
      (d) =>
        d.type === "joint" &&
        d.status === "verified" &&
        d.template.legal_approved &&
        d.fields.credit_access === "true" &&
        d.fields.expires >= today &&
        d.fields.date <= today &&
        !!d.signed_date &&
        d.signed_date <= today,
    )
  )
    return;
  // BI pasangan sudah berhasil di SkorPintar (ringkasan pasangan ada di detail lead): hasilnya boleh dibaca tanpa menunggu surat persetujuan
  // bersama di sini (keputusan pemilik 11 Des 2026). Pembacaannya dicatat di audit.
  const detail = await latestSnapshot(c, id, "detail").catch(() => null);
  const sp = (detail?.value as { spouse_summary?: { total_pinjaman_aktif?: unknown; kolektabilitas?: unknown; historical_worst_kol?: unknown } } | undefined)?.spouse_summary;
  if (sp && (Number(sp.total_pinjaman_aktif) > 0 || sp.kolektabilitas || sp.historical_worst_kol)) {
    await audit(c, "spouse-credit:skorpintar-bi-done", id).catch(() => {});
    return;
  }
  throw new HttpError(
    422,
    "Persetujuan pasangan yang terverifikasi dan masih berlaku diperlukan untuk membaca kredit pasangan.",
  );
}
