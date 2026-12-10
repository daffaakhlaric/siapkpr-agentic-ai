// Membuat akun admin untuk satu organisasi. Nilai dibaca dari shell.
// Pakai: ORG_NAME="SiapKPR Indonesia" ADMIN_ROLE=organization_admin ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/create-org-admin.mjs
import nextEnv from '@next/env';
import { createClient } from '@supabase/supabase-js';
nextEnv.loadEnvConfig(process.cwd());
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = (process.env.ADMIN_EMAIL || '').toLowerCase(), password = process.env.ADMIN_PASSWORD;
const orgName = process.env.ORG_NAME, role = process.env.ADMIN_ROLE || 'organization_admin';
if (!orgName || !email) throw new Error('Isi ORG_NAME dan ADMIN_EMAIL lewat environment.');
if (!['organization_admin', 'bank_admin'].includes(role)) throw new Error('ADMIN_ROLE harus organization_admin atau bank_admin.');
if (!url || !key) throw new Error('Isi NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SECRET_KEY (atau SUPABASE_SERVICE_ROLE_KEY) di .env.local.');
if (!password || password.length < 8) throw new Error('Isi ADMIN_PASSWORD (minimal 8 karakter) lewat environment.');
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const org = await db.from('organizations').select('id').eq('name', orgName).maybeSingle();
if (org.error || !org.data) throw new Error('Organisasi tidak ditemukan: ' + orgName);
let userId;
const created = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `Admin ${orgName}` } });
if (created.error) {
  if (!/already|registered|exists/i.test(created.error.message)) throw created.error;
  const list = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  userId = list.data?.users.find(u => u.email?.toLowerCase() === email)?.id;
  if (!userId) throw new Error('Akun sudah ada tetapi tidak ditemukan.');
  const upd = await db.auth.admin.updateUserById(userId, { password, email_confirm: true });
  if (upd.error) throw upd.error;
  console.log('Akun sudah ada, password diperbarui.');
} else { userId = created.data.user.id; console.log('Akun dibuat.'); }
const p = await db.from('profiles').upsert({ id: userId, full_name: `Admin ${orgName}` });
if (p.error) throw p.error;
const m = await db.from('organization_members').upsert({ organization_id: org.data.id, user_id: userId, role }, { onConflict: 'organization_id,user_id' });
if (m.error) throw m.error;
console.log(`OK ${email} -> role ${role} di ${orgName}`);
