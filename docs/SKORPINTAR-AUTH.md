# SkorPintar automatic authentication

## Root cause and documented contract
The previous client sent a fixed SKORPINTAR_API_TOKEN or encrypted connection token, with no expiry check or renewal. The supplied Postman collection documents POST /api/v1/auth/login with email/password and data.token (test script also accepts data.access_token/data.accessToken). No refresh endpoint or refresh-token rotation contract is documented. Automatic login is used; no refresh endpoint was invented. JWT exp supplies expiry, not an assumed 24-hour lifetime.

## Required Vercel server environment
- SKORPINTAR_API_BASE_URL=https://api.beta.skorpintar.com (old SKORPINTAR_BASE_URL remains a fallback)
- SKORPINTAR_AUTH_EMAIL and SKORPINTAR_AUTH_PASSWORD: authorized integration account, preferably dedicated and least privilege.
- SKORPINTAR_ORGANIZATION_ID: exact SiapKPR organization binding.
- SKORPINTAR_ALLOWED_ORIGINS: existing server allowlist.
- INTEGRATION_ENCRYPTION_KEY: existing base64 32-byte AES key; INTEGRATION_KEY_VERSION and prior version keys support decrypting existing records. Keep the same keys on all instances and environments that share this database. Never replace a key casually: other financial snapshots also use it.
- Existing Supabase URL and server secret/service-role key.
Do not put credentials or encryption keys in NEXT_PUBLIC variables. .env.local is ignored. Configure Production/Preview environments deliberately and redeploy after changing Vercel variables. Use a separate database/account for Preview where appropriate.

## Deployment
1. Apply supabase/migrations/202611230001_skorpintar_auth.sql with the existing migration runner (`npm run db:migrate` using the project's verified database connection).
2. Configure the server variables above in Vercel and redeploy. Runtime is Node.js.
3. Exercise the existing administrator connection test or run `npx tsx scripts/check-skorpintar-auth.ts` from a trusted configured server environment. It reads /users/me twice and emits redacted status only; no BI check.
4. Administrator-only GET /api/v2?resource=connection-auth-status returns renewal health, last attempt/success, failure count and error category. It never returns token/ciphertext/password. Health inspection does not log in.
Legacy static tokens remain compatible for connections without login credentials, but those connections still require manual rotation. The configured environment organization uses automatic login when email/password are present.

## Storage and concurrency
AES-256-GCM ciphertext uses the existing versioned application-managed encryption. The shared Supabase table has RLS enabled, no client policies, and no anon/authenticated grants. Only service_role can execute its RPC or access its records. Scope is HMAC over organization, origin and credentials, so account/credential changes select a separate state without persisting credentials.
Database CAS revision plus a 45-second owner lease serializes renewal across instances. A 15-second login timeout and 25-second bounded waiter prevent indefinite requests. Crashed leases expire; stale workers cannot overwrite the winner. No in-memory cache is required. Five-minute expiry margin triggers renewal on demand, including cold starts; no cron is necessary.
Invalid credentials cool down for 15 minutes. Transient failures back off exponentially from 30 seconds up to 15 minutes. A repeated rejected replacement token cools down for 60 seconds. Store failures fail closed. HTTP 403 never causes re-login.

## HTTP 401 and business operations
A rejected current token is invalidated with revision CAS; a token already replaced by another instance is reused. Only GET/HEAD reads are replayed, at most once. The side-effecting ktp-detail GET is explicitly excluded. POST/PUT/upload/BI/finalize are never replayed automatically. Their original error is returned after renewal, allowing existing operation/reconciliation controls to decide next steps. Contracts, scoring and paid-operation safeguards are unchanged.

## Verification
- Real Supabase migration applied successfully.
- Real documented login and /users/me succeeded; a fresh manager read /users/me again with unchanged last_success, confirming shared-token reuse after instance restart.
- Automated tests use synthetic tokens/responses and real PostgreSQL semantics through PGlite: expiry margin, expiry, cold start, five concurrent managers, stale 401, lease fencing/recovery, encrypted storage, authenticated-role denial, invalid credentials, timeout, 429/5xx, malformed response, cooldown, shared-store failure, safe read retry, unsafe operation no-replay and 403 handling.
- Refresh success/rotation/revocation cases are not applicable: there is no documented refresh contract. Add them only when an official contract is supplied.
- Live 24-hour passage and actual multi-region Vercel deployment are not claimed; expiry/concurrency are simulated in automated tests.

## Changed files
lib/v2/skorpintar-auth.ts; lib/v2/skorpintar.ts; lib/v2/server.ts; app/api/v2/route.ts; supabase/migrations/202611230001_skorpintar_auth.sql; tests/skorpintar-auth.test.ts; scripts/check-skorpintar-auth.ts; .env.example.

Final verification results (23 November 2026): TypeScript passed; production build passed; 103 unit/integration tests passed; database migration/authorization suite passed; 21 browser regression tests passed; 33 frontend bundle files scanned with no configured server secrets found. Real profile reads and shared-token restart reuse passed. Local production server restarted on port 3000. Vercel deployment has not been performed in this task.

## Akun SkorPintar per organisasi (8 Des 2026)
Tabel `skorpintar_credentials` (migrasi 202612080001) menyimpan akun tiap organisasi, kata sandi terenkripsi. Urutan pemakaian: akun organisasi, lalu env (`SKORPINTAR_AUTH_*`), lalu koneksi token lama. Organisasi yang punya akun sendiri tidak lagi menumpang dan hanya melihat lead akun itu; lead lama yang dibuat lewat akun bersama tetap berada di akun bersama.
Isi: `ORG_NAME="..." SKORPINTAR_EMAIL=... SKORPINTAR_PASSWORD=... node scripts/set-skorpintar-credentials.mjs`. Akun admin: `scripts/create-org-admin.mjs`.

Peringatan: jangan hapus organisasi pemilik (ID pertama) dari `SKORPINTAR_ORGANIZATION_ID` meskipun ia sudah punya akun sendiri. Bila dihapus, organisasi kedua menjadi "pemilik" dan melihat semua lead akun env.

## Dua akun lewat env (8 Des 2026)
`SKORPINTAR_AUTH_*` = akun utama (dipakai Bank BTN). `SKORPINTAR_SIAPKPR_ORGANIZATION_ID`, `SKORPINTAR_SIAPKPR_AUTH_EMAIL`, `SKORPINTAR_SIAPKPR_AUTH_PASSWORD` = akun khusus admin SiapKPR. `SKORPINTAR_ORGANIZATION_ID` tidak perlu diubah. Baris di tabel `skorpintar_credentials` (bagian di atas) mengalahkan env.
