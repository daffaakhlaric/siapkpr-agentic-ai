# SIAPKPR V4 — implementasi dan batas produksi

Tanggal implementasi: 11�12 November 2026. Repository Next.js 16.4.3 App Router dipertahankan. Panduan Next lokal dibaca sebelum perubahan. Tidak ada skill frontend/UI khusus terpasang; workflow Sites lokal serta skill PDF dipakai sesuai tugas. Logo dan token brand yang ada digunakan kembali.

## Hasil audit dan integrasi

Onboarding modal, OCR review/confirm, BI, pagination fasilitas, DBR provider, finalisasi, autentikasi Supabase, tenant membership, consent, private storage dan RAC lama sudah tersedia. Tidak ada kontrak provider baru yang ditebak. Connector sebelumnya tetap dipakai. SkorPintar hanya dibaca untuk pemilihan fasilitas dalam V4; BI berbayar tetap tindakan eksplisit pada alur intake yang sudah ada.

Program lama tidak dipindahkan/dihitung ulang diam-diam. V4 merupakan jalur additive dengan ketentuan berbeda. UI lead mengarahkan tab finansial, saving, debt dan RAC ke V4; modul historis tetap ada dalam sumber/migrasi lama dan riwayatnya dapat dibaca melalui panel Riwayat sebelum V4. Sidebar kini menampilkan modul V4 sesuai permintaan terbaru, menggantikan instruksi sebelumnya untuk menyembunyikan menu.

## Fitur yang tersedia

- Dashboard/laporan lintas lead, ekspor CSV dengan mitigasi formula injection, tautan ke detail, ringkasan DP, fee, pelunasan, kredit belum dialokasikan dan verifikasi tertunda.
- Profil individu debitur/pasangan, enam observasi pendapatan/tabungan/bonus, pekerjaan, tanggungan, rekening koran dan verifikasi. Pendapatan belum diverifikasi tidak menjadi pendapatan layak dalam DBR.
- RAC 14 kriteria dan registry formula, editor rentang/parameter, review/admin publish, versi organisasi, impor model terbit, snapshot perhitungan, kelengkapan input terpisah dari cakupan skor, chart kontribusi, histori. Model V2/RAC.xlsx disimpan terpisah.
- Save to Own 6/12 bulan, perbandingan, 2% flat harga/plafond terverifikasi, tabungan awal terverifikasi, alokasi integer IDR, rekonsiliasi pembulatan bulan terakhir, simpan draf dan aktivasi terpisah.
- Recovery multi-fasilitas KOL 1/5, pemilik debitur/pasangan, quote dan target tanggal, verifikasi kewajiban bulanan, approval quote, pembayaran bertahap, konfirmasi kreditur terpisah.
- DBR sebelum KPR/dengan KPR/proyeksi pelunasan, penghasilan gabungan terverifikasi, deduplikasi dengan identitas kewajiban bersama, konflik nilai ditandai tidak lengkap. Cakupan fasilitas harus dikonfirmasi Finance/Admin dari BI provider lengkap; daftar yang belum diisi tidak dianggap nol utang. Snapshot otomatis diperbarui setelah perubahan profil/kewajiban/konfirmasi kreditur apabila simulasi DBR sudah ada.
- Pembayaran draft → pending → verified/rejected, bank/sender/reference/proof, rekonsiliasi, empat alokasi terpisah, verifikasi Finance/Admin, duplikasi referensi transfer dan rekonsiliasi ditolak pada tenant.
- Milestone dua track, otomatis setelah aktivasi, status diturunkan dari fakta terverifikasi, timeline/daftar, drawer bukti dan aktivitas, responsive CSS. Recovery baru selesai setelah kewajiban pembayaran, konfirmasi fasilitas, dan DBR setelah penutupan memenuhi syarat.
- Tugas berbasis aturan untuk onboarding, dokumen, profil, kelengkapan RAC, kewajiban bulanan, quote, jadwal mendatang, keterlambatan, pending Finance, konfirmasi kreditur, DBR dan review kesiapan. Penugasan/status dapat diubah. Tidak mengirim pesan atau memulai transaksi.
- Demo A–F, onboarding sintetis, bukti contoh, tanggal simulasi, reset per skenario, engine yang sama tanpa API/provider.
- SP PDF 3/6/12 bulan dari contoh pengguna, variabel identitas/pekerjaan/program, fasilitas aktif borrower, nominal dan target pelunasan yang dapat ditinjau, milestone dan ketentuan editable, dokumen privat serta form terenkripsi untuk revisi. Variabel dapat diisi dari profil/program V4.

## Berkas utama

| Area | Berkas |
|---|---|
| Perhitungan finansial | `lib/v4/finance.ts` |
| Formula dan model RAC | `lib/v4/rac.ts` |
| Lifecycle/otorisasi/transisi/milestone | `lib/v4/engine.ts` |
| Demo | `lib/v4/demo.ts`, `components/v4/demo.tsx`, `app/demo/v4/page.tsx` |
| UI lead | `components/v4/journey.tsx`, `rac-editor.tsx`, `charts.tsx` |
| Dashboard/laporan | `components/v4/report.tsx`, `app/operations/[section]/page.tsx` |
| API | `app/api/v4/route.ts` |
| Integrasi navigasi | `components/v2/lead-detail.tsx`, `provider-lead-detail.tsx`, `shell.tsx` |
| Upload | `lib/v4/file-validation.ts`, `app/api/v2/route.ts` |
| SP | `lib/v2/statement.ts`, `statement-pdf.ts`, `components/v2/statement-form.tsx`, `app/api/v2/statement/route.ts` |
| Tes | `tests/v4.test.ts`, `tests/statement.test.ts`, tambahan `tests/database.mjs` |
| Smoke test | `scripts/v4-smoke.mjs` |
| Brand/layout | tambahan `app/brand.css` |

## Database dan transaksi

Migrasi `202611110001_v4_journey.sql` dan penguatan `202611120001_v4_coverage_guard.sql` telah diterapkan ke Supabase melalui runner checksum yang sudah ada; delapan migrasi sebelumnya tidak diubah. Tidak ada seed demo di proyek terhubung.

- `v4_journeys`: aggregate per tenant+lead, version dan ciphertext AES-GCM.
- `v4_events`: snapshot event terenkripsi, immutable; unique version per lead dan unique event ID untuk idempotensi.
- `v4_model_versions`: versi draft/published organisasi, immutable dan terenkripsi; reviewer tercatat.
- `v4_payment_references`: hash referensi transfer unik per tenant, immutable.
- `v4_postings`: ledger IDR integer, DP/fee/debt/unapplied terpisah, constraint jumlah alokasi = nominal transfer, pembayaran dan rekonsiliasi unik, immutable.
- `v2_documents.sha256`: integritas berkas; file signature dan MIME diperiksa sebelum upload. Storage tetap privat; signed URL tetap 60 detik.
- Menambahkan role `finance` pada membership. Verifikasi V4 hanya Finance/Admin; case manager tidak otomatis Finance.

RPC `v4_commit` memegang row lock lead, mengecek membership/otorisasi, versi yang diharapkan, dan idempotensi, lalu menyimpan snapshot, event, referensi transfer/ledger dan audit dalam transaksi yang sama. Kegagalan constraint ledger membatalkan semuanya. Browser tidak mendapat policy tulis atau akses langsung ke ciphertext baru; pembacaan melalui API scoped dan terautentikasi. Kredensial tidak disimpan di browser.

Domain operational dipaketkan dalam aggregate terenkripsi untuk mempertahankan satu transaksi state machine; bukan membuat tabel CRUD terpisah untuk setiap usulan nama domain. Ledger finansial dipisahkan sebagai tabel bertipe integer dan append-only. Batas snapshot 4 MB; pertumbuhan histori perlu dipantau sebelum skala besar.

## API

- `GET /api/v4?lead_id=...`: state satu lead dan milestone, pemeriksaan tenant.
- `GET /api/v4`: laporan tenant, tanpa mengembalikan data tenant lain.
- `POST /api/v4`: envelope `{lead_id, expected, id, action, data}`; ID UUID dipertahankan untuk retry identik. Aksi mencakup profile/obligation save+verify, saving/debt save, quote verify, activate, payment save/submit/verify/reject, creditor confirm, dbr save, rules save/publish/load, RAC calculate, task create/update, refresh.
- `GET/POST /api/v2/statement`: form SP terkini dan generasi PDF privat.
- Upload/signed access/provider reads menggunakan endpoint V2 yang sudah ada.

## Rumus yang belum final

SLIK disimpan sebagai spesifikasi draf, tanpa implementasi numerik produksi: D=0/1, basis log, normalisasi nominal, definisi usia tunggakan dan batas hasil belum disepakati. DTI memerlukan pilihan eksplisit denominator porsi utang. MSR_MAX/BSR_MAX serta penalti/reward pengajuan kredit belum memiliki nilai default. Delapan kriteria lainnya memerlukan rentang yang ditinjau; kriteria proxy/demografis juga memerlukan review fairness.

Skor final ditahan bila cakupan bobot terhitung belum 100% atau model belum terbit. Pengecualian tidak menormalisasi bobot secara diam-diam. Rasio memakai desimal; stddev pendapatan/tabungan memakai populasi pada versi ini. Source inputs, aturan dan hasil disimpan dalam snapshot. Tidak ada keputusan bank otomatis.

## Verifikasi yang dilakukan

- 33 tes TypeScript/domain/connector/SP/V4 lulus.
- Seluruh migrasi dan uji PostgreSQL PGlite lulus, termasuk RLS lintas tenant, RPC write denial, Finance/Admin, immutable audit, CAS conflict, replay idempotency, referensi duplikat, constraint ledger dan rollback.
- `npm run typecheck` lulus; build produksi diverifikasi setelah perubahan.
- Smoke test live read-only: anonim 401, laporan admin 200, scoped lead 200. Tidak mengubah nasabah atau memanggil paid BI.
- PDF SP sintetis 12 bulan dirender dan diperiksa per halaman; logo, tabel milestone, pemisahan halaman dan area tanda tangan diperiksa.
- UI browser lokal/screenshot belum dapat diverifikasi karena pembatasan origin yang tersimpan. Build tidak sama dengan uji klik end-to-end browser.

## Batas produksi yang masih memerlukan keputusan/konfigurasi

1. Finalisasi formula dan review fairness di atas; ini sengaja memblokir skor final.
2. Rekonsiliasi masih manual oleh Finance/Admin berdasarkan bukti bank, tidak ada API bank/custody/transfer/refund otomatis.
3. Kebijakan custody tabungan, rekening tujuan, alur settlement, refund, retensi data, consent dan penerapan regulasi harus dipastikan pemilik proses sebelum produksi. Tidak ada klaim kepatuhan legal otomatis.
4. Agen bereaksi pada transisi dan refresh yang dijalankan petugas. Penjadwalan background harian lintas tenant serta kanal notifikasi eksternal belum dikonfigurasi; tidak ada klaim pengiriman otomatis.
5. Ketentuan program aktif tidak dapat diedit langsung. Amandemen, reversal/refund ledger dan pemakaian kembali unapplied credit memerlukan workflow lanjutan; kredit lebih bayar tetap dicatat terpisah.
6. Identitas kewajiban bersama harus dikonfirmasi petugas; tidak ada inferensi deduplikasi berdasarkan kesamaan nama/jumlah saja.
7. Belum ada uji transaksi bank/provider berbayar maupun audit browser visual untuk perubahan V4. Aplikasi berjalan pada lingkungan lokal yang ada, belum dipublikasikan ke hosting baru.

Tidak ada kredensial Supabase/SkorPintar baru yang diperlukan untuk fitur read-only yang telah diuji. Kanal pengiriman, bank reconciliation API dan scheduler produksi merupakan integrasi tambahan yang belum disediakan.
