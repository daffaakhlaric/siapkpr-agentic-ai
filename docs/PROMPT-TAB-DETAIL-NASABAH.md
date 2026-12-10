# Prompt Claude Code: Navigasi Tab Detail Nasabah/Leads (Admin SiapKPR)

Salin semua isi di bawah garis ke Claude Code, dari root repo SiapKPR.

---

## Konteks

Halaman detail nasabah/leads di role Admin SiapKPR sekarang punya sekitar 16 tab yang berderet dan turun ke baris kedua. Susah dipindai dan terlihat berantakan. Ganti dengan **navigasi dua tingkat**: 5 tab grup di atas, dan baris "pil" sub-tab di bawahnya untuk grup yang aktif.

Referensi visual (mockup, halaman "Role Admin SiapKPR", mulai dari AdminDetail): https://claude.ai/artifact/RncVDuvJsv6NZ5jZbLZChj
Brand: primary `#087C80`, dark `#063E43`, hover `#06676B`, soft `#E9F5F3`, aksen `#FF6C0D`, teks `#102A32`, muted `#526774`, border `#D6E4E3`, font Poppins. Pakai token/komponen yang sudah ada di repo, jangan menambah warna baru.

## Langkah 0: Baca dulu, jangan langsung ubah

1. Temukan komponen/layout yang merender tab detail nasabah dan daftar route tab-nya. Catat nama tiap tab, route/segment, dan komponen halamannya.
2. Cocokkan dengan tabel pemetaan di bawah. Kalau ada tab di app yang tidak ada di tabel, taruh di grup yang paling dekat artinya dan sebutkan di laporan akhir.
3. Jangan ubah isi halaman tiap tab. Pekerjaan ini hanya soal navigasi.

## Struktur yang dituju

| Grup (tab atas) | Sub-tab (pil) | Catatan |
|---|---|---|
| Ringkasan | tanpa sub-tab | langsung tampil, tidak ada baris pil |
| Data nasabah | Verifikasi data, Dokumen, Lokasi, SLIK, Profil keuangan | badge = jumlah item yang perlu dicek (dokumen belum valid, dll.) |
| Penilaian | Skor, RAC scoring, Simulasi, Rescore | |
| Program | Pelunasan utang, Save to Own, Pembayaran | lihat aturan program-aware |
| Aktivitas | Percakapan, Riwayat | badge merah = pesan WhatsApp belum dibaca |

Penggabungan:
- Tab **Milestone** digabung ke **Pelunasan utang** (milestone tampil sebagai bagian dari halaman itu, bukan tab sendiri).
- Kalau tab **Rescore** dan **Riwayat** di app isinya sama-sama daftar kejadian, laporkan ke saya, jangan digabung sendiri.
- Semua route lama harus tetap bisa dibuka. Route tab lama diarahkan ke grup + sub-tab barunya (redirect), supaya link yang sudah dibagikan tidak rusak.

## Perilaku

1. **Dua tingkat.** Tab grup memakai garis bawah, sub-tab memakai pil. Grup aktif ditandai warna primary dan garis bawah. Pil aktif memakai latar `#E9F5F3` dengan teks primary.
2. **Satu baris, tanpa wrap.** Di lebar sempit, baris pil bisa digulir horizontal (overflow-x auto, tanpa scrollbar mencolok). Tab grup tidak boleh turun baris.
3. **Sticky.** Bar navigasi menempel di bawah header halaman saat konten digulir. Pastikan tidak menimpa header, dan tidak menutupi anchor/judul section.
4. **Badge.** Angka kecil di tab grup, hanya tampil kalau > 0. Amber untuk "perlu dicek", merah untuk "belum dibaca". Hitung dari data yang sudah ada lewat satu query ringan per nasabah (jangan N+1 per sub-tab). Kalau datanya belum tersedia, sembunyikan badge, jangan diisi angka palsu.
5. **Program-aware.** Satu nasabah menjalankan satu program. Pada grup Program:
   - sub-tab program yang aktif tampil lebih dulu dengan keterangan kecil "· program aktif";
   - program lain tampil redup dengan keterangan "· alternatif" dan tetap bisa diklik (untuk melihat alternatif dan beralih program);
   - kalau belum ada program, tidak ada yang berlabel aktif, dan grup Program menampilkan ajakan memilih program.
6. **State di URL.** Grup dan sub-tab tercermin di URL (path atau query `?tab=`) mengikuti pola routing yang sudah dipakai app. Refresh dan tombol back harus mempertahankan posisi. Saat pindah grup, otomatis buka sub-tab pertama grup itu, atau sub-tab terakhir yang dibuka di grup itu pada sesi ini.
7. **Aksesibilitas.** `role="tablist"` untuk grup dan sub-tab, `aria-selected`, navigasi panah kiri/kanan antar tab, fokus terlihat jelas, badge punya teks alternatif (mis. "3 perlu dicek").
8. **Satu sumber konfigurasi.** Definisikan grup dan sub-tab di satu file konfigurasi (array), jangan hardcode di JSX. Menambah tab baru nantinya cukup menambah satu entri.
9. **Hak akses.** Kalau ada tab yang dibatasi per role atau per fitur (mis. Pelunasan utang hanya untuk program tertentu), tetap hormati. Sub-tab yang tidak boleh diakses disembunyikan, dan grup yang semua sub-tabnya tersembunyi ikut hilang.

## Batasan

- Jangan mengubah skema database, API, atau isi halaman tab.
- Jangan menambah dependensi baru kecuali benar-benar perlu.
- Jangan menyentuh `.env.local` atau rahasia apa pun.
- Role Bank (BTN) tidak berubah dalam pekerjaan ini kecuali komponen tab-nya memang dipakai bersama; kalau dipakai bersama, pastikan tampilan Bank tetap sama seperti sekarang.

## Pengujian

- Unit/komponen: render tiap grup, pil aktif benar, badge muncul hanya jika > 0, program aktif tampil lebih dulu dan program lain redup.
- Redirect: setiap route tab lama membuka grup + sub-tab yang benar.
- Aksesibilitas dasar: urutan fokus dan navigasi panah.
- Visual: buka halaman detail di lebar 1440, 1024, dan 390. Pastikan tidak ada baris yang turun, dan sticky tidak menimpa konten. Lampirkan tangkapan layar di laporan akhir.
- Jalankan lint, typecheck, dan seluruh test yang ada. Semuanya harus lolos.

## Laporan akhir

Tulis ringkas: file yang diubah, tabel pemetaan tab lama ke grup/sub-tab baru (termasuk tab yang tidak ada di tabel dan keputusan yang kamu ambil), route yang di-redirect, hasil test, dan hal yang perlu keputusan saya.
