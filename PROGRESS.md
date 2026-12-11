# SIAPKPR V2 progress

Updated 2026-11-10. Implementation extends the existing Next.js and Supabase application.

## Audit completed
- Repository: Next.js 16.4.3, Supabase Auth/Storage/RLS foundations, legacy demo and domain/database tests.
- Postman: strict JSON failed at offset 70704, line 1915. Two literal LF characters inside strings safely escaped; original unchanged; 72 requests preserved. Audit: docs/postman-audit.json. Repaired copy: references/private/SkorPintar_API.repaired.json (gitignored).
- RAC.xlsx read from Downloads, Sheet1 rows 3–17. Weights total 100%. No Excel formulas. Rows 10–15 contain formula placeholders; rows 16–17 blank. Demographic/proxy criteria require manual compliance review before activation. Age 46 and geolocation 10–11 / 20–25 km are gaps, not silently filled.

## Implemented locally
- Authenticated V2 routes, server-only SkorPintar connector, seven-step intake and ten-tab lead detail.
- Tenant-scoped schema, configurable RAC, financial programs, evidence verification, tasks and approval workflows.
- Real-data dashboard, separate V1 demo, encrypted snapshots and durable operation locks.
- Environment token support bound to one SiapKPR organization. Base URL configured to https://api.beta.skorpintar.com; token remains blank for the user's login result.
- Local tests cover calculations, connector fixtures, encryption, SQL tenant isolation, atomic schedules, approvals and reminder deduplication. These do not prove live provider integration.

## Remaining scope and verification
- Supabase migrations deployed and Auth/data access verified live. Provider end-to-end testing remains pending.
- Full score-band editing, program adjustment workflows and operator reconciliation of uncertain provider operations remain incomplete.
- Agent proposals currently use deterministic rules; external LLM behavior and production readiness are not claimed.
- Browser visual verification is pending authorized access to the local preview.

## External blockers
- Supabase URL/publishable/secret keys verified live: Auth health 200 and admin API access successful. Account admin@siapkpr.com created; password sign-in verified. Initial password is stored only in the ignored .env.local file. All eight migrations committed to Supabase; organization_admin membership created. Authenticated reads of organizations/leads/tasks/scoring_versions, V2 rate-limit RPC, private document bucket, and provider organization binding verified live.
- All eight migrations pass local database tests. `npm run db:migrate` applies them transactionally with checksums and creates the initial organization/admin membership without demo seed. Live deployment completed using SUPABASE_DB_URL and the Supabase CA with TLS verification enabled. No demo seed was applied.
- Postman confirms OCR confirmation has no body; correction payload is unspecified. Corrections must be recorded locally and cannot be claimed sent to provider.
- Credit row schema and complete pipeline.next_action enum absent. Preserve actual responses; normalize only with documented/configured mappings.
- No production OCR/BI calls or billable checks have been performed.


## V4 � 11 November 2026

Program V4, transaksi atomik, ledger, DBR, RAC versi baru, milestone dua track, demo A�F, dan SP PDF ditambahkan. Migrasi 202611110001_v4_journey.sql telah diterapkan. Rincian implementasi, pengujian dan blocker produksi: docs/V4_IMPLEMENTATION.md; langkah demo: DEMO_GUIDE.md. Formula SLIK tetap draf, belum ada pengiriman pesan otomatis atau integrasi transfer bank.

## Address verification dummy dan skor geolokasi km
- Layanan dummy, jarak rumah-kantor dan proyek-kantor, skor km berbobot 2%. Lihat docs/ADDRESS-VERIFICATION.md.

## Role Bank BTN dan UI bank
- Role bank_admin, tema BTN, sidebar bank, Riwayat scoring, Peringatan dini, Mutasi harian, Hasil baca dokumen. Lihat docs/BANK-BTN.md.

## Paket pemeriksaan, token, VVIP, pembacaan dokumen (3 Des 2026)
Rincian: docs/BANK-BTN.md, docs/RAC-INDICATORS.md. Migrasi baru `202612040001_check_packages.sql` **belum diterapkan ke Supabase**; jalankan `npm run db:migrate`.

### Selesai
- Bobot 3 Des diterapkan di kode: 14 kriteria, psikometri dibuang, Pola menabung 12,5 (`racWeights`, `statementIndicators`). Aturan tersimpan lama disesuaikan otomatis (`upgradeRules`) di engine dan saat state dibaca API.
- Paket dan token: kolom `leads.check_package`, `token_accounts`, `token_ledger` (immutable), fungsi atomik `token_create_lead`, `token_upgrade_package`, `token_topup` (hanya service role). API `create-draft` (potong sekali), `package-upgrade` (selisih), `package-fields` (validasi server), resource `tokens` dan `package`. Finalisasi ditolak bila isian paket belum lengkap.
- UI: pilihan paket di langkah 1, ringkasan paket di langkah akhir, isian paket, kartu "Paket dan token lead ini" dengan naik paket dan konfirmasi saldo, halaman Token & pemakaian, kolom Paket dan saldo di antrean, menu sidebar bank.
- VVIP: semua nasabah BTN otomatis VVIP. Kriteria, penanda, dan kandidat dihapus. Insight AI tanpa hitungan VVIP.
- Pembacaan dokumen otomatis setelah unggah (KTP dari OCR SkorPintar yang sudah ada, KK/SKK/slip dari teks PDF), konfirmasi petugas wajib sebelum verifikasi, cocok silang nama, tanggal lahir, tanggungan KK.
- Registri indikator satu fungsi per indikator dengan tes tabel (`lib/v4/indicators.ts`).
- `scripts/topup-tokens.mjs` (tambah saldo). `create-bank-admin.mjs` kini juga membaca `SUPABASE_SECRET_KEY` (sebelumnya gagal bila `SUPABASE_SERVICE_ROLE_KEY` kosong).
- Tes: `npx tsx --test tests/*.test.ts` dan `node tests/database.mjs` lulus; typecheck bersih.

### Keputusan kecil yang saya ambil
- Token dipotong saat pengajuan dibuat (`create-draft`), sesuai instruksi. Mockup langkah 8 menulis "Jalankan dan potong 1 token"; teks itu tidak dipakai, langkah akhir hanya menampilkan paket dan total.
- Pemotongan token hanya untuk organisasi yang punya baris di `token_accounts` (Bank BTN). Alur SiapKPR internal tidak berubah.
- Akun token Bank BTN dibuat dengan saldo 0. Tambah saldo hanya lewat skrip pemilik; UI bank tidak punya tombol tambah token.
- Bila draft di SkorPintar gagal setelah token dipotong, token tidak dikembalikan otomatis. Lead tetap tersimpan sebagai draft.
- Form aplikasi saat ini 4 langkah (Upload KTP, Review identitas, BI Checking, Simpan nasabah), bukan 8 langkah seperti mockup. Pilihan paket ada di langkah pertama; isian KYB/OTS dan ringkasan paket ada di langkah "Simpan nasabah" dan di detail lead. Membangun ulang form menjadi 8 langkah belum dikerjakan.
- Format isian paket: NIB 13 digit, NPWP badan 15 atau 16 digit, titik lokasi lintang/bujur, kontak di lokasi nama + nomor HP Indonesia. Isian dienkripsi seperti snapshot lain.
- KTP tidak dikirim ulang ke OCR berbayar saat diunggah di tab Dokumen; dipakai hasil OCR KTP yang sudah ada untuk pihak tersebut.
- Bila provider tidak memberi angka keyakinan, `ocr_confidence` = porsi isian wajib yang terbaca; UI menyebutnya "Isian wajib terbaca", bukan keyakinan OCR.
- Tanggungan dari KK = anggota selain kepala keluarga; kategori profil istri + n anak = n + 1. Beda hasil ditandai "perlu telaah", bukan penolakan.
- Tombol verifikasi dokumen kini juga tampil untuk `bank_admin` (server sudah mengizinkan sebelumnya).
- Tes lama yang masih memakai bobot dan aturan usia sebelum 3 Des diperbarui (usia 46 ke atas = 25, 14 kriteria, Pola menabung 12,5).

### Masih sementara (TODO)
- Harga naik paket = selisih (`upgradePricingProvisional`, badge "sementara"). Menunggu penawaran resmi.
- Nilai celah geolokasi 10-11 km = 75 dan 20-25 km = 50 (`geolocationProvisional`, badge "Nilai sementara").
- Aturan INDICATOR setelah bagian 3.B belum diterima (`pendingIndicatorSections`).

## UI Bank BTN disamakan dengan mockup (3 Des 2026)
Acuan `docs/mockup/*.dc.html`. Screenshot sebelum/sesudah di `docs/ui-check/` (`sebelum-*.png`, `sesudah-*.png`), dibuat dengan `scripts/ui-check.mjs` (login akun BTN, password dari environment). Langkah 2 form (hasil OCR KTP) sengaja tidak di-screenshot karena berisi identitas lengkap.

### Keputusan baru: waktu pemotongan token
Draf gratis. Token dipotong SEKALI saat "Jalankan dan potong N token" di langkah 8, tepat sebelum BI Checking SkorPintar (`bi-check`), atomik dan idempoten (`token_charge_lead`). Gagal pasti (galat provider pasti atau validasi 4xx selain 409) -> token dikembalikan otomatis (`token_refund_lead`, alasan `refund` di buku besar) dan lead bisa dijalankan ulang. Hasil belum pasti -> tidak dikembalikan, perlu rekonsiliasi. Paket bisa diganti gratis selama draf (`package-set`); naik paket (selisih) hanya setelah dijalankan. Migrasi `202612050001_charge_on_run.sql` sudah diterapkan ke Supabase. Draf SkorPintar dan OCR KTP tetap dibuat di langkah 1 karena OCR butuh lead SkorPintar; yang berbayar dan dipotong token adalah pemeriksaan di langkah 8. Tiga lead uji lama (dipotong saat dibuat, model lama) tetap tercatat dipotong.

### Status per halaman
| Halaman | Acuan | Status | Selisih disengaja / catatan |
|---|---|---|---|
| Kerangka (sidebar, header) | BankAntrean, BankDetail | Sama | Grup PENGAJUAN/ANALISA/NASABAH VVIP/ADMIN, lencana, kartu SALDO TOKEN, profil "Analis kredit", Ciutkan menu. Tambahan di ADMIN: "Aturan & pengaturan" dan "Laporan" (bank_admin perlu mengatur RAC). Font Poppins dari Google Fonts, cadangan Inter. |
| Antrean pengajuan | BankAntrean | Sama | Kolom persis mockup. SLA: kosong ("belum ditetapkan") karena batas waktu belum ada. Kelas risiko memakai batas SEMENTARA (>= 80 rendah, >= 60 sedang) dari skala mockup Riwayat, badge "sementara". "Analisa lanjut" selalu 0 (belum ada penanda data). Titik telepon dan perusahaan selalu abu (layanan belum tersambung); lokasi kuning bila verifikasi alamat dummy sudah jalan. |
| Pengajuan baru (8 langkah) | BankForm1Ktp, 4, 7, 8 | Sama | Stepper kiri + kartu Kelengkapan data. Langkah 3–7 menyimpan ke profil V4 yang sama (`enrichment-save`). Langkah 2, 3, 5, 6 tanpa acuan mockup; mengikuti daftar langkah BankForm1Ktp. Tenor (isian bank) belum ada di skema, tidak ditampilkan. Pratinjau kategori RAC di langkah 4 tidak dibuat (ada di tab RAC). |
| Detail lead: ringkasan | BankDetail | Sama untuk bagian 1–7 prompt | Header, grid fakta, tab, paket dan token, alur pemeriksaan, kartu skor, kelompok, kontribusi vs bobot, kemampuan bayar, lokasi, properti, verifikasi. Tidak dibuat: Asisten analis, Rekomendasi SiapKPR, grafik dana masuk/keluar 12 bulan (butuh AI/data yang belum ada). "Tenor maksimum" = "Belum ada aturan". Batas DTI dari `partner_banks.eligibility_rules.max_dbr` (bawaan 35%, belum dikonfirmasi BTN). Skor per kelompok memakai 3 kelompok bobot RAC (rekening koran, SLIK, profil), bukan 5 kelompok mockup yang belum didefinisikan. |
| Detail: Verifikasi, Lokasi, SLIK, Profil keuangan, Skor, RAC, Simulasi, Riwayat | BankVerifikasi … BankRiwayat | Ada selisih | Tab dan urutan sama; isi tab memakai komponen yang sudah ada (bukan tata letak penuh tiap mockup). Tab "Dokumen" ditambahkan (unggah dan hasil baca dokumen). |
| Token & pemakaian | BankToken | Sama | Ditambah baris pengembalian (refund). |
| Daftar VVIP | BankVip (versi baru) | Sama | Semua nasabah, cari dan urut, tanpa kriteria. Pantau ulang berbayar belum ada. |
| Riwayat scoring | BankRiwayat | Sama | Profile Score kosong (belum ada di sistem). Nilai non-resmi ditandai "indikatif". |
| Peringatan dini | BankAlert | Ada selisih | Kartu peringatan dari aturan kelengkapan/skor; pemantauan SLIK berkala dan "tandai selesai" belum ada. |
| Insight AI | BankInsight | Ada selisih | Hitungan dari data; "Tanya Insight AI" belum aktif (keadaan kosong). |
| Audit log | BankAudit | Ada selisih | Halaman organisasi (bukan per lead), tab Tindakan/Token/Pemeriksaan/Data/Perubahan tabel, panel "Versi yang dipakai". |
| Lengkapi dokumen | BankLengkapi | Sama | Daftar kiri, detail dokumen kurang di kanan, tombol ke unggah/lanjutkan draf. |

### Perbaikan lain
- `business_category` di skema profil kini menerima kategori INDICATOR baru (sebelumnya simpan profil dengan kategori baru gagal validasi).
- Lead tanpa state V4 tetap diperiksa terhadap kebijakan dokumen bawaan.

### Belum bisa dicek
- Menjalankan langkah 8 sampai BI Checking nyata (berbayar) dan jalur refund nyata dari provider: diuji di database lokal (PGlite), belum di SkorPintar.
- Draf baru dari nol lewat UI (butuh KTP sintetis dan OCR SkorPintar). Langkah 2–8 dicek memakai lead uji yang ada, tanpa menyimpan.
- Tampilan mobile.

## Design system Bank BTN terpisah (3 Des 2026, lanjutan)
Acuan tambahan: PDF "Mockup SkorPintar Nasabah & Leads" (antrean, token, lengkapi, riwayat, insight, VVIP, peringatan) dan "... 2" (form langkah 1–8). Rincian: `docs/BANK-DESIGN-SYSTEM.md`.
- UI bank kini memakai design system sendiri: token `app/bank-ds.css` (prefiks `bk-`) dan komponen global `components/bank/ui.tsx`. Kerangka bank (`BankFrame`) menggantikan sidebar/topbar lama untuk `bank_admin`.
- Tidak ada lagi komponen lama SiapKPR di halaman bank: form, detail lead (semua 10 tab), paket/token, dokumen, dan halaman lain ditulis ulang dengan komponen design system. `v4Request` dan `eventName` dipindah ke `lib/v4/` supaya halaman bank tidak mengimpor berkas komponen lama. CSS bank lama di `btn-theme.css` dan `components/v4/bank-views.tsx` dihapus.
- Form mengikuti PDF: langkah 2 (pratinjau foto KTP, isian OCR dengan petunjuk bobot, ajukan koreksi identitas sebagai catatan), langkah 3 (HP utama/lain, jarak menit, jejak digital, alamat sama dengan KTP), langkah 4 (pratinjau kategori RAC), langkah 5 (data, KTP, dan kontak pasangan), langkah 6 (pemilik rekening, unggah per bulan, dokumen pendukung, angka bulanan), langkah 7 (tenor, cicilan usulan, tabel fasilitas dengan proyeksi lunas, ambang internal). Skema profil ditambah `phone_alt`, `domicile_same_as_ktp`, `property.tenor_years`, `installment`, `payoff`, `reference_threshold`.
- Peringatan dini: tingkat Tinggi/Sedang/Info (Kol > 1 dari SLIK = Tinggi) dan "Tandai selesai" disimpan sebagai catatan lead (`note-add`, tercatat di audit).
- Detail lead: tab SLIK (tabel fasilitas dari snapshot), Profil keuangan (ringkasan + tautan ubah ke langkah form), Skor (14 indikator + hitung ulang), RAC (kerangka aturan), Simulasi (anuitas, tidak disimpan), Riwayat (aktivitas + catatan), Dokumen (unggah, hasil baca, konfirmasi, verifikasi).
- Belum ada data (ditampilkan kosong, bukan karangan): SLA, Profile Score, tier/baki VVIP, saran RM, pantau ulang, Tanya Insight AI, validasi HP/perusahaan, tenor maksimum.

## Pemeriksaan menyeluruh dan integrasi layanan verifikasi (3 Des 2026)
Rincian layanan: `docs/VENDOR-VERIFICATION.md`.

### Permintaan langsung pemilik
- OCR KTP: panel proses berjalan (pemutar, langkah, detik berjalan) saat draf dibuat, foto diunggah, OCR SkorPintar membaca, hasil diambil. Juga untuk KTP pasangan.
- Langkah 6: bagian "Angka dari dokumen yang ditinjau" (isian bulanan) dihapus; angka diisi dari hasil dokumen nanti.
- Langkah 8 dan Detail > Verifikasi data: status layanan kini nyata (selesai, berjalan, menunggu, belum tersambung, gagal, belum pasti), bukan teks tetap.

### A. Tes otomatis (semua bersih)
- Unit: 191 tes (`npx tsx --test tests/*.test.ts`). Baru: `tests/vendor.test.ts` (tanda tangan sesuai contoh dokumen, token single flight dan pembaruan 60 detik, IAM_FAILED sekali, PAY tidak diulang, Retry-After, jaringan putus = belum pasti, kunci tidak bocor, normalisasi +628, mode dummy, status layanan, nama vendor tidak tampil), batas jarak 9 dan 41 km, NIK tidak tampil utuh di data antrean/riwayat.
- Database (PGlite): baru saldo cukup untuk satu dengan dua pengajuan bersamaan (hanya satu terpotong), `vendor_checks` satu hasil aktif per masukan, hasil dipakai ulang, RLS per organisasi, tulis hanya service role. Tes token sebelumnya tetap: draf gratis, potong sekali saat dijalankan, idempoten, refund, naik paket selisih, turun ditolak.
- Typecheck bersih.

### A2. Uji browser (mode dummy)
Screenshot `docs/ui-check/uji-menyeluruh/` pada lebar 1440, 1024, 390, tanpa galat konsol. Nama nasabah sungguhan disamarkan otomatis oleh `scripts/ui-check.mjs` ("Nasabah Contoh N"); langkah 2 (hasil OCR) tidak di-screenshot.
TIDAK dikerjakan: membuat 4 lead sintetis lewat form sampai BI Checking. Alasannya, alur itu membuat draf nyata di SkorPintar, mengirim foto ke OCR, dan menjalankan BI Checking berbayar; NIK sintetis juga bisa saja milik orang sungguhan. Perlu keputusan pemilik dan foto KTP sintetis.

### A3. Temuan
| Halaman | Masalah | Tingkat | Status |
|---|---|---|---|
| Detail lead (1024 px) | Kartu bertingkat meluber di kolom sempit | Sedang | Diperbaiki (tata letak satu kolom di bawah 1280 px) |
| Screenshot uji | Nama nasabah sungguhan (uji pemilik dengan KTP asli) tampil di screenshot | Kritis (privasi) | Diperbaiki: screenshot lama dihapus, skrip menyamarkan nama dan 16 digit |
| Form langkah 1 | OCR tampak macet (hanya teks) | Sedang | Diperbaiki (panel proses) |
| Form langkah 6 | Isian bulanan diminta sebelum hasil dokumen ada | Sedang | Dihapus |
| Langkah 8 / Detail | Status layanan verifikasi berupa teks tetap | Sedang | Diganti status nyata |
| Antrean (390 px) | Tabel baris lebar perlu geser horizontal | Rendah | Diterima (tabel bisa digeser) |
| Semua UI | Teks "Advance AI" | Kritis bila ada | Tidak ditemukan |
| Nilai sementara | Kelas risiko, DTI 35%, celah geolokasi, harga naik paket, ambang multiplatform | — | Badge "sementara" ada |

### B. Layanan verifikasi
- Fondasi `lib/v4/vendor/advance.ts`: env `ADVANCE_MODE` (bawaan dummy), `ADVANCE_ACCESS_KEY`, `ADVANCE_SECRET_KEY`, `ADVANCE_API_BASE`; token per dokumen vendor (dicek dari dokumen publik, cocok dengan contoh tanda tangan); status dari bodi; `transactionId` dan `pricingStrategy` disimpan.
- Multiplatform detection v11: terpasang (dummy; siap live). Syarat NIK terkonfirmasi, pemeriksaan sudah dijalankan, persetujuan berlaku. Tidak masuk skor RAC. Pemetaan fitur GD_X dan ambang (7 hari > 3, 30 hari > 5) SEMENTARA.
- Validasi nomor HP: hanya cek format lokal; endpoint tidak ada di dokumen publik. Menunggu dokumen endpoint dari pemilik.
- Profil perusahaan (KYB): belum tersambung; dukungan Indonesia tidak dinyatakan eksplisit di dokumen Business Registry.
- Verifikasi alamat: tetap dummy; dokumen publik tidak memuat produk alamat/geokode Indonesia. Pemilik menyebut produk alamat sudah ada: kirim halaman dokumen endpoint-nya (path, field, contoh respons) untuk diimplementasikan di `AddressProvider`.
- Migrasi `202612060001_vendor_checks.sql` sudah diterapkan.
- Biaya vendor per layanan: tersimpan di `vendor_checks.pricing`; tidak ditampilkan ke peran bank.

### Langkah manual pemilik
1. Isi `ADVANCE_ACCESS_KEY`, `ADVANCE_SECRET_KEY` dan set `ADVANCE_MODE=live` di environment server, lalu restart `npm run dev`.
2. Uji asap berbayar: `ADVANCE_ACCESS_KEY=... ADVANCE_SECRET_KEY=... node scripts/vendor-smoke.mjs --ya`.
3. Ulangi uji di browser: Detail lead > Verifikasi data > Jalankan pemeriksaan (lead dengan NIK terkonfirmasi dan sudah dijalankan).
4. Kirim dokumen endpoint verifikasi alamat dan validasi nomor HP bila tersedia.

## Unggah banyak bulan, verifikasi alamat otomatis, status koneksi (3 Des 2026)
- Rekening koran dan slip gaji: pilih "Satu file per bulan" atau "Satu file banyak bulan" (rentang dari–sampai, maks 12 bulan). Disimpan sebagai satu dokumen dengan `periods`; kekurangan dokumen menghitung semua bulan di dalamnya.
- Verifikasi alamat berjalan otomatis setiap profil disimpan (rumah, kantor, proyek), bukan hanya saat diajukan. Tab Lokasi mengikuti mockup BankLokasi: jarak, pita RAC, skor dan kontribusi geolokasi (2%), skema posisi, validasi alamat. Kecocokan pola lokasi perangkat (persentase, hari terdeteksi, jam dominan) menunggu layanan alamat nyata (dokumen endpoint belum diterima).
- Status koneksi layanan verifikasi tampil di langkah 8 dan Detail (tersambung/mode contoh); kartu Multiplatform detection juga di Ringkasan sehingga hasil langsung terlihat setelah dijalankan.
- Server saat dicek masih melaporkan mode contoh: pastikan `ADVANCE_MODE=live`, kedua kunci terisi, lalu restart `npm run dev`.

## Verifikasi alamat dengan peta OpenStreetMap dan tata letak wizard baru (3 Des 2026)
- Verifikasi alamat tersambung (dummy; siap live) sesuai dokumen vendor: nomor HP + latitude/longitude, hasil pita jarak A–G untuk rumah dan kantor. Titik diambil dari peta OpenStreetMap: domisili sama dengan KTP otomatis dicari dari alamat KTP; kantor dicari/dipilih di peta. Tab Lokasi menampilkan pita per titik, jarak, skor geolokasi. Rincian: `docs/VENDOR-VERIFICATION.md`.
- Keputusan: geokode lewat proksi server (bukan langsung dari browser) agar kebijakan Nominatim dipatuhi (1 permintaan/detik, cache, User-Agent umum); alamat yang dicari dikirim ke OpenStreetMap sesuai permintaan pemilik. Peta tanpa pustaka tambahan (ubin OSM).
- Wizard (prompt `docs/PROMPT-WIZARD-LAYOUT.md`): stepper horizontal di atas (tautan per langkah, `aria-current="step"`, centang hijau, nama hanya di langkah aktif), kelengkapan data di kanan, konten lebar penuh (isian 2–3 kolom), 4 kartu paket satu baris, persetujuan dan unggah KTP berdampingan, satu bilah aksi lengket di bawah (Kembali/Batal, Simpan draf | ringkasan token yang ikut berubah | tombol maju), kotak total token terpisah dihapus, langkah 8 dua kolom dengan kartu "Paket dan token" lengket, teks KYB langkah 4 diganti. Logika paket, token, validasi tidak berubah. Screenshot `docs/ui-check/wizard/` (sebelum/sesudah).

## Agen pendamping (Jennie), Fase 1 selesai lokal, belum di-deploy (10 Des 2026)
- Satu siklus nasabah (`lib/v4/companion/lifecycle.ts`), `nextActions` menggantikan penggabungan jadwal di `plan()` dengan hasil identik (tes pembanding).
- Halaman **Agen pendamping** menggantikan Agen AI dan Pusat otomasi (6 tab); kartu Pagar pengaman dan Batas laju digabung di tab Pengaturan.
- Playbook: tiga pembungkus disembunyikan, `tagih_dokumen` digabung dengan `onboarding` di tampilan. Tidak ada perubahan admin tersimpan yang perlu dibawa (dicek di produksi).
- **Perubahan perilaku yang perlu persetujuan sebelum deploy:** penagihan dokumen kini juga untuk nasabah tahap berjalan dan program draf. Lihat `docs/AGEN-WA.md`.
- Registri agen `lib/agents/registry.ts`; `analis_kredit` terdaftar, belum aktif.
- Belum ada: pembaca dokumen (Fase 2), percakapan berbasis alat (Fase 3), Prospek (3B), nasabah eksisting (3C), persona Jennie (3D), siklus surat dan SLIK berkala (4 dan 5), metrik (6).
- Pengujian: 514 tes lulus, `tests/database.mjs` lulus, typecheck dan build bersih.

## Agen pendamping, Fase 2 selesai lokal, belum di-deploy (10 Des 2026)
- Router dokumen: jenis, pemilik, dan periode dari isi berkas (PDF teks, OCR foto dan PDF pindaian). Satu PDF banyak bulan menjadi banyak periode.
- Keputusan menurut ambang: simpan otomatis, satu pertanyaan pilihan ke nasabah, atau antrean **Dokumen masuk**. Masalah umum (ganda, bersandi, foto rekening koran, periode salah, halaman terpotong, bukan milik nasabah) dijawab otomatis.
- Verifikasi tetap petugas; dokumen disimpan `uploaded` dengan riwayat alasan. Pilihan admin yang berbeda dari dugaan dicatat untuk metrik akurasi (Fase 6).
- Petugas yang mengunggah di tab Dokumen mendapat isian otomatis dari isi berkas.
- Model eksternal untuk jenis dokumen bawaan **mati** (sakelar `docAi`); teks yang dikirim sudah disamarkan.
- **Perlu keputusan pemilik sebelum deploy:** perilaku baru berkas tidak dikenali (antrean Dokumen masuk menggantikan eskalasi umum) dan izin agen menyimpan dokumen. Kuota dan model eksternal (keputusan 3) belum dijawab.

## Agen pendamping, Fase 3 selesai lokal, belum di-deploy (10 Des 2026)
- Percakapan Jennie dengan alat (Claude, API Messages dengan tool use): sembilan alat baca, dua alat catatan, jawaban divalidasi (angka dari hasil alat, tanpa nomor sensitif, kreditur, Kol, tautan, janji KPR, atau klaim manusia). Maksimal 4 putaran.
- **Bawaan mati** (`convAi`). Mati, tanpa kunci, atau penyedia non-Anthropic: templat lama utuh. Gagal validasi dua kali: templat lama.
- Keluhan, keringanan, STOP, nomor bersama, berkas, bukti bayar, dan surat tidak pernah ke model. Mode bayangan mencatat jawaban model di Jejak agen tanpa mengirim.
- Registri agen kini ditegakkan saat alat dijalankan.
- **Belum ada:** basis pengetahuan (Fase 3B), batas biaya model per hari, persona dan balasan natural (3D). Biaya: satu pesan bisa memakai sampai 4 panggilan model.
- Menunggu keputusan pemilik: model eksternal untuk percakapan nasabah, kuota biaya, dan ambang gerbang bayangan ke normal.

## Basis pengetahuan (bagian Fase 3B), selesai lokal (11 Des 2026)
- Versi draf/disetujui/diganti, impor markdown, butir manual, ambil dari situs (draf), persetujuan admin, konflik menahan persetujuan. `cari_pengetahuan` kini memakai versi disetujui.
- Migrasi `202612140001_agent_knowledge.sql` **belum diterapkan ke production** (perlu izin).
- **Belum:** menu Prospek dan alurnya. Menunggu: teks legal pembuka dan persetujuan SLIK lewat KTP, pagar biaya BI Checking, transport pesan pertama, file `docs/knowledge/siapkpr-web.md`.

## Nasabah eksisting, Fase 3C selesai lokal, belum di-deploy (11 Des 2026)
- **Pergeseran keputusan 8 Des ("nomor dari data otomatis opt-in"):** nomor yang diisi lewat tab baru **Nomor nasabah** tidak lagi opt-in. Kontaknya berstatus *pembukaan*; nasabah menerima pesan pembukaan tanpa data pribadi, lalu mengonfirmasi identitas dengan tanggal lahir. Nomor yang diisi di tempat lain (profil, formulir) tetap otomatis opt-in seperti sebelumnya (`syncContacts` tidak diubah).
- Tanggal lahir cocok: opt-in dicatat. Salah sekali: diminta ulang. Salah dua kali atau "salah nomor/bukan saya": nomor ditandai salah, dihentikan, admin diberi tugas. Tanggal lahir tidak ada di data: konfirmasi manual admin. STOP selalu dihormati.
- Pesan pembukaan **ditahan** sampai gelombang dilepas (ukuran per hari, bawaan 20; program dan persetujuan BI aktif didahulukan). **Gelombang tidak bisa dilepas sebelum pengaturan "teks pembukaan disetujui legal" dicentang (bawaan mati).**
- Tidak dibalas: tindak lanjut H+2 dan H+5, lalu tugas telepon admin H+8. Impor CSV hanya id dan nomor (pratinjau dulu). Kartu "Rencana agen" per nasabah dari `diagnose` (apa yang kurang, langkah berikutnya).
- **Belum:** varian pesan berbasis hasil (bandit), irama melambat per nasabah, analitik "kekurangan paling menghambat" (butuh data kirim yang belum ada). Teks pembukaan menunggu legal.

## Jennie, Fase 3D bagian pertama selesai lokal, belum di-deploy (11 Des 2026)
- **Jam layanan:** balasan atas pesan nasabah (dan pesan admin) kini keluar 24 jam; jam tenang hanya menahan pesan proaktif. Mode simulasi dan bayangan mengabaikan jam tenang. API menolak jam tenang kosong di mode normal.
- **Kejujuran (tidak lewat model, tidak bisa dimatikan):** "ini bot?" dijawab asisten digital; "minta orang" memicu takeover, tugas admin, dan balasan pemberitahuan. Validator jawaban menolak klaim pengalaman pribadi (`persona.ts`).
- **Belum dikerjakan di 3D:** ingatan per nasabah (butuh tabel dan enkripsi, migrasi baru), otonomi bertingkat dengan naik-turun otomatis (butuh metrik Fase 6), variasi pembuka dan pemecahan gelembung dengan indikator mengetik (butuh dukungan transport), suara/gambar, editor persona berversi di tab Aturan, set evaluasi 50 percakapan. Nama "Jennie" sudah ada di templat pembukaan; templat pengingat lama masih "Halo {nama}".

## Jennie, Fase 3D bagian kedua selesai lokal, belum di-deploy (11 Des 2026)
- **Bentuk pesan:** pesan panjang dipecah jadi paling banyak 3 gelembung dengan indikator "sedang mengetik" (hanya transport Baileys; sakelar `humanize`, bawaan nyala); pembuka "Halo {nama}" divariasikan dan tidak sama dengan 3 pesan keluar terakhir. Simulasi dan mock tidak dipecah.
- **Pesan suara:** dibalas sopan meminta teks dan admin diberi tugas. Belum ada transkripsi (menunggu pilihan layanan oleh pemilik).
- **Ingatan per nasabah** (`memory.ts`): nama panggilan, tanggal gajian, jam disukai, janji, kanal, kendala. Hal sensitif tidak disimpan (hanya "menyebut kendala pribadi"). Dilihat, ditambah, dan dihapus admin di percakapan. Masuk prompt model sebagai konteks, bukan sumber angka. **Migrasi `202612150001_agent_memory.sql` belum diterapkan ke production**; tanpa tabel itu ingatan mati diam-diam dan tidak mengganggu balasan. Isi dienkripsi dengan kunci integrasi yang sudah ada.
- **Persona berversi** di tab Aturan (draf, setujui, versi); ditolak bila meminta mengaku manusia atau melonggarkan aturan angka.
- **Otonomi bertingkat** (`autonomy.ts`): level 0-3 per kemampuan, naik/turun otomatis sekali sehari menurut aturan prompt, batas maksimum per kemampuan, kunci pemilik, audit sampel 10%/2% dengan tinjauan admin, tampil di Kinerja. **Belum menahan pesan** (keputusan 10 Des: tanpa antrean persetujuan); bertindak sebagai pencatat, pemberi tahu, dan sampel audit.
- **Evaluasi gaya:** 50 percakapan sintetis dengan rubrik, baseline di `docs/ui-check/jennie-eval/baseline.md` (jalur aturan; belum dijalankan dengan model karena `convAi` mati).
- **Belum:** pengingat ke-2/ke-3 yang merujuk pengingat sebelumnya, status "dibaca", templat pengingat lama belum memakai perkenalan Jennie.

## Jennie, sisa Fase 3D tuntas lokal (11 Des 2026)
- Perkenalan 'saya Jennie, asisten digital SiapKPR' pada pesan pertama ke tiap nomor (semua templat lama, tanpa mengubah templat). Pengingat setoran, tugas, dan surat berikutnya untuk hal yang sama merujuk pesan sebelumnya ('sebagai tindak lanjut pesan saya kemarin').
- Status dibaca: worker menandai pesan nasabah dibaca setelah diproses (hanya nomor nasabah; Baileys).
- Level otonomi kini menahan pesan: level 0 = disusun saja, level 1 = menunggu klik admin, tetapi hanya setelah level diturunkan otomatis atau dikunci pemilik. Level awal tidak mengubah perilaku, jadi keputusan 10 Des (tanpa antrean persetujuan) tetap berlaku secara bawaan.
- Migrasi 202612150001_agent_memory.sql masih menunggu izin penerapan ke production.

## Keringanan dalam batas kebijakan, penutup Fase 3D (11 Des 2026)
- Admin menetapkan kebijakan di tab Aturan (nyala/mati, geser paling lama 1-14 hari, sekali per program). Bawaan MATI.
- Nasabah minta keringanan: bila ada setoran terdekat yang bisa digeser dalam batas, Jennie menawarkan; nasabah menjawab ya; usulan masuk ke admin (level 1, tidak disetujui otomatis); admin setuju lalu mesin V4 menjalankan aksi baru schedule-shift (hanya menggeser tanggal jatuh tempo; nominal, alokasi, skor tidak berubah; ditolak bila sudah dibayar atau melewati jatuh tempo berikutnya) dan nasabah diberi tahu. Di luar batas atau kebijakan mati: diserahkan ke admin seperti sebelumnya.
- Ingatan: tanggal gajian yang disebut nasabah dipakai menjadwalkan pengingat bayar (bila smartSend nyala).

## Fase 4: siklus program dari surat sampai bayar (11 Des 2026)
- **Surat otomatis:** setelah "Simpan rencana" Save to Own, SP dibuat dan PDF-nya digenerate otomatis (nomor surat, isian dari data nasabah). Admin tinggal "Periksa isi surat" lalu **Setujui dan kirim** (menandai isi sudah ditinjau + meminta tanda tangan). Gerbang legal template, review isi, dan verifikasi tetap di mesin V4. Pengiriman PDF, follow up H+2/H+5, eskalasi H+9, dan penerimaan surat bertanda tangan sudah ada di `journey.ts` dan tidak diubah.
- **Hari ini:** kartu "Surat menunggu Anda" (`lib/v4/companion/letters.ts`): surat yang perlu diperiksa dan surat bertanda tangan yang perlu diverifikasi.
- **Tagihan utang per milestone:** H-7, H-3, dan hari H (`sto_debt_due`, `sto_debt_h3`, `sto_debt_h0`), menyebut pinjaman menurut nomor di SP, tanpa nama kreditur atau nominal.
- **Resume PDF bulanan:** `lib/v4/agent/resume-pdf.ts`, satu halaman, terlampir pada pesan resume bulanan di `summaryDay`. Nomor panjang disamarkan; tugas pelunasan disebut menurut SP (tanpa nama kreditur, Kol). Admin bisa mengunduh dengan `GET /api/automation?resource=resume&lead_id=`. Gagal dibuat: pesan teks tetap terkirim.
- **Sisa Fase 4 (selesai, 11 Des 2026):**
  - **Draf surat untuk program lain:** aktivasi Save to Own lama atau pelunasan utang di Journey menyiapkan draf surat (create + PDF) otomatis. Bila isian sumber belum lengkap (mis. pekerjaan, penghasilan) pesannya ditampilkan dan draf dibuat manual seperti dulu. Tombol "Setujui dan kirim" baru ada di kartu SP Save to Own terpadu; untuk jenis lain pemeriksaan dan permintaan tanda tangan tetap lewat panel Pernyataan & Persetujuan. Template legal yang belum disetujui tetap menahan permintaan tanda tangan.
  - **Nada pengingat setoran:** `payerTone` membaca setoran terverifikasi. Dua setoran tepat waktu: nada apresiasi (`*_tepat`). Dua atau lebih terlambat: nada membantu, mengajak kabar lebih awal (`*_bantu`). Selain itu templat biasa. Berlaku untuk H-3 dan hari H (Save to Own dan Save to Own terpadu). Kalimat yang disusun model tetap menunggu keputusan `convAi`.
  - **Bukti lunas:** foto atau PDF dengan keterangan "lunas/pelunasan" dari nasabah yang masih punya tugas pelunasan terbuka disimpan (kategori payoff-proof), admin mendapat tugas "Konfirmasi kreditur", dan nasabah dibalas bahwa tim akan mengonfirmasi. Status utang tidak berubah sampai admin atau SLIK (Fase 5) mengonfirmasi.

## Fase 5: SLIK berkala dan kelulusan (11 Des 2026)
- **Migrasi `202612140001_agent_knowledge.sql` diterapkan ke produksi** (11 Des 2026, atas persetujuan pemilik; hanya file itu, tercatat di siapkpr_deploy.migrations). Tabel `agent_knowledge` terkonfirmasi ada.
- **Hasil SLIK baru** (`lib/v4/companion/slik.ts`, `slik-cycle.ts`, dipanggil di `plan()`): agen membaca dua snapshot `credits-borrower` terakhir, membandingkan fasilitas target program (lunas), dan mendeteksi fasilitas baru. Admin mendapat tugas (fasilitas baru = eskalasi); nasabah mendapat ringkasan seperti "1 dari 2 pinjaman yang perlu diselesaikan sudah tercatat lunas di SLIK per 20 Jan 2027", tanpa kreditur, nominal, atau Kol. Idempoten per tanggal hasil.
- **Usulan BI Checking ulang** (berbayar, hanya diusulkan ke admin): pemicu bukti lunas dari nasabah yang belum diperiksa sesudahnya, 30 hari terakhir program, dan sebelum menuju lulus. Syarat persetujuan masih berlaku dan minimal 30 hari sejak pemeriksaan terakhir; bila tidak terpenuhi usulan ditunda dengan alasannya. **Agen tidak memanggil BI Checking**; admin menjalankannya lewat Cek SLIK.
- **Kriteria lulus** (`graduation()`): tugas milestone, target DP, pinjaman target lunas di SLIK terbaru, tanpa fasilitas baru, dokumen dan surat beres, skor dihitung ulang setelah SLIK terakhir; tiap butir dengan bukti. Kartu "Menuju lulus" di Hari ini menampilkannya, dengan tombol **Konfirmasi lulus** (ditolak server bila kriteria belum terpenuhi), tautan paket kesiapan dan resume akhir. Konfirmasi menyimpan `graduated`, mengirim ucapan tanpa janji persetujuan KPR, lalu pesan otomatis berhenti.
- **Belum dikerjakan:** (1) kuota BI Checking per organisasi dan pemeriksaan otomatis oleh agen (perlu keputusan pemilik karena berbayar); (2) menandai tugas "update SLIK/konfirmasi kreditur" selesai otomatis: konfirmasi kreditur tetap aksi admin di mesin V4, agen hanya membuat tugasnya; (3) belum dicoba di browser.

## Pemeriksaan BI Checking otomatis oleh agen (11 Des 2026, keputusan pemilik)
Pemilik memutuskan: agen meminta KTP, nasabah mengirim, lalu BI Checking berjalan otomatis. Dibangun dengan pagar karena berbayar dan menyangkut persetujuan:
- **Satu jalur kode:** langkah upload KTP, OCR, BI Checking (potong token, refund, otorisasi ulang) dipindah dari `app/api/v2/route.ts` ke `lib/v2/intake.ts` tanpa mengubah perilaku, dipakai route admin dan agen (`lib/v4/agent/bi-runner.ts`, atas nama `WA_AGENT_USER_ID`). Persetujuan nasabah diperiksa di dalam jalur itu untuk semua pemanggil.
- **Dua sakelar, keduanya MATI bawaan (tab Pengaturan, "KTP dan BI Checking otomatis"):** `slikNoticeApproved` (teks pemberitahuan disetujui legal; tanpa ini seluruh jalur KTP tidak berjalan) dan `autoBi.enabled` dengan batas harian dan bulanan. Sakelar BI mati: agen menyiapkan semuanya lalu menunggu satu klik "Jalankan BI Checking" di Hari ini.
- **Persetujuan:** KTP yang tiba SETELAH pemberitahuan terkirim dicatat sebagai persetujuan (snapshot bukti: hash dan id pemberitahuan, id pesan KTP, kedua waktu, hash nomor; baris `customer_consents`, berlaku 180 hari). KTP sebelum pemberitahuan disimpan dan tidak diproses; nasabah diminta mengirim ulang atau membalas LANJUT.
- **Alur:** pemberitahuan, KTP, OCR, nasabah mengonfirmasi nama, tanggal lahir, dan 4 digit akhir NIK (balas YA; koreksi masuk admin, tidak ditebak), konfirmasi OCR, pagar biaya, BI Checking, hasil kredit disimpan sebagai snapshot untuk perbandingan Fase 5. Tidak berjalan di dalam `handleInbound`; langkah berbayar hanya di `plan()` dengan kunci permintaan yang disimpan sehingga pengulangan setelah crash memakai kunci yang sama.
- **Pagar (`lib/v4/companion/bi-flow.ts`):** satu pemeriksaan per nasabah per 30 hari (menghitung yang sedang diproses dan belum pasti), batas harian dan bulanan organisasi, saldo token (pagar yang sudah ada). Hasil belum pasti tidak pernah diulang otomatis dan dieskalasi untuk rekonsiliasi; gagal pasti memakai refund yang ada.
- **Cek ulang Fase 5:** bila sakelar nyala dan pagar lolos, usulan dijalankan otomatis (tanpa meminta KTP lagi, memakai OCR terkonfirmasi); selain itu menjadi usulan satu klik.
- **Belum / batasan:** (1) tidak ada pengujian terhadap SkorPintar nyata: tes memakai pelaksana tiruan; uji pertama harus diawasi dengan satu lead uji. (2) Hanya untuk lead yang sudah punya draf SkorPintar; membuat draf lead dari nomor saja (menu Prospek 3B) belum ada. (3) Aturan "satu pemeriksaan per NIK per 30 hari lintas lead" belum ada (hanya per lead); SkorPintar sendiri menolak NIK ganda. (4) Pesan hasil SLIK untuk prospek (jalur yang disarankan, `recommendPath`) belum ada; setelah selesai admin dan Fase 5 yang melanjutkan. (5) Teks pemberitahuan bawaan sementara dan harus ditinjau legal sebelum sakelar dinyalakan. (6) Pelaksana memakai nama bidang OCR `name`/`nama` dan `date_of_birth`/`tanggal_lahir`; perlu dicek pada respons nyata.
- **Jadwal BI Checking selama program (11 Des 2026, keputusan pemilik):** program dimulai sejak BI Checking pertama; nasabah diperiksa ulang sekali per bulan program, sebanyak lama program (3 bulan = 3 pemeriksaan ulang, di tanggal yang sama tiap bulan; tanggal 31 dijepit ke akhir bulan). Total dibatasi sebanyak bulan program, jadi biaya pasti; pengakuan lunas dari nasabah memakai salah satu jatah itu. Yang tertinggal diproses satu per satu. Jarak minimal antarpemeriksaan diubah dari 30 menjadi 28 hari supaya jadwal bulanan di bulan Februari tidak terhalang. Pelaksanaan tetap lewat pagar yang sama: sakelar otomatis mati = usulan satu klik di Hari ini; satu usulan per jatah ke-k (`slik-recheck:<lead>:<k>`). Jangkar dibaca dari seluruh hasil BI Checking nasabah (`store.slikTimes`).
- **Penutup Fase 5 (11 Des 2026):** tugas "update SLIK" tidak ada sebagai butir checklist di model data (di Save to Own terpadu, tugas pelunasan selesai otomatis hanya setelah `creditor-confirm`, tugas akun/kustom dicentang admin). Jadi yang dikerjakan: tugas admin dari hasil SLIK sekarang menyebut pinjaman mana yang lunas di SLIK dan menunjuk ke Konfirmasi lunas dengan SLIK sebagai bukti. Konfirmasi tetap aksi admin karena mengubah masukan RAC.
- **Pemeriksaan ulang Fase 5 (11 Des 2026):** ditambah perbandingan Kol (memburuk/membaik) untuk admin saja (eskalasi "Kol memburuk di SLIK"), tidak masuk pesan nasabah; nasabah yang sudah lulus tidak lagi muncul di daftar pesan terjadwal dan diagnosisnya menunjukkan tahap Lulus.

## Fase 6: ukuran keberhasilan dan catatan per nasabah (11 Des 2026)
- `lib/v4/companion/metrics.ts`: `computeMetrics` menghitung dokumen tanpa admin, kesesuaian saran, jawaban lolos validator pertama, setoran tepat waktu sebelum dan sesudah pesan agen pertama, median hari surat sampai tertanda, tingkat lulus, dan status gerbang mode (pemetaan 95%, jawaban 90%, 14 hari bayangan, sampel minimal 20). Nilai tanpa data bernilai null, tidak dikarang.
- `lib/v4/companion/notes.ts`: `customerNote` membuat catatan per nasabah dari data (nada bayar, kecepatan balas, dokumen kurang, ringkasan SLIK, peringatan dini) dengan satu tindakan berprioritas dan narasi deterministik tanpa nama kreditur atau nominal.
- Route `GET /api/agent?resource=performance`; kartu `PerformanceCards` di tab Kinerja.
- Belum terukur karena datanya belum dicatat: corong prospek, biaya model per nasabah, waktu dokumen sampai terpetakan, waktu sampai lulus. Gerbang mode hanya tampil, belum menegakkan. Narasi mingguan oleh model menunggu convAi.
- Tes: `tests/companion-metrics.test.ts` (5). Total 734 lulus.

## Fase 3B: menu Prospek, bagian pertama (11 Des 2026)
- Migrasi lokal `202612160001_agent_prospect.sql` (tabel `agent_prospect`, isi terenkripsi). Diterapkan ke produksi 11 Des 2026 atas persetujuan pemilik.
- Prospek = satu lead lokal (proyek dan perusahaan dari lead terbaru organisasi, belum ada panggilan ke SkorPintar) + kontak berstatus menunggu persetujuan + catatan di `lib/v4/companion/prospect.ts`.
- Pendaftaran: centang "pemilik nomor sudah memberi nomor" dan sumber wajib; duplikat, nomor tidak sah, nomor sudah terdaftar, dan nomor pernah STOP ditolak dengan alasan.
- Pesan pertama (templat `prospect_opening`, menyebut sumber) ditahan sampai pemilik menyalakan `prospectApproved` (legal, bawaan mati), dilepas paling banyak `coldPerDay` per hari. Balas YA membuka percakapan; tanpa balasan tindak lanjut H+1 dan H+3, H+4 tercatat tidak merespons; menolak atau STOP menghentikan.
- KTP baru diminta setelah prospek membalas sesudah setuju (konsultasi awal dulu).
- `recommend.ts`: `recommendPath` deterministik (Kol 3-5 aktif lalu pelunasan, riwayat tipis lalu menabung, ingin segera dan mampu lalu sewa, selain itu tim). Ambang riwayat tipis 12 bulan, sementara. `prospect-slik.ts` mengirim hasil SLIK pertama tanpa nominal, kreditur, atau Kol.
- Tab Prospek di Agen pendamping: corong, tabel (Ambil alih, Jeda, Hentikan), pendaftaran tempel atau CSV, peringatan risiko pemblokiran Baileys. Corong prospek masuk ke tab Kinerja.
- Draf SkorPintar prospek: `ensureDraft` (lib/v2/intake.ts) membuat draf gratis saat KTP pertama diterima, idempoten lewat `draftKey`; nama lead sementara diganti nama KTP yang sudah dikonfirmasi nasabah. Dites dengan database dan klien tiruan (`tests/prospect-draft.test.ts`); belum pernah dijalankan ke SkorPintar sungguhan. Paket pemeriksaan (`check_package`) tidak diisi untuk prospek: bila organisasi memakai akun token, BI Checking akan gagal dengan pesan jelas dan masuk eskalasi.
- **Belum dikerjakan di 3B:** pengisian data lewat obrolan dan pemetaan 14 indikator, pesan lokasi dan koordinat proyek, surat otomatis dari prospek, simulator ujung ke ujung, jalur Cloud API, ambang di tab Aturan, biaya token per prospek, satu BI per NIK lintas lead.
- Tes: `tests/companion-prospect.test.ts` (8). Total 742 lulus.

## Fase 3B: melengkapi profil lewat obrolan (11 Des 2026)
- `lib/v4/companion/profile-chat.ts`: setelah SLIK prospek selesai, Jennie bertanya satu per satu: pendidikan, status pernikahan, tanggungan, status pekerjaan, bidang usaha, lama bekerja, nama perusahaan, alamat kantor, gaji. Jawaban dipetakan deterministik ke nilai skema profil (kategori INDICATOR yang sama dengan wizard); tak terbaca ditanya ulang dengan pilihan bernomor, 3 kali gagal dilewati dan masuk admin; "bidang tidak cocok" masuk admin, tidak ditebak.
- Disimpan sebagai DRAF lewat `enrichment-save`, hanya mengisi isian yang masih kosong, tidak menyentuh profil yang sudah diajukan. **`enrichment-save` ditambahkan ke daftar aksi V4 yang boleh dijalankan agen** (sebelumnya hanya pembayaran, surat bertanda tangan, dan dokumen). Itu keputusan yang perlu Anda tinjau.
- "Nanti": diingatkan sekali setelah 2 hari, lalu berhenti dan masuk admin. Pertanyaan dari prospek dijawab jalur percakapan, pertanyaan profil tetap menunggu. Lengkap berarti tonggak "Data lengkap" tercatat dan admin diberi tugas memeriksa.
- Belum: alamat domisili dan titik koordinat (menunggu dukungan pesan lokasi), 14 indikator lain tidak ditanyakan (usia, jejak digital, rekening koran, SLIK dari sumbernya), pertanyaan pasangan.
- Satu pesan otomatis per 24 jam tetap berlaku, jadi urutan hari: pembuka, hasil SLIK, lalu pertanyaan profil pada hari-hari berikutnya.
- Tes: `tests/companion-profile.test.ts` (5).

## Fase 3B: lokasi dan titik peta prospek (11 Des 2026)
- `Inbound.location` ditambahkan; transport Baileys membaca lokasi yang dibagikan (bukan lokasi langsung), hanya titik akhir. Mock cukup meneruskan. Kerangka Cloud API tetap belum diimplementasikan. Pengiriman lokasi keluar tidak dibuat: konfirmasi titik dikirim sebagai nama tempat dan kelurahan (alternatif yang dibolehkan prompt).
- Pertanyaan profil bertambah dua: titik rumah (kirim lokasi, tulis alamat, atau balas SAMA untuk alamat KTP bila tercatat) dan titik kantor (kirim lokasi, balas CARI untuk dicari dari alamat kantor, atau KELILING untuk lokasi kerja tidak tetap).
- Titik dari share location disimpan langsung. Titik hasil geokode dikonfirmasi (YA atau TIDAK; TIDAK ditanya ulang, 3 kali gagal dilewati dan masuk admin). Geokode setingkat kelurahan atau hasil berjauhan lebih dari 5 km disimpan dengan penanda `approx` dan admin mendapat tugas menggeser titik di peta. `GeoHit.kind` baru dari jenis tempat peta.
- Titik proyek diambil dari master proyek (kolom `point`, diisi admin lewat peta di halaman Proyek) bila prospek menyebut proyek yang namanya sama; tidak ditanyakan ke nasabah.
- Lokasi kerja tidak tetap: titik kantor tidak diisi dan admin diminta menentukan cara skor geolokasi memperlakukannya. Saya tidak mengarang aturannya.
- Migrasi lokal `202612170001_project_point.sql` (kolom `point` di `property_project`). Diterapkan ke produksi 11 Des 2026 atas persetujuan pemilik.
- Titik disimpan di profil V4 yang terenkripsi; alamat teks dikirim ke Nominatim lewat jalur geokode yang sama dengan wizard, bukan ke model.
- Tes tambahan di `tests/companion-profile.test.ts` (4). 

## Fase 3B: prospek siap dibuatkan program (11 Des 2026)
- Migrasi `202612170001_project_point.sql` sudah diterapkan ke produksi atas persetujuan pemilik.
- `prospect-ready.ts`: begitu SLIK selesai, profil dari obrolan lengkap, dan jalur ada, admin mendapat satu tugas "Prospek siap dibuatkan program" di Hari ini (dedupe per lead) berisi jalur, kekurangan dokumen, dan langkah berikutnya.
- **Penyimpangan dari prompt, disengaja:** agen tidak membuat draf surat sendiri. Surat pernyataan terikat pada program (rekening, jadwal, nominal) dan surat Save to Own hanya boleh dibuat admin, sementara membuat program menyangkut uang. Draf surat tetap otomatis: layar program membuatnya begitu program disimpan, lalu masuk "Surat menunggu Anda".

## Fase 3B: program dan SP dari obrolan prospek (11 Des 2026)
- Urutan prospek: YA, KTP, SLIK, hasil dan ajakan program (YA/TIDAK), lalu pertanyaan program (periode 3/6/12, harga rumah, target DP), 14 indikator profil yang hanya bisa dijawab nasabah, pengeluaran, titik lokasi.
- `lib/v4/companion/program-build.ts` (`programCycle`, dipanggil dari `plan()`): setelah semua jawaban lengkap, agen mengimpor utang SLIK debitur dan pasangan, menyusun rencana dengan `planSto` yang sama dengan layar program, menyimpan draf `sto-save`, membuat SP (`declaration-create`) dan PDF-nya. Proyek (bank, developer) harus cocok dengan master proyek; bila tidak, tugas admin muncul dan program tidak dibuat.
- Yang tetap manusia: admin memeriksa isi SP (Tinjau), meminta tanda tangan, dan mengaktifkan program. Jalur surat yang ada (journey.ts) baru mengirim SP ke nasabah setelah status menunggu tanda tangan.
- Akses tulis agen diperluas: `obligation-save`, `sto-save`, `declaration-create`, `declaration-generated`. `sto-save` hanya berhasil bila akun agen berperan admin organisasi.
- Worker butuh `public/brand` untuk logo PDF (Dockerfile.worker disesuaikan).

## Perbaikan onboarding Jennie (11 Des 2026)
- Akar masalah: KTP dikenali dari jenis pesan (foto) bukan isinya; langkah berikutnya dari percakapan, bukan data.
- `lib/v4/companion/onboarding.ts`: `onboardingState` murni (9 tahap), dipakai `nextStepLine` dan balasan ucapan singkat.
- KTP: berkas gambar sama dengan foto; format (JPG/PNG/WEBP) dan ukuran (5 MB) diperiksa dengan alasan spesifik; OCR gagal bisa dikirim ulang; KTP dipetakan otomatis sebagai dokumen.
- Prospek tidak lagi menunggu kotak legal SLIK; tanpa ajakan YA/TIDAK setelah hasil; profil dimulai dari pekerjaan; jawaban bebas mengisi beberapa isian.
- Dokumen diminta satu jenis per pesan (`docs-step.ts`); surat pernyataan menunggu dokumen lengkap.
- Berkas tak dikenal ditanya jenisnya (pilihan bernomor, berlaku 30 menit); tidak ada lagi "cek dulu jenisnya".
- Gaya: templat prospek memakai "Kak", tanpa "Anda" dan tanpa STOP; templat nasabah lama dan teks pembuka (perlu persetujuan legal) belum diubah.
- Pesan lanjutan dalam 24 jam sejak pesan terakhir nasabah dikirim sebagai balasan (`window.ts`).
- `tests/golden-onboarding.test.ts`: 20 percakapan emas. Perbaiki percakapan salah dengan menambah fixture di sini.
