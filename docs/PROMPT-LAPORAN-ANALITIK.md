# Prompt Claude Code: Halaman Laporan & Analitik (Admin SiapKPR)

Salin isi di bawah garis ke Claude Code, dari root repo SiapKPR.

---

## Konteks

Halaman "Laporan & Analitik" di role Admin saat ini hanya berisi filter mentah (kolom Proyek masih menampilkan UUID), enam kartu angka dengan susunan 4+2 yang tidak rapi, dan satu tabel tanpa konteks. Rombak menjadi halaman laporan yang bisa dipakai untuk mengambil keputusan.

Referensi visual: halaman "Admin: Laporan & Analitik (baru)" di https://claude.ai/artifact/RncVDuvJsv6NZ5jZbLZChj (page "Role Admin SiapKPR"). Ikuti tata letaknya. Pakai token dan komponen yang sudah ada di repo (primary `#087C80`, font Poppins), jangan menambah warna baru. Kerjakan halaman ini saja; jangan mengubah dashboard.

## Langkah 0: Baca dulu

1. Temukan halaman, route, dan query data Laporan & Analitik yang ada, termasuk endpoint ekspor CSV.
2. Catat sumber tiap angka sekarang: program aktif, setoran DP terverifikasi, fee terverifikasi, pembayaran utang, kredit belum dialokasikan, menunggu verifikasi.
3. Jangan mengubah definisi angka tanpa melapor. Kalau definisi di kode berbeda dari catatan di bawah, ikuti kode dan laporkan perbedaannya.

## Isi halaman, dari atas ke bawah

1. **Header:** judul, subjudul, tombol Muat ulang, Ekspor (menu: CSV, Excel), dan Jadwalkan laporan.
2. **Filter:**
   - Periode transaksi: 7 hari, 30 hari, Bulan ini, Kustom (rentang tanggal). Tampilkan rentang aktual dan periode pembanding (periode sebelumnya dengan panjang sama).
   - Cari nasabah (nama atau ID), Proyek, Program, Status program.
   - **Dropdown Proyek menampilkan nama proyek.** Nilai yang dikirim ke API tetap ID. Tampilkan juga nama proyek di semua tabel, tidak pernah UUID.
   - Filter aktif tampil sebagai chip yang bisa dihapus, dan tombol Reset filter.
   - Filter tersimpan di URL (query string) supaya halaman bisa dibagikan dan tidak hilang saat refresh.
3. **Enam kartu KPI** dalam grid 3 kolom × 2 baris: Program aktif, Setoran DP terverifikasi, Fee terverifikasi, Pembayaran utang terverifikasi, Kredit belum dialokasikan, Menunggu verifikasi. Tiap kartu: nilai, perubahan terhadap periode pembanding (naik hijau, turun merah, atau netral), dan sparkline tujuh titik. Kartu "Menunggu verifikasi" berwarna peringatan bila ada bukti yang lewat 24 jam, dan bisa diklik ke antrean bukti bayar.
   - Catatan di bawah kartu: nominal transaksi mengikuti rentang tanggal; tabungan awal ditampilkan terpisah di detail program.
4. **Tren verifikasi per minggu:** grafik garis tiga seri (Setoran DP, Pembayaran utang, Fee), enam minggu, dengan legenda dan ringkasan satu kalimat.
5. **Komposisi dana terverifikasi:** batang bertumpuk dan daftar nilai dengan persentase, serta total.
6. **Per proyek:** tabel dengan nasabah aktif, setoran DP, fee, pembayaran utang, belum dialokasikan, dan jumlah menunggu verifikasi, plus baris Total. Klik baris menyaring seluruh halaman ke proyek itu. Total harus sama dengan KPI di atas.
7. **Perbandingan program:** dua kartu (Save to Own dan Pelunasan utang) berisi nasabah aktif, rata-rata progres, metrik khas program (setoran tepat waktu; utang terlunasi dan kenaikan skor), dan jumlah siap diajukan.
8. **Dampak otomasi:** lima ukuran dari agen AI: perkiraan jam admin dihemat, pesan terkirim dan persentase dibalas, bukti divalidasi otomatis, setoran tepat waktu (dengan selisih sebelum dan sesudah agen aktif), waktu respon rata-rata. Kalau tabel playbook/log agen belum ada, sembunyikan kartu ini dan laporkan, jangan isi angka contoh.
9. **Tabel nasabah dan program:** nasabah, proyek (nama), program dan status, RAC, milestone berikutnya, terkumpul, tombol Buka atau Tindak. Paginasi di sisi server. Teks "Menampilkan X dari N".

## Perilaku data

- Semua kartu, grafik, dan tabel mengikuti filter yang sama dan harus konsisten satu sama lain.
- Hitung agregat di server dengan query teragregasi, jangan menarik semua baris ke browser. Hindari N+1.
- Pembanding periode: hitung dengan filter yang sama pada rentang sebelumnya. Kalau periode sebelumnya tidak punya data, tampilkan "baru" bukan persentase tak terhingga.
- **Ekspor CSV memuat seluruh hasil filter**, bukan hanya halaman yang tampil, memakai nama proyek, dan mengikuti hak akses admin. Nominal dalam angka mentah (bukan "Rp 12,5 jt"), tanggal ISO.
- Jadwalkan laporan: pilih frekuensi (mingguan atau bulanan), penerima (alamat email admin), dan filter yang dipakai. Simpan konfigurasi; pengiriman dilakukan job terjadwal yang sudah ada di repo bila ada, kalau belum, buat konfigurasinya saja dan laporkan.
- Format: rupiah dengan pemisah ribuan titik di tabel, ringkas "jt" di kartu. Angka kecil di sparkline tidak perlu label.

## Aksesibilitas dan responsif

- Grafik punya `role="img"` dan teks alternatif yang meringkas isinya. Warna tidak menjadi satu-satunya pembeda (legenda dan label nilai).
- Filter dan tombol bisa dioperasikan dengan keyboard, fokus terlihat.
- Lebar 1440 mengikuti mockup. Di bawah 1024, KPI menjadi 2 kolom, kartu berdampingan menjadi satu kolom, tabel boleh digulir horizontal. Di 390, KPI satu kolom.

## Batasan

- Jangan mengubah skema database kecuali untuk konfigurasi laporan terjadwal; kalau perlu, buat migrasi terpisah dan laporkan.
- Jangan menambah dependensi grafik berat. Kalau pustaka grafik sudah dipakai di repo, pakai itu; kalau belum, SVG sederhana cukup.
- Jangan menyentuh `.env.local` atau rahasia apa pun.

## Pengujian

- Unit: fungsi agregat KPI, pembanding periode (termasuk periode kosong), komposisi dana, dan total per proyek sama dengan KPI.
- Integrasi: filter di URL menghasilkan angka yang sama di kartu, tabel proyek, dan tabel nasabah; ekspor CSV memuat jumlah baris yang sama dengan hasil filter.
- Visual: tangkapan layar di 1440, 1024, dan 390; tidak ada UUID terlihat di mana pun.
- Jalankan lint, typecheck, dan seluruh test. Semua harus lolos.

## Laporan akhir

Tulis ringkas: file dan query yang diubah, definisi tiap KPI sesuai kode, perbedaan dari catatan di atas, bagian yang disembunyikan karena data belum ada, dan hal yang perlu keputusan saya.
