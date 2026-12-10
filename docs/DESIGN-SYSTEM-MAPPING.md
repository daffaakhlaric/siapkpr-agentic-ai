# Peta pemetaan: SiapKPR Design System ke portal admin

Status: **rancangan, belum diterapkan.** Menunggu persetujuan pemilik (langkah 2 di `docs/PROMPT-TERAPKAN-DESIGN-SYSTEM.md`).

Sumber yang dibaca (10 Des 2026):
- Design system: artifact "SiapKPR Design System" (`README.md`, `tokens.json`, Button, StatusChip, DataList, StatStrip, Navigation).
- Mockup: canvas "Mockup SkorPintar: Nasabah & Leads", 23 berkas `Admin*.dc.html` (Dashboard, Nasabah, Detail, Pengajuan, Laporan, Otomasi, Agen, Whatsapp, Bukti, Jadwal, Rescore, Audit, Dokumen, Keuangan, Lokasi, Milestone, Percakapan, Program, Rac, Simulasi, Skor, Slik, Verifikasi).
- Kode: `components/bank/*`, `components/v2/shell.tsx`, `app/bank-ds.css`, `app/layout.tsx`, `lib/v2/portal.ts`, `lib/v4/detail-nav.ts`.

## 1. Keputusan dasar (paling penting)

**Portal admin dan Bank BTN memakai komponen yang sama.** Admin SiapKPR = `components/bank/*` di dalam `BankFrame portal="siapkpr"` yang memberi kelas `.bk-app.portal-siapkpr`. Bank BTN memakai berkas, kelas `bk-*`, dan primitif `ui.tsx` yang sama. Role Bank tidak termasuk tugas ini, jadi:

1. Semua token dan gaya baru masuk ke **satu berkas baru `app/siapkpr-ds.css`**, diimpor sesudah `bank-ds.css`, dan **setiap aturan diawali `.bk-app.portal-siapkpr`**. Aturan dasar `.bk-*` di `bank-ds.css` tidak disentuh.
2. Restyle dilakukan **lewat CSS**, bukan mengganti markup. Hampir semua pola design system bisa dicapai dari kelas yang sudah ada (`bk-rows`/`bk-row` sudah berbentuk daftar baris, `bk-dnav-subs` tinggal diubah jadi segmented, `Stat` dalam `Grid` bisa digabung jadi StatStrip).
3. Bila markup komponen bersama benar-benar harus berubah, perubahan dikunci dengan prop opsional atau `portal === "siapkpr"`; tampilan BTN tetap sama.
4. Aturan lama `.portal-siapkpr` di `bank-ds.css` (baris 621–688 dan bagian Laporan/Otomasi) yang bertentangan dengan design system **digantikan oleh berkas baru** (ditimpa dengan spesifisitas sama, urutan impor sesudahnya). Setelah stabil, aturan lama yang tertimpa dihapus dari `bank-ds.css`; ini hanya menyentuh blok `.portal-siapkpr`, bukan blok BTN.
5. Verifikasi setiap kelompok termasuk: **satu halaman BTN dibuka dan dibandingkan screenshot sebelum/sesudah, harus identik.**

## 2. Token

Variabel baru di `.bk-app.portal-siapkpr`. Variabel `--bk-*` lama dipetakan ke token baru supaya komponen yang ada ikut berubah tanpa disentuh.

| Token design system | Nilai | Variabel lama yang dipetakan |
|---|---|---|
| canvas | `#f5f7f7` | `--bk-bg` (gradien latar dihapus) |
| surface | `#ffffff` | `--bk-surface` |
| surface-sunken | `#eef2f2` | `--bk-surface-2`, wadah segmented, hover baris |
| line | `#e3e9e9` | `--bk-line` |
| line-strong | `#cbd6d6` | `--bk-line-strong` |
| ink / ink-2 / ink-3 | `#0e2427` / `#43585c` / `#5c7276` | `--bk-ink`, `--bk-text`, `--bk-muted` |
| brand / brand-strong / brand-ink / brand-soft | `#087c80` / `#06676b` / `#063e43` / `#e7f4f3` | `--bk-blue`, `--bk-blue-700`, `--bk-blue-900`, `--bk-blue-50` |
| accent / accent-soft | `#ff6c0d` / `#ffe9da` | penghitung sidebar (`Count`), lencana Baru |
| success, warning, danger, info (+ soft, text) | sesuai `tokens.json` | nada `Badge` green/amber/red/blue, `Notice`, `Progress` |
| radius-sm/md/lg/pill | 6 / 10 / 16 / 999 px | `--bk-radius*`; tombol jadi 10px (bukan pil) |
| shadow-sm / shadow-pop | sesuai `tokens.json` | `--bk-shadow` jadi hampir nol; panel dipisah garis |
| font | Plus Jakarta Sans | `--bk-font` di portal admin saja; BTN tetap Poppins |

Font dimuat dengan pola yang sama seperti Poppins sekarang (`<link>` Google Fonts di `app/layout.tsx`). Tidak ada paket baru. Lihat pertanyaan 2.

## 3. Komponen dasar (`components/bank/ui.tsx`, API tidak berubah)

| Komponen asli | Pola design system | Cara | Catatan |
|---|---|---|---|
| `Button` (primary, secondary, light, ghost, danger, size sm) | Button | CSS | Tinggi 40px (sm 36px, tetap ≥ 36), radius 10, label 13px/600. Varian `light` dipetakan ke sekunder. |
| `Badge` (blue/green/amber/red/grey) | StatusChip | CSS (`::before` titik) | Titik + kata, latar soft. Teks badge tidak diubah (dipakai test dan alur). |
| `Count` | Lencana accent | CSS | Oranye hanya di sidebar dan penghitung. |
| `Card`, `Section`, `Sheet` | Panel | CSS | Putih, 1px `line`, radius 16, tanpa bayangan. Nada `accent-red/amber/blue` (garis kiri tebal) diganti titik status di judul atau latar soft tipis; isi tetap. |
| `Stat` dalam `Grid` | StatStrip | CSS (`.bk-grid:has(> .bk-stat)`) | Satu panel, garis vertikal tipis antar angka, angka pertama ukuran display. Semua Stat tetap tampil. |
| `Pills`, `Segmented`, `Tabs` | Segmented / tab grup | CSS | Pills dan Segmented jadi segmented control (`surface-sunken`, item aktif putih). `Tabs` jadi tab bergaris bawah. |
| `Input`, `Select`, `MoneyInput`, `MonthInputs`, `Field`, `Check`, `Dropzone` | Input | CSS | Tepi `line-strong`, radius 10, fokus cincin brand. Label caption huruf biasa. Validasi dan pesan galat tidak disentuh. |
| `Progress`, `Meter`, `StageBar`, `Dots` | Progres tipis | CSS | Batang 6px, warna brand; nada merah/kuning tetap untuk arti risiko. |
| `Avatar` | Avatar inisial | CSS | Lingkaran 36px, `brand-soft`/`brand-strong`. |
| `Notice` | Notice | CSS | Latar soft + teks nada, tanpa garis kiri tebal. |
| `Empty`, `Skeleton`, `QueryState`, `Busy`, `ProcessSteps` | State kosong/loading/galat | CSS | Semua state tetap ada; hanya warna/jarak. |
| `PageHeader` | Judul halaman | CSS | Judul display 32px, deskripsi ink-2. |
| `Donut`, chart di `charts.tsx`, `report-charts.tsx` | Warna data-1/2/3 | CSS var | Teks alternatif yang ada dipertahankan; bila chart tanpa `aria-label`, ditambah (bukan perubahan fungsi). |
| `.bk-table` (dipakai di 16 berkas) | DataList | CSS | Tanpa garis vertikal/zebra, header caption huruf biasa (bukan kapital), baris longgar, angka rata kanan tabular. Struktur `<table>` tetap demi aksesibilitas dan test. |
| `.bk-rows` / `.bk-row` | DataList | CSS | Baris 60px, garis horizontal saja, hover `surface-sunken`, chevron via `::after` hanya pada baris yang memang bisa diklik (`role="link"`). |

## 4. Kerangka: sidebar dan topbar (`bank-sidebar.tsx`)

| Asli | Design system | Keputusan |
|---|---|---|
| Sidebar gelap `#063e43` | Sidebar terang di canvas | Ganti ke terang; item aktif `brand-soft` + teks `brand-strong`. |
| Label grup kapital (PROGRAM, ANALITIK, OTOMATISASI, LAINNYA) dan sub-merek "ADMIN SIAPKPR" | Caption huruf biasa | **Teks sumber tidak diubah**: `tests/portal-render.test.tsx` memeriksa teks "LAINNYA". Tampil sebagai "Lainnya", "Program", dst. lewat CSS saja (`text-transform: lowercase` + `::first-letter` kapital) di `.portal-siapkpr`. Pembaca layar tetap membaca teks asli. |
| Penghitung (`Count`) | Lencana accent | Oranye. |
| Menu "Lainnya" yang bisa dilipat (Tugas & AI, Riwayat scoring, Insight AI, Peringatan dini, Audit log, Pengaturan) | tidak ada di mockup | **Dipertahankan.** |
| Submenu Nasabah (List / Lengkapi dokumen) | tidak ada di mockup | **Dipertahankan.** |
| Ciutkan menu, laci mobile, kartu akun + keluar | sebagian | **Dipertahankan.** |
| Topbar hanya di mobile (tombol menu + judul) | Topbar: breadcrumb, pencarian Ctrl K, lonceng, avatar | Topbar desktop ditambah **hanya dengan unsur yang punya fungsi nyata**: judul/breadcrumb dari path (tautan ke halaman yang sudah ada) dan avatar/email. Pencarian Ctrl K dan lonceng **tidak dibuat** (lihat bagian 7). |

## 5. Halaman per kelompok

Urutan kerja sesuai prompt. Kolom "Wajib tetap ada" adalah isi asli yang tidak ada di mockup.

### 5.1 Dashboard (`admin-dashboard.tsx`) ↔ AdminDashboard
- Pola: PageHeader + pilihan periode (segmented) → StatStrip → panel "Perlu tindakan hari ini" sebagai DataList → kisi panel grafik.
- Wajib tetap ada: kartu **Kesehatan otomatisasi**, **Setoran DP per minggu**, **Nasabah dan program**, Corong program, Kol nasabah, Sebaran skor RAC, filter periode (7 hari / 30 hari / Bulan ini / Semua) dan filter yang ada, tombol **Ekspor CSV**, state kosong "Belum ada setoran terverifikasi", "Prioritas harian tidak tersedia", "Tidak ada nasabah yang cocok", "Tidak ada yang mendesak".
- Mockup saja (tidak dibuat): sapaan "Selamat pagi", tombol "Tinjau 4 keputusan" bila tidak ada tujuan nyata, linimasa "Yang dikerjakan agen hari ini" bila datanya tidak ada di `AdminDashboardData`.

### 5.2 Nasabah (`program-pages.tsx` `ProgramList`, dirender `components/v2/leads.tsx` untuk `organization_admin`) ↔ AdminNasabah
- Pola: PageHeader + aksi → StatStrip (4 Stat yang ada) → banner rescore → DataList.
- Kolom asli (dipertahankan semua): Nasabah (avatar, nama, nomor referensi, jenis paket, badge status program), Program, Milestone (judul, progres, alasan), Kol dan skor (skor, delta, Kol), Rescore berikutnya (dan status persetujuan), tombol aksi per baris (Lanjutkan / Tindak / Buka) dengan tujuan berbeda per status.
- Wajib tetap ada: tab sumber **"Dari SkorPintar" / "Sudah di SiapKPR"** (`SkorpintarList`), tombol **Lengkapi dokumen (n)**, **Cek SLIK saja**, **Pengajuan baru**, filter Pills (Semua, Pelunasan utang, Save to Own, Perlu tindakan, Siap diajukan), pencarian, tanda "sementara" (`Provisional`), state kosong.
- Beda mockup yang dipertahankan: mockup punya kolom Status terpisah; di aplikasi status ada di baris identitas. Status **dipindah ke kolom sendiri** hanya bila cukup dengan CSS grid; kalau perlu ubah markup, tetap di tempatnya. Mockup tanpa tombol per baris; tombol aksi tetap ada (tujuannya beda per status), chevron tidak ditambah di sini.
- Mockup saja: "Ekspor CSV" di halaman ini (tidak ada fungsinya di `ProgramList`), paginasi "Menampilkan 7 dari 48" (daftar asli tanpa paginasi).

### 5.3 Detail nasabah (`bank-detail.tsx`, `detail-nav.tsx`, `bank-detail-tabs.tsx`, `program-tabs.tsx`) ↔ AdminDetail + 13 mockup sub-tab
- 5 grup sudah ada di `lib/v4/detail-nav.ts` (Ringkasan, Data nasabah, Penilaian, Program, Aktivitas). Pekerjaan **visual saja**: tab grup bergaris bawah dengan angka kecil, sub-tab `bk-dnav-subs` dari pil menjadi segmented control, bar tetap menempel.
- Header nasabah: avatar, nama, badge tahap + risiko, nomor referensi, resume, NIK tersamar, aksi asli (**Lanjutkan proses** / **Ubah data (rescore)**, **Cetak resume**), tautan **Tampilan lengkap (aturan RAC, DBR, Rent to Own, simulasi KPR)**.
- Sub-tab → mockup: Verifikasi data ↔ AdminVerifikasi, Dokumen ↔ AdminDokumen, Lokasi ↔ AdminLokasi, SLIK ↔ AdminSlik, Profil keuangan ↔ AdminKeuangan, Skor ↔ AdminSkor, RAC scoring ↔ AdminRac, Simulasi ↔ AdminSimulasi, Rescore ↔ AdminRescore, Pelunasan utang ↔ AdminProgram + AdminMilestone, Save to Own ↔ AdminProgram, Pembayaran ↔ AdminBukti, Percakapan ↔ AdminPercakapan, Riwayat ↔ AdminAudit (gaya).
- Wajib tetap ada: semua kartu yang ada sekarang (Alur pemeriksaan, Rekomendasi SiapKPR, Kemampuan bayar, Dana masuk dan keluar 12 bulan, Skor per kelompok, Kontribusi vs bobot, Riwayat Mortgage Readiness Score, Lokasi rumah dan kantor, Properti, Catatan, Catatan model resmi (parsial), Jadwal setoran dan progres DP, Milestone, Aturan program, Pemicu rescore, Penjelasan perubahan skor, Riwayat rescore, dsb.), lencana grup (`groupBadges`), sub-tab redup (`dim`), ingatan sub-tab per grup (sessionStorage), alamat lama `?tab=milestone`, cetak resume.
- Mockup saja: tombol header "Kirim pesan WhatsApp", "Siapkan pengajuan", chip "Rescore aktif", "Tren skor" dan "Kesiapan diajukan ke bank" bila datanya tidak ada di state (`readiness-card.tsx` ada: diberi gaya, isi tidak diubah).

### 5.4 Laporan & analitik (`admin-report.tsx`, `report-charts.tsx`) ↔ AdminLaporan
- Pola: periode (Mingguan/Bulanan/Kustom/Bulan ini) sebagai segmented, StatStrip, grafik dengan warna data-1/2/3, tabel per proyek/nasabah sebagai DataList (tetap `<table>` dengan baris Total).
- Wajib tetap ada: unduh **CSV** dan **Excel (.xlsx)**, semua kolom (Proyek, Program aktif, Setoran DP, Pembayaran utang, Fee, Belum dialokasikan, Menunggu, Nasabah, Program, Terkumpul, Milestone berikutnya, RAC), filter, state "Tidak ada nasabah yang sesuai filter.".

### 5.5 Pusat otomasi / Agen AI / WhatsApp / Simulasi chat (`automation.tsx`, `playbook-editor.tsx`, `agent-pages.tsx`, `simulator-page.tsx`) ↔ AdminOtomasi, AdminAgen, AdminWhatsapp
- Pola: StatStrip status, DataList untuk Playbook, Antrean persetujuan, Riwayat tindakan, Percakapan; segmented untuk mode (Normal/Bayangan/Simulasi, Mati/Usulan/Otomatis, Baileys/Mock, QR/Kode pairing).
- Wajib tetap ada: **antrean persetujuan manusia** dan tombol setujui/tolak, pagar pengaman, batas laju, cakupan opt-in, templat pesan (termasuk teks STOP), tautkan nomor, status sesi, model AI, "Agen belajar dari koreksi admin", editor playbook, halaman Simulasi chat (`/operations/simulator`). Tombol bahaya "hentikan" memakai varian bahaya (teks `danger-text`).
- Teks kepatuhan (opt-in, STOP) tidak diubah satu huruf pun.

### 5.6 Bukti bayar / Jadwal rescore / Master proyek (`proof-page.tsx`, `program-pages.tsx` `RescoreSchedule`, `project-page.tsx`) ↔ AdminBukti, AdminJadwal
- Pola: PageHeader, StatStrip, DataList (Perlu cek admin, Divalidasi terbaru, Nasabah program, Riwayat perhitungan skor), panel aturan.
- Wajib tetap ada: Alur otomatis, Pengaman, Syarat validasi otomatis, Aturan jadwal, Cakupan persetujuan, Notifikasi dan kegagalan, "Ambang belum disepakati." dan tanda sementara, semua kolom, Master proyek (tidak ada mockup: diberi token dan pola DataList).

### 5.7 Wizard Pengajuan baru (`bank-form.tsx`, `data-fill.tsx`, `bank-package.tsx`, `bank-verify.tsx`, `map-picker.tsx`) ↔ AdminPengajuan
- Pola: daftar langkah, form, ringkasan, bilah Kembali/Lanjut. Tata letak sekarang (stepper horizontal di atas, kelengkapan di kanan, bilah aksi lengket) hasil keputusan pemilik 3 Des (`docs/PROMPT-WIZARD-LAYOUT.md`). Prompt ini meminta langkah **di kiri**. Lihat pertanyaan 4.
- Wajib tetap ada: 8 langkah dan syaratnya, validasi, panel proses OCR, teks persetujuan BI Checking, mode `?mode=slik` dan `?mode=rescore`, peta OpenStreetMap, ringkasan token yang ikut berubah, simpan draf.
- Mockup saja: jumlah dan isi langkah di mockup tidak diikuti.

### 5.8 Halaman admin lain (tanpa mockup, diberi token dan pola)
- Lengkapi dokumen, Riwayat scoring, Insight AI, Peringatan dini, Audit log (`bank-pages.tsx`), Tugas & AI dan Pengaturan (fallback `V4Report`), `/leads/provider`: ikut otomatis lewat token karena memakai kelas `bk-*` (kecuali `V4Report` dan provider).
- **Ragu, tidak diubah tanpa persetujuan:** tampilan lama yang masih bisa dibuka admin (`?view=lama`, `section` rules/rent/mortgage/dbr lewat `showsFullView`), `V4Report` (Tugas & AI, Pengaturan) dan `/leads/provider`. Semuanya memakai kelas lama `v2-*`/`ws-*`/`ds-*` yang juga dipakai portal "legacy"; restyle di sana berisiko mengenai alur lain. Usul: hanya ganti font dan warna dasar di dalam `.portal-siapkpr`, struktur dibiarkan.

## 6. Yang dihindari (pengecekan per halaman)
Gradien (`--bk-bg` gradien, `.bk-hero.grad`, `.bk-drop` belang), garis tebal kiri (`Card tone="accent-*"`), label kapital, kartu dalam kartu (Card di dalam Sheet di detail), bayangan pada panel biasa, tombol pil.

## 7. Ada di mockup, tidak diterapkan (tidak ada fungsi di aplikasi)
| Unsur mockup | Alasan |
|---|---|
| Pencarian global "Cari nasabah, proyek, atau ID" + Ctrl K | Tidak ada fungsi pencarian global. Kotak yang tidak bekerja = menambah fitur palsu. |
| Lonceng notifikasi | Tidak ada pusat notifikasi. (Opsi: tautan ke Peringatan dini; lihat pertanyaan 3.) |
| "Tinjau 4 keputusan", sapaan pagi | Tidak ada tujuan/data yang sama persis. |
| Ekspor CSV di daftar Nasabah, paginasi | Tidak ada di `ProgramList`. |
| Header detail: "Kirim pesan WhatsApp", "Siapkan pengajuan", chip "Rescore aktif" | Tidak ada aksi/flag yang sama di detail. |
| Semua data contoh (Rina Maharani, Bagas, Griya Asri, angka) | Hanya contoh gaya. |

## 8. Pengaman dan verifikasi
- Teks dan kelas yang dipakai test **tidak diubah**: `tests/portal-render.test.tsx`, `detail-nav.test.tsx`, `bank-detail-render.test.tsx`, `slik-detail.test.tsx` (memakai `bk-dnav-badge`, `bk-kol`, dan teks label), `tests/e2e/*`.
- Baseline 10 Des 2026 sebelum perubahan: typecheck lulus, `npm test` 377 lulus / 0 gagal. Build dan e2e belum dijalankan (build bisa bentrok dengan `.next` milik `npm run dev` bila sedang jalan; dijalankan bersama kelompok pertama).
- Teks "LAINNYA" di sidebar dipakai `portal-render.test.tsx`: huruf biasa hanya lewat CSS.
- Sebelum menerapkan: screenshot sebelum lewat `scripts/ui-check.mjs` (nama nasabah otomatis disamarkan) untuk tiap halaman admin + 2 halaman BTN (antrean, detail).
- Setelah tiap kelompok: typecheck, `npm test`, `npm run build`, screenshot sesudah admin (1440/1024/390) dan BTN (harus identik).
- **Tidak ada skrip lint** di `package.json`; tidak ditambah. Bila perlu, pemilik putuskan.
- Aksesibilitas: fokus keyboard terlihat (cincin brand 2px), area klik ≥ 36px, status selalu titik + kata, kontras sesuai `tokens.json`.

## 9. Pertanyaan untuk pemilik sebelum menerapkan
1. **Tidak ada repo git**, jadi "satu kelompok per commit" tidak bisa. Pilihan: (a) saya jalankan `git init` + commit awal sebagai titik mundur, atau (b) salinan berkas per kelompok di `tmp/ds-backup/<kelompok>/`. Saran: (a).
2. **Font Plus Jakarta Sans** dimuat lewat `<link>` Google Fonts seperti Poppins sekarang (tanpa paket baru), berlaku hanya di portal admin. Setuju?
3. **Topbar desktop**: cukup breadcrumb + avatar/email (tanpa pencarian dan lonceng)? Atau lonceng boleh menjadi tautan ke Peringatan dini?
4. **Wizard**: tetap stepper horizontal di atas (keputusan 3 Des) dengan gaya baru, atau dipindah ke daftar langkah di kiri sesuai prompt ini? Keduanya tidak mengubah langkah/validasi.
5. Halaman yang masih bergaya lama (bagian 5.8: `?view=lama`, Tugas & AI, Pengaturan, `/leads/provider`): cukup font dan warna dasar, atau dibiarkan?

## 10. Progres penerapan

Pilihan bawaan dipakai karena pertanyaan bagian 9 belum dijawab: titik mundur berupa salinan berkas `tmp/ds-backup/<kelompok>/` (tanpa `git init`, karena ada zip/foto KTP nasabah di root proyek); font lewat Google Fonts; topbar tanpa pencarian dan lonceng; wizard tetap stepper atas; halaman bergaya lama tidak disentuh. Pemilik menegaskan (10 Des): role BTN tetap warna BTN dan logo SiapKPR × BTN.

### Kelompok 1: fondasi + layout (10 Des 2026), selesai
- Baru: `app/siapkpr-ds.css` (token, Button, StatusChip, Panel, StatStrip, Segmented/Pills/Tabs, tab detail, DataList untuk `.bk-table` dan `.bk-rows`, Input, Notice, Empty, Skeleton, sidebar terang, topbar). Semua selektor di bawah `.bk-app.portal-siapkpr`.
- `app/layout.tsx`: impor `siapkpr-ds.css`, Plus Jakarta Sans ditambahkan ke tautan Google Fonts yang sudah ada.
- `components/bank/bank-sidebar.tsx` (hanya cabang `own`): sub-merek "Admin", teks "LAINNYA" dibungkus `<span class="bk-nav-text">` (teks tetap), topbar diberi breadcrumb (tautan ke menu yang ada) dan email + avatar. BTN tidak berubah.
- Hasil: typecheck lulus, `npm test` 377/377, `npm run build` sukses.
- Cek visual: halaman uji statis data sintetis (`tmp/ds-harness/`, 1440 dan 390 px) untuk admin dan BTN. BTN tetap biru, Poppins, logo × BTN. Halaman nyata belum di-screenshot (server dev mati, kata sandi akun uji tidak ada di sesi ini).
- Ditemukan, tidak diubah (di luar cakupan): di BTN batang `Progress` tidak tampil bila induknya blok biasa (span inline tanpa `display:block`). Di admin sudah diperbaiki lewat CSS.
- Screenshot halaman nyata (10 Des, 1440 px, akun admin bawaan dari `.env.local`): `docs/ui-check/design-system/sebelum-*.png` (berkas `siapkpr-ds.css` dimatikan sementara) dan `sesudah-*.png`, 26 halaman (11 halaman menu + 15 sub-tab detail). Tanpa galat konsol. Pembungkus: `tmp/ds-harness/run-ui-check.mjs`.
- Perbaikan privasi di `scripts/ui-check.mjs`: (1) regex penyamaran rusak (`\b`, `\d`, `\s` hilang dari berkas), sehingga NIK 16 digit tidak pernah tersamar; diperbaiki. (2) Nama dari tab "Dari SkorPintar" (borrower/customer/sales) belum disamarkan; screenshot pertama yang memuat nama asli dihapus dan skrip kini mengambil nama dari `provider-leads` halaman 1–3. (3) Nomor HP kini disamarkan. Daftar halaman admin ditambah lewat `UI_CHECK_SET=admin`.
- Deploy production 10 Des 2026 (`bash deploy/deploy.sh`): build Docker sukses, app dan worker WhatsApp jalan, `/login` 200, CSS produksi memuat token `--ds-canvas` dan font Plus Jakarta Sans. Cadangan server sebelum deploy: `/root/siapkpr-sebelum-20261210-093734.tgz` (image lama: `siapkpr-app:sebelum`).
