# Prompt: pemeriksaan menyeluruh + integrasi layanan verifikasi (SiapKPR, peran Bank BTN)

Kamu bekerja di repo SiapKPR. Kerjakan Bagian A (pemeriksaan dan pengujian menyeluruh) lalu Bagian B (integrasi layanan verifikasi), berurutan, sampai selesai tanpa bertanya. Ambil keputusan kecil sendiri dan tulis di `PROGRESS.md`. Acuan: `docs/BANK-BTN.md`, `docs/RAC-INDICATORS.md`, `docs/ADDRESS-VERIFICATION.md`, `docs/mockup/` dan `docs/PROMPT-UI-PARITAS-CLAUDE-CODE.md`.

## Aturan keras
- JANGAN membaca atau menulis `.env.local`. Kunci layanan hanya diakses lewat `process.env` oleh server. Jangan pernah menulis kunci, token, atau password ke kode, docs, log, tes, screenshot, atau mockup. Jangan tampilkan kunci di UI.
- Nama vendor ("Advance AI") tidak boleh tampil di UI bank. Pakai nama fitur: "Multiplatform detection", "Validasi nomor HP", "Profil perusahaan pemberi kerja", "Verifikasi alamat".
- Setiap panggilan live ke vendor BERBAYAR. Tidak ada panggilan live di tes otomatis. Tes memakai respons rekaman/sintetis (fixture). Satu skrip smoke manual (`scripts/vendor-smoke.mjs`) dijalankan pemilik, memakai nomor contoh dari dokumentasi vendor, satu panggilan per layanan.
- Jangan menanyakan identitas orang sungguhan ke layanan apa pun saat pengembangan. Data uji harus sintetis. Foto KTP orang sungguhan tidak boleh masuk repo, screenshot, atau fixture.
- Jangan selesaikan CAPTCHA. Jangan commit `package.json` atau lockfile.
- Mode default `dummy`; mode `live` hanya bila env lengkap dan pemilik menyalakannya.

---
# BAGIAN A. Pemeriksaan dan pengujian menyeluruh

## A1. Tes otomatis
1. Jalankan `npx tsx --test tests/*.test.ts`, `node tests/database.mjs`, `npx tsc --noEmit -p .`. Semua harus bersih.
2. Tambahkan tes yang belum ada untuk alur paket dan token, tulis sebagai tes database (PGlite) dan tes unit:
   - potong sekali saat "Jalankan" ditekan di langkah 8, bukan saat draf dibuat; draf gratis;
   - tekan dua kali atau kirim ulang permintaan yang sama: tidak memotong dua kali (idempoten);
   - saldo kurang ditolak tanpa mengubah saldo;
   - dua permintaan bersamaan pada saldo yang cukup untuk satu: hanya satu berhasil;
   - gagal pasti: token kembali otomatis dan tercatat di buku besar; hasil tidak pasti: tidak ada refund sampai direkonsiliasi;
   - naik paket memotong selisih (1/1/3/2/2) dan turun paket ditolak; ganti paket saat masih draf gratis;
   - peran selain bank_admin/pemilik tidak bisa memotong atau top-up; organisasi lain tidak bisa melihat buku besar BTN;
   - isian wajib KYB/OTS dicek di server sebelum finalisasi.
3. Tambahkan tes aturan skor per indikator (tabel batas): usia 20/21/40/41/45/46, single income 75/joint 100, jarak 9/10/11/20/25/40/41 km, tanggungan 0-3, tenor kerja, status karyawan, bidang usaha, jejak digital. Total bobot harus tepat 100 dengan 14 kriteria.
4. Tes pembacaan dokumen dengan PDF teks sintetis dan kasus foto tanpa teks (harus "needs_ocr", tidak ditebak). Tes bahwa NIK tidak pernah tersimpan atau tampil utuh (hanya tersamar) di tabel, log, resume PDF, ekspor, dan respons API.

## A2. Pengujian di browser (dengan data sintetis)
Jalankan `npm run dev`, login sebagai akun BTN (bila belum bisa login, minta pemilik menjalankan `BTN_ADMIN_PASSWORD=... node scripts/create-bank-admin.mjs`; jangan baca `.env.local`). Buat 3 lead sintetis lewat form 8 langkah, masing-masing paket berbeda (Standar, Standar+KYB, Standar+OTS) dan 1 lead Lengkap, lalu:
- cek tombol langkah 8 bertuliskan "Jalankan dan potong N token", saldo turun sekali, antrean menampilkan paket dan token;
- biarkan satu lead lengkap sampai punya skor, lalu cek Antrean, Detail (semua tab), Riwayat scoring, Peringatan dini, Insight AI, Daftar VVIP (semua nasabah), Token, Audit log dengan data terisi (bukan hanya draf kosong);
- naik paket dari detail lead dan cek selisih dan dialog konfirmasi;
- unggah dokumen sintetis (surat kerja dan KK PDF digital, satu foto tanpa teks) dan cek hasil, konfirmasi petugas, dan tanda "perlu manual";
- uji responsif (lebar 1440, 1024, 390), navigasi keyboard, label form, kontras teks, dan tidak ada error konsol.
Simpan screenshot di `docs/ui-check/uji-menyeluruh/` (tanpa data pribadi sungguhan; NIK tersamar).

## A3. Temuan dan perbaikan
Tulis tabel temuan di `PROGRESS.md` (halaman, masalah, tingkat, status). Perbaiki semua yang kritis dan sedang. Tambahkan tes regresi untuk setiap bug. Pemeriksaan tambahan yang wajib: pesan error berbahasa Indonesia dan jelas, tidak ada angka karangan di layar saat data kosong, semua badge "sementara" ada di nilai yang belum resmi (kelas risiko, DTI 35%, geolokasi, harga naik paket), dan tidak ada teks "Advance AI" di UI.

---
# BAGIAN B. Integrasi layanan verifikasi

Peta layanan di UI langkah 8 dan Detail lead yang saat ini "belum tersambung":
| Fitur di UI | Layanan | Status dokumentasi |
|---|---|---|
| Multiplatform detection | Multi Platform Detection (v11) dan Complex | Terdokumentasi, lihat B2 |
| Validasi nomor HP | Belum ada endpoint pasti | Lihat B3 |
| Profil perusahaan pemberi kerja | Company Check (KYB) | Lihat B4, cakupan Indonesia harus dipastikan |
| Verifikasi alamat | Belum ada produk yang dikonfirmasi | Lihat B5 |

## B1. Fondasi (kerjakan dulu)
Buat `lib/v4/vendor/advance.ts` (server only):
- Env: `ADVANCE_MODE=dummy|live` (default dummy), `ADVANCE_ACCESS_KEY`, `ADVANCE_SECRET_KEY`, `ADVANCE_API_BASE` (default `https://api.advance.ai`). Tambahkan ke `.env.example` TANPA nilai.
- Token: `POST {base}/openapi/auth/ticket/v1/generate-token` (JSON) dengan `accessKey`, `timestamp` (13 digit, selisih maksimum 300 detik dari waktu server), `signature` = SHA256 dari string `accessKey + secretKey + timestamp` (hex), opsional `periodSecond` (default 3600, min 60, maks 86400). Respons `data.token` dan `data.expiredTime`. Simpan token di memori server, pakai ulang sampai 60 detik sebelum kedaluwarsa, dan satu permintaan token pada satu waktu (single flight). Token berlaku untuk semua API dan permintaan token baru tidak mencabut token lama.
- Semua panggilan: header `X-ACCESS-TOKEN`, `Content-Type: application/json`, timeout 15 detik. Status kode dari bodi (`code`), bukan hanya HTTP.
- Kode status umum: `SUCCESS`, `PARAMETER_ERROR` (gratis), `RETRY_LATER` (gratis, hormati header `Retry-After`), `SERVICE_BUSY`, `OVER_QUERY_LIMIT`, `INSUFFICIENT_BALANCE`, `IAM_FAILED` (token tidak sah: minta token baru sekali lalu ulangi), `ACCOUNT_DISABLED`, `CLIENT_ERROR`, `ERROR`. Respons membawa `transactionId` dan `pricingStrategy` (`FREE`/`PAY`): simpan keduanya.
- Penagihan: hanya kode berstatus PAY yang ditagih. Untuk Multi Platform Detection, `SUCCESS` dan `NO_QUERY_RECORD` ditagih; `PARAMETER_ERROR` dan `RETRY_LATER` gratis. Jangan pernah mengulang otomatis panggilan yang sudah berstatus PAY.
- Idempotensi: satu hasil per (lead, jenis layanan, hash masukan). Panggilan ulang memakai hasil tersimpan kecuali petugas menekan "Periksa ulang" (dengan konfirmasi bahwa ini berbayar).
- Tabel baru (migrasi): `vendor_checks` (org, lead, jenis, status, kode vendor, `transaction_id`, `pricing`, hasil ringkas JSON tanpa data mentah sensitif, dibuat oleh, waktu). Hanya service role yang menulis; RLS per organisasi. Catat di audit log.
- Mode dummy: hasil deterministik dari masukan (seperti `address-verification.ts`), jelas bertanda "data contoh" di UI.
- Masking: nomor HP dan NIK tidak masuk log; di UI hanya bentuk tersamar.
- Tes unit dengan fixture respons (sukses, tanpa rekaman, parameter salah, retry, token kedaluwarsa, saldo vendor habis), tanpa panggilan jaringan.

## B2. Multiplatform detection
- Endpoint utama: `POST {base}/openapi/default-detection/v11/multi-platform`. Body: `idNumber` (NIK 16 digit), `phoneNumber` (harus diawali `+628` diikuti 8-12 digit, mis. `+6281241472136`), `includeSelf` opsional (`include`|`exclude`, default `exclude`). Normalisasi nomor lokal `08…` ke `+628…` sebelum dikirim dan tolak yang tidak valid secara lokal (gratis).
- Respons `data` berisi 60 fitur `GD_X_1`..`GD_X_60`: 1-30 untuk NIK dan 31-60 untuk nomor HP. Isinya waktu sejak pertama/terakhir ditanyakan (jam), jumlah penanya per segmen (P2P, MULTI_FINANCE, LOAN_SUPERMARKET, OTHER) pada jendela 24 jam, 7, 30, 90, 180, 360 hari, serta persentil. Contoh: `GD_X_9` jumlah MULTI_FINANCE dalam 24 jam untuk NIK; `GD_X_33` jumlah P2P dalam 24 jam untuk nomor HP.
- Tampilkan di Detail lead (tab Verifikasi data) dan langkah 8 sebagai ringkasan: jumlah penanya di platform lain dalam 7/30/90 hari untuk NIK dan nomor HP, plus penanda "banyak pengajuan di platform lain" bila melewati ambang. Ambang sementara (TODO, tunggu BTN): 7 hari lebih dari 3, 30 hari lebih dari 5. Badge "sementara".
- Ini informasi pendukung analis. JANGAN memasukkannya ke skor RAC dan jangan membuat keputusan otomatis. Catat di `docs/RAC-INDICATORS.md` bahwa pemetaan ke indikator "pengajuan kredit terbaru" (bobot 5) menunggu keputusan BTN.
- Alternatif Complex (`POST /openapi/verification/v2/multi-platform-complex`, body `idNumber` dan `phoneNumber` +628, respons `idStatistics` dan `phoneStatistics` per kategori BANK, CATE_B, KSP, LOAN_SUPERMARKET, MULTI_FINANCE, OJK, OTHER_FINTECH): jangan dipanggil bersamaan dengan v11 (dobel biaya). Implementasikan hanya v11; tulis Complex sebagai opsi di dokumentasi.
- Hanya dijalankan bila paket dan persetujuan nasabah sudah ada, dan setelah NIK dikonfirmasi petugas (bukan dari OCR mentah).

## B3. Validasi nomor HP
Dokumentasi publik yang ditemukan tidak memuat endpoint validasi kepemilikan nomor HP. Kerjakan begini:
1. Selalu lakukan validasi format lokal (gratis): awalan, panjang, +62.
2. Siapkan antarmuka `PhoneValidator` dengan implementasi dummy dan slot live. Jangan menebak endpoint.
3. Cari endpoint resmi: periksa daftar produk di Developer Hub / dokumentasi vendor yang dibuka pemilik (portal `doc.advance.ai` dan `doc-center-acmp.advance.ai`, produk seperti Telecom Score atau validasi nomor), bila bisa diakses. Bila ketemu dan terdokumentasi, implementasikan di slot itu. Bila tidak, tulis di `PROGRESS.md` "Validasi nomor HP: menunggu dokumen endpoint dari pemilik" dan biarkan UI "belum tersambung" dengan alasan yang jelas.

## B4. Profil perusahaan pemberi kerja (KYB)
- Portal dokumentasi baru (Company Check: Basic, Standard, Enhanced, BO Check, Get Company Check Result) memakai domain `openapi.advance.ai`. Contoh Business Registry Verification: `POST https://openapi.advance.ai/v1/business/standard_checks` dengan `companyName`, `region` (disarankan ISO alpha-3, mis. IDN), `registrationNumber`, `mode`. Autentikasi portal ini berbeda dari B1; baca halaman Token Authorization di portal itu sebelum menulis kode dan jangan menebak.
- Sumber registri yang disebut dokumentasi mencakup ACRA, SSM, dan IVY; cakupan Indonesia BELUM terkonfirmasi. Langkah pertama: pastikan Indonesia didukung. Bila tidak didukung atau tidak terdokumentasi, JANGAN diimplementasikan; catat di `PROGRESS.md` dan biarkan "belum tersambung".
- Bila didukung: panggil hanya untuk paket Standar+KYB dan Lengkap (KYB), isi "Profil perusahaan pemberi kerja" dan "Verifikasi badan usaha (KYB)". Untuk paket Standar tanpa KYB, tampilkan "Tidak termasuk paket yang dipilih".
- Hasil tidak masuk skor RAC; tampilkan status badan usaha, tipe hukum, dan status aktif. Cocokkan nama perusahaan dengan isian pekerjaan dan tandai bila beda.

## B5. Verifikasi alamat
- Layanan sudah ada dalam bentuk dummy (`lib/v4/address-verification.ts`, `ADDRESS_VERIFICATION_MODE`, `GEOLOCATION_BASIS`). Interface `AddressProvider` dan mode `live` sudah tersedia dan saat ini mengembalikan "belum diaktifkan".
- Dokumentasi vendor yang ditemukan tidak memuat produk verifikasi alamat/geolokasi yang pasti. Kerjakan begini: cek apakah dokumentasi vendor (lihat B3 langkah 3) memiliki produk geokode atau verifikasi alamat. Bila ada, implementasikan `AddressProvider` live (geokode alamat rumah, kantor, proyek, jarak haversine, keluarkan koordinat dan akurasi) dengan penanganan error dan idempotensi dari B1. Bila tidak ada, biarkan dummy, perjelas pesan "Layanan alamat masih contoh" di UI, dan tulis kebutuhan di `PROGRESS.md`.
- Skor geolokasi tetap memakai pita jarak yang ada (bobot 2%) dan nilai celah sementara (10-11 km = 75, 20-25 km = 50) dengan badge "sementara". Jangan mengubah bobot atau aturan.

## B6. Tampilan dan alur
- Pada langkah 8, daftar "Pemeriksaan yang dijalankan": status tiap layanan ditampilkan nyata (jalan, selesai, ditunda, belum tersambung, gagal) menggantikan teks tetap. Titik hijau hanya bila benar-benar selesai dengan hasil.
- Panggilan vendor dijalankan setelah token paket dipotong, berurutan dan tahan gagal: satu layanan gagal tidak membatalkan yang lain. Bila layanan inti (BI Checking) gagal pasti, ikuti aturan refund yang sudah ada. Kegagalan layanan tambahan (multiplatform, HP, KYB, alamat) TIDAK memicu refund paket dan boleh dijalankan ulang gratis bila vendor mengembalikan status gratis, atau dengan konfirmasi bila berbayar.
- Halaman Token: tambahkan ringkasan biaya vendor per layanan dari `pricing` (hanya informasi internal untuk pemilik, bukan untuk peran bank).
- Dokumentasi: buat `docs/VENDOR-VERIFICATION.md` (peta layanan, env, alur token, status berbayar/gratis, ambang sementara, apa yang belum tersambung dan alasannya) dan perbarui `PROGRESS.md`, `.env.example`.

## B7. Pengujian Bagian B
- Tes unit dengan fixture untuk setiap layanan dan status. Tes bahwa kunci tidak pernah muncul di log atau respons. Tes bahwa panggilan PAY tidak diulang otomatis. Tes konkurensi: dua permintaan bersamaan menghasilkan satu panggilan vendor.
- `scripts/vendor-smoke.mjs`: dijalankan pemilik di terminalnya sendiri, membaca env dari lingkungan, satu panggilan per layanan yang terhubung memakai nomor dan NIK contoh dari dokumentasi vendor (bukan orang sungguhan), mencetak kode status, `pricingStrategy`, dan `transactionId` tanpa menampilkan kunci. Beri peringatan bahwa panggilan berbayar.
- Uji di browser mode dummy untuk semua kondisi (sukses, tanpa rekaman, gagal, belum tersambung) dan screenshot.

## Selesai bila
Semua tes dan typecheck bersih; temuan Bagian A tercatat dan diperbaiki; Bagian B terpasang di mode dummy dan siap live untuk layanan yang terdokumentasi (Multiplatform detection); layanan tanpa dokumentasi jelas ditandai "belum tersambung" dengan alasan di `PROGRESS.md`; ringkasan akhir memuat langkah manual pemilik: isi `ADVANCE_ACCESS_KEY`, `ADVANCE_SECRET_KEY`, set `ADVANCE_MODE=live`, jalankan `node scripts/vendor-smoke.mjs`, lalu ulangi uji di browser.
