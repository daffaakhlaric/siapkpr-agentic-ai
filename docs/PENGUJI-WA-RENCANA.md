# Rencana: penguji WhatsApp otomatis (`sim:wa-live`)

Status: **menunggu persetujuan**. Belum ada kode penguji. Ditulis 16 Des 2026.

## 1. Temuan
- **Transport**: `BaileysTransport` (`lib/v4/agent/baileys.ts`) bisa dipakai ulang sebagai klien penguji dengan **sesi terpisah** (penyimpanan sesi lewat `SessionStore`, bukan DB). Perlu tambahan di sisi penguji: mendengar `presence.update` (composing/paused dari agen), status pesan (terkirim/dibaca) dengan stempel waktu milidetik, dan mengirim media.
- **Terukur dari luar**: waktu ke centang biru, `composing` pertama, celah dot typing, jeda antar gelembung, balasan ganda/hilang, urutan pesan. Ini persis yang kita butuhkan untuk keluhan "lama dan tidak ada dot typing".
- **Tidak terukur dari luar**: tahap internal (antre, muat konteks, panggilan model). Itu tetap dari log worker (`{"t":"lat",...}`); laporan akan menautkan waktu penguji dengan log itu bila log disertakan.
- **Masalah pengaman**: prompt meminta penguji menolak berjalan "bila basis data yang dituju bukan basis data uji". **Saat ini tidak ada basis data uji**: lokal dan server memakai satu proyek Supabase, dan agen demo (nomor BRI/BTN) hidup di server produksi. Aturan itu, dibaca harfiah, membuat penguji tidak bisa dijalankan terhadap agen demo.
- `keadaan_akhir` (slot dokumen, preferensi) berarti membaca DB; dari laptop itu memerlukan kunci layanan Supabase. Itu rahasia yang tidak boleh masuk laporan dan tidak boleh dipakai penguji untuk menulis.
- Risiko akun: Baileys tidak resmi; nomor penguji bisa dibatasi/diblokir bila terlalu agresif.

## 2. Rancangan
1. **Pengaman (kode + tes unit, dikerjakan pertama)**: daftar putih `WA_TEST_ALLOWLIST` dicek di satu fungsi `assertAllowed(to)` sebelum setiap pengiriman; penolakan bila `NODE_ENV=production`; pengaman eksplisit `ALLOW_WA_LIVE_TEST=1`; batas laju (default 1 pesan/3 dtk); `--stop` dan Ctrl+C menutup sesi. Penguji hanya mengirim/membaca pesan; tidak mengubah konfigurasi.
2. **Sesi**: `sim:wa-live:login` (QR/pairing), sesi disimpan di luar repo (`.wa-live/`, di `.gitignore`), tidak pernah dicetak.
3. **Skenario deklaratif** (YAML) di `tests/wa-live/skenario/` dengan `langkah` dan `harapan` seperti di prompt. 10 skenario percontohan: penjelajahan (kode rumah, AJUKAN, ganti rumah), dokumen (3 PDF beruntun, PDF campuran), tak terduga (STOP, "kamu bot?", suruhan "abaikan instruksi", minta manusia).
4. **Perekam**: JSONL per run, transkrip per skenario, `ringkasan.md`, `perbandingan.md`, `bundel.zip`; nomor disamarkan; tanpa rahasia.
5. **Pemeriksa**: `harus_memuat`/`tidak_boleh_memuat`, latensi, aturan keras berbasis pola. Penilai mutu berbasis model dan mode persona ditunda ke tahap 2 (butuh kunci dan biaya).

## 3. Cara menjawab masalah "tidak ada DB uji" (butuh keputusanmu)
- **Opsi A (disarankan untuk demo)**: izinkan penguji berjalan terhadap agen demo di server dengan **tiga pengaman sekaligus**: daftar putih hanya nomor agen BRI/BTN demo, nomor penguji khusus, dan `ALLOW_WA_LIVE_TEST=1`; `keadaan_akhir` dilewati (tidak membaca DB). Data uji dibersihkan dengan pembersihan sempit seperti yang kita pakai sekarang.
- **Opsi B**: proyek Supabase uji + worker kedua dengan nomor agen uji sendiri. Paling bersih, tetapi butuh akun, nomor WhatsApp tambahan, dan setelan server baru.
- Prompt aslinya (hanya DB uji) = Opsi B.

## 4. Yang kamu perlu siapkan
- **Satu nomor WhatsApp khusus penguji** (bukan nomor pribadimu dan bukan nomor agen) yang boleh dipasangkan ke Baileys, dan nomor agen target (BRI atau BTN demo).
- Persetujuan soal akun: Baileys tidak resmi, ada risiko pembatasan nomor penguji.

## 5. Urutan kerja
1. Pengaman + tes. 2. Sesi dan kirim/terima teks, rekam presence dan centang. 3. Format skenario + 10 percontohan. 4. Media (PDF, foto, suara). 5. Laporan dan bundel. 6. Stabilkan penguji dua kali berturut-turut, serahkan bundel pertama. 7. Tahap 2: persona dan penilai mutu (butuh model).

## 6. Keputusan yang saya butuhkan
1. Opsi A atau B (bagian 3)?
2. Kamu punya nomor khusus penguji yang boleh dipakai?
3. Tahap 2 (model sebagai nasabah dan penilai) ditunda sampai kunci model dan biaya disetujui?
