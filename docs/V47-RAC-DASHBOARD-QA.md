# SIAPKPR V4.7 — Dashboard RAC per Nasabah

Tanggal: 18 November 2026.

## Hasil implementasi

Dashboard berada pada tab RAC Scoring dalam workspace detail lead yang ada. Detail SkorPintar yang belum diimpor juga memiliki tab RAC dan deep link `?tab=rac`. Tidak ada sidebar baru, migrasi, perubahan kontrak SkorPintar, atau BI Checking otomatis.

- Gauge memakai skor snapshot, bukan angka ilustrasi. Data belum lengkap tidak diganti nol. Status tidak mengklaim persetujuan bank atau menggunakan ambang yang belum disetujui.
- Kelengkapan onboarding terpisah dari kelengkapan input RAC dan skor RAC.
- Empat kartu rekening koran memakai hasil engine: pendapatan 10%, tabungan 10%, pembayaran 15%, DTI 20%.
- Tabel 14 indikator dapat dibuka dari preview tujuh baris. Drawer native dialog mendukung keyboard/Escape dan pemulihan fokus.
- Detail memuat sumber, input, versi, waktu, alasan pending, tindakan kontekstual, serta rincian perhitungan untuk snapshot baru. Riwayat enam bulan ditampilkan sebagai tren berlabel.
- Donut memakai bobot konfigurasi/snapshot: rekening koran, SLIK, dan indikator lainnya. Kontribusi skor ditampilkan terpisah.
- SLIK memakai skor asli penyedia pada skala aslinya, dengan KOL dan tanggal BI. Tidak ada konversi buatan menjadi skor RAC.
- Hitung Ulang menggunakan `rac-from-profile` dan atomic service yang ada. Riwayat tetap tersimpan; jika hasil baru belum lengkap, hasil final sebelumnya dapat dibuka secara eksplisit.
- Snapshot lama tidak dimutasi. Metadata penjelasan ditambahkan pada hasil perhitungan baru; ekspresi/nilai rumus tidak berubah.
- Mobile: satu kartu per baris, tabel menjadi daftar dua kolom, drawer selebar layar. Tablet dua kartu dan desktop empat kartu.

## Komponen dan layanan

| Berkas | Perubahan |
|---|---|
| components/v4/rac-dashboard.tsx | Dashboard, gauge, kartu, tabel, distribusi bobot, drawer, riwayat, status/error |
| lib/v4/rac-dashboard.ts | View model dari snapshot, aturan, kelengkapan, DOB dan skor SkorPintar |
| lib/v4/rac.ts | Metadata penjelasan rumus; hasil numerik dan validasi tetap sama |
| components/v4/lead-workspace.tsx | Memasang dashboard di detail internal; input/aturan lama tetap tersedia dalam bagian lanjutan |
| components/v2/provider-lead-detail.tsx | RAC untuk lead belum diimpor, URL-backed tabs, mempertahankan tab saat masuk ke workspace |
| components/v4/demo-v43.tsx | Integrasi fixture sintetis untuk QA |
| app/v47.css, app/layout.tsx | Styling responsif dengan token SIAPKPR |
| tests/rac-dashboard.test.ts, tests/e2e/rac-dashboard.spec.ts | Unit, regresi, browser dan boundary izin |

Layanan yang digunakan kembali: v4Request, rac-from-profile/scoreModel, bankStatementAssessment, statementProgress, completeness, sourceDob/ageOn, biCheckingScore, import-provider-lead idempotent dan authorization backend yang ada.

## QA

| Pengujian | Status | Bukti / cakupan |
|---|---|---|
| Unit dan regresi rumus | PASS | 80 tes `npm test`; metadata DTI berbobot 0,06 tetap menghasilkan skor 86 pada fixture |
| TypeScript | PASS | `npm run typecheck` serta pemeriksaan pada build |
| Build produksi | PASS | `npm run build`, berhasil setelah retry advisory Next |
| Browser V4.7 | PASS | 10 skenario Playwright: data kosong/SLIK saja, 4/6 bulan, 6/6 terverifikasi, fixture skor lengkap, drawer, DOB hilang, hitung ulang, riwayat/refresh, error dan izin |
| Regresi onboarding V4.5/V4.6 | PASS | 7 skenario Playwright tambahan |
| Bobot 14 indikator 100%, kelompok 55/20/25 | PASS | Unit view model dan tampilan tabel |
| HTTP 503 | PASS | Request aplikasi nyata diintersep menjadi respons 503; dashboard dan skor sumber tetap terlihat, retry aktif |
| Auditor | PASS | Fixture workspace read-only menonaktifkan hitung ulang |
| Akses anonim | PASS | Backend lokal nyata menolak GET /api/v4 dengan HTTP 401 |
| Desktop/tablet/mobile | PASS | 1440, 768, 390 px; tidak ada overflow halaman atau error runtime pada skenario responsif |
| Lint | BLOCKED | Proyek tidak menyediakan script/config lint; tidak diklaim telah dijalankan |
| Skor final semua nasabah produksi | BLOCKED oleh kelengkapan/kebijakan | Bergantung bukti, verifikasi, konfigurasi MSR/BSR/DTI dan aturan lain. UI tidak menciptakan nilai untuk melengkapinya |

Tes browser memakai data sintetis; kasus workspace/provider dan HTTP failure memakai mocked API/session sintetis. Tes anonymous memakai backend sebenarnya. Screenshot tidak memuat data nasabah nyata. Fixture final 70/100 hanya untuk pengujian rendering, bukan nilai yang dimasukkan ke aplikasi produksi. Tes ini tidak mengklaim verifikasi end-to-end penyimpanan produksi setiap nasabah.

## Artefak

- artifacts/v47/complete-synthetic.png — skor lengkap sintetis, desktop.
- artifacts/v47/verified-desktop.png — empat indikator rekening koran terverifikasi dan riwayat.
- artifacts/v47/partial-1440.png — data parsial, desktop.
- artifacts/v47/partial-768.png — tablet.
- artifacts/v47/partial-390.png — mobile.
- artifacts/v47/unit-tests.log — 80 hasil unit/regresi.
- artifacts/playwright-results.json — 17 hasil browser.

## Batas yang tetap berlaku

- Parameter atau bukti belum disetujui tetap pending. Tidak ada label “Siap Diajukan” tanpa aturan resmi.
- Breakdown tambahan muncul pada snapshot baru; snapshot lama dipertahankan dan masih dapat dilihat melalui input aslinya.
- Keterbatasan parser rekening koran V4.6 (PDF scan/format tidak dikenali) tetap berlaku.
- Next.js 16.4.3 masih memberikan advisory keamanan; upgrade dependency belum dilakukan dalam task UI ini.
- Aplikasi dijalankan memakai build produksi pada http://127.0.0.1:3000.
