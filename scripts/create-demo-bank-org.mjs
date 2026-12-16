// Membuat organisasi demo bank (mis. "Bank BTN Demo") yang menyalin pengaturan agen dari organisasi demo lain ("Bank BRI"), lalu admin organisasinya.
// Nilai dibaca dari shell, jangan disimpan di berkas.
// Pakai: ORG_NAME="Bank BTN Demo" SOURCE_ORG_NAME="Bank BRI" ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/create-demo-bank-org.mjs
// Setelah ini tambahkan id organisasi (dicetak di akhir) ke WA_EXTRA_ORG_IDS, SKORPINTAR_ORGANIZATION_ID, dan WA_PORTAL_BTN_ORG_ID di server.
import nextEnv from '@next/env';
import { createClient } from '@supabase/supabase-js';
nextEnv.loadEnvConfig(process.cwd());
const e = process.env;
const url = e.NEXT_PUBLIC_SUPABASE_URL, key = e.SUPABASE_SECRET_KEY || e.SUPABASE_SERVICE_ROLE_KEY;
const orgName = e.ORG_NAME, source = e.SOURCE_ORG_NAME, email = (e.ADMIN_EMAIL || '').toLowerCase(), password = e.ADMIN_PASSWORD;
if (!url || !key) throw new Error('Isi NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY.');
if (!orgName || !source || !email) throw new Error('Isi ORG_NAME, SOURCE_ORG_NAME, dan ADMIN_EMAIL.');
if (!password || password.length < 8) throw new Error('Isi ADMIN_PASSWORD (minimal 8 karakter) lewat shell.');
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const find = async (name) => { const r = await db.from('organizations').select('id').eq('name', name).maybeSingle(); if (r.error) throw r.error; return r.data?.id ?? null; };
const src = await find(source);
if (!src) throw new Error('Organisasi sumber tidak ditemukan: ' + source);
let org = await find(orgName);
if (!org) { const c = await db.from('organizations').insert({ name: orgName }).select('id').single(); if (c.error) throw c.error; org = c.data.id; console.log('Organisasi dibuat.'); } else console.log('Organisasi sudah ada.');
// Pengaturan agen disalin dari organisasi sumber (sakelar legal dan BI otomatis ikut); persetujuan dan jadwal lain mengikuti.
const pol = await db.from('agent_policy').select('settings').eq('organization_id', src).eq('kind', '_settings').maybeSingle();
if (pol.error) throw pol.error;
if (pol.data) { const u = await db.from('agent_policy').upsert({ organization_id: org, kind: '_settings', settings: pol.data.settings }, { onConflict: 'organization_id,kind' }); if (u.error) throw u.error; console.log('Pengaturan agen disalin dari ' + source + '.'); }
let userId;
const created = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `Admin ${orgName}` } });
if (created.error) {
  if (!/already|registered|exists/i.test(created.error.message)) throw created.error;
  const list = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  userId = list.data?.users.find((u) => u.email?.toLowerCase() === email)?.id;
  if (!userId) throw new Error('Akun sudah ada tetapi tidak ditemukan.');
  const upd = await db.auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (upd.error) throw upd.error;
  console.log('Akun sudah ada, password diperbarui.');
} else { userId = created.data.user.id; console.log('Akun dibuat.'); }
const p = await db.from('profiles').upsert({ id: userId, full_name: `Admin ${orgName}` });
if (p.error) throw p.error;
const m = await db.from('organization_members').upsert({ organization_id: org, user_id: userId, role: 'organization_admin' }, { onConflict: 'organization_id,user_id' });
if (m.error) throw m.error;
console.log(`OK ${email} -> organization_admin di ${orgName}`);
console.log('ORG_ID=' + org);
