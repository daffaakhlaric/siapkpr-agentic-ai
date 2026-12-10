# Prompt lanjutan SiapKPR (untuk Claude Code, dijalankan di repo Siap Kpr)

Kamu melanjutkan pekerjaan di repo SiapKPR (Next.js, TypeScript, Supabase). Baca dulu `PROGRESS.md`, `docs/BANK-BTN.md`, `docs/RAC-INDICATORS.md`, dan `docs/ADDRESS-VERIFICATION.md`. Kerjakan SEMUA tugas di bawah berurutan sampai selesai tanpa bertanya lagi. Bila ada keputusan kecil, ambil yang paling masuk akal, tulis di `PROGRESS.md`, lalu lanjut.

## Aturan kerja
- Jalankan `npx tsx --test tests/*.test.ts` dan `npx tsc --noEmit -p .` setelah tiap tugas. Satu-satunya kegagalan yang boleh tersisa adalah 3 tes PDF (file `public/brand/siapkpr-logo.png` hilang); bila logo ada atau bisa dibuat placeholder, perbaiki juga.
- Jangan commit `package.json` atau lockfile. Jangan baca atau menulis `.env.local`.
- Kredensial layanan eksternal (Advance AI, SkorPintar) tidak boleh ditulis ke kode, docs, atau mockup. Nama "Advance AI" tidak boleh tampil di UI bank.
- Jangan selesaikan CAPTCHA, jangan query identitas orang sungguhan ke Dukcapil.
- Tulis kode dan teks UI berbahasa Indonesia. Tema BTN: `data-theme="btn"`, biru #0851EF, merah #E5202E.
- Setiap nilai sementara harus punya penanda TODO dan badge "sementara" di UI.

## Keadaan saat ini (sudah ada)
- Peran `bank_admin` (org "Bank BTN"), migrasi `202612030001_bank_btn_role.sql`, skrip `scripts/create-bank-admin.mjs`, navigasi dan halaman bank (`lib/v4/bank-views.ts`, `components/v4/bank-views.tsx`).
- Verifikasi alamat dummy dan skor geolokasi (`lib/v4/address-verification.ts`, bobot 2%).
- Bobot RAC mengikuti tabel BTN (3 Des). Total 100, 14 kriteria aktif: Usia 2, Pekerjaan 3, Geolokasi 2, Pendidikan 3, Tanggungan 2, Status pernikahan 1, Sumber pendapatan 2, Konsistensi pendapatan 10, DTI 20, SLIK 20, Pengajuan kredit terbaru 5, Pola menabung 12,5, Perilaku pembayaran 15, Jejak digital 2,5. Tes psikometri disembunyikan; bobot 2,5 dipindah ke Pola menabung.
- Aturan skor: usia pita (<21=50, 21-40=100, 41-45=75, 46 ke atas=25), single income=75, joint=100.
- `lib/v4/check-packages.ts` (katalog paket, belum tersambung), `lib/v4/document-extract.ts` dan `document-pdf.ts` (baca PDF digital tanpa OCR, belum tersambung).
- Mockup canvas sudah memakai model paket tunggal dan angka skor baru.

## Tugas 1. Paket pemeriksaan dan token (prioritas tertinggi)
Satu paket per pengajuan, dipilih di LANGKAH 1 form karena menentukan isian form:
- Standar = 1 token. Standar + KYB = 2 token. Standar + OTS = 2 token. Lengkap (Standar + KYB + OTS) = 4 token.
- Token dipotong SEKALI di awal saat pengajuan dibuat. Ringkasan akhir (langkah 8) hanya menampilkan paket dan total, tidak memotong lagi.
- Isian tambahan: KYB membuka data usaha di langkah 4 (NIB, akta usaha, NPWP badan). OTS membuka titik lokasi dan kontak di lokasi di langkah 3 dan 7. Lengkap membuka keduanya. Sumber daftar isian: `packageRequiredFields` di `lib/v4/check-packages.ts`.
- Naik paket sesudah pengajuan memotong SELISIH saja (Standar ke KYB +1, ke OTS +1, ke Lengkap +3, KYB atau OTS ke Lengkap +2). Ini asumsi sementara, nanti ditetapkan di penawaran; tandai TODO dan badge sementara. Tidak boleh turun paket.
Yang dikerjakan:
1. Migrasi database: kolom `check_package` pada lead atau pengajuan, tabel buku besar token (`token_ledger`: org, lead, paket, jumlah, saldo sesudah, alasan, waktu, pelaku). Potongan atomik (satu transaksi), tolak bila saldo kurang, idempoten per pengajuan.
2. Pakai `chargeForPackage`, `upgradeOptions`, `upgradeCost`. Server yang menghitung, jangan percaya angka dari klien.
3. UI: kartu "Paket pemeriksaan" di langkah 1 (empat pilihan radio, tampilkan efek ke isian dan total token), ringkasan di langkah 8, kartu "Paket dan token lead ini" di detail lead dengan opsi naik paket + konfirmasi saldo sebelum/sesudah, halaman Token dengan tarif per paket dan pemakaian per paket. Ikuti mockup canvas "Mockup SkorPintar: Nasabah & Leads" (halaman BankForm1Ktp, BankForm8Review, BankDetail, BankToken, BankAntrean).
4. Validasi: isian wajib per paket diperiksa di server. Tes: harga, potongan sekali, idempotensi, saldo kurang, naik paket selisih, tidak boleh turun paket, isian per paket.

## Tugas 2. VVIP: semua nasabah BTN otomatis VVIP
Keputusan: semua nasabah BTN sudah pasti VVIP, jadi TIDAK ada penanda dan TIDAK ada kriteria skor.
1. Hapus `vipRules`, `vipCandidates`, bendera `vip` pada `LeadRow`, teks "kriteria sementara", dan blok "Kandidat VVIP".
2. Halaman "Daftar VVIP" menampilkan seluruh nasabah BTN (cari, urut, buka lead), dengan keterangan bahwa seluruh nasabah BTN mendapat penanganan khusus dan maintenance.
3. Insight AI: ganti hitungan VVIP dengan total nasabah. Perbarui tes `tests/bank-views.test.ts` dan `docs/BANK-BTN.md`.

## Tugas 3. Pembacaan dokumen
Aturan: KTP memakai layanan OCR SkorPintar yang sudah ada. Dokumen lain dibaca dari teks PDF tanpa OCR bila bisa.
1. KTP: panggil layanan OCR SkorPintar yang sudah ada (cari integrasinya di `lib/v2/skorpintar.ts`). Isi `nik_masked`, nama, `birth_date`, alamat, simpan `ocr_source='ocr'` dan `ocr_confidence`. NIK hanya disimpan tersamar.
2. KK, surat keterangan kerja, slip gaji: pakai `extractDocumentPdf` untuk PDF digital. Bila hasil `needs_ocr` atau `partial`, tawarkan OCR SkorPintar bila mendukung jenis itu, kalau tidak isi manual. Simpan `ocr_source` (`pdf_text`, `ocr`, atau `manual`).
3. Sambungkan ke alur unggah dokumen (`financial-document-save` dan komponen `components/v4/financial-documents.tsx`): setelah unggah, isi metadata otomatis, tampilkan hasil untuk ditinjau petugas, dan wajib ada konfirmasi petugas sebelum diverifikasi. Cocokkan silang (nama, tanggal lahir, jumlah tanggungan dari KK) dengan `components/v4/document-readout.tsx`.
4. Tes dengan PDF teks sintetis; pastikan foto tanpa teks tidak pernah ditebak.

## Tugas 4. Aturan indikator
1. Aturan di `lib/v4/simple-rac.ts` sudah mengikuti tabel bobot. Jangan ubah tanpa dokumen baru.
2. Sisa gambar aturan INDICATOR setelah bagian 3.B (terpotong) belum diterima. Siapkan struktur agar mudah ditambah (satu fungsi skor per indikator, dengan tes tabel), jangan menebak aturan.
3. Nilai celah geolokasi (10-11 km = 75, 20-25 km = 50) tetap sementara. Biarkan `geolocationProvisional`, badge "Nilai sementara", dan TODO.

## Tugas 5. Penyelesaian dan pemeriksaan
1. Perbarui `PROGRESS.md`, `docs/BANK-BTN.md`, `docs/RAC-INDICATORS.md`, `.env.example`.
2. Jalankan seluruh tes dan typecheck, perbaiki yang gagal.
3. Jalankan aplikasi (`npm run dev`) dan periksa halaman bank di browser: antrean, form 8 langkah dengan keempat paket, detail lead (naik paket), token, riwayat, peringatan dini, daftar VVIP, insight, mutasi harian, dan pembacaan dokumen. Laporkan temuan UI.
4. Ringkas di akhir: apa yang selesai, apa yang masih sementara, dan langkah manual untuk pemilik (`npm run db:migrate`, `BTN_ADMIN_PASSWORD` lalu `node scripts/create-bank-admin.mjs`).

## Di luar tugas (jangan dikerjakan, tunggu data)
- Aturan skor setelah bagian 3.B, penawaran harga resmi naik paket, nilai resmi geolokasi, skor tiga lead contoh di mockup.
