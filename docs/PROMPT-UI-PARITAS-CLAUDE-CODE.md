# Prompt: samakan UI aplikasi dengan mockup yang disepakati (SiapKPR, peran Bank BTN)

Kamu bekerja di repo SiapKPR. Tampilan aplikasi untuk peran `bank_admin` (Bank BTN) saat ini BELUM sesuai mockup yang disepakati, terutama tabel antrean dan halaman detail lead. Tugasmu: samakan UI aplikasi dengan mockup, halaman demi halaman, lalu buktikan dengan screenshot. Kerjakan semuanya sampai selesai tanpa bertanya.

## Sumber acuan
- Mockup ada di `docs/mockup/*.dc.html` (baca sebagai teks HTML: tata letak, kolom, teks, urutan bagian). Baca `docs/mockup/README.md`.
- Tema BTN: `data-theme="btn"`, biru #0851EF, merah #E5202E, kartu putih border #D6E2F6, radius besar (22px kartu), angka pakai font mono. Pakai `app/btn-theme.css`.
- Teks UI bahasa Indonesia. "Advance AI" tidak boleh tampil di UI bank. Data nasabah di mockup hanyalah contoh.

## Cara bekerja (wajib)
1. Untuk TIAP halaman: buka halaman acuan di mockup, buka halaman yang sama di aplikasi, tulis daftar selisih (kolom, urutan bagian, teks, komponen), perbaiki, lalu cek lagi.
2. Jalankan `npm run dev`, login sebagai akun BTN, dan ambil screenshot sebelum dan sesudah tiap halaman. Simpan di `docs/ui-check/`. Kalau tidak bisa login (tidak ada password), jangan membaca `.env.local`; buat halaman dapat dibuka lewat mode demo/data contoh yang sudah ada, atau minta pemilik menjalankan `BTN_ADMIN_PASSWORD=... node scripts/create-bank-admin.mjs`, lalu lanjut dengan yang bisa diperiksa dan laporkan sisanya.
3. Setelah tiap halaman: `npx tsx --test tests/*.test.ts` dan `npx tsc --noEmit -p .`. Jangan commit `package.json` atau lockfile.
4. Jangan menebak data. Bagian yang datanya belum ada (mis. tahap SLA, kelompok skor) tampilkan dari data nyata bila ada; bila tidak, tampilkan keadaan kosong yang jelas, bukan angka karangan, dan catat di `PROGRESS.md`.

## 1. Kerangka (sidebar dan header), semua halaman bank
Acuan: sidebar di BankAntrean/BankDetail.
- Grup menu: PENGAJUAN (Antrean dengan lencana jumlah, Pengajuan baru, Lengkapi dokumen dengan lencana), ANALISA (Riwayat scoring, Insight AI), NASABAH VVIP (Daftar VVIP, Peringatan dini dengan lencana), ADMIN (Token & pemakaian, Audit log).
- Kartu "SALDO TOKEN" di bawah menu: nama paket (mis. "Paket 6 bulan"), saldo besar, "/ 1.000", dan batang kemajuan. Data dari buku besar token.
- Profil pengguna ("Analis kredit"), tombol "Ciutkan menu", logo "CREDIT PROFILING".

## 2. Antrean pengajuan (tabel lead), acuan BankAntrean
Inilah yang paling jauh dari mockup. Susun ulang dari atas ke bawah:
1. Judul "Antrean pengajuan" dan deskripsi: "Pengajuan KPR yang masuk, lengkap dengan posisi tahap, status verifikasi, dan sisa waktu SLA." Tombol "Pengajuan baru".
2. Kartu SALDO TOKEN: saldo, "dari 1.000 token", "Terpakai N token · nama paket", ringkasan tarif "Standar 1 · KYB 2 · OTS 2 · Lengkap 4 token", "Satu paket per pengajuan, dipilih di awal", "Dipotong sekali saat dijalankan", tautan "Lihat pemakaian".
3. Tiga kartu ringkasan: (a) "Posisi pengajuan" jumlah per tahap (Pengajuan masuk, Profiling berjalan, Scoring, Siap direview, Analisa lanjut); (b) "Kelas risiko" total dan Rendah/Sedang/Tinggi/Belum dinilai; (c) "Sisa waktu SLA" enam pengajuan teratas.
4. Tab/filter tahap dengan hitungan, kotak "Cari", filter "Kelas risiko", "Analis".
5. Tabel dengan kolom PERSIS ini: Debitur (inisial bulat, nama, "ID · properti"), Kelas risiko, Tahap, Skor (nilai dan "/ maks"), Verifikasi (lima titik: dokumen, telepon, perusahaan, lokasi, SLIK; hijau sesuai, kuning perlu telaah, abu belum jalan; teks ringkas "4 sesuai, 1 telaah"), Kelengkapan (batang dan "dokumen x/y"), Token (paket dan jumlah token), SLA (jam tersisa), dan tombol aksi per baris ("Lengkapi dokumen" dst.).
6. Catatan kaki penjelasan titik verifikasi dan kolom Token.
Baris diklik membuka detail lead. Urutan default: SLA terdekat dulu. Keadaan kosong dan loading harus rapi.

## 3. Detail lead, acuan BankDetail
Susun ulang dengan urutan:
1. Header: inisial, nama, lencana tahap ("Siap direview") dan kelas risiko, baris "No. … · resume tanggal · NIK tersamar", tombol "Cetak resume".
2. Grid fakta: Proyek, Unit, Pekerjaan, Penghasilan gabungan, Est. cicilan KPR, Tenor maksimum, DTI (dengan batas), SLIK saat ini, SLIK terburuk, Analis, Token terpakai.
3. Tab: Ringkasan, Verifikasi data, Lokasi, SLIK, Profil keuangan, Skor, RAC scoring, Simulasi, Riwayat. Tab yang sudah punya halaman acuan (BankVerifikasi, BankLokasi, BankSlik, BankKeuangan, BankSkor, BankRac, BankSimulasi, BankRiwayat) harus mengikuti halaman itu.
4. Kartu "Paket dan token lead ini": paket terpilih, total token, status "Dipotong …", daftar "Naik paket" dengan "+N token" (selisih, badge "sementara"), tombol "Naik ke paket ini" dengan dialog konfirmasi saldo sebelum dan sesudah ("Ya, pakai N token", "Batal"). Turun paket tidak ada.
5. "Alur pemeriksaan" lima tahap dengan jam: Pengajuan masuk, Profiling otomatis, Scoring dan kelas risiko, Rekomendasi ke analis, Analisa lanjut.
6. Kartu skor: skor sementara (indikatif / 100), skor parsial "dari maks …", cakupan, kelas risiko, alasan utama; "Skor per kelompok"; "Kontribusi vs bobot" (Rekening koran, SLIK, Profil dan perilaku); catatan "SLIK belum dihitung".
7. "Kemampuan bayar": penghasilan pemohon, pasangan, cicilan berjalan, dan seterusnya.
Skor dan angka harus berasal dari mesin skor nyata (14 kriteria, lihat `docs/RAC-INDICATORS.md`), bukan angka mockup.

## 4. Form pengajuan 8 langkah, acuan BankForm1Ktp, BankForm4Pekerjaan, BankForm7Properti, BankForm8Review
Aplikasi sekarang hanya 4 langkah; ubah ke 8 langkah dengan stepper di sisi kiri dan kartu "Kelengkapan data" (%):
1 Persetujuan & KTP (pilih paket di sini, persetujuan, unggah KTP) 2 Review identitas 3 Kontak & domisili 4 Pekerjaan & penghasilan 5 Pasangan 6 Rekening koran & riwayat 7 Properti & cicilan 8 Review & jalankan.
- Langkah 1: kartu "Paket pemeriksaan" (empat pilihan, tiap pilihan menampilkan efek ke isian dan total token serta saldo sebelum dan sesudah), lalu kotak persetujuan, lalu unggah KTP (hasil OCR SkorPintar dibuka untuk ditinjau; KTP yang sama dipakai untuk BI Checking, tanpa unggah ulang). Pilih proyek (otomatis bila satu).
- Isian per paket: KYB menambah data usaha di langkah 4 (NIB, akta, NPWP badan); OTS menambah titik lokasi dan kontak di lokasi di langkah 3 dan 7; Lengkap menambah keduanya.
- Langkah 8: daftar "Yang masih kurang", daftar "Pemeriksaan yang dijalankan", ringkasan "Paket dan token" (total, saldo sebelum dan sesudah, tautan "Ubah di langkah 1"), tombol "Jalankan dan potong N token".
- Setiap langkah bisa "Simpan draf"; draf tersimpan otomatis dan muncul di Antrean (tab Draf).
- KEPUTUSAN waktu pemotongan: draf gratis. Token dipotong SEKALI, atomik dan idempoten, saat tombol "Jalankan dan potong N token" ditekan di langkah 8 (bukan saat draf dibuat). Ini menggantikan implementasi sekarang yang memotong saat pengajuan dibuat. Sesuaikan fungsi database, tes, dan teks. Bila pemeriksaan (pembuatan draf di SkorPintar) gagal setelah token dipotong, kembalikan token otomatis dengan catatan di buku besar.

## 5. Halaman lain
- Token & pemakaian (BankToken): saldo, tarif per paket, pemakaian per paket, filter, tabel pemakaian dengan saldo berjalan.
- Daftar VVIP (BankVip versi lama): seluruh nasabah BTN otomatis VVIP; tampilkan semua nasabah, cari, urut, tanpa kriteria dan tanpa penanda.
- Riwayat scoring (BankRiwayat), Peringatan dini (BankAlert), Insight AI (BankInsight), Audit log (BankAudit), Lengkapi dokumen (BankLengkapi): samakan kolom dan susunan.

## 6. Selesai bila
- Setiap halaman di atas sudah dibandingkan dengan mockup, selisihnya diperbaiki, dan ada screenshot sebelum/sesudah di `docs/ui-check/`.
- Tes dan typecheck bersih. `PROGRESS.md` memuat daftar halaman, status (sama / ada selisih yang disengaja dan alasannya), dan hal yang belum bisa dicek.
- Laporan akhir: tabel halaman, status, dan temuan; langkah manual pemilik (`npm run db:migrate`, top-up token `TOKEN_AMOUNT=1000 node scripts/topup-tokens.mjs`, reset password `BTN_ADMIN_PASSWORD=... node scripts/create-bank-admin.mjs`).
