import nextEnv from '@next/env';
import pg from 'pg';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
nextEnv.loadEnvConfig(process.cwd());
const connectionString = process.env.SUPABASE_DB_URL;
if (!connectionString) throw new Error('Isi SUPABASE_DB_URL di .env.local terlebih dahulu.');
const target = new URL(connectionString);
const ref = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split('.')[0];
if (target.hostname !== `db.${ref}.supabase.co` && !(target.hostname.endsWith('.pooler.supabase.com') && decodeURIComponent(target.username) === `postgres.${ref}`)) {
  throw new Error('Target database tidak cocok dengan proyek Supabase aplikasi.');
}
// Keep TLS verification enabled, including when the connection URI has sslmode.
for (const key of ['sslmode','sslcert','sslkey','sslrootcert']) target.searchParams.delete(key);
const ca = await readFile('supabase/certs/prod-ca-2021.crt', 'utf8');
const db = new pg.Client({ connectionString: target.toString(), ssl: { ca, rejectUnauthorized: true }, connectionTimeoutMillis: 15000 });
let connected = false;
try {
  await db.connect(); connected = true;
  await db.query('BEGIN');
  await db.query("SELECT pg_advisory_xact_lock(hashtext('siapkpr-migrations'))");
  await db.query('CREATE SCHEMA IF NOT EXISTS siapkpr_deploy');
  await db.query('REVOKE ALL ON SCHEMA siapkpr_deploy FROM PUBLIC, anon, authenticated');
  await db.query('CREATE TABLE IF NOT EXISTS siapkpr_deploy.migrations (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  const files = (await readdir('supabase/migrations')).filter(f => f.endsWith('.sql')).sort();
  for (const name of files) {
    const sql = await readFile(`supabase/migrations/${name}`, 'utf8');
    const hash = createHash('sha256').update(sql).digest('hex');
    const prior = await db.query('SELECT sha256 FROM siapkpr_deploy.migrations WHERE name=$1', [name]);
    if (prior.rowCount) {
      if (prior.rows[0].sha256 !== hash) throw new Error(`Migrasi berubah setelah diterapkan: ${name}`);
      console.log(`SKIP ${name}`); continue;
    }
    await db.query(sql);
    await db.query('INSERT INTO siapkpr_deploy.migrations(name,sha256) VALUES($1,$2)', [name, hash]);
    console.log(`APPLY ${name}`);
  }
  const admin = await db.query('SELECT id FROM auth.users WHERE lower(email)=$1', ['admin@siapkpr.com']);
  if (admin.rowCount !== 1) throw new Error('Akun admin@siapkpr.com belum tersedia.');
  const member = await db.query('SELECT organization_id FROM public.organization_members WHERE user_id=$1 ORDER BY created_at LIMIT 1', [admin.rows[0].id]);
  let org = member.rows[0]?.organization_id;
  if (!org) {
    org = (await db.query("INSERT INTO public.organizations(name) VALUES('SiapKPR Indonesia') RETURNING id")).rows[0].id;
    await db.query("INSERT INTO public.organization_members(organization_id,user_id,role) VALUES($1,$2,'organization_admin')", [org, admin.rows[0].id]);
  }
  await db.query("INSERT INTO public.profiles(id,full_name) VALUES($1,'Administrator SiapKPR') ON CONFLICT(id) DO NOTHING", [admin.rows[0].id]);
  await db.query("NOTIFY pgrst, 'reload schema'");
  await db.query('COMMIT');
  let env = await readFile('.env.local', 'utf8');
  if (/^SKORPINTAR_ORGANIZATION_ID=\s*$/m.test(env)) {
    env = env.replace(/^SKORPINTAR_ORGANIZATION_ID=[ \t]*\r?$/m, `SKORPINTAR_ORGANIZATION_ID=${org}`);
    await writeFile('.env.local', env);
  }
  console.log('Migrasi dan keanggotaan admin selesai. Tidak ada seed nasabah demo.');
} catch (error) {
  if (connected) await db.query('ROLLBACK').catch(() => {});
  // Avoid printing connection strings or credentials from database error objects.
  console.error('Migrasi gagal; transaksi aktif dibatalkan.', error.code || error.name);
  process.exitCode = 1;
} finally { await db.end(); }
