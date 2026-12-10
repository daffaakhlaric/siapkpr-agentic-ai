# Demonstrasi SIAPKPR V4

Buka `/demo/v4`. Demo terpisah dari Supabase dan connector SkorPintar. Data hanya disimpan pada `sessionStorage` browser, dengan kunci terpisah per skenario. Jangan gunakan identitas atau bukti nasabah nyata.

## Onboarding

1. Pilih skenario A–F. Proyek dan nama nasabah bersifat fiktif.
2. Centang persetujuan sintetis, gunakan KTP sintetis, lalu simulasikan OCR.
3. Tinjau/ubah nama hasil OCR dan konfirmasi.
4. Simulasikan BI dan finalisasi untuk membuka detail nasabah.

Tidak ada panggilan provider, email, WhatsApp atau transfer uang dalam jalur ini. Bukti contoh dapat diunduh melalui tautan di bagian atas. File yang diunggah dalam demo hanya mendapat URL lokal browser, tidak masuk Storage produksi.

## Skenario

| Pilihan | Kondisi awal | Demonstrasi berikutnya |
|---|---|---|
| A | Pendapatan reguler, tanpa fasilitas aktif, tabungan 12 bulan | Lihat jadwal DP dan fee terpisah; ajukan pembayaran dan periksa progres |
| B | Dua profil terverifikasi, KOL 1, tabungan 6 bulan | Buka DBR, gunakan penghasilan gabungan, konfirmasi cakupan fasilitas, bandingkan dengan cicilan KPR |
| C | KOL 5, quote lebih rendah dari outstanding, recovery 3 bulan | Bayar tiap periode, verifikasi, kemudian unggah bukti penutupan kreditur; DBR dihitung ulang otomatis |
| D | Pembayaran sebagian Rp500.000 menunggu verifikasi | Finance mengisi referensi rekonsiliasi dan alokasi, lalu verifikasi atau tolak |
| E | Jadwal mulai September, tunggakan sintetis | Lihat timeline terlambat/tugas; lakukan pembayaran susulan dan periksa perubahan status |
| F | Profil belum lengkap | Isi profil dan rekening koran, hitung RAC; formula yang belum disepakati tetap tidak menghasilkan skor final |

## Pembayaran dan milestone

1. Gunakan **Pembayaran & Verifikasi → Update Pembayaran**.
2. Pilih ID program aktif dan nomor periode pada jadwal. Isi tanggal, jumlah transfer, bank, nama pengirim, referensi unik dan bukti.
3. Simpan draf, lalu **Ajukan verifikasi**. Saldo terverifikasi belum berubah.
4. Masukkan referensi rekonsiliasi dan alokasi DP/fee/utang/kredit belum dialokasikan. Jumlah alokasi harus persis sama dengan transfer.
5. Verifikasi. Milestone dan progres berubah dari hasil alokasi terverifikasi saja. Transaksi yang sama tidak bisa diverifikasi dua kali.
6. Untuk recovery, pembayaran belum berarti kreditur menutup fasilitas. Catat bukti dan nomor konfirmasi kreditur secara terpisah.

Tanggal simulasi dapat diubah untuk memeriksa overdue. **Perbarui status & tugas** / **Jalankan pemeriksaan agen** menyimpan hasil pemantauan pada tanggal itu. Timeline dapat diganti menjadi daftar; klik tahapan untuk membuka detailnya. Reset hanya menghapus skenario demo yang dipilih.

## Save to Own

Pilih properti, nominal target DP, saldo awal, bukti saldo awal, dasar biaya, dan tanggal mulai. Bandingkan 6/12 bulan. Biaya 2% flat dipisah dari tabungan nasabah. Pembulatan IDR diselesaikan pada bulan terakhir. Menyimpan simulasi menghasilkan draf; aktivasi oleh Finance/Admin baru menghasilkan milestone.

## RAC

Aturan V4 terdiri dari 14 kriteria dengan bobot total 100%. Editor per kriteria menyediakan rentang, sumber, versi, tanggal efektif, parameter, review formula dan fairness. Tidak ada threshold produksi yang diisi otomatis. Input yang tidak tersedia dibiarkan kosong. Input riwayat dari profil terverifikasi dapat diambil melalui tombol khusus.

Definisi SLIK yang belum lengkap sengaja memblokir hasil final. Demo F tidak menjanjikan skor final 100% setelah hanya melengkapi profil; data transaksi dan model yang tervalidasi tetap dibutuhkan. Model lama RAC.xlsx tidak dihapus.

## Aplikasi terhubung

Di aplikasi utama: **Nasabah & Leads → Detail → Program & milestone**. Lead provider diimpor ke ruang kerja internal menggunakan mapping yang ada. Gunakan tab Ringkasan, Profil Finansial, Save to Own, Debt Recovery, DBR, Pembayaran, Milestone, dan Dokumen.

SP tersedia pada tab **Surat Pernyataan**, atau tombol **Buat SP** pada detail provider. Pilih 3/6/12 bulan untuk surat, isi variabel, pilih fasilitas aktif, susun/edit milestone, tinjau ketentuan, dan buat PDF. Khusus program Save to Own V4, durasinya tetap 6/12 bulan. SP adalah draf tanpa tanda tangan otomatis.

## Batas verifikasi

Alur domain, SQL, build, dan API read-only diuji. Interaksi browser lokal belum diaudit karena pembatasan izin origin yang tersimpan. Rekonsiliasi demo tidak berhubungan dengan bank nyata; rekonsiliasi produksi harus dilakukan petugas berwenang berdasarkan catatan bank.


## V4.2: existing lead onboarding

Buka `/demo/v42`. Pilih skenario A–G. Data bersifat sintetis dan terpisah dari Supabase/SkorPintar. Pergantian skenario memuat fixture baru.

- A: hasil BI tersedia tetapi profil internal kosong; isi wizard enam langkah, simpan draf, lalu lanjutkan kembali.
- B: KOL 1 dengan pendapatan teratur.
- C: KOL 5 dengan rencana Debt Recovery.
- D: profil bersama pasangan dengan enam bulan dokumen masing-masing.
- E: dokumen/riwayat keuangan belum lengkap; submit ditolak sampai lengkap.
- F: profil terverifikasi, perhitungan RAC parsial, deklarasi menunggu tanda tangan dan seluruh cicilan tabungan sintetis selesai.
- G: pembayaran recovery, bukti konfirmasi kreditur sintetis dan DBR terbaru.

Pada F, skor final tetap kosong karena formula SLIK dan parameter produksi belum disetujui. Hasil parsial bukan rekomendasi kelayakan bank.

Panel Deklarasi memungkinkan latihan draf, status PDF, tanda tangan manual sintetis, review dan riwayat. Tombol pratinjau demo membuka berkas bukti sintetis; PDF deklarasi sesungguhnya dibuat server pada aplikasi utama. Contoh keluaran renderer: `artifacts/v42/declaration-synthetic.pdf`.

Navigasi aplikasi utama kini: Nasabah & Leads → detail → tujuh tab. DBR berada di Profil Keuangan, pembayaran berada di Program, dan Dokumen & Pernyataan dibuka lewat tombol di header. Aturan RAC ada di tab RAC untuk admin. Dashboard/Laporan menampilkan agregasi lintas lead; bukan tempat mengedit program.
