# Rencana: koleksi dokumen WhatsApp yang mengenali isi dokumen

Status: **Tahap A sampai E dikerjakan** (16 Des 2026, cabang feat/agen-pendamping, belum di-deploy). Yang ditunda dan alasannya ada di bagian 7.

Berlaku untuk semua organisasi (SiapKPR, BRI, BTN): pipeline berkas ada di jalur WhatsApp bersama (`scripts/wa-worker.ts`, `lib/v4/agent`, `lib/v4/companion`), jadi satu perubahan berlaku untuk semuanya.

## 1. Temuan: yang sudah ada

Sebagian besar prinsip di prompt sudah dipenuhi sebagian. Rencana ini menambal celahnya, bukan menulis ulang.

| Kebutuhan prompt | Kondisi sekarang | Lokasi |
|---|---|---|
| Jenis, pemilik, periode dari isi, bukan keterangan | **Sudah.** `classifyDocument` membaca teks/OCR; keterangan dan nama file hanya sinyal tambahan | `companion/document-router.ts` |
| Ambang keyakinan (simpan / tanya / antrean / tolak) | **Sudah**, ambang `docAuto` / `docAsk` diatur admin | `decideRoute`, `settings` |
| Duplikat (hash), PDF berpassword, screenshot rekening, halaman terpotong, periode di luar permintaan, bukan milik nasabah | **Sudah** sebagai `ProblemCode` | `document-router.ts` |
| Mode Bayangan untuk router | **Sudah** (`opts.shadow`) | `document-intake.ts` |
| Tanya periode ke nasabah dan memproses jawabannya | **Sudah** (`answerDocQuestion`) | `document-intake.ts` |
| Admin memindahkan atau menolak berkas | **Sudah** (`adminMapDocument`, `dismissDocRoute`) | `document-intake.ts` |
| Daftar kebutuhan per bulan | **Sebagian.** `documentGaps` menghitung slot bulanan dari tanggal hari ini (3 bulan slip, `statement_months` rekening koran). Belum ada tabel slot dengan status | `financial-documents.ts` |
| Dukungan satu PDF banyak periode | **Sebagian.** `r.periods` bisa berisi banyak bulan; belum ada klasifikasi per halaman untuk PDF campuran (KK + buku nikah + NPWP) |
| Satu balasan per gelombang | **Belum.** Hanya satu balasan "menunggu admin" per 10 menit. Berkas yang dipetakan membalas **satu per berkas** (`replyMapped`) | `routeInboundFile` |
| KTP pasangan, buku nikah, NPWP sebagai slot | **Belum.** `DocKind` hanya `statement/salary/employment/ktp/kk/nib/other` | `document-router.ts` |
| Debounce gelombang kiriman | **Belum** | - |
| Tangga pengingat 4 tingkat dengan batas harian | **Sebagian.** Ada `docsCycle` dan jam kirim (`send-time.ts`), belum tangga 4 tingkat berbasis tabel pekerjaan | `docs-step.ts` |
| Tanda baca (centang biru) sebelum memproses | **Sebagian.** `markRead` jalan **setelah** pesan selesai diproses, bukan sebelum | `wa-worker.ts:164-169` |
| Dot typing segera | **Ada** (`presence composing` saat pesan masuk, `goOnline` sebelum mengetik). Belum diperbarui tiap 8 sampai 10 detik dan belum dijamin `paused` di semua jalur error | `baileys.ts`, `wa-worker.ts` |
| Balasan reaktif didahulukan dan jeda 0,5 sampai 1 dtk | **Sudah** (commit eb0232f, 95febe7). 95febe7 **belum di-deploy** | `engine.ts`, `wa-worker.ts` |
| Log latensi per tahap, `sim:latensi` | **Belum** | - |
| Harness simulasi | **Ada** simulator (`agent/simulator.ts`, `sim-transport.ts`) yang bisa dipakai ulang; belum ada dataset dokumen palsu berlabel | `lib/v4/agent/simulator.ts` |

## 2. Perubahan yang diusulkan

Urut dari paling berisiko rendah dan bernilai tinggi.

### Tahap A: perbaikan cepat tanpa mengubah model data
1. Deploy 95febe7 (dot typing + plan berat ditunda), lalu ukur.
2. `readMessages` dikirim **saat pesan masuk**, sebelum pemrosesan.
3. Dot typing diperbarui tiap 8 dtk selama agen bekerja, dimatikan di `finally` (termasuk error, STOP, timeout).
4. Log latensi terstruktur per tahap (masuk, unduh, konversi, klasifikasi, pencocokan, balasan, kirim) tanpa isi dokumen.
5. `npm run sim:latensi` memakai simulator yang ada untuk persentil p50 dan p95. **Saya laporkan tahap terlambat sebelum mengoptimalkan.**

### Tahap B: gelombang kiriman dan satu ringkasan
1. Debounce per nasabah: jendela 20 sampai 30 dtk, diperpanjang tiap file baru, batas 2 menit (konfigurasi di `settings`). Pesan teks tanpa lampiran memakai 3 sampai 6 dtk.
2. Satu ack per gelombang ("Saya terima, saya baca dulu ya"), lalu satu ringkasan: yang dikenali dan yang masih kurang lengkap dengan periode. Berkas diproses paralel (konkurensi 3).
3. Penyusun ringkasan membaca daftar kurang dari database (`documentGaps`), bukan dari ingatan model.
4. Pesan permintaan dokumen menyebut periode tepat ("Slip gaji Okt, Nov, Des 2026").

### Tahap C: model slot dan jenis baru
1. Tambah jenis `npwp`, `buku_nikah`, `ktp` pasangan (owner `co_borrower`) ke `DocKind` dan `documentGaps` (hanya bila menikah).
2. Klasifikasi per halaman untuk PDF campuran, lalu kelompokkan per jenis.
3. Tabel baru lewat migrasi aman (hanya menambah): `incoming_files`, `file_classifications` (versi model dan prompt), `document_slots`. Dokumen yang sudah ada **tidak dimigrasi paksa**; slot dihitung dari `financial_documents` yang sudah ada sampai tabel baru terisi.
4. Keluaran klasifikasi divalidasi zod, ditolak dan diulang sekali bila tidak valid. Model tetap hanya melihat teks tersamarkan (`maskForModel`), tidak ada data baru keluar ke layanan lain.

### Tahap D: jeda panjang dan pengingat
1. Prior "terakhir diminta" meluruh setelah 30 menit.
2. Ringkasan setelah jeda lebih dari 6 jam diawali satu kalimat singkat dan hanya menyebut yang kurang.
3. Tabel pekerjaan pengingat (idempotent, kunci per nasabah, WIB eksplisit), tangga 4 tingkat 1 hari / 3 hari / 7 hari / 14 hari, maksimum 4, aktivitas nasabah mengulang tangga. Satu pesan proaktif per nasabah per hari lintas semua topik, jam kirim 09.00 sampai 19.00 WIB. "Besok jam 8" menjadwalkan satu pengingat dan menahan tangga.
4. Admin melihat dan menjeda pengingat di Pusat otomasi; tercatat di audit log.

### Tahap E: simulasi, metrik, dan Mode Bayangan
1. Generator dokumen palsu berlabel (DUMMY / SIMULASI, identitas karangan) dengan variasi buram, terpotong, miring, screenshot, berhalaman banyak, campuran.
2. 48 skenario sebagai skrip dengan **jam palsu**, dijalankan lewat transport tiruan (`sim-transport`), tanpa pesan nyata.
3. `npm run sim:dokumen` mencetak tabel metrik dan menyimpan JSON per run; kriteria lulus sesuai prompt (salah tempat diam-diam = 0, tepat satu ringkasan per gelombang).
4. Mode Bayangan produksi: klasifikasi baru berdampingan dengan yang lama, hanya mencatat selisih.

## 3. Hal yang tidak berubah
Persetujuan manusia untuk tindakan finansial, opt-in/STOP, jam senyap, rate limit, audit log, dan aturan skor/uang V4.

## 4. Batasan jujur yang perlu Anda tahu
- **Akurasi klasifikasi tidak bisa dibuktikan tanpa model dan dokumen**. Simulasi dengan dokumen palsu mengukur logika pencocokan, debounce, dan pesan. Akurasi baca-gambar nyata (target 97%) hanya bisa diukur dengan model sungguhan pada dokumen contoh; itu butuh persetujuan Anda untuk pemakaian API berbayar.
- Target "balasan pertama p95 di bawah 3 dtk" bergantung pada kecepatan model penyedia. Bila tidak tercapai, saya laporkan angka dan tahap penyebabnya, tidak melonggarkan target diam-diam.
- Cloud API (bukan Baileys) tidak punya dot typing; di sana kosong tanpa error.
- Pekerjaan ini besar (kira-kira lima tahap di atas). Saya usulkan dikerjakan bertahap dengan tes lulus dan Anda menyetujui tiap tahap sebelum deploy.

## 5. Pertanyaan keputusan
1. Mulai dari **Tahap A + B** (kecepatan, tanda baca, debounce, satu ringkasan) dulu, lalu C sampai E?
2. `statement_months` default tetap 6, atau ikut kebijakan per organisasi (BRI/BTN)?
3. Pengingat otomatis (Tahap D) di organisasi demo BRI/BTN **dimatikan** agar tidak mengirim ke nomor uji. Setuju?

## 6. Catatan Tahap A dan B (selesai di cabang feat/agen-pendamping)
- Centang biru dan "mengetik" dikirim begitu pesan tiba, sebelum media diunduh (pengait `onArrive` di Baileys), untuk nomor nasabah yang dikenal. "Mengetik" dijaga tiap 8 dtk sampai balasan terkirim atau batas 30 dtk (40 dtk untuk berkas), lalu ditutup dengan `paused`.
- Setiap balasan dan pengiriman dicatat sebagai baris log JSON `{"t":"lat","stage":...,"ms":...}` (tanpa isi pesan dan nomor): `tiba_ke_tanda_baca`, `proses_pesan`, `proses_berkas`, `tiba_ke_selesai_proses`, `balasan_antre`, `kirim`.
- `npm run sim:latensi`: 200 percakapan simulasi (teks, teks dengan antrean proaktif lebih dulu, satu berkas, tiga berkas). Mengukur kode kita saja; waktu model dan jaringan WhatsApp diukur di produksi lewat log di atas.
- Gelombang berkas (`lib/v4/companion/doc-wave.ts`): satu ack ("Saya terima, saya baca dulu ya.") per gelombang, lalu satu ringkasan setelah jendela 20 dtk sejak berkas terakhir (batas 2 menit sejak berkas pertama). Ringkasan memuat yang dikenali, yang ditolak beserta alasannya, dan daftar yang masih kurang dari database.
- Belum dikerjakan di Tahap A/B: debounce 3 sampai 6 dtk untuk pesan teks (sengaja ditunda karena menambah jeda balasan), pertanyaan periode ("1 untuk Juni") dan antrean admin masih berupa pesan terpisah, pemrosesan berkas paralel, ack foto menunggu OCR foto (bukan di bawah 2 dtk).

## 7. Catatan Tahap C, D, E
**Dibangun**
- C: jenis NPWP dan buku nikah (disimpan sebagai `other` dengan `metadata.doc_type`, satu kunci opsional ditambahkan ke skema metadata; aturan V4 tidak berubah), PDF campuran dipecah per halaman (`doc-split.ts`), daftar slot khusus WhatsApp (`doc-slots.ts`, tidak menyentuh `documentGaps`), skema klasifikasi zod dengan satu kali ulang (`doc-classification.ts`). Perluasan "masih kurang" (KTP pasangan, KK, buku nikah, NPWP) di ringkasan hanya aktif bila `docSlotsExtended` menyala (bawaan mati).
- D: tangga pengingat 1/3/7/14 hari (`doc-reminders.ts`) di atas antrean tindakan yang ada, tanpa tabel baru. Bawaan MATI (`docReminder.enabled`). Janji nasabah ("besok jam 8"), balasan NANTI (tunda 3 hari), jam kirim 09.00 sampai 19.00 WIB (jam balasan nasabah bila ada), pemeriksaan ulang tepat sebelum kirim (nasabah baru aktif, dokumen lengkap, batas 1 pesan proaktif per hari, setoran diutamakan), tertunda ke admin setelah tangga habis. Tes dengan jam palsu: `tests/doc-reminders.test.ts`.
- E: `npm run sim:dokumen` (21 skenario terukur, dokumen contoh bertanda SIMULASI - DUMMY di `scripts/sim-docs/gen.ts`), hasil disimpan di `.sim/` dan dibandingkan dengan run sebelumnya.

**Ditunda atau belum**
- Tabel `incoming_files`, `file_classifications`, `document_slots` TIDAK dibuat: tidak ada migrasi produksi tanpa persetujuan; slot diturunkan dari dokumen tersimpan dan jejak router. Penyimpanan `versi_model`/`versi_prompt` menunggu tabel itu.
- Bulan slot belum "dibekukan": slot dihitung ulang dari tanggal hari ini (bergeser di pergantian bulan, sama seperti `documentGaps`).
- Klasifikasi oleh model (vision, per halaman untuk foto), foto buram/terpotong/miring/screenshot, PDF berpassword, dan pesan suara dengan transkripsi: belum diukur (tidak ada model/OCR di simulasi); 27 skenario dicatat sebagai "tidak diukur" beserta alasannya.
- Koreksi periode oleh nasabah ("itu salah, harusnya Nopember"), pertanyaan "mana yang dipakai" untuk dua berkas berbeda di slot yang sama: belum ada.
- Tampilan pengingat berikutnya, jeda, dan percepat di Pusat otomasi serta Mode Bayangan klasifikasi di produksi: belum dibuat. Pengingat yang terjadwal sudah muncul sebagai tindakan di antrean admin dan dapat dibatalkan dari sana; tangga bisa dimatikan dengan `docReminder.enabled`.
- Pengingat "mendesak" dan peringatan p95 di Pusat otomasi: belum.
- Keputusan untuk pemilik: skenario 38 (pesan di jam senyap). Saat ini balasan atas pesan masuk tetap dikirim di jam senyap; hanya pesan proaktif ditahan. Prompt meminta tanpa balasan sama sekali; belum diubah.
