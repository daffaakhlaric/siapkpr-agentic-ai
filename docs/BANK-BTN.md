# Role Bank BTN

## Akun dan role
- Role `bank_admin` (migrasi `202612030001_bank_btn_role.sql`) membuat organisasi dan mitra "Bank BTN".
- Akun dibuat dengan `node scripts/create-bank-admin.mjs`. Password dibaca dari `BTN_ADMIN_PASSWORD`, tidak ada di kode. Ganti password awal setelah login pertama. Skrip memakai `SUPABASE_SECRET_KEY` atau `SUPABASE_SERVICE_ROLE_KEY`.
- `bank_admin` boleh baca, tulis, verifikasi, dan mengatur aturan bank. Pengecekan server ada di `lib/v2/server.ts` dan `lib/v4/*`.

## Tampilan
- Tema BTN (`app/btn-theme.css`) aktif lewat `data-theme="btn"` pada shell, hanya untuk `bank_admin`.
- Sidebar bank: Dashboard, Antrean pengajuan, Pengajuan baru, Riwayat scoring, Insight AI, Daftar VVIP, Peringatan dini, Token & pemakaian, Laporan, Aturan. Menu Keputusan tidak ada.
- Riwayat scoring dan Peringatan dini membaca daftar lead (maks. 100 baris). Ambang peringatan ada di `alertRules` (`lib/v4/bank-views.ts`).
- Detail nasabah: Mutasi harian (scoring rekening koran), Hasil baca dokumen (tab Dokumen), Kerangka penilaian AI (tab RAC).

## Keputusan sementara (perlu diganti)
- **Insight AI**: hitungan otomatis dari data lead (sebaran skor, langkah terbanyak, jumlah peringatan). Bukan model prediksi.
- **Naik paket membayar selisih** (`upgradeCost`, `upgradePricingProvisional`). Badge "sementara" di UI.
- **Celah pita geolokasi**: 10 sampai 11 km = 75 dan 20 sampai 25 km = 50. Diberi penanda "Nilai sementara" di UI. TODO: ganti dengan nilai resmi BTN (`geolocationGapDefaults`).
- **Ambang peringatan dini** (`alertRules`).

## Dokumen hasil baca (OCR)
Skema dokumen mencakup Surat Keterangan Kerja, KTP, dan KK, lengkap dengan `ocr_source` (`ocr`, `pdf_text`, `manual`) dan `ocr_confidence`. NIK dan nomor KK hanya disimpan sebagian (angka awal dan akhir). Pembacaan otomatis: lihat bagian "Pembacaan dokumen".

## Belum ada
- Integrasi SkorPintar dan provider data lain tidak diubah. Nama vendor data tidak ditampilkan di UI bank.
- Layanan address verification nyata. Dummy dipakai sampai integrasi.

## Paket pemeriksaan dan token
Satu paket per pengajuan, dipilih di langkah 1: Standar 1 token, Standar + KYB 2, Standar + OTS 2, Lengkap 4.

- **Potongan saat dijalankan (keputusan 3 Des, menggantikan potongan saat dibuat).** Draf gratis. Token dipotong sekali saat "Jalankan dan potong N token" di langkah 8, sebelum BI Checking (`token_charge_lead`, atomik dan idempoten). Gagal pasti -> refund otomatis (`token_refund_lead`). Paket bisa diganti gratis selama draf (`package-set`). Migrasi `202612050001_charge_on_run.sql`.
- **Harga dihitung server** dari `packageCatalog` (`lib/v4/check-packages.ts`). Angka dari klien tidak dipakai. Fungsi database hanya bisa dipanggil service role.
- **Buku besar** `token_ledger`: organisasi, lead, paket, jumlah, saldo sesudah, alasan (`topup`, `package`, `upgrade`), waktu, pelaku. Tidak bisa diubah atau dihapus. Saldo = jumlah semua baris. Akun token per organisasi di `token_accounts`; organisasi tanpa akun (SiapKPR internal) tidak dipotong token.
- **Isian per paket.** KYB: NIB, nomor akta, NPWP badan. OTS: titik lokasi dan kontak di lokasi. Isian dienkripsi (`leads.package_fields_cipher`), divalidasi server (`validatePackageFields`), dan wajib lengkap sebelum finalisasi. Di UI muncul di langkah "Simpan nasabah" pada wizard dan di detail lead.
- **Naik paket** (`package-upgrade`, hanya setelah dijalankan): memotong selisih saja (Standar ke KYB/OTS +1, ke Lengkap +3, KYB/OTS ke Lengkap +2). Turun paket ditolak. **SEMENTARA (TODO):** aturan selisih menunggu penawaran resmi; UI menampilkan badge "sementara". Paket tersimpan diperiksa ulang di database untuk mencegah dua petugas menaikkan bersamaan.
- **Tambah saldo** hanya oleh pemilik: `TOKEN_AMOUNT=1000 TOKEN_NOTE="Paket BTN 6 bulan" node scripts/topup-tokens.mjs`. Tidak ada tombol tambah token di UI bank. Akun Bank BTN dibuat migrasi dengan saldo 0.
- **UI:** kartu "Paket pemeriksaan" (langkah 1), ringkasan paket (langkah akhir), kartu "Paket dan token lead ini" (detail lead, tab Ringkasan), halaman "Token & pemakaian" (`/operations/tokens`), kolom Paket dan ringkasan saldo di antrean.
- Migrasi: `202612040001_check_packages.sql`. Tes: `tests/check-packages.test.ts` dan `tests/database.mjs`.
- Pengembalian token otomatis bila BI Checking gagal pasti; hasil belum pasti perlu rekonsiliasi dulu.

## VVIP
Keputusan BTN: semua nasabah BTN otomatis VVIP dan mendapat penanganan khusus serta maintenance. Tidak ada penanda VVIP dan tidak ada kriteria skor. Halaman "Daftar VVIP" menampilkan seluruh nasabah (cari, urutkan, buka lead) lewat `customerList` (`lib/v4/bank-views.ts`). `vipRules`, `vipCandidates`, `vipLeads` dan bendera `vip` sudah dihapus. Insight AI menampilkan total nasabah, bukan hitungan VVIP.

## Pembacaan dokumen
Tersambung ke alur unggah (`financial-document-save`) dan bisa diulang (`financial-document-read`). Hasil baca selalu dihitung server; klien tidak bisa mengirim hasil baca sendiri.
- **KTP:** memakai hasil OCR KTP SkorPintar yang sudah tersimpan untuk pihak itu (riwayat OCR atau `id_card_extract`). Tidak memanggil OCR berbayar lagi. Isi nama, NIK tersamar, tanggal lahir, alamat; `ocr_source='ocr'`. `ocr_confidence` dari provider bila ada, kalau tidak berupa porsi isian wajib yang terbaca (ditandai di UI).
- **KK, surat keterangan kerja, slip gaji:** dibaca dari teks PDF digital (`extractDocumentPdf`), `ocr_source='pdf_text'`. Bila `needs_ocr` atau sebagian, OCR SkorPintar ditawarkan hanya untuk jenis yang didukung (saat ini hanya KTP); jenis lain diisi manual (`ocr_source='manual'`). Foto tanpa teks tidak pernah ditebak.
- Isian yang sudah diketik petugas tidak ditimpa. NIK dan nomor KK hanya disimpan tersamar.
- **Konfirmasi petugas wajib** sebelum verifikasi bila ada hasil baca otomatis. Koreksi metadata membatalkan konfirmasi.
- **Cocok silang** (tab Dokumen): nama di KTP, surat keterangan kerja, slip dan rekening; tanggal lahir KTP dengan profil; jumlah tanggungan dari KK (anggota selain kepala keluarga) dengan kategori tanggungan profil.
- Kode: `lib/v4/document-reading.ts`, `components/v4/document-reading.tsx`. Tes: `tests/document-reading.test.ts` (PDF teks sintetis dan PDF gambar).

## Detail lead: paritas tab dengan mockup (3 Des 2026)
Tab Ringkasan, Verifikasi data, SLIK, Profil keuangan, Skor, RAC scoring, Simulasi, dan Riwayat mengikuti `docs/mockup/Bank*.dc.html`.
Kode: `components/bank/bank-detail.tsx` (Ringkasan, Riwayat), `components/bank/bank-detail-tabs.tsx` (tab lain), `components/bank/charts.tsx` (grafik SVG), logika murni di `lib/v4/bank-detail.ts` (tes: `tests/bank-detail.test.ts`, render semua tab: `npx tsx --test tests/bank-detail-render.test.tsx`).

Sumber data dan batasannya:
- SLIK: kol per tahun/bulan hanya dari titik yang diberikan SkorPintar (kol saat ini, kol terburuk + tanggalnya). Bulan tanpa data tampil "?", tidak dianggap lancar.
- Profil keuangan: arus kas dari mutasi rekening koran yang dibaca; bulan tanpa mutasi memakai ringkasan dokumen. Pindah buku ke tabungan sendiri tidak dihitung sebagai dana keluar.
- Credit Score: rata-rata berbobot enam komponen RAC (SLIK, pengajuan kredit, konsistensi pendapatan, DTI, menabung, pembayaran) yang sudah terhitung; cakupan ditampilkan.
- Profile Score: poin per pemeriksaan verifikasi; cek yang belum tersambung (NIK, nomor HP, perusahaan) tidak masuk penyebut.
- Asisten analis dan Rekomendasi SiapKPR: aturan tetap atas data lead, bukan keputusan kredit.

Nilai sementara (TODO, berbadge "sementara" di UI):
- Usia akhir tenor 55 tahun (`MAX_AGE`), dipakai untuk "Tenor maksimum" dan batas slider Simulasi.
- Label Baik ≥ 80 / Cukup ≥ 60 untuk Credit Score dan Profile Score.
- Poin "Platform pinjaman terdeteksi" = 10 dikurangi jumlah segmen platform dengan pengajuan 30 hari (multiplatform).
- Radius kecocokan lokasi 500 m (pita A–B).

## Dokumen: baca otomatis, banding, dan skor sementara (4 Des 2026)
- Unggahan dibaca langsung; dokumen lama dibaca otomatis saat lead dibuka (sekali per revisi pembaca: `STATEMENT_PARSER_ID`, `DOCUMENT_EXTRACTOR_REVISION`). Baca ulang tidak mengubah status review.
- Rekening koran: header TGL/Tanggal/Date, kolom "-", saldo awal/akhir (ID/EN), angka format Indonesia dan Inggris (desimal titik hanya bila ada pemisah ribuan koma), bulan Indonesia/Inggris, tahun 2 digit, penanda CR/DB, dan cadangan arah dari selisih saldo (harus pas; bila tidak, baris tidak dipakai).
- Slip gaji: halaman dengan tanggal bayar terbaru dipakai; label tanpa titik dua; sinonim gaji bersih (penghasilan bersih, gaji diterima, net salary, THP, dll.).
- KTP diambil dari OCR langkah 1 (NIK disamarkan). KK tidak lagi diminta (dokumen KK lama tetap tersimpan).
- Tab Dokumen > Bandingkan: dokumen asli kiri (iframe URL bertanda tangan), hasil baca kanan. Rekening koran: kategori per baris, "Terima semua saran kategori" (aksi `statement-accept-suggestions`, revisi atas nama petugas; transaksi asli tidak diubah), dan review rekening (`statement-score`). Dokumen lain: koreksi isian (`financial-document-metadata`).
- Skor sementara rekening koran (`lib/v4/indicative-statement.ts`) tampil berbadge "sementara" bila skor resmi belum ada; tidak pernah disimpan ke `state.scores`. Skor resmi butuh: dokumen terverifikasi, semua transaksi berkategori, review rekening (layar Bandingkan), dan rumus indikator disetujui (belum ada layar untuk peran bank). Tambahan per indikator: pola menabung butuh bukti per transaksi tabungan; perilaku bayar butuh jatuh tempo dan bukti per tagihan; skor DTI butuh klasifikasi kewajiban jangka pendek/panjang (`debt_terms`). Jadi lewat layar Bandingkan saat ini yang bisa resmi hanya konsistensi pendapatan, setelah rumus disetujui.
- Input rupiah di form memakai pemisah ribuan titik (tersimpan sebagai angka bulat).

## Periksa dokumen (disederhanakan, 4 Des 2026)
- Tab Dokumen: satu tabel (dokumen, pemilik, periode, hasil baca, status, tombol Periksa).
- Layar Periksa: dokumen asli di kiri; di kanan satu tabel Data | Hasil baca | Dipakai (sel bisa dikoreksi langsung) dan, untuk rekening koran, tabel mutasi dengan kategori per baris.
- Satu keputusan: "Data sesuai" menjalankan berurutan simpan koreksi → konfirmasi hasil baca → ajukan → verifikasi (verifikasi hanya untuk peran verifikator). "Tidak sesuai" (verifikator) mengembalikan dokumen dengan alasan. Semua langkah tetap aksi engine yang sama dan tercatat di riwayat.
- Review rekening koran untuk skor resmi dilipat di bawah layar periksa (terbuka otomatis bila kategori berubah setelah review terakhir).

## OCR rekening koran pindaian (6 Des 2026)
- PDF tanpa lapisan teks tetapi berisi gambar halaman (hasil pindai) dibaca dengan **OCR lokal** (`lib/v4/statement-ocr.ts`, tesseract.js, data bahasa `lib/ocr-data/eng.traineddata`). Tidak ada data yang dikirim ke pihak luar. Perlu `tesseract.js` di dependensi (package.json berubah), `@napi-rs/canvas` dan `sharp` (sudah ada sebagai dependensi opsional Next/pdfjs).
- Alur: render halaman → OCR → bila rantai saldo (saldo sebelumnya − debit + kredit = saldo) tidak konsisten, halaman dibaca ulang dengan praproses (abu-abu, kontras) dan diambil yang lebih baik → pembersihan salah baca umum (`$72,702.40`, `3,773,000,00`, `8 487,952.40`, cap waktu cetak) → pengurai yang sama dengan PDF teks.
- Perbaikan angka hanya bila terbukti dua arah: satu saldo atau nominal salah baca diperbaiki bila baris berikutnya cocok dengan hasil hitung (selisih satu karakter untuk nominal). Selain itu baris ditandai tidak dikenali, tidak ditebak. Ringkasan bulan (saldo awal, total debit, total kredit, saldo akhir) dikenali dari hitungan, bukan dari judul tabel yang sering rusak di OCR.
- Id pengurai `pdf-columns-idr-v5.2+ocr-tesseract-v1`; peringatan "Dibaca dengan OCR ... cocokkan dengan dokumen asli". Halaman non-tabel (KTP, KK, surat) dilewati. Maksimal 40 halaman; sekitar 1 sampai 2 menit untuk 20 halaman.
- Contoh uji nyata (rekening koran BRI 6 bulan pindaian, 17 halaman): 250 transaksi, Januari dan Maret cocok penuh, bulan lain ditandai untuk dicocokkan petugas di layar Periksa. Bagian kecil baris yang rusak parah di pindaian tetap harus ditranskripsi manual.

## Perubahan lain (6 Des 2026)
- Kelengkapan dokumen 3/6/12 bulan (`document_policy`); daftar "Yang masih kurang" di langkah 8 memakai dokumen yang sudah diunggah, bukan hanya yang terverifikasi.
- Profil terisi otomatis: pasangan dari OCR KTP (nama, tanggal lahir, status kawin, alamat KTP), masa kerja/pemberi kerja/jabatan/gaji dari surat keterangan kerja dan slip gaji. Hanya mengisi yang kosong.
- Kolom "Rencana waktu pembelian" dan "Cicilan KPR usulan" dihapus dari langkah 7 (DTI memakai estimasi cicilan KPR dari plafon dan tenor).
- SLIK: fasilitas yang melewati tanggal akhir tetapi masih bersaldo atau Kol ≥ 3 (mis. hapus buku) dihitung berjalan, sehingga Kol 5 tampil di grid bulanan dan tabel "Kol terburuk per pinjaman".

## Verifikasi dokumen disederhanakan, format BCA, skor otomatis (6 Des 2026)
- **Verifikasi**: tombol "Data sesuai, verifikasi" menjalankan satu aksi verifikasi (setelah koreksi sel bila ada). Aturan lama dihapus: tidak ada isian wajib (bank, pemilik, saldo, nama, gaji) dan tidak ada konfirmasi hasil baca terpisah; hasil baca otomatis dianggap dikonfirmasi saat diverifikasi. Verifikasi bisa dari status Diunggah, Menunggu, atau Dikembalikan. Peran selain verifikator tetap hanya mengajukan.
- **Format BCA** (Rekening Tahapan): "01/10 SALDO AWAL …", kredit tanpa tanda dan debit bertanda DB, saldo harian di baris terakhir hari itu, ringkasan akhir "SALDO AWAL / MUTASI CR / MUTASI DB / SALDO AKHIR". Enam rekening koran BCA contoh (Mei–Okt 2026): 0 baris gagal; empat bulan cocok persis, dua bulan selisih pembulatan sen. Pencocokan memakai toleransi pembulatan (maks 1 rupiah per 100 baris + 1) karena nominal sen dibulatkan ke rupiah per baris.
- **Baca ulang otomatis** rekening koran lama yang hasilnya belum cocok bila pengurai sudah diperbarui (belum diverifikasi, belum ada koreksi petugas).
- **Skor SLIK sementara** (`lib/v4/slik-indicative.ts`): dari kol saat ini dan kol terburuk tiap fasilitas; badge "sementara", TODO ganti dengan rumus BTN. Tidak masuk Credit Score resmi.
- **Pratinjau skor RAC** (`lib/v4/rac-preview.ts`) mengisi matriks bila skor resmi belum ada; skor RAC dihitung otomatis dari profil saat tab Skor dibuka pertama kali bila belum pernah dihitung.
- Galat penyimpanan 409 kini dicatat di log server (`[v4_commit]`: kode, pesan, ukuran data) untuk diagnosis.

## Skor total RAC, kepala rekening koran, grid SLIK (6 Des 2026)
- **Tab Skor**: kartu utama "Skor total RAC" (`components/bank/rac-score-table.tsx`, `lib/v4/rac-total.ts`): 14 indikator dengan data lead, skor, bobot, poin; total 1–1.000 = rata-rata tertimbang indikator yang sudah punya skor × 10 (bobot yang belum ada tidak dihitung nol); jumlah indikator per skor 100/75/50/25; klik baris untuk sub-indikator dan pita lembar bobot (pita yang cocok disorot). Sumber skor: resmi, pratinjau (pita lembar bobot dari profil), sementara (rumus belum final: statement dan SLIK). Total berbadge sementara bila ada skor non-resmi. Matriks Excel penuh diganti tabel hasil.
- **Resume cetak** memuat blok skor total yang sama. Wizard langkah 4 menampilkan data dan skor per kategori; Jejak digital dihapus dari pratinjau (tidak punya pita di lembar bobot).
- **Skor statement sementara** memakai enam bulan terakhir yang ada datanya (bukan enam bulan kalender sampai hari ini); skor resmi tetap enam bulan kalender.
- **Kepala rekening koran** (`lib/v4/statement-meta.ts`): nama bank, nama pemilik, 4 digit rekening terbaca otomatis dan mengisi metadata dokumen bila kosong; saldo awal diturunkan dari saldo baris pertama bila tidak tercetak. Baca ulang menimpa total otomatis (bukan koreksi petugas).
- **Grid kolektibilitas SLIK**: sel = kol terburuk yang diketahui di antara fasilitas berjalan bulan itu; tanda `*` bila ada fasilitas berjalan lain tanpa data kol bulan itu. Sumber tidak punya riwayat kol bulanan.

## Credit Application Score, hapus buku, baca ulang (6 Des 2026)
- **Credit Application Score** = 100 − U_penalty − S_penalty + S_reward (U: pengajuan tanpa agunan 1 tahun terakhir, disetujui atau ditolak; reward: beragunan disetujui; penalti: beragunan ditolak). Dihitung dari riwayat kontrak SLIK bila lengkap, selain itu dari daftar fasilitas (`lib/v4/credit-application-facilities.ts`): hanya pengajuan yang disetujui tercatat, penalti ditolak = 0 (ditandai tidak tersedia), jenis agunan **ditebak** dari jenis kredit dan nama kreditur, bobot 10/15/5 dari simulasi. **SEMENTARA**, TODO data agunan dan bobot resmi BTN. Ikut masuk skor total.
- **Hapus buku (Written Off) dengan kol saat ini 5** dianggap Kol 5 sejak bulan mulai pinjaman di grid dan tabel "Kol terburuk per pinjaman" (permintaan petugas; sumber hanya memberi tanggal kol terburuk). Asumsi disebut di legenda grid.
- **Baca ulang rekening koran** dengan pengurai baru kini boleh walau petugas sudah mengoreksi kategori: hasil lama digantikan dan koreksi dipindahkan ke transaksi yang cocok persis (tanggal, nominal, arah, awal keterangan). Dokumen yang sudah punya hasil dan tidak ada pengurai baru tidak lagi ditandai "Gagal dibaca".

## Perbaikan verifikasi dokumen di database (7 Des 2026)
- Penyebab gagal verifikasi: fungsi `v4_commit` di Supabase menolak peran `bank_admin` dengan "Finance/Admin required" (aksi `financial-document-verify`, `statement-score`) dan "Admin required" (`document-policy`). Migrasi `202612070001_bank_admin_document_roles.sql` mengizinkan `bank_admin` untuk tiga aksi dokumen itu dan `document-policy`; aksi lain (profil, pembayaran, aturan skor) tetap Finance/Admin. Sudah diterapkan lewat `npm run db:migrate`.
- Galat database kini dipetakan ke pesan jelas di API (403 peran, 413 data terlalu besar, 409 versi berubah). Batas snapshot `v4_commit` 4.000.000 karakter; enam rekening koran BCA contoh membuat data lead sekitar 1,4 MB sebelum enkripsi.
- Skor sementara memakai cadangan bila mutasi tidak memuat kata kunci: konsistensi pendapatan dari total arus masuk, DTI dari profil dan cicilan SLIK, pola menabung 0 bila tidak ada transaksi tabungan.

## Data lead dikecilkan dan perbaikan presentasi (7 Des 2026)
- Log server menunjukkan tiap permintaan ke Supabase 10–20 detik karena data lead ~2 MB (batas `v4_commit` 4.000.000 karakter terenkripsi). Penyebab: revisi per transaksi menyimpan salinan penuh, snapshot review menyalin semua revisi, dan teks halaman sumber tiap rekening koran.
- `compactStatementState` (dipanggil di akhir setiap transisi): revisi dan snapshot hanya menyimpan kolom yang berbeda dari transaksi asli (digabung lagi di `statementRows`), dan teks halaman hanya dipertahankan untuk halaman yang punya baris gagal. Data lama mengecil pada aksi berikutnya.
- Nama pemilik rekening koran diambil dari profil lead (prioritas), lalu dari kepala dokumen; bank dan 4 digit rekening dari kepala dokumen.
- Credit Score dan tab SLIK memakai skor sementara (SLIK, pengajuan kredit, rekening koran) bila skor resmi belum ada, dengan badge "termasuk sementara".
- Grid kolektibilitas: hapus buku Kol 5 hanya menandai bulan mulai pinjaman (dan bulan tanggal kol terburuk/saat ini), tidak seluruh bulan sesudahnya.
- Aksi yang gagal karena versi data berubah diulang sekali otomatis setelah mengambil versi terbaru.

## Kategori pintar, baca ulang semua, galat versi (7 Des 2026)
- **Galat "Data berubah. Muat ulang"**: batas waktu 20 detik di browser memutus permintaan yang masih berjalan di server (database lambat untuk lead besar), sehingga versi data maju tanpa sepengetahuan layar. Batas kini 150 detik (simpan) dan 60 detik (baca); bila waktu habis atau versi berubah, layar mengambil versi terbaru dan mengulang sekali dengan id aksi yang sama (server mengenali id yang sudah diterapkan, tidak ganda).
- **Kategori pintar** (`lib/v4/category-suggest.ts`, `smartCategories`): kata kunci (gaji, cicilan/leasing/fintech, tabungan/investasi, listrik/VA/biaya, QRIS/kartu debit/top up), nama pemilik rekening di keterangan = transfer internal, transfer keluar tanpa tujuan = "Lainnya" (bukan belanja), kredit berulang 3 bulan dengan nominal stabil dari pihak lawan bernama = penghasilan, debit berulang nominal sama = pembayaran utang. Baris lanjutan BCA (nama pihak lawan) kini ikut keterangan transaksi. Contoh enam rekening koran BCA: semua bulan cocok, 1.434 transaksi terkategori: 781 lainnya, 383 non-utang (biaya/VA), 217 belanja harian, 36 transfer internal, 11 pembayaran utang, 6 penghasilan.
- **Baca ulang semua dokumen** (tab Dokumen): membaca ulang dari file yang sudah diunggah tanpa unggah ulang (mutasi dengan flag `reread`, dokumen lain dengan aksi baca). Hasil lama digantikan dan dibuang bagian barisnya; koreksi manual petugas dipindah ke transaksi yang cocok persis, saran otomatis lama tidak dipindah.

## RPC khusus BTN, tab RAC, reset baca dokumen (7 Des 2026)
- **Istilah**: untuk BTN, DBR/DTI disebut **RPC**. Label di UI bank (simulasi, ringkasan, resume, skor, tabel indikator) memakai RPC; kunci data internal tetap `dti`.
- **Batas RPC (arahan BTN)**: total angsuran (berjalan + KPR) maksimal **60% penghasilan untuk pegawai/fix income** dan **35% untuk wirausaha**. Contoh: gaji Rp25 jt, maksimal angsuran Rp15 jt. Batas di Aturan & pengaturan tidak dipakai lagi untuk BTN. Simulasi (plafon maksimum, kurva beban) ikut batas ini.
- **Tab RAC**: tidak lagi "Menunggu tinjauan". Semua indikator tampil terverifikasi dan terhitung langsung (resmi bila ada, selain itu dari profil atau sementara); skor parsial dan skor total 1–1.000 dari 14 indikator.
- **Reset baca dokumen**: id pengurai v5.4 membuat rekening koran lama dibaca ulang otomatis (belum diverifikasi): total, nama bank, nama pemilik (profil), 4 digit rekening diisi ulang dari PDF dan menimpa isian lama; koreksi manual kategori dipindahkan, saran otomatis lama dibuang.

## Konsistensi pendapatan dari slip (7 Des 2026)
- Skor sementara memakai bulan yang ada mutasinya (maksimal enam terakhir, minimal tiga), bukan enam bulan kalender tetap, sehingga tidak lagi "Mutasi belum lengkap" bila hanya lima bulan terunggah.
- Urutan sumber penghasilan bulanan: (1) kredit berketerangan gaji di mutasi, (2) gaji bersih per bulan dari slip gaji (`readout.fields.net_series`, "YYYY-MM:nominal;..."), (3) total arus masuk rekening. Alasan dan sumber tertulis di kartu.
- Pembaca slip gaji: mengenali "TOTAL PEMBAYARAN KARYAWAN", "Jumlah" pada tanda terima, dan bulan dari "PERIODE : Oktober" (tahun dari halaman lain bila tidak disebut); PDF banyak halaman menyimpan gaji bersih per bulan. Revisi pembaca dinaikkan sehingga slip lama dibaca ulang (belum diverifikasi) atau lewat "Baca ulang semua dokumen".
- Tidak ada perubahan skema database: kategori dan skor tersimpan di data lead terenkripsi, bukan tabel kategori.
