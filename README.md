# SiapKPR — Agentic Command Center

MVP operasional berbahasa Indonesia dengan Next.js App Router, TypeScript, Tailwind, komponen Button berbasis pola shadcn/ui + Radix, Lucide, Recharts, TanStack Table, dan Supabase. Target deployment: Vercel. Tidak menggunakan Prisma, Docker, atau layanan antrean terpisah.

## Jalankan lokal

### Konfigurasi V2

Migrasi proyek baru: isi `SUPABASE_DB_URL` dari menu Connect Supabase (Direct connection atau Session pooler), lalu jalankan `npm run db:migrate`. Script memverifikasi proyek tujuan, menerapkan delapan migrasi dalam transaksi, menyimpan checksum, dan menambahkan organisasi serta keanggotaan akun `admin@siapkpr.com` yang sudah dibuat. Script tidak memasukkan seed demo. Jangan mencampur runner ini dengan migrasi manual tanpa menyelaraskan riwayat. Password awal admin tersedia hanya di `.env.local` sebagai `SIAPKPR_BOOTSTRAP_ADMIN_PASSWORD`.

`.env.local` sudah disiapkan untuk konfigurasi lokal. Isi `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` dengan Publishable key (`sb_publishable_...`), dan `SUPABASE_SECRET_KEY` dengan Secret key (`sb_secret_...`) dari dashboard Supabase. Secret key hanya untuk backend. Nama lama ANON_KEY dan SERVICE_ROLE_KEY tetap didukung sebagai fallback. Restart server setelah mengubah environment. Kunci enkripsi lokal telah dibuat; simpan kunci ini agar data terenkripsi tetap dapat dibaca. Jalankan seluruh migrasi di `supabase/migrations` pada proyek Supabase yang dituju.

Untuk SkorPintar, `SKORPINTAR_BASE_URL=https://api.beta.skorpintar.com`. Setelah login sendiri, isi `SKORPINTAR_API_TOKEN` dengan token mentah tanpa awalan `Bearer`, dan `SKORPINTAR_ORGANIZATION_ID` dengan UUID `organizations.id` milik organisasi SiapKPR yang boleh memakai token tersebut (bukan company ID SkorPintar). Restart server setelah mengubah environment. Token hanya dibaca backend dan dikirim sebagai Authorization Bearer; token environment diprioritaskan untuk organisasi yang cocok. Organisasi lain tetap menggunakan koneksi terenkripsi masing-masing.

Connector menambahkan `/api/v1` sesuai koleksi Postman. Aplikasi tidak menetapkan expiry atau melakukan refresh otomatis. Koleksi mendokumentasikan token tanpa expiry pada `/auth/service-token`; status expiry JWT dari `/auth/login` tetap ditentukan provider. Respons 401 tetap ditangani sebagai penolakan kredensial.

Halaman Integrasi menyediakan tes profil untuk memeriksa koneksi tanpa memulai BI checking. Integrasi nyata belum diuji karena token dan konfigurasi Supabase belum diisi. Status implementasi dan batasan tersedia di `PROGRESS.md`.

Node.js 22 LTS atau lebih baru dan npm diperlukan.

```sh
npm ci
npm run dev
```

Buka http://127.0.0.1:3000 untuk V2. Tanpa environment Supabase, halaman menampilkan kebutuhan konfigurasi. **Mode demo fiktif V1** tersedia terpisah di `/demo`. Data demo disimpan di localStorage; berkas demo di IndexedDB pada browser yang sama. Jangan masukkan data konsumen nyata ke mode demo. Tidak ada panggilan model AI atau SLIK eksternal dalam mode ini.

Demo mencakup 12 konsumen, termasuk Daffa Pratama dengan 3 pinjaman dan tugas program 6 bulan. Angka demo dapat diubah melalui profil konsumen. Saldo transaksi demo berlabel terverifikasi adalah data ilustrasi, bukan hasil proses verifikasi nyata. Database seed produksi berbeda: tidak membuat bukti pembayaran palsu atau setoran terverifikasi tanpa berkas.

## Fitur

- Sembilan halaman navigasi, dashboard, grafik tabungan aktual vs target, daftar prioritas, beban kerja, aktivitas, dan ekspor CSV.
- Profil konsumen, CRUD, delapan tab, timeline 1–12 bulan, pendapatan dan biaya yang dapat dikonfigurasi.
- Tugas permanen: buat, ubah, pilih petugas, ubah prioritas/status, unggah bukti, ajukan verifikasi, verifikasi oleh staf, eskalasi, filter konsumen/agen/status/prioritas.
- Snapshot SLIK JSON immutable, identitas fasilitas stabil, validasi struktur, deteksi perubahan dan fasilitas yang tidak lagi muncul. Ketidakhadiran fasilitas tidak dianggap pelunasan.
- Rencana tabungan dan pelunasan dengan persetujuan staf; RPC atomik membuat program, milestone, kewajiban tabungan, dan tugas.
- Lima agen berupa workflow operasional. Analis kredit dan kesiapan dapat memakai provider LLM; perencana, pengingat, dan pemantauan menggunakan aturan terukur. Tanpa kunci AI, analisis memakai mesin aturan.
- Aturan rasio cicilan dan minimum bulan tabungan per bank bisa dikonfigurasi di Pengaturan. Nilai awal **fiktif/internal**, bukan kriteria resmi BTN, BSI, atau Mandiri. Pendapatan stabil dan kelengkapan dokumen membutuhkan verifikasi staf.
- Storage privat PDF/JPEG/PNG maksimal 10 MB, signed URL 60 detik, Realtime, dan audit database tanpa menyalin data finansial lengkap ke log.
- Kotak keluar: salin pesan, kirim melalui kanal pilihan sendiri, kemudian tandai dikirim manual. Aplikasi tidak mengirim WhatsApp/email.

## Hubungkan Supabase

1. Buat proyek Supabase di akun Anda. Aktifkan ekstensi `pg_cron` melalui Database → Extensions apabila belum aktif.
2. Salin `.env.example` menjadi `.env.local`. Isi:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY=YOUR_SERVER_ONLY_SECRET_KEY
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=YOUR_AVAILABLE_MODEL
AI_API_KEY=YOUR_SERVER_ONLY_KEY
```

`AI_API_KEY` opsional. `AI_BASE_URL` harus endpoint kompatibel Chat Completions milik penyedia yang Anda izinkan menerima ringkasan numerik. Nama, email, dokumen, dan rincian fasilitas tidak dikirim ke LLM. Kunci AI tidak pernah dikirim ke browser. Aplikasi web tidak memerlukan service-role key.

3. Gunakan CLI Supabase yang telah diautentikasi, tanpa menjalankan Docker:

```sh
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

Atau jalankan kelima file `supabase/migrations/*.sql` di SQL Editor secara urut. Jalankan `supabase/seed.sql` hanya untuk organisasi demo di lingkungan pengujian. Untuk produksi, buat organisasi dan master bank/developer yang benar. Schema sensitif seluruhnya menggunakan RLS.

4. Buat akun staf lewat Supabase Authentication → Users → Add user. Aplikasi sengaja tidak membuka pendaftaran organisasi publik. Salin UUID akun dan provision ke organisasi melalui SQL Editor:

```sql
insert into public.profiles(id, full_name)
values ('USER_UUID', 'Nama Staf');
insert into public.organization_members(organization_id, user_id, role)
values ('10000000-0000-4000-8000-000000000001', 'USER_UUID', 'organization_admin');
```

Untuk organisasi baru, ganti UUID organisasi dengan record Anda. Keanggotaan tidak dapat dibuat atau dinaikkan perannya dari browser. UI memilih keanggotaan pertama; pemilih multi-organisasi belum tersedia.

5. Restart aplikasi, masuk dengan email/kata sandi akun yang dibuat. Supabase terkonfigurasi **tidak** otomatis beralih ke demo saat koneksi gagal. Atur Site URL/redirect URL di Supabase Auth sesuai URL Vercel Anda.

### Peran

| Peran | Hak |
|---|---|
| `super_admin` / `organization_admin` | Operasional dan konfigurasi bank dalam organisasi tempat ia menjadi anggota |
| `case_manager` | Operasional, persetujuan rencana, verifikasi bukti dan pendapatan |
| `field_officer` | Catat konsumen/tugas/bukti; tidak boleh memverifikasi penyelesaian atau pendapatan |
| `auditor` | Baca saja |

Super admin tidak otomatis mendapat akses seluruh tenant. Hak lintas organisasi diberikan dengan keanggotaan eksplisit. Penghapusan konsumen yang memiliki record operasional ditolak foreign key agar snapshot/audit tetap utuh; hanya profil baru tanpa dependensi dapat dihapus. Pengarsipan/retensi lanjutan belum termasuk MVP.

## SLIK

Unduh contoh struktur dari `/contoh-slik.json`, lalu buka Konsumen → Daffa → SLIK & Pinjaman → Impor SLIK JSON. Otorisasi harus masih berlaku. Tiap laporan mempunyai satu tanggal unik per konsumen. `facilities[].id` wajib stabil untuk fasilitas yang sama; gunakan ID penyedia, bukan nomor urut laporan.

`lib/domain.ts` mengekspor `SlikAdapter`. JSON adapter adalah implementasi MVP. Integrasi penyedia resmi seperti layanan SkorPintar **belum tersedia**, tidak ada klaim akses OJK. Implementasi adapter HTTP di masa depan harus berada di server/Edge Function dengan kredensial dan otorisasi yang valid.

## Automation

Migrasi memasang cron `siapkpr-daily-operations` pukul 00:00 UTC / 07:00 WIB dan retry setiap jam pada menit 15. Semua pekerjaan berjalan di PostgreSQL:

- Evaluasi tugas overdue dan antrean pengingat harian.
- Satu tugas pemeriksaan SLIK per konsumen/bulan, hanya dengan persetujuan yang berlaku.
- Evaluasi milestone, dan satu kalkulasi kesiapan per konsumen/bulan.
- Advisory lock, unique deduplication keys, transaksi per organisasi, status/attempts/error code pada `scheduled_jobs`. Kegagalan satu organisasi dapat dicoba ulang tanpa mengulang pekerjaan yang telah selesai.

```sql
select public.run_scheduled_jobs(current_date);
select job_key,status,attempts,last_error from public.scheduled_jobs order by updated_at desc;
select * from cron.job;
```

Tidak ada pengiriman pesan otomatis. Cron membuat kotak keluar dan tugas pemeriksaan; provider SLIK tidak dipanggil.

Edge Function opsional menyediakan trigger HTTP bagi admin/penjadwal eksternal:

```sh
supabase secrets set AUTOMATION_SECRET=YOUR_LONG_RANDOM_SECRET
supabase functions deploy run-automation
```

Kirim `POST` dengan `Authorization: Bearer YOUR_LONG_RANDOM_SECRET`. `verify_jwt=false` khusus function ini karena ia memvalidasi secret tersendiri. Jangan taruh secret tersebut di browser. Service-role bawaan Supabase hanya digunakan dalam Edge Function. Cron SQL tidak membutuhkan Edge Function atau secret ini.

## Deployment Vercel

1. Simpan source ke repository Git Anda dan import ke Vercel dengan framework Next.js; atau gunakan CLI Vercel dari folder ini.
2. Tambahkan environment Supabase serta kunci AI opsional melalui Vercel project settings.
3. Terapkan migrasi Supabase dan provision akun sebelum mengaktifkan penggunaan produksi.
4. Jalankan `npm run build`, lalu deploy ke Vercel. Tidak ada Vercel/Supabase project yang diprovision atau diterapkan oleh build ini; akun/kredensial deployment belum diberikan.

## Verifikasi

```sh
npm run typecheck
npm test
npm run test:db
npm run build
npm audit
```

`test:db` menjalankan PostgreSQL embedded (PGlite) tanpa Docker. Ia mengeksekusi seluruh migrasi dan seed, menguji tenant isolation, auditor, bukti wajib, atomic approval, impor/deduplikasi SLIK, snapshot immutable, dan cron idempotent. API `auth`, `storage`, `cron`, serta publikasi Realtime diganti harness; ini **bukan** pengujian integrasi cloud Supabase atau eksekusi scheduler nyata. Uji login, upload Storage, signed URLs, Realtime, dan cron pada staging Supabase sebelum penggunaan data nyata.

Build produksi dan HTTP preview sudah diuji. Pemeriksaan visual/browser belum dilakukan karena izin akses browser ke origin lokal ditolak. Tidak ada deployment publik yang diklaim.

## Struktur

- `app/`: App Router, route AI server, styling responsif.
- `components/dashboard.tsx`: tampilan dan interaksi operasional MVP.
- `components/ui/button.tsx`: komponen UI yang dapat digunakan ulang.
- `lib/domain.ts`: schema SLIK, perbandingan, planner, dan readiness.
- `lib/use-workspace.ts`: persistence demo / Supabase, Realtime, upload.
- `lib/ai.ts`: abstraksi provider rules / API kompatibel.
- `supabase/`: migrasi, RLS, seed, cron, Edge Function.
- `tests/`: pengujian domain dan database.

Dokumentasi acuan: [Next.js deployment](https://nextjs.org/docs/app/getting-started/deploying), [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control).
