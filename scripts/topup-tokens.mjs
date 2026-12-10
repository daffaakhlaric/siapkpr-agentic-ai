// Tambah saldo token organisasi (hanya pemilik SiapKPR, memakai service role). Tidak ada tombol tambah token di UI bank.
// Pakai: TOKEN_AMOUNT=1000 TOKEN_NOTE="Paket BTN 6 bulan" node scripts/topup-tokens.mjs
// Opsional: TOKEN_ORG_NAME (default "Bank BTN").
import nextEnv from '@next/env';
import { createClient } from '@supabase/supabase-js';
nextEnv.loadEnvConfig(process.cwd());
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const amount = Number(process.env.TOKEN_AMOUNT), note = (process.env.TOKEN_NOTE || 'Tambah saldo').slice(0, 200);
const orgName = process.env.TOKEN_ORG_NAME || 'Bank BTN';
if (!url || !key) throw new Error('Isi NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY (atau SUPABASE_SERVICE_ROLE_KEY).');
if (!Number.isInteger(amount) || amount <= 0 || amount > 100000) throw new Error('Isi TOKEN_AMOUNT dengan bilangan bulat 1 sampai 100000.');
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const org = await db.from('organizations').select('id').eq('name', orgName).maybeSingle();
if (org.error || !org.data) throw new Error(`Organisasi ${orgName} tidak ditemukan. Jalankan npm run db:migrate dulu.`);
const r = await db.rpc('token_topup', { p_org: org.data.id, p_amount: amount, p_note: note });
if (r.error) throw new Error('Tambah saldo gagal: ' + r.error.message);
console.log(`OK +${amount} token untuk ${orgName}. Saldo sekarang ${r.data}.`);
