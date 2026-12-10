# Prompt untuk Claude Code: jalur nasabah VVIP

Baca dulu `docs/SPEK-VVIP-DOKUMEN.md`, `docs/BANK-BTN.md`, `docs/RAC-INDICATORS.md`, dan `PROGRESS.md`. Kondisi kode berubah sejak spesifikasi ditulis, jadi periksa dulu apa yang sudah ada (terutama `lib/v4/document-extract.ts`, `lib/v4/document-pdf.ts`, `lib/v4/bank-statements.ts`, `lib/v4/simple-rac.ts`, dan form 8 langkah). Kerjakan sampai selesai tanpa bertanya, ambil keputusan yang masuk akal, dan catat keputusan itu di `PROGRESS.md`.

## Aturan keras
- Jangan membaca `.env.local`. Jangan menulis kredensial vendor di repo, log, atau jawaban. Kredensial hanya dari environment.
- Jangan menulis "Advance AI" di UI bank. Jangan mengarang endpoint: ambil dari dokumentasi resmi vendor. Bila endpoint untuk suatu jenis dokumen tidak ditemukan, berhenti di bagian itu, bangun adapter dengan mock, dan laporkan.
- Tes memakai data sintetis saja. Tidak ada data orang sungguhan.
- Jangan mengubah `package.json` atau lockfile. Jangan membuat bobot RAC baru; tampilkan hasil analisis VVIP sebagai indikator pendukung tanpa bobot.
- Jangan memakai captcha, jangan menjalankan kueri identitas orang sungguhan.

## Pekerjaan (urut)
1. **Skema dokumen VVIP** (`lib/v4/vvip/`): tipe profil penghasilan (direksi, pemilik usaha, profesional, campuran), daftar dokumen wajib per tipe, dan skema ekstraksi per jenis dokumen sesuai bagian 3 spesifikasi. Dengan tes.
2. **Pembaca dokumen**: perluas pembaca PDF berlapis teks (tanpa OCR) untuk rekening koran pribadi dan perusahaan, SPT OP, SPT Badan, 1721-A1, laporan keuangan, dan tagihan kartu kredit. Klasifikasi jenis dokumen otomatis, tingkat keyakinan per field, dan status `needs_ocr` untuk pindai atau foto. Dengan fixture PDF sintetis.
3. **Adapter OCR**: antarmuka tunggal `DocumentOcrProvider`, implementasi mock, implementasi SkorPintar untuk KTP (yang sudah ada), dan implementasi Advance AI untuk jenis dokumen lain sesuai dokumentasi resmi. Persetujuan nasabah dicatat sebelum dokumen dikirim keluar. Dokumen asli tidak masuk log.
4. **Mesin analisis**: arus kas rekening (transfer antar rekening sendiri dikeluarkan), segitiga penghasilan dengan batas selisih yang dapat diatur (default 25%, tandai sementara), DSCR untuk pemilik usaha, kekayaan bersih dan likuiditas, pola belanja, dan tanda risiko (saldo berjalan tidak cocok, metadata PDF janggal, angka antar dokumen tidak konsisten, setoran besar tanpa sumber, nama pemilik rekening berbeda). Dengan tes.
5. **Database dan API**: migrasi untuk tipe profil, dokumen, hasil ekstraksi, hasil analisis, dan log persetujuan. Beri tahu saya migrasi apa yang harus dijalankan; jangan jalankan sendiri bila butuh akses yang tidak ada.
6. **UI**: ubah langkah 4 ("Profil penghasilan") dan langkah 6 ("Rekening dan kewajiban") di form 8 langkah, tampilkan kelengkapan dokumen per tipe di langkah 8, dan tambah halaman "Ringkasan kemampuan bayar VVIP" di detail lead dan PDF resume. Ikuti mockup di `docs/mockup/` dan layout wizard di `docs/PROMPT-WIZARD-LAYOUT.md`. Bila mockup untuk halaman ini belum ada, buat sesuai spesifikasi dan tandai di `PROGRESS.md`.
7. **Verifikasi**: jalankan `npx tsx --test tests/*.test.ts` dan `npx tsc --noEmit -p .`, lalu uji di browser dengan data sintetis dan ambil screenshot ke `docs/ui-check/vvip/`.

## Laporan akhir
Tulis: apa yang selesai, apa yang berhenti karena endpoint atau keputusan BTN belum ada, migrasi yang harus saya jalankan, dan hasil tes. Jangan menyatakan selesai untuk bagian yang belum diuji.
