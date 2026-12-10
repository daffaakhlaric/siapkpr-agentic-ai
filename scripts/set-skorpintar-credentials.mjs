// Mengisi akun SkorPintar milik satu organisasi (disimpan terenkripsi). Nilai dibaca dari shell, jangan disimpan di berkas.
// Pakai: ORG_NAME="Bank BTN" SKORPINTAR_EMAIL=... SKORPINTAR_PASSWORD=... node scripts/set-skorpintar-credentials.mjs
// Format ciphertext sama dengan lib/v2/crypto.ts (AES-256-GCM, JSON).
import nextEnv from '@next/env';
import { createClient } from '@supabase/supabase-js';
import { createCipheriv, randomBytes } from 'node:crypto';
nextEnv.loadEnvConfig(process.cwd());
const e = process.env;
const url = e.NEXT_PUBLIC_SUPABASE_URL, key = e.SUPABASE_SECRET_KEY || e.SUPABASE_SERVICE_ROLE_KEY;
const name = e.ORG_NAME, email = e.SKORPINTAR_EMAIL?.trim(), password = e.SKORPINTAR_PASSWORD;
const origin = new URL(e.SKORPINTAR_ORIGIN || e.SKORPINTAR_API_BASE_URL || e.SKORPINTAR_BASE_URL || 'https://api.beta.skorpintar.com').origin;
if (!url || !key) throw new Error('Isi NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY di .env.local.');
if (!name || !email || !password) throw new Error('Isi ORG_NAME, SKORPINTAR_EMAIL, dan SKORPINTAR_PASSWORD lewat shell.');
const secret = Buffer.from(e.INTEGRATION_ENCRYPTION_KEY || '', 'base64');
if (secret.length !== 32) throw new Error('INTEGRATION_ENCRYPTION_KEY belum benar.');
const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', secret, iv);
const data = Buffer.concat([c.update(JSON.stringify(password), 'utf8'), c.final()]);
const cipher = [e.INTEGRATION_KEY_VERSION || '1', iv.toString('base64'), c.getAuthTag().toString('base64'), data.toString('base64')].join('.');
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const org = await db.from('organizations').select('id').eq('name', name).maybeSingle();
if (org.error || !org.data) throw new Error('Organisasi tidak ditemukan: ' + name);
// Satu akun SkorPintar hanya boleh milik satu organisasi, supaya lead tidak saling terlihat.
const envOwner = (e.SKORPINTAR_ORGANIZATION_ID || '').split(',')[0].trim();
if (email.toLowerCase() === e.SKORPINTAR_AUTH_EMAIL?.trim().toLowerCase() && org.data.id !== envOwner)
  throw new Error('Akun ini adalah akun env milik organisasi lain. Pakai akun SkorPintar tersendiri.');
const r = await db.from('skorpintar_credentials').upsert({ organization_id: org.data.id, origin, email, password_cipher: cipher, updated_at: new Date().toISOString() });
if (r.error) throw new Error(r.error.code === '23505' ? 'Akun ini sudah dipakai organisasi lain.' : 'Gagal menyimpan: ' + r.error.message);
console.log(`OK akun SkorPintar ${name} tersimpan.`);
