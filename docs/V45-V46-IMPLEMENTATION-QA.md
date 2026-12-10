# SIAPKPR V4.5–V4.6 — Implementasi dan QA

Tanggal: 18 November 2026. Data tes finansial seluruhnya sintetis.

## Perubahan yang tersedia

- Onboarding lima langkah: pilih nasabah → variabel RAC kosong → dokumen → RAC/program → simpan program/milestone.
- Identitas sumber ditampilkan otomatis. Nilai tersimpan, termasuk nol, dipertahankan. Pilihan lama yang tidak dikenali tetap ditampilkan untuk diperbaiki.
- Dokumen menyesuaikan pekerjaan dan pengajuan bersama. Unggahan enam bulan dihitung unik; diunggah tidak berarti terverifikasi.
- Save to Own menghitung otomatis, mempertahankan input saat berpindah program, memisahkan DP/fee 2%, dan menghasilkan jadwal 6/12 bulan. Milestone operasional tetap mengikuti aktivasi dan pembayaran terverifikasi.
- Panel rekening koran tersedia di langkah Dokumen onboarding dan tab Dokumen. Tepat empat indikator: pendapatan 10%, tabungan 10%, pembayaran 15%, DTI 20%. SLIK tetap terpisah; kontrak SkorPintar dan sumber skor BI tidak diubah.
- Parser PDF teks menyimpan hash, halaman, baris, teks asli dan versi parser. Koreksi bersifat append-only. Duplikat dokumen ditolak, transaksi berpotensi duplikat meminta review dan bukti pengecualian.
- Sebelum scoring: enam bulan terverifikasi, klasifikasi lengkap, pencocokan jumlah debit/kredit dengan total sumber, review Finance/Admin, bukti pembayaran dan aturan efektif wajib tersedia.
- Rasio tabungan berasal dari transaksi pendapatan/tabungan berklasifikasi, bukan angka arbitrer yang dimasukkan operator. Transfer internal bukan tabungan tanpa bukti.
- Snapshot menyimpan input, aturan, referensi sumber, reviewer, koreksi dan hasil. Koreksi membatalkan kelayakan input RAC terkini tanpa menghapus snapshot lama.

## Audit UI sebelum/sesudah

| Bagian | Sebelum | Sesudah |
|---|---|---|
| Navigasi onboarding | Langkah gabungan yang panjang | Lima tahap eksplisit sesuai instruksi pengguna |
| Profil | Field terisi dan kosong bercampur | Default hanya kosong/tidak dikenali, toggle lihat semua |
| Dokumen | Form umum | Kartu sesuai pekerjaan/pemohon, metadata dilipat |
| Simulasi DP | Perlu tombol hitung | Hasil otomatis, validasi langsung |
| Rekening koran | Metadata dokumen belum menjadi alur transaksi | Ekstraksi, klasifikasi, review, empat kartu dan riwayat |
| RAC setelah koreksi | Risiko snapshot lama dianggap masih berlaku | Snapshot baru menandai input perlu verifikasi ulang |

Tidak ada klaim pengurangan klik/waktu berbasis persentase: baseline terukur sebelum perubahan tidak tersedia.

## Rumus dan batas integritas

- Pendapatan: enam penghasilan positif, CV/deviasi populasi, pertumbuhan dalam rasio desimal; clamp hanya hasil akhir 0–100.
- Tabungan: konsistensi mentah sesuai spesifikasi; sebelumnya konsistensi dijepit terlalu dini. Kini clamp hanya skor akhir. Formula engine ditandai `bank-formulas-v4.6`; snapshot lama tidak dihitung ulang.
- MSR_MAX/BSR_MAX tetap konfigurasi aturan, tidak diberi nilai produksi buatan.
- Perilaku pembayaran membutuhkan jatuh tempo dan bukti tagihan; minimum-only tidak diinferensikan dari nominal transfer. Penyebut nol tetap belum dapat dihitung.
- DTI mempertahankan formula sumber: rasio pendek/panjang, bobot 60/40, penalti 0,1, normalisasi 0,5. Definisi penyebut porsi utang dan satuan harus direview melalui aturan. DTI berbeda dari DBR.
- Skor internal total tidak dipaksakan muncul ketika kriteria wajib, formula, atau bukti belum lengkap.

## Hasil pengujian

| Skenario | Status | Bukti / batas pengujian |
|---|---|---|
| Unit/regresi aplikasi | PASS | 76 tes, `npm test` |
| Migrasi, tenant, role, ledger, immutable history | PASS | `npm run test:db`, PGlite |
| TypeScript dan build produksi | PASS | `npm run build`; build sempat dihentikan advisory Next lalu berhasil saat retry |
| Browser empat indikator, snapshot, refresh, koreksi | PASS | Playwright Chromium, fixture sintetis |
| Desktop 1440/1280, tablet 768, mobile 390 | PASS | Form STO/Recovery terlihat, perpindahan menjaga input, tidak ada overflow halaman |
| Upload enam PDF dan refresh | PASS | Browser demo: metadata/unggahan sesi tersimpan, tetap 0 bulan terverifikasi |
| Simpan program 6/12 dan jadwal | PASS | Fee 2% dan total DP diuji; tombol simpan mencegah klik ulang pada hasil sama |
| PDF nyata sintetis → parser teks | PASS | PDF dibuat menggunakan pdf-lib, diekstrak PDF.js; sumber/nominal/asli diperiksa |
| Duplikat, bukti hilang, normalisasi, bobot 55%, SLIK terpisah | PASS | Unit integrasi engine |
| Supabase login dan read API terautentikasi | PASS | `node scripts/v4-smoke.mjs`; tidak mencetak identitas/kredensial |
| Migrasi V4.6 pada Supabase terhubung | PASS | `202611180001_v46_statements.sql` diterapkan |
| Browser → private Storage → ekstraksi server → snapshot Supabase | BLOCKED / belum diuji penuh | Browser E2E memakai demo sintetis; parser, engine, database dan authenticated read diuji terpisah. Tidak mengklaim demo sebagai E2E produksi |
| Semua variasi PDF bank / scan / PDF terenkripsi | BLOCKED | Adapter saat ini menerima baris teks tanggal lengkap + deskripsi + IDR + CR/DB. Format lain menampilkan kebutuhan review; OCR scan belum diimplementasikan |
| Skor final nasabah produksi tanpa parameter disetujui | BLOCKED | MSR_MAX/BSR_MAX, review DTI, bukti dan aturan efektif harus lengkap |

Perintah browser: `npm run test:e2e`. Hasil JSON: `artifacts/v46/playwright-results.json`. Tangkapan layar tersedia di folder yang sama.

## Berkas utama

- `components/v4/simple-onboarding.tsx`, `smart-documents.tsx`, `financial-documents.tsx`, `saving-simulator.tsx`, `journey.tsx`, `debt-simulator.tsx`.
- `components/v4/bank-statement-scoring.tsx`: empat kartu, tinjauan sumber, koreksi dan aksi review bersama.
- `lib/v4/smart-onboarding.ts`, `bank-statements.ts`, `statement-parser.ts`, `statement-pdf.ts`, `rac.ts`, `engine.ts`.
- `app/api/v4/route.ts`: ekstraksi server dari dokumen privat dan penolakan payload sumber buatan client.
- `supabase/migrations/202611180001_v46_statements.sql`: pembatasan review ke Finance/Admin, mempertahankan atomic commit/ledger lama.
- `tests/bank-statements.test.ts`, `tests/fixtures/bank-statements.ts`, `tests/e2e/onboarding.spec.ts`, `tests/smart-onboarding.test.ts`, `tests/database.mjs`.

## Catatan operasional

Aplikasi dijalankan dengan build produksi di port 3000 untuk QA. Advisory keamanan pada Next.js 16.4.3 masih muncul; dependency Next tidak dinaikkan dalam perubahan fungsional ini. Developer-mode sebelumnya menunjukkan reload berulang, sehingga stabilitas hot reload belum dinyatakan selesai oleh laporan ini.
