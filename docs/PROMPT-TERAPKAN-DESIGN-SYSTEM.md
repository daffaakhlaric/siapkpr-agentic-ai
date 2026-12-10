# Prompt Claude Code: Terapkan SiapKPR Design System (visual saja, fungsi tidak berubah)

Salin semua di bawah garis ini ke Claude Code.

---

## Tujuan

Rombak tampilan (visual) halaman admin SiapKPR agar mengikuti **SiapKPR Design System** dan gaya mockup terbaru. Ini perombakan **tampilan saja**. Perilaku, data, alur, API, validasi, dan hak akses harus tetap sama persis seperti sekarang.

## Aturan paling penting: mockup hanyalah contoh gaya

Mockup di canvas "Mockup SkorPintar: Nasabah & Leads" (halaman "Role Admin SiapKPR") dan design system di artifact terpisah adalah **referensi gaya**, bukan spesifikasi fungsi.

- Mockup memakai data contoh (Rina Maharani, Bagas, Griya Asri, angka-angka) dan interaksi tiruan (radio tersembunyi, tab statis). **Jangan salin data atau mekanismenya.**
- Komponen asli di aplikasi sering punya lebih banyak field, status, state (loading, kosong, error), aksi, dan kondisi daripada mockup. **Semua itu harus dipertahankan.** Kalau mockup tidak menunjukkannya, bukan berarti harus dihapus.
- Kalau mockup dan aplikasi asli berbeda dalam hal **apa yang ditampilkan atau bisa dilakukan**, aplikasi asli yang menang. Kalau berbeda dalam hal **bagaimana kelihatannya**, design system yang menang.
- Jangan menghapus, menyembunyikan, menggabung, atau menambah fitur, kolom, filter, tombol, atau langkah hanya karena mockup berbeda.
- Jangan mengubah nama field, nama prop, bentuk data, route, query, server action, skema database, atau teks yang dipakai test.
- Jika sebuah komponen asli tidak punya padanan di mockup, terapkan token dan pola design system padanya. Jangan dibiarkan bergaya lama dan jangan diganti fungsinya.
- Jika ragu apakah suatu perubahan menyentuh fungsi, jangan lakukan. Catat di laporan akhir.

## Yang boleh diubah

Warna, tipografi, spasi, radius, border, bayangan, ikon, layout grid dan sidebar, gaya tabel (menjadi daftar baris), gaya tombol, chip status, tab, input, dan state kosong/loading secara visual. Struktur markup boleh disesuaikan bila perlu, selama perilaku sama.

## Yang tidak boleh diubah

- Logika bisnis, perhitungan skor/RAC/DTI, aturan jadwal rescore, aturan agen WhatsApp
- API, route, nama field, tipe data, skema database, migrasi
- Urutan dan syarat langkah wizard, validasi form, pesan error yang dipakai test
- Hak akses per role (admin vs bank), audit log, persetujuan manusia (approval queue)
- Konten kepatuhan: teks persetujuan BI Checking, opt-in/STOP WhatsApp, catatan "angka dari database"
- Tidak ada "Advance AI" di UI bank. Tidak ada kredensial di kode.

## Langkah kerja

1. **Baca dulu, jangan ubah dulu.** Buka design system (README, tokens.json, komponen Button, StatusChip, DataList, StatStrip, Navigation) dan lihat mockup sebagai contoh. Lalu baca kode aplikasi: layout, komponen bersama, dan halaman admin.
2. **Buat peta pemetaan** (`docs/DESIGN-SYSTEM-MAPPING.md`): tiap komponen/halaman asli dipetakan ke pola design system terdekat, plus daftar field/aksi asli yang **tidak ada** di mockup dan harus tetap ada. Tunjukkan ke saya sebelum menerapkan.
3. **Fondasi dulu**: token (CSS variables atau konfigurasi Tailwind), font, lalu komponen dasar (Button, Chip, Input, Panel, DataList, Segmented, Tabs, StatStrip, Sidebar, Topbar). Ganti isi komponen bersama; API komponen (props) tetap kompatibel.
4. **Halaman per kelompok**, satu kelompok per commit, urutan: layout (sidebar+topbar) → Dashboard → Nasabah → detail nasabah (5 tab bergrup) → Laporan & analitik → Pusat otomasi/Agen AI/WhatsApp → Bukti bayar/Jadwal rescore → wizard Pengajuan baru. Role Bank belum termasuk.
5. **Setelah tiap kelompok**: jalankan lint, typecheck, test, dan build. Bandingkan sebelum dan sesudah: semua data, tombol, filter, dan state yang tadinya ada harus masih ada dan berfungsi.
6. **Laporan akhir**: daftar halaman yang selesai, perbedaan mockup vs aplikasi asli yang sengaja dipertahankan, dan hal yang ragu-ragu (tidak diubah).

## Token (sumber: tokens.json di design system, itu yang berlaku bila beda)

- Latar halaman `#f5f7f7`, permukaan putih, garis `#e3e9e9`, teks `#0e2427`, teks sekunder `#5c7276`
- Brand teal `#087c80` (hover `#06676b`, teks di atas soft `#063e43`, soft `#e7f4f3`)
- Aksen oranye `#ff6c0d`: hemat, untuk penghitung dan hal yang perlu perhatian
- Status: ok hijau, wa kuning, er merah, in biru, ne abu, br teal. Selalu titik + kata, jangan warna saja.
- Font Plus Jakarta Sans. Panel putih border 1px radius 16. Tombol radius 10 (bukan pil). Filter dan sub-tab memakai segmented control.

## Pola yang diikuti

- **DataList, bukan tabel koran**: baris 60px, hanya garis horizontal tipis, identitas dua baris dengan avatar inisial, progres tipis, chevron di ujung, header kolom kalimat biasa (bukan huruf kapital semua). Semua kolom asli tetap ada.
- **StatStrip**: satu panel, angka besar plus statistik pendukung. Hindari 6 kartu KPI kembar dengan sparkline.
- **Sidebar terang**: item aktif brand-soft, penghitung aksen oranye. Topbar: breadcrumb, pencarian (Ctrl K), lonceng, avatar.
- **Detail nasabah**: header nasabah, 5 tab bergrup (Ringkasan, Data nasabah, Penilaian, Program, Aktivitas) dengan sub-tab segmented. Isi tab asli tetap dipertahankan.
- **Wizard**: daftar langkah di kiri, form di tengah, ringkasan di kanan, tombol Kembali/Lanjut. Jumlah langkah, field, validasi, dan syarat lanjut mengikuti **aplikasi asli**, bukan mockup.
- Hindari: gradien, kartu dengan garis tebal di kiri, label huruf kapital, kartu berlapis dalam kartu, dekorasi tanpa fungsi.

## Aksesibilitas

Kontras teks cukup, fokus keyboard terlihat, status tidak hanya dengan warna, area klik minimal 36px, grafik punya teks alternatif.

## Selesai bila

- Semua halaman admin memakai token dan komponen design system
- Tidak ada perubahan di API, skema data, atau perilaku. Test lama tetap lulus tanpa diubah
- Tidak ada field, aksi, atau state asli yang hilang
- Laporan akhir menjelaskan semua perbedaan dari mockup
