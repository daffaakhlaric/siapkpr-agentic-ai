# Prompt Claude Code: Pusat Otomasi dan Agen Lanjutan (Admin SiapKPR)

Salin isi di bawah garis ke Claude Code. Prompt ini melanjutkan `docs/PROMPT-ADMIN-AGEN-WA.md` (agen WhatsApp, transport Baileys, tools, audit log). Kerjakan di atas fondasi itu, jangan membuat ulang.

---

## Tujuan

Ubah agen dari "pengirim pesan terjadwal" menjadi **mesin otomasi berbasis playbook**: pemicu, syarat, langkah, tunggu, eskalasi. Agen mengerjakan sendiri hal rutin, mengusulkan hal yang berisiko, dan admin hanya menyetujui. Referensi tampilan: halaman "Admin: Pusat otomasi (baru)" dan "Admin: Laporan & Analitik (baru)" di https://claude.ai/artifact/RncVDuvJsv6NZ5jZbLZChj (page "Role Admin SiapKPR").

## Aturan keras (tidak boleh dilanggar)

1. Tindakan keuangan (menyatakan bayar valid di luar aturan lima cek, mengubah nominal, mencairkan, refund) **selalu** lewat persetujuan admin.
2. Nomor, nama, dan nominal dalam pesan hanya dari database lewat tools, tidak dari ingatan model.
3. Tidak mengirim ke nomor tanpa opt-in. Hormati STOP. Jam tenang 20.00–07.00 WIB. Batas pesan harian dari pengaturan.
4. Setiap keputusan dan tindakan masuk audit log (pemicu, data yang dibaca, pesan, hasil, siapa yang menyetujui).
5. Ada tombol "Hentikan semua agen" (kill switch) yang berlaku seketika, dan mode **Simulasi** (tulis log tanpa mengirim) serta **Bayangan** (jalan paralel dengan manusia, tanpa aksi).
6. Jangan menyimpan atau mencetak kredensial. Jangan membaca `.env.local`.

## Tugas

### 1. Model playbook
- Tabel `playbooks` (nama, deskripsi, pemicu, definisi langkah JSON, otonomi: `otomatis | usulan | mati`, versi) dan `playbook_runs` (playbook, nasabah, status, langkah saat ini, jadwal berikutnya, hasil).
- Langkah bertipe: `kirim_wa`, `tunggu` (durasi, berhenti bila kejadian X), `cek_syarat`, `buat_tugas_admin`, `ubah_status`, `minta_persetujuan`, `susun_dokumen`.
- Mesin eksekusi idempoten (aman diulang), dengan antrean dan percobaan ulang. Satu nasabah tidak boleh punya dua run aktif dari playbook yang sama.
- Pemicu berbasis kejadian dan jadwal: bukti masuk, setoran telat N hari, skor risiko tinggi, dokumen kurang, pengajuan baru, DP 100%, tanggal tertentu.

### 2. Tujuh playbook bawaan
Seed ketujuhnya, dengan otonomi bawaan:
1. **Pengingat setoran Save to Own**: H-3, hari H, telat 3 hari. Otomatis.
2. **Validasi bukti bayar dari WhatsApp**: lima cek + OCR keyakinan 90% ke atas, jika tidak maka masuk antrean admin. Otomatis. Admin bisa "Batalkan validasi".
3. **Penagihan dokumen kurang**: setelah 2 hari, minta dokumen spesifik yang kurang via WA dengan tautan unggah, eskalasi bertahap (hari 2, 4, 7 jadi tugas admin). Otomatis.
4. **Resume bulanan**: tanggal 1 pukul 09.00 ke tiap nasabah aktif. Otomatis.
5. **Pemulihan nasabah berisiko putus**: skor risiko tinggi atau telat lebih dari 3 hari. Agen menghitung jadwal ulang yang masih mengejar target DP, menyusun pesan, lalu **mengusulkan** ke admin. Usulan.
6. **Onboarding lead baru**: kirim daftar dokumen, jadwalkan BI Checking setelah dokumen lengkap dan persetujuan ada. Usulan.
7. **Paket pengajuan ke bank**: saat DP 100% dan semua dokumen valid, susun resume PDF, checklist, dan catatan risiko. Admin menyetujui sebelum dikirim ke Bank BTN. Usulan.

### 3. Kemampuan lanjutan
- **WhatsApp 2 arah**: nasabah bertanya status, saldo tabungan, jadwal. Agen menjawab hanya dari tools database. Jika ragu atau topiknya di luar cakupan, serahkan ke admin dengan ringkasan percakapan.
- **Jam kirim cerdas**: pilih jam terbaik per nasabah dari riwayat balasan, hindari tanggal gajian saat menagih, hindari hari libur nasional.
- **Rencana pemulihan**: fungsi deterministik yang menghitung jadwal ulang. Model hanya menulis pesannya.
- **Laporan terjadwal**: mingguan ke manajemen, bulanan ke nasabah. Konfigurasi dari tombol "Jadwalkan laporan" di halaman Laporan.
- **Belajar dari koreksi admin**: saat admin mengubah atau menolak usulan, catat alasannya. Kumpulkan per minggu menjadi usulan aturan ("jangan kirim pengingat di hari libur"). Aturan baru hanya berlaku setelah admin menekan "Terapkan". Jangan melatih ulang model, cukup tambah aturan eksplisit ke konfigurasi playbook.

### 4. UI (ikuti mockup)
- **Pusat otomasi**: kartu status, **Antrean persetujuan** (Setujui, Ubah, Tolak; tampilkan alasan agen), tabel **Playbook** dengan toggle aktif dan chip otonomi, penampil alur satu playbook, **Pagar pengaman** (mode, batas, jam tenang, kill switch), kartu aturan yang diusulkan.
- **Laporan & Analitik**: filter periode dan proyek memakai **nama proyek**, bukan ID. KPI dengan pembanding periode sebelumnya, tren mingguan, komposisi dana, tabel per proyek, perbandingan program, kartu **Dampak otomasi** (jam admin dihemat, pesan terkirim dan dibalas, bukti divalidasi otomatis, setoran tepat waktu, waktu respon), tabel nasabah dengan paginasi, ekspor CSV dari seluruh hasil filter (bukan hanya halaman terlihat), dan penjadwalan laporan.
- Tambahkan "Laporan & analitik" dan "Pusat otomasi" ke sidebar admin.
- "Jam admin dihemat" dihitung dari jumlah tindakan otomatis dikali durasi manual yang bisa diatur di pengaturan. Tampilkan sebagai perkiraan.

### 5. Pengujian
- Mesin playbook: idempoten, tidak dobel kirim, berhenti saat kejadian penghenti terjadi, menghormati jam tenang, batas harian, opt-in, dan STOP.
- Aturan keras 1 dan 2: uji bahwa tindakan keuangan tidak pernah jalan tanpa persetujuan, dan pesan tidak memuat nominal yang tidak berasal dari database.
- Mode Simulasi tidak mengirim apa pun. Kill switch menghentikan run yang sedang tertunda.
- Laporan: angka KPI cocok dengan data sumber, filter periode dan proyek konsisten antara kartu, tabel, dan ekspor.
- Jalankan lint, typecheck, dan seluruh test. Semua harus lolos.

## Laporan akhir

Tulis ringkas: skema yang ditambah, playbook yang di-seed dan otonomi bawaannya, bagian yang belum bisa dikerjakan (misalnya data yang belum tersedia untuk metrik dampak), dan keputusan yang perlu saya ambil.
