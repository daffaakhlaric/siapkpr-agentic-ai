# Portal admin SiapKPR (terpisah dari BTN) — rancangan

Disetujui pengguna 2026-12-08 (rancangan lisan di percakapan). Pilihan "satu project Supabase, organisasi dan peran terpisah".

## Tujuan
- Admin SiapKPR (internal) memakai fungsi wizard, scoring, dan detail nasabah yang sama dengan BTN, tetapi dengan login, data, dan sesi SkorPintar sendiri.
- Tambahan khusus SiapKPR: simulasi menabung, bayar cicilan, milestone.

## Bukan tujuan
- Project Supabase terpisah (ditolak: duplikasi migrasi dan env, data tidak dibagi).
- Memindahkan password ke env per organisasi (ditolak: tidak bisa dirotasi per akun, tanpa riwayat).
- Mengubah perilaku BTN.

## Kondisi sekarang (hasil pembacaan kode)
- Organisasi: SiapKPR Indonesia (`organization_admin`), Bank BTN (`bank_admin`). Keduanya memakai SATU akun SkorPintar dari env (`SKORPINTAR_AUTH_EMAIL/PASSWORD`, `SKORPINTAR_ORGANIZATION_ID`; ID pertama = pemilik, BTN "menumpang" lewat `sharedProvider`).
- Sesi login SkorPintar sudah dikunci per scope = HMAC(owner, origin, email, password) di `skorpintar_auth_state`, jadi akun berbeda otomatis mendapat sesi berbeda.
- `skorpintar_connections` ada tapi kosong. UI bank (`components/bank`) tampil untuk `bank_admin`; SiapKPR memakai UI V2 lama.
- Modul simulasi lama: `lib/v2/milestone-plan.ts`, `components/v4/saving-simulator.tsx`, `debt-simulator.tsx`, `components/v2/milestone-planner.tsx`, `programs.tsx`.

## Pendekatan terpilih
1. **Kredensial SkorPintar per organisasi di database.** Tabel baru `skorpintar_credentials(organization_id, origin, email, password_cipher)`, enkripsi `INTEGRATION_ENCRYPTION_KEY`, hanya service role. `connector()` memakai baris organisasi lebih dulu; env lama tetap cadangan (BTN tidak boleh putus). Skrip pemilik `scripts/set-skorpintar-credentials.mjs` mengisi/menimpa. Organisasi dengan kredensial sendiri bukan `sharedProvider`.
2. **Akun admin SiapKPR**: Supabase Auth yang sama, `organization_members` ke organisasi SiapKPR, peran `organization_admin` (sudah ada di daftar izin tulis/admin).
3. **UI**: komponen `components/bank` dipakai untuk `organization_admin` juga, dengan variabel merek SiapKPR (bukan tema BTN), tanpa token/paket (organisasi tanpa `token_accounts` tidak dipotong). Gerbang UI berdasarkan peran/organisasi, bukan duplikasi komponen.
4. **Tab khusus internal**: Simulasi menabung, Bayar cicilan, Milestone di detail nasabah, hanya untuk `organization_admin`. Memakai ulang logika modul lama (asumsi saya; pengguna belum menjawab apakah perilaku perlu diubah).

## Batasan
- BTN tidak boleh terpengaruh; semua perubahan aditif dan berbasis organisasi.
- Kata sandi SkorPintar tidak pernah dikirim ke klien atau ditulis ke log.
- Tanpa repo git: pantau perubahan lewat daftar file di rencana.

## Diserahkan ke pembangun
Nama tabel/kolom persis, bentuk tab (tata letak), detail merek SiapKPR, urutan migrasi.
