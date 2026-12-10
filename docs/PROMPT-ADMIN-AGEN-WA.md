# Prompt Claude Code: Agen AI Admin SiapKPR dengan WhatsApp (Baileys)

Salin seluruh isi file ini ke Claude Code, di root repo SiapKPR. Konteks produk: role Admin SiapKPR mengelola nasabah yang menjalankan salah satu program, yaitu **Pelunasan utang** (milestone) atau **Save to Own** (tabungan DP 6 atau 12 bulan). Backend sudah (atau akan) punya jadwal rescore dan BI Checking ulang. Tugas ini menambah **agen AI** yang mengurus follow up nasabah lewat WhatsApp.

Mockup acuan: halaman "Role Admin SiapKPR" di canvas (tab Pelunasan utang, Save to Own, Rescore, dan halaman Jadwal rescore).

## Tujuan

Admin tidak perlu mengetik pengingat satu per satu. Agen:
1. Mengingatkan setoran Save to Own dan tugas milestone pelunasan utang.
2. Mengirim **resume bulanan** ke tiap nasabah: total yang sudah ditabung, persen target DP, sisa, setoran berikutnya, dan tugas milestone yang tersisa.
3. Menjawab pertanyaan sederhana nasabah dari data mereka sendiri.
4. Menyerahkan ke admin manusia bila di luar kemampuannya.

## Aturan keras (jangan dilanggar)

- Baca dulu struktur repo, pola `lib/v4/`, migrasi DB, dan fitur Insight AI atau asisten analis yang sudah ada. **Pakai penyedia LLM dan pola panggilan yang sudah dipakai di sana.** Jangan menambah penyedia LLM baru.
- **Angka tidak boleh dikarang LLM.** Semua nominal, tanggal, persen, dan status diambil dari database lewat fungsi (tool) dan dimasukkan ke templat pesan. LLM hanya memilih tindakan, menyusun kalimat pengantar, dan membaca balasan nasabah. Tambahkan pemeriksa: bila pesan keluar memuat angka yang tidak ada di hasil tool, pesan ditahan dan masuk antrean admin.
- Agen **tidak** memberi nasihat keuangan, tidak menjanjikan KPR disetujui, tidak menyebut keputusan bank, dan tidak menyebut skor mentah ke nasabah kecuali admin mengaktifkannya. Ringkasan skor ke nasabah hanya "membaik / tetap / menurun".
- Tidak mengirim NIK, nomor rekening lengkap, atau isi SLIK lewat WhatsApp. Sebut paling banyak 4 digit terakhir.
- Tidak ada kredensial, token, atau isi sesi WhatsApp di kode, log, atau repo. Semua dari variabel lingkungan atau penyimpanan terenkripsi. Jangan baca `.env.local`.
- Jangan commit `package.json` dan lockfile tanpa diminta. Bila perlu paket (Baileys), tuliskan perintah instalnya di laporan akhir.
- Semua tindakan agen masuk **audit log** (siapa/apa, kapan, nasabah, isi pesan, alasan, hasil).
- Data contoh dan mock saja untuk tes. Jangan mengirim pesan nyata dalam tes.

## Peringatan tentang Baileys (tulis di dokumen dan di UI admin)

Baileys adalah pustaka tidak resmi untuk protokol WhatsApp Web. Ada risiko nomor dibatasi atau diblokir, dan penggunaan untuk pesan massal ke pelanggan bank melanggar ketentuan WhatsApp bila tidak hati-hati. Karena itu:
- Bungkus semuanya di balik antarmuka `WhatsAppTransport` dengan tiga implementasi: `mock` (tes), `baileys` (sekarang), dan `cloud-api` (kerangka kosong untuk WhatsApp Business Cloud API resmi, dipakai bila produksi bank menuntut). Ganti transport cukup lewat konfigurasi.
- Hanya kirim ke nasabah yang **sudah opt-in** (persetujuan tercatat, dengan waktu dan sumbernya). Tanpa opt-in, agen tidak boleh mengirim.
- Sediakan opt-out: balasan "STOP" atau "BERHENTI" langsung mematikan semua pesan otomatis ke nomor itu dan mengabari admin.
- Pembatas laju: maksimal pesan per menit dan per hari dapat diatur, jeda acak antar pesan, jam senyap (default 20:00 sampai 07:00 WIB), tidak mengirim ke nomor yang belum pernah membalas lebih dari batas harian. Kirim bertahap, bukan sekaligus.
- Nomor pengirim khusus, bukan nomor pribadi.

## Tugas berurutan

### 1. Skema dan data
Buat migrasi (jangan dijalankan; cantumkan di laporan):
- `wa_session` (satu baris per nomor tertaut: status, nomor, waktu terhubung, kunci sesi terenkripsi).
- `wa_consent` (nasabah, nomor, opt-in/opt-out, waktu, sumber).
- `wa_message` (arah masuk/keluar, nasabah, isi, status terkirim/gagal/dibaca, id pesan, tautan ke tindakan agen).
- `agent_action` (jenis, nasabah, pemicu, rencana, status: `diusulkan`, `disetujui`, `terkirim`, `ditahan`, `gagal`, alasan, tingkat otonomi).
- `agent_policy` (aturan per jenis tindakan: aktif, otonomi, jam senyap, batas laju).
- `agent_template` (kode, isi dengan variabel, bahasa).
Tambahkan tes skema dan tipe TypeScript di `lib/v4/agent/`.

### 2. Transport WhatsApp dan tautan integrasi
- Antarmuka `WhatsAppTransport` (`connect`, `status`, `sendText`, `sendDocument`, `onMessage`, `disconnect`) dan implementasi `mock` serta `baileys`.
- Halaman admin **Integrasi WhatsApp** (gaya sama dengan halaman Jadwal rescore): status sesi, tombol "Tautkan nomor" yang menampilkan **kode QR atau kode pairing** (pilihan), nomor tertaut, waktu terakhir terhubung, tombol putuskan, dan peringatan Baileys di atas. Kode QR hanya tampil kepada admin yang sedang masuk dan tidak disimpan.
- Sesi disimpan terenkripsi, pulih otomatis setelah restart, dan memberi tahu admin bila terputus.
- Proses Baileys berjalan sebagai worker terpisah dari server web. Jelaskan cara menjalankannya.

### 3. Perangkat (tool) untuk agen
Fungsi bertipe dan hanya-baca kecuali yang tertulis, semuanya memeriksa izin dan opt-in:
`getCustomerProgram`, `getSavingsSummary` (total ditabung terverifikasi, target DP, persen, sisa, setoran berikutnya, keterlambatan), `getMilestoneStatus` (tugas selesai/tersisa, quote kedaluwarsa), `getRescoreResult` (arah perubahan saja), `getConsentStatus`, `listDueActions` (apa yang jatuh tempo hari ini), `draftMessage`, `queueMessage` (menulis), `escalateToAdmin` (menulis), `recordPaymentProof` (menulis, status menunggu verifikasi admin).

### 4. Kemampuan agen (keputusan produk)
Implementasikan sebagai jenis tindakan terpisah, masing-masing bisa dimatikan di `agent_policy`:

| Kemampuan | Pemicu | Otonomi awal |
|---|---|---|
| Pengingat setoran Save to Own | H-3, H-1, hari H, lalu H+1 dan H+3 bila belum bayar | Otomatis |
| Resume bulanan | Tanggal tetap tiap bulan, jam kerja | Otomatis (templat tetap, angka dari DB) |
| Pengingat tugas milestone pelunasan | Tenggat tugas, quote Kol 5 mendekati kedaluwarsa (H-7, H-2) | Otomatis |
| Konfirmasi bukti bayar | Nasabah mengirim foto bukti; agen membaca nominal dan tanggal, mencocokkan dengan setoran | Usulan, admin menyetujui |
| Kabar hasil rescore | Setelah rescore terjadwal | Usulan, admin menyetujui, hanya arah perubahan |
| Pembaruan persetujuan BI Checking | Persetujuan berlaku kurang dari 30 hari | Otomatis, tautan perpanjangan |
| Follow up nasabah diam | Tidak ada respons 14 hari | Usulan |
| Jawab pertanyaan umum | Pesan masuk (jadwal, jumlah setoran, status tugas, cara unggah bukti) | Otomatis hanya bila yakin dan datanya ada; selain itu eskalasi |
| Permintaan ubah jadwal atau keringanan | Pesan masuk | Selalu eskalasi ke admin |
| Deteksi risiko telat | Pola telat atau saldo turun | Beri tanda ke admin, tidak mengirim ke nasabah |
| Ringkasan harian admin | 08:00 WIB ke admin | Otomatis, berisi yang perlu tindakan |
| **Validasi bukti bayar dari WhatsApp** | Nasabah mengirim foto bukti ke WhatsApp | **Otomatis** bila lolos 5 pemeriksaan dan keyakinan baca 90% atau lebih; selain itu masuk antrean admin |
| **Prioritas harian admin** | 07:30 WIB | Otomatis; daftar 5 nasabah paling perlu ditangani beserta alasannya |
| **Ringkasan kesiapan diajukan** | Semua milestone selesai atau diminta admin | Usulan; paket per nasabah (milestone, Kol sebelum dan sesudah, dokumen, riwayat setoran) |
| **Peringatan dini berisiko putus** | Tiap malam setelah rescore | Penanda ke admin saja, tidak dikirim ke nasabah |
| **Penjelasan perubahan skor** | Setelah tiap rescore | Otomatis; selisih skor per faktor, hanya untuk admin |

Rincian lima kemampuan terakhir ada di bagian 4b.

Tiga tingkat otonomi per kemampuan: `otomatis`, `usulan` (menunggu persetujuan admin), `mati`. Default seperti di tabel. Nasabah yang membalas dengan keluhan, kata marah, atau topik di luar daftar langsung dieskalasi dan agen berhenti otomatis ke nasabah itu sampai admin mengambil alih.

### 4b. Lima kemampuan tambahan (rincian)

Mockup acuan: halaman "Validasi bukti bayar", "Agen AI" (kartu Prioritas hari ini dan Peringatan dini), dan tab "Rescore" (Penjelasan perubahan skor dan Ringkasan kesiapan diajukan).

1. **Validasi bukti bayar dari WhatsApp (otomatis).** Foto bukti yang dikirim nasabah ke nomor WhatsApp agen langsung diproses. Hanya terima dari nomor yang terdaftar milik nasabah dan punya opt-in. Bacalah foto memakai pembaca dokumen/OCR yang sudah ada di repo (adapter `DocumentOcrProvider` bila sudah dibuat; jika belum, definisikan antarmuka dan beri implementasi mock). Ekstrak nominal, tanggal, rekening tujuan, dan nama pengirim beserta skor keyakinan. Lima pemeriksaan, semuanya harus lolos: (a) nominal sama dengan setoran Save to Own atau quote pelunasan, (b) rekening tujuan sesuai rekening program, (c) tanggal terbaca dan masuk akal (terlambat tetap sah, tetapi diberi tanda dan jumlah hari), (d) bukti belum pernah dipakai (hash gambar dan kombinasi nominal-tanggal-rekening), (e) tidak ada tanda penyuntingan gambar. **Bila kelimanya lolos dan keyakinan baca 90% atau lebih, sistem langsung menandai setoran atau pelunasan lunas tanpa menunggu admin**, memperbarui total tertabung dan milestone, lalu mengirim konfirmasi WhatsApp ke nasabah berisi total tertabung terbaru dan persen target. Bila ada yang gagal atau keyakinan di bawah ambang, **jangan** validasi otomatis; masukkan ke antrean "Perlu cek admin" dengan alasannya (nominal tidak cocok, keyakinan rendah, bukti ganda, indikasi suntingan) dan beri tombol Validasi manual, Minta bukti ulang, dan Tandai janggal. Ambang 90% disimpan di `agent_policy` agar bisa disetel. Setiap validasi otomatis masuk audit log lengkap (foto, hasil baca, hasil tiap pemeriksaan, keyakinan) dan admin bisa **Batalkan validasi**, yang mengembalikan status dan mengirim pesan koreksi ke nasabah. Tampilkan halaman "Validasi bukti bayar" sesuai mockup: KPI, alur lima langkah, daftar divalidasi otomatis terbaru, antrean perlu cek admin, dan syarat validasi.
2. **Prioritas harian admin.** Tiap pagi hitung skor prioritas deterministik dari: setoran telat, bukti menunggu, quote mendekati kedaluwarsa, persetujuan BI Checking hampir habis, dan nasabah siap diajukan. LLM hanya menulis alasan satu kalimat dari fakta yang dikembalikan tool. Tampilkan 5 teratas di halaman Agen AI dan di ringkasan harian admin.
3. **Ringkasan kesiapan diajukan.** Susun paket per nasabah dari data yang ada: milestone selesai, Kol terburuk sebelum dan sesudah, kelengkapan dokumen, dan riwayat setoran atau pelunasan terverifikasi. Tampilkan juga alasan bila belum siap. Jangan menilai kelayakan KPR; keputusan tetap di bank.
4. **Peringatan dini berisiko putus.** Hitung dengan aturan yang bisa dijelaskan (jumlah telat, tren saldo, lama tanpa respons, tugas milestone tertinggal), bukan model buram. Hasil tiga tingkat (Rendah, Sedang, Tinggi) beserta alasan. Penanda hanya untuk admin dan tidak pernah dikirim ke nasabah. Simpan ambang di `agent_policy` agar bisa disetel.
5. **Penjelasan perubahan skor.** Setelah tiap rescore, ambil selisih skor per faktor dari mesin scoring, urutkan yang paling berpengaruh, dan tuliskan penjelasan singkat untuk admin. Angka dari mesin scoring, bukan dari LLM. Tidak dikirim ke nasabah.

Tambahkan juga tes: bukti yang lolos semua pemeriksaan divalidasi otomatis dan konfirmasi terkirim; bukti ganda tidak divalidasi; nominal beda atau keyakinan di bawah ambang masuk antrean admin; nomor tidak terdaftar atau tanpa opt-in diabaikan; pembatalan validasi mengembalikan status dan mengirim koreksi; penanda risiko tidak pernah masuk antrean pesan ke nasabah.

### 5. Orkestrasi
- Penjadwal harian memanggil `listDueActions`, menyusun rencana, menerapkan kebijakan dan batas laju, lalu mengantre pesan.
- Agen tidak pernah mengirim dua pesan otomatis ke nasabah yang sama dalam 24 jam kecuali balasan atas pesan masuk.
- Idempoten: tindakan yang sama tidak terkirim dua kali bila penjadwal berjalan ulang.
- Gagal kirim: ulangi 3 kali dengan jeda bertahap, lalu tandai "perlu manual".

### 6. UI admin
Ikuti gaya mockup admin (teal SiapKPR, tab seperti role bank). Tambahkan:
- Tab **Percakapan** di detail nasabah: riwayat WhatsApp dua arah, status baca, tombol "Ambil alih" dan "Kembalikan ke agen".
- Halaman **Agen AI**: daftar kemampuan dengan saklar aktif/mati dan tingkat otonomi, antrean usulan untuk disetujui atau ditolak (isi pesan terlihat penuh dan dapat diedit), riwayat tindakan, statistik (terkirim, dibalas, bukti bayar terkonfirmasi, eskalasi).
- Halaman **Integrasi WhatsApp** dari tugas 2.
- Pratinjau templat dengan data contoh, dan tombol "Kirim uji ke nomor admin".

### 7. Templat pesan awal (Bahasa Indonesia, nada sopan dan singkat)
Buat templat untuk: pengingat setoran (H-3, H-1, H, telat), resume bulanan, pengingat tugas milestone, konfirmasi bukti diterima, permintaan perpanjang persetujuan, kabar rescore, dan balasan eskalasi ("Terima kasih, tim kami akan menghubungi Anda"). Setiap templat berakhir dengan cara berhenti ("Balas STOP untuk berhenti"). Variabel hanya dari tool.

### 8. Tes dan verifikasi
- Tes unit untuk: pemeriksa angka, opt-in/opt-out, jam senyap, batas laju, idempotensi, eskalasi kata kunci, dan setiap kemampuan dengan transport `mock`.
- Tes bahwa pesan tidak pernah keluar tanpa opt-in.
- `npx tsx --test tests/*.test.ts` dan `npx tsc --noEmit -p .` harus lulus.

## Laporan akhir (wajib)

Tulis daftar file yang dibuat dan diubah, daftar migrasi yang harus dijalankan, perintah instal paket, variabel lingkungan yang dibutuhkan (nama saja, tanpa nilai), cara menjalankan worker WhatsApp, apa yang sudah dites dan hasilnya, serta hal yang belum selesai atau perlu keputusan manusia (terutama: apakah produksi bank memakai Baileys atau WhatsApp Business Cloud API, isi akhir templat, jam senyap, dan batas laju).
