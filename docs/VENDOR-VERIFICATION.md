# Layanan verifikasi (vendor)

Kode: `lib/v4/vendor/` (server saja), API `vendor-run` dan `vendor-checks` di `app/api/v2/route.ts`, UI `components/bank/bank-verify.tsx`. Tabel `vendor_checks` (migrasi `202612060001_vendor_checks.sql`). Nama vendor tidak tampil di UI bank.

## Peta layanan
| Fitur di UI | Status | Alasan |
|---|---|---|
| Multiplatform detection | Terpasang (dummy; siap live) | Endpoint v11 dari spesifikasi pemilik. Tidak ada di halaman dokumen publik yang terbaca; pemetaan fitur GD_X perlu dikonfirmasi. |
| Cek nomor HP (True Phone Check) | Terpasang (dummy; siap live) | Endpoint `/openapi/luban/api/v1/telecom/verify` (dokumen vendor "True Phone Check", diberikan pemilik 4 Des 2026). Pemohon saja; pasangan belum diaktifkan. |
| Profil perusahaan pemberi kerja (KYB) | Kode siap, akun belum aktif | Business Registry Verification - Pro: token `POST {base}/v1/auth/tokens`, pemeriksaan `POST /v1/business/enhanced_checks` (HYBRID, maxLayer 2), hasil susulan `GET /v1/business/checks/{id}`. Alamat: `https://openapi.advance.ai` sesuai dokumen (dikonfirmasi Advance AI 10 Des 2026); kunci KYB = kunci AdvanGuard dari email Advance AI, berbeda dari kunci API lama. Lihat bagian KYB di bawah. |
| Verifikasi alamat | Terpasang (dummy; siap live) | Endpoint `/openapi/verification/v2/address-verification` (dokumen vendor "Address Verification"): nomor HP +62 + latitude/longitude dari peta OpenStreetMap, hasil pita jarak A–G. |

## Environment (tanpa nilai di repo)
`ADVANCE_MODE=dummy|live` (bawaan dummy), `ADVANCE_ACCESS_KEY`, `ADVANCE_SECRET_KEY`, `ADVANCE_API_BASE` (bawaan `https://api.advance.ai`). Live hanya bila mode live dan kedua kunci ada.

## Token
`POST {base}/openapi/auth/ticket/v1/generate-token` dengan `accessKey`, `timestamp` (13 digit), `signature = sha256(accessKey + secretKey + timestamp)` hex, `periodSecond` (bawaan 3600). Token di memori server, dipakai ulang sampai 60 detik sebelum `expiredTime`, satu permintaan token pada satu waktu. `IAM_FAILED` -> token baru sekali lalu ulangi.

## Multiplatform detection (v11)
- `POST {base}/openapi/default-detection/v11/multi-platform`, body `idNumber` (NIK 16 digit), `phoneNumber` (`+628` + 8-12 digit), `includeSelf=exclude`. Nomor `08…` dinormalisasi lokal; tidak valid ditolak tanpa memanggil (gratis).
- Syarat: NIK sudah dikonfirmasi petugas (bukan OCR mentah), pemeriksaan sudah dijalankan (token paket terpotong), persetujuan nasabah masih berlaku.
- Penagihan: `SUCCESS` dan `NO_QUERY_RECORD` ditagih (PAY); `PARAMETER_ERROR` dan `RETRY_LATER` gratis. Hasil PAY tidak pernah diulang otomatis; satu hasil aktif per (lead, layanan, hash masukan). "Periksa ulang" butuh konfirmasi berbayar. Timeout/jaringan = `uncertain` (tidak diulang, perlu rekonsiliasi).
- Ringkasan: jumlah penanya 7/30/90 hari untuk NIK dan nomor HP. Penanda "banyak pengajuan di platform lain" bila 7 hari > 3 atau 30 hari > 5: **SEMENTARA** (badge "sementara", TODO tunggu BTN).
- Pemetaan fitur (SEMENTARA, `mappingProvisional`): per sisi (NIK 1-30, HP 31-60): 1 jam sejak pertama, 2 jam sejak terakhir, lalu P2P 3-8, MULTI_FINANCE 9-14, LOAN_SUPERMARKET 15-20, OTHER 21-26 (jendela 24 jam, 7, 30, 90, 180, 360 hari), 27-30 persentil. Diturunkan dari dua contoh di spesifikasi (GD_X_9, GD_X_33); konfirmasi dengan tabel fitur vendor.
- Tidak masuk skor RAC dan tidak membuat keputusan otomatis.
- Opsi Complex (`/openapi/verification/v2/multi-platform-complex`) TIDAK diimplementasikan (dobel biaya bila dipanggil bersama v11).

## Alur
Setelah "Jalankan dan potong N token" (BI Checking), klien memanggil `vendor-run`. Layanan berjalan berurutan dan tahan gagal. Kegagalan layanan tambahan tidak memicu refund paket.

## Uji
- Tes: `tests/vendor.test.ts` (fixture, tanpa jaringan), `tests/database.mjs` (indeks satu hasil aktif, RLS).
- Uji asap berbayar oleh pemilik: `ADVANCE_ACCESS_KEY=... ADVANCE_SECRET_KEY=... node scripts/vendor-smoke.mjs --ya` (NIK dan nomor contoh dari dokumentasi vendor).
- Biaya vendor per layanan: kolom `pricing` dan `transaction_id` di `vendor_checks` (baca dengan service role; tidak ditampilkan ke peran bank).

## Verifikasi alamat
- Titik: rumah dan kantor dipilih di peta OpenStreetMap (komponen `components/bank/map-picker.tsx`, ubin OSM, atribusi tampil). Pencarian alamat lewat proksi server `resource=geocode` ke Nominatim (`lib/v4/geocode.ts`): maks 1 permintaan/detik, cache 24 jam, User-Agent umum, hanya Indonesia. Domisili sama dengan KTP: alamat KTP dicari otomatis dan titik pertama dipasang; petugas bisa memindahkan titik.
- Jarak rumah ke kantor dan skor geolokasi RAC (pita jarak, bobot 2%) dihitung dari titik peta setiap profil disimpan.
- Layanan: `POST {base}/openapi/verification/v2/address-verification`, body `phoneNumber` (+62, awalan operator yang didukung), `latitude`, `longitude` (string). Satu panggilan per titik (rumah, kantor) setelah pemeriksaan dijalankan. Hasil `data.closestDistance`: A 0–250 m, B 251–500 m, C 501–750 m, D 751–1.000 m, E 1–2 km, F 2–4 km, G > 4 km.
- Penagihan: SUCCESS = PAY; PARAMETER_ERROR, NO_RECORD, UNSUPPORTED_PHONE_OPERATOR = FREE. Hasil dipakai ulang per (nomor HP, titik); periksa ulang butuh konfirmasi berbayar.
- Penilaian SEMENTARA (badge "sementara"): A–B cocok, C–E perlu telaah, F–G tidak cocok. Tidak mengubah skor RAC.

## Cek nomor HP (True Phone Check)
- `POST {base}/openapi/luban/api/v1/telecom/verify`, body `idNumber` (NIK), `phoneNumber` (+628…). Kind `phone` di `vendor_checks` (tanpa migrasi). Hash masukan `phoneHash` (namespace phone).
- Syarat sama dengan multiplatform: NIK dikonfirmasi, pemeriksaan dijalankan (token terpotong), persetujuan berlaku. Dijalankan otomatis di langkah 8 (bersama multiplatform dan alamat, daftar `kinds` eksplisit) dan dari tombol **Jalankan cek nomor HP** di Detail > Verifikasi data. Tidak dijalankan saat Rescore.
- Penagihan: SUCCESS = PAY; NO_RECORD, PARAMETER_ERROR, RETRY_LATER = FREE. Hasil PAY dipakai ulang; periksa ulang butuh konfirmasi.
- Ringkasan disimpan (tanpa NIK/HP mentah): `match` (1 cocok, 2 riwayat, 0 tidak cocok), `tenureDays` (phoneTenure, NIK mana pun), `tenureOnNikDays` (hanya bila cocok), `registeredIdCount` (jumlah NIK berbeda yang pernah memakai nomor ini, BUKAN jumlah nomor per NIK), `daysSinceDeregistered`, `registeredOn`.
- Profile Score: "Kecocokan NIK dan nomor HP" 20 poin bila tag 1, 0 bila tag 0; tag 2 = perlu telaah, belum diberi poin (**SEMENTARA**). "Usia nomor HP" dari `tenureOnNikDays`: ≥5 th 10, 2–5 th 6, <2 th 2 (**SEMENTARA**).
- "Verifikasi identitas (NIK cocok dengan KTP)" tetap belum tersambung: True Phone Check tidak memeriksa NIK ke Dukcapil.
- `vendor-run` menerima `kinds` (multiplatform/address/phone). Tombol per kartu hanya menjalankan layanannya sendiri agar satu "Periksa ulang" tidak menagih semua layanan. Verifikasi alamat punya tombol sendiri di tab Lokasi.
- Global Phone Detection (`/intl/openapi/verification/v2/global-phone-detection`, skor risiko penipuan dan registrasi aplikasi) TIDAK dipasang: tidak ada baris skor yang memakainya dan butuh kind baru (migrasi). Opsional bila pemilik meminta.

## Multiplatform detection dihapus (4 Des 2026)
Atas keputusan pemilik: data pengajuan kredit di platform lain dibaca dari SLIK. Blok multiplatform dihapus dari `vendor-run` (enum `kinds` kini hanya `address`, `phone`; permintaan lama yang masih mengirim `multiplatform` ditolak 400, tidak ditagih). Kartu, ringkasan, faktor risiko asisten, baris resume, dan baris Profile Score "Platform pinjaman" dihapus; Profile Score kini dari 90 poin (bobot lain tidak diubah). Baris `vendor_checks` lama tetap tersimpan tetapi tidak ditampilkan. Modul `lib/v4/vendor/multiplatform.ts` tinggal dipakai untuk normalisasi nomor HP dan tes klien.

## Tab Lokasi: titik proyek dan waktu tempuh (4 Des 2026)
- Titik proyek dipilih di peta pada form langkah 7 (Properti dan cicilan), disimpan di `borrower.project_point` dan `borrower.project_address` (skema sudah ada; tanpa migrasi).
- Tab Lokasi: (1) tabel validasi lokasi nomor HP (rumah, kantor, domisili sama KTP), (2) tabel jarak dan perkiraan waktu tempuh rumah ke proyek, kantor ke proyek, rumah ke kantor, (3) skema posisi dan skor geolokasi.
- Waktu tempuh adalah PERKIRAAN tanpa layanan rute (koordinat nasabah tidak dikirim ke pihak luar): jarak jalan = garis lurus × 1,4; motor 30 km/jam, mobil 20 km/jam (`lib/v4/travel-estimate.ts`, **SEMENTARA**, badge "sementara", TODO ketetapan BTN).
- Periode pengamatan "3/6 bulan terakhir": dokumen vendor Address Verification tidak menyebut rentang waktu data lokasi dan tidak punya parameter periode. UI menyatakan ini; hasil dibaca sebagai "pernah tercatat di dekat titik" sampai dikonfirmasi ke vendor.

## KYB (validasi perusahaan), diperbaiki 10 Des 2026
Acuan: advanguard-docs.advance.ai (create-token, create-business-enhanced-check, get-business-check, errors).
- **Penyebab hasil tipis sebelumnya:** alamat bawaan `https://openapi.advance.ai` menolak token akun Indonesia (`authentication_error`), sehingga setiap validasi jatuh ke data contoh (cadangan demo) walau tampil "Disetujui". Alamat bawaan kini `https://id-openapi.advance.ai`; bila env masih berisi alamat global dan token ditolak, klien pindah ke alamat Indonesia sekali (sebelum ada pemeriksaan berbayar).
- **Hasil asinkron:** `IN_PROGRESS` tidak lagi dianggap selesai. Server menunggu sampai ±9 detik lewat `GET checks/{id}`; bila belum selesai, baris tetap `running` (vendor_code `IN_PROGRESS`) dan tombol "Jalankan validasi perusahaan" berikutnya hanya mengambil hasil (tanpa POST baru).
- **Rincian yang kini disimpan dan ditampilkan:** status perusahaan (ACTIVE/INACTIVE), verifyResult, sumber data (LIVE/CACHE), semua lapis registri, pengurus (termasuk badan usaha, status, kewarganegaraan, tanggal pengangkatan), pemegang saham (persen, jenis saham, mata uang, lapis/induk), pemilik manfaat (boInfos), layerCalls. Alamat dan tanggal lahir orang perorangan tidak disimpan.
- **Pesan jujur:** bila yang dipakai data contoh, pesan tombol menyebut "Ini DATA CONTOH" beserta alasannya.
- Galat sesuai katalog dokumen (`invalid_request_error`, `authentication_error`, `rate_limit_error`, `api_error`, `insufficient_balance`, `permission_error`, …) diberi pesan sendiri.
- Hasil KYB lama yang tersimpan sebelum perbaikan tidak punya rincian; hasil data contoh otomatis diganti hasil live saat dijalankan ulang di mode live.
- Belum diuji: satu pemeriksaan live penuh (berbayar). Token live sudah diuji berhasil.
- **Temuan lanjutan 10 Des 2026 (uji tanpa biaya):** kunci KYB dan kunci umum: token `openapi.advance.ai` dan `openapi.advai.net` = 403 `authentication_error` (menurut dokumen: akun dinonaktifkan/tidak berhak); token `id-openapi.advance.ai` = 200, tetapi semua rute bisnis di sana (`/v1/business/enhanced_checks`, `standard_checks`, `checks/{id}`) = 404 `route_not_found`. Kesimpulan: produk Business Registry Verification belum aktif untuk akun ini; perlu diaktifkan Advance AI. Contoh requestId: `f291842e-c03a-47e0-86b6-89a12ed5625c`.
- **Mode live tanpa data contoh untuk KYB:** bila layanan gagal, hasil disimpan sebagai gagal dengan pesan jelas (mis. `route_not_found`), tidak lagi diganti data contoh. Data contoh hanya di `ADVANCE_MODE=dummy` dan selalu bertanda.
- **Jawaban Advance AI (10 Des 2026):** registrationNumber boleh NIB atau NPWP; mode LIVE dan CACHE aktif di akun uji SiapKPR (HYBRID juga bisa); data direksi dan pemegang saham tersedia di semua mode, tergantung kebaruan sumber; host sesuai dokumen; API key = kunci yang dikirim lewat email (AdvanGuard). Kunci di `.env.local` (sama dengan kunci API lama) ditolak 403 di host itu. Perpindahan otomatis ke `id-openapi` dihapus; alamat bawaan kembali `https://openapi.advance.ai`.
- Sampel respons LIVE dari vendor: pengurus/pemegang saham perusahaan itu sendiri bertanda `layer: 2` dengan `parentNode` = nomor AHU perusahaan; `type` pengurus bisa `null`; `registrationDate`/`appointmentDate` bisa string kosong. Sudah ditangani (test `tests/kyb-pro.test.ts`).
