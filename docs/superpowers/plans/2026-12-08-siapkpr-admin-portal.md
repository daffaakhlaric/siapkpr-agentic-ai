# Portal admin SiapKPR Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin SiapKPR (organisasi internal) memakai wizard/detail gaya BTN dengan login, data, dan sesi SkorPintar sendiri, ditambah tab Simulasi menabung, Bayar cicilan, Milestone.

**Architecture:** Satu project Supabase. Peran `organization_admin` memakai komponen `components/bank` dengan varian merek "siapkpr"; `bank_admin` tetap varian "btn". Kredensial SkorPintar per organisasi disimpan terenkripsi di tabel baru dan dipilih lebih dulu oleh `connector()`; env lama jadi cadangan.

**Tech Stack:** Next.js 16 (baca `node_modules/next/dist/docs/` sebelum menyentuh konvensi route), Supabase (migrasi lewat `npm run db:migrate`), TanStack Query, tes `npx tsx --test tests/*.test.ts` dan `node tests/database.mjs`.

**Spec:** `docs/superpowers/specs/2026-12-08-siapkpr-admin-portal-design.md`

## Global Constraints
- BTN tidak boleh berubah perilaku: semua perubahan aditif dan berbasis organisasi/peran.
- Kata sandi SkorPintar tidak pernah ke klien, log, atau respons API; enkripsi memakai `encrypt/decrypt` di `lib/v2/crypto.ts`.
- Env lama (`SKORPINTAR_AUTH_EMAIL/PASSWORD`, `SKORPINTAR_ORGANIZATION_ID`) tetap berfungsi sebagai cadangan.
- Tidak ada repo git: tiap tugas diakhiri dengan menjalankan tes dan `npx tsc --noEmit`, bukan commit.
- Teks UI Bahasa Indonesia.

## Review Focus
- Organisasi tanpa baris kredensial dan tanpa env: `connector()` harus gagal dengan pesan jelas, bukan memakai akun organisasi lain.
- Organisasi BTN (tanpa kredensial sendiri) tetap `sharedProvider` dan hanya melihat lead buatannya.
- Organisasi dengan kredensial sendiri bukan `sharedProvider` dan tidak menyaring lead.
- Ganti kata sandi di tabel memakai sesi baru (scope HMAC berubah), tanpa sesi lama tersisa terpakai.
- `organization_admin` tidak melihat menu Token/VVIP BTN dan tidak dipotong token (tanpa `token_accounts`).
- Tab internal tidak tampil untuk `bank_admin`.

---

### Task 1: Penentu portal berdasarkan peran

**Files:**
- Create: `lib/v2/portal.ts`, `tests/portal.test.ts`
- Modify: `components/v2/shell.tsx:114`, `components/v2/leads.tsx:28`, `components/v4/lead-workspace.tsx:125`, `components/bank/bank-form.tsx:77`

**Interfaces:**
- Produces: `type Portal = "btn" | "siapkpr" | "legacy"`; `portalOf(role: string | null | undefined): Portal` (`bank_admin`→"btn", `organization_admin`→"siapkpr", lainnya→"legacy"); `usesBankUi(role): boolean` (portal btn atau siapkpr); `isInternal(role): boolean` (siapkpr).

- [ ] **Step 1:** Tes `tests/portal.test.ts`: `portalOf("bank_admin")==="btn"`, `portalOf("organization_admin")==="siapkpr"`, `portalOf("auditor")==="legacy"`, `portalOf(null)==="legacy"`, `usesBankUi` benar untuk dua pertama saja, `isInternal` hanya untuk siapkpr.
- [ ] **Step 2:** Jalankan `npx tsx --test tests/portal.test.ts`; harapan: gagal (modul belum ada).
- [ ] **Step 3:** Implementasi `lib/v2/portal.ts` sesuai Interfaces.
- [ ] **Step 4:** Ganti empat pemeriksaan `=== "bank_admin"` di file Modify dengan `usesBankUi(role)`; teruskan `role` ke `BankFrame`/`BankLeadDetail` agar varian dikenali (Task 4). Perilaku `bank_admin` tetap sama.
- [ ] **Step 5:** `npx tsx --test tests/*.test.ts` dan `npx tsc --noEmit` bersih.

### Task 2: Penyimpanan kredensial SkorPintar per organisasi

**Files:**
- Create: `supabase/migrations/202612080001_skorpintar_credentials.sql`, `lib/v2/skorpintar-credentials.ts`, `tests/skorpintar-credentials.test.ts`
- Modify: `tests/database.mjs` (tambah pemeriksaan RLS: authenticated tidak bisa membaca)

**Interfaces:**
- Produces: tabel `public.skorpintar_credentials(organization_id uuid primary key references organizations, origin text not null, email text not null, password_cipher text not null, updated_at timestamptz default now())`, RLS aktif, `revoke all` dari public/anon/authenticated, `grant all` ke service_role. `sealPassword(p: string): string`, `openPassword(cipher: string): string`; `loadOrgCredentials(db: SupabaseClient, org: string): Promise<{ origin: string; email: string; password: string } | null>`.

- [ ] **Step 1:** Tes: `openPassword(sealPassword("rahasia"))==="rahasia"`, ciphertext tidak memuat "rahasia", `loadOrgCredentials` dengan db tiruan tanpa baris mengembalikan `null`, dan dengan satu baris mengembalikan sandi terdekripsi.
- [ ] **Step 2:** Jalankan; harapan gagal.
- [ ] **Step 3:** Tulis migrasi (pola sama seperti `202611230001_skorpintar_auth.sql`) dan modul; `seal/open` membungkus `encrypt/decrypt` dari `lib/v2/crypto.ts`.
- [ ] **Step 4:** Terapkan ke Supabase dengan `npm run db:migrate`; verifikasi anon/authenticated ditolak membaca tabel (tes database).
- [ ] **Step 5:** Tes lulus, `tsc` bersih.

### Task 3: connector() memakai kredensial organisasi lebih dulu

**Files:**
- Modify: `lib/v2/server.ts` (`environmentConnection`, `sharedProvider`, `connector`, sekitar baris 145-200)
- Test: `tests/skorpintar-connector.test.ts`

**Interfaces:**
- Consumes: `loadOrgCredentials` (Task 2).
- Produces: `resolveCredentialSource(c: Context): Promise<"organization" | "environment" | "none">`; `sharedProvider(c)` menjadi `async`/memperhitungkan sumber: bukan shared bila sumber "organization". Semua pemanggil `sharedProvider` di `app/api/v2/route.ts` (baris sekitar 242, 262, 299, 1049, 1086) diperbarui untuk `await`.

- [ ] **Step 1:** Tes dengan db tiruan: (a) org dengan baris kredensial → sumber "organization", bukan shared; (b) org di `SKORPINTAR_ORGANIZATION_ID` tanpa baris → "environment"; BTN (ID kedua) → environment & shared; (c) org tanpa keduanya → "none" dan `connector` melempar `HttpError` 503 berpesan jelas; (d) scope sesi berbeda untuk dua organisasi dengan email sama bukan syarat, tetapi kata sandi berbeda menghasilkan scope berbeda.
- [ ] **Step 2:** Jalankan; harapan gagal.
- [ ] **Step 3:** Implementasi: di `connector`, bila ada kredensial organisasi pakai `SkorPintarAuthManager` dengan scope HMAC `[org, origin, email, password]` (pola yang sama dengan cabang env), owner = organisasi itu sendiri. Cabang env dan koneksi token lama tidak diubah.
- [ ] **Step 4:** Perbarui pemanggil `sharedProvider` di route; jalankan seluruh tes dan `tsc`.

### Task 4: Skrip pemilik dan akun admin SiapKPR

**Files:**
- Create: `scripts/set-skorpintar-credentials.mjs`
- Modify: `scripts/create-bank-admin.mjs` (atau salin menjadi `create-org-admin.mjs`), `.env.example`, `docs/SKORPINTAR-AUTH.md`

**Interfaces:**
- Produces: `node scripts/set-skorpintar-credentials.mjs` membaca `ORG_NAME`, `SKORPINTAR_EMAIL`, `SKORPINTAR_PASSWORD` dari shell (bukan file), `SKORPINTAR_ORIGIN` opsional; mengenkripsi dengan kunci integrasi dan upsert per organisasi. Skrip pembuat admin menerima `ORG_NAME`, `ADMIN_ROLE` (`organization_admin` atau `bank_admin`), email, dan password dari shell.

- [ ] **Step 1:** Implementasi dua skrip; keluaran hanya status (tidak mencetak sandi/ciphertext).
- [ ] **Step 2:** Jalankan terhadap organisasi SiapKPR dengan akun SkorPintar-nya; verifikasi dengan `GET /api/v2?resource=connection-auth-status` sebagai admin SiapKPR (sesi sehat) tanpa mengubah BTN.
- [ ] **Step 3:** Dokumentasikan variabel dan urutan di `docs/SKORPINTAR-AUTH.md`.

### Task 5: Varian merek SiapKPR pada kerangka bank

**Files:**
- Modify: `components/bank/bank-sidebar.tsx` (brand sekitar baris 72-79, menu), `components/v2/shell.tsx` (`bankNav`), `app/bank-ds.css` atau file tema baru `app/siapkpr-theme.css`
- Test: `tests/portal-render.test.tsx` (pola `tests/bank-detail-render.test.tsx`)

**Interfaces:**
- Consumes: `portalOf` (Task 1). `BankFrame` menerima prop `portal: Portal`.
- Produces: kelas `bk-app` + `portal-siapkpr` untuk variabel warna; navigasi siapkpr tanpa "Token & pemakaian", "Daftar VVIP", logo BTN; label "SiapKPR Admin".

- [ ] **Step 1:** Tes render: `BankFrame portal="siapkpr"` tidak memuat teks "BTN" maupun menu Token/VVIP; `portal="btn"` tetap memuatnya.
- [ ] **Step 2:** Jalankan; harapan gagal.
- [ ] **Step 3:** Implementasi varian; BTN tidak berubah.
- [ ] **Step 4:** Tes lulus; lihat halaman di browser lokal pada kedua peran (screenshot via skrip `scripts/ui-check.mjs` bila tersedia).

### Task 6: Tab internal Simulasi menabung, Bayar cicilan, Milestone

**Files:**
- Create: `components/bank/bank-internal-tabs.tsx`
- Modify: `components/bank/bank-detail.tsx` (daftar tab sekitar baris 40 dan percabangan render sekitar baris 121)
- Test: tambahan di `tests/portal-render.test.tsx`

**Interfaces:**
- Consumes: `SavingSimulator`, `DebtSimulator` (`components/v4`), `MilestonePlanner({leadId, externalId})` (`components/v2`), `isInternal(role)`.
- Produces: `InternalTab({ kind: "menabung" | "cicilan" | "milestone", leadId, state, act, canWrite })`; kunci tab baru `menabung`, `cicilan`, `milestone`, ditambahkan ke daftar tab hanya bila `isInternal(role)`.

- [ ] **Step 1:** Tes render: detail dengan `role="organization_admin"` memuat tiga label tab; `role="bank_admin"` tidak.
- [ ] **Step 2:** Jalankan; harapan gagal.
- [ ] **Step 3:** Implementasi pembungkus bergaya bank memakai ulang komponen lama (logika tidak disalin); tab yang menulis state memakai `act` yang sama dengan tab Simulasi.
- [ ] **Step 4:** Tes lulus; uji manual di browser: ubah target, simpan, muat ulang, data tetap.

### Task 7: Verifikasi akhir dan deploy

- [ ] **Step 1:** `npx tsc --noEmit`, `npx tsx --test tests/*.test.ts`, `node tests/database.mjs` bersih.
- [ ] **Step 2:** Login sebagai admin BTN dan admin SiapKPR di lokal: BTN tidak berubah; SiapKPR memakai sesi SkorPintar sendiri; lead kedua organisasi tidak saling terlihat.
- [ ] **Step 3:** Deploy dengan prosedur yang sama dengan sebelumnya (tar → scp → `docker compose up -d --build`; `.env` server tidak ditimpa), lalu cek login 200 dan API 401.
