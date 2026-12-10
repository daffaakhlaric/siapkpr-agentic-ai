# Simulasi agen lewat WhatsApp sungguhan, rancangan

Status: menunggu persetujuan pemilik (10 Des 2026).

## Maksud dan alasan
Pemilik ingin menguji agen WhatsApp dua arah lewat WhatsApp sungguhan sebelum dipakai ke nasabah. Nomor agen (nomor yang di-scan di worker production) mengirim chat ke `WA_ADMIN_NUMBER`. Pemilik membalas dari HP itu seolah-olah nasabah. Alurnya dimulai dari awal: "sudah bergabung dengan SiapKPR", agen meminta dokumen (rekening koran dan lainnya), pemilik mengirim dokumen dan menjawab, agen menanggapi, lalu seterusnya sampai program, setoran, bukti, dan surat.

## Keputusan pemilik
- **Isi pesan dari templat** yang sama dengan produksi. AI (model di Agen AI) hanya dipakai untuk memahami jawaban bebas, lewat `classifyText`. Tidak ada kalimat yang ditulis AI.
- **Pendekatan A:** simulasi berjalan di worker production dengan nasabah karangan di memori. Pesan dikirim sungguhan ke nomor admin, dan balasan dari nomor admin masuk ke simulasi.

## Tujuan
- Mulai simulasi lewat WhatsApp dari halaman **Simulasi chat**, dengan pilihan jenis program (Save to Own atau Pelunasan utang).
- Alur dimulai dari tahap baru bergabung, sebelum program aktif:
  1. Minta dokumen (`onboarding_docs`).
  2. Terima dokumen satu per satu dan sebutkan sisanya.
  3. Berkas lengkap.
  4. Program aktif (`program_welcome`), lalu tahap yang sudah ada: setoran, pengingat, bukti, surat, selesai.
- Pemilik bisa membalas teks bebas, foto, atau PDF dari HP admin. Agen membalas sesuai aturan yang sama dengan produksi.
- Halaman Simulasi chat menampilkan percakapan yang sama (cermin), tombol **Majukan hari** dan **Ke jatuh tempo berikutnya**, serta langkah admin yang sudah ada: setujui atau tolak usulan, validasi bukti, minta tanda tangan, verifikasi atau tolak surat, tutup fasilitas.
- Tombol **Hentikan simulasi**.

## Bukan tujuan
- Penerimaan dokumen lewat WhatsApp untuk **nasabah sungguhan** (simpan ke dokumen lead, OCR rekening koran). Logika pengenalan dokumen dan templatnya dibuat supaya bisa dipakai ulang nanti, tetapi tidak disambungkan ke database pada pekerjaan ini.
- Kalimat yang ditulis AI.
- Banyak simulasi bersamaan, atau simulasi yang bertahan setelah worker restart.

## Anti-tujuan (gagal walau "jalan")
- Simulasi menulis ke database (pesan, kontak, lead, bukti, audit) atau ikut terhitung di laporan, batas laju, atau ringkasan harian.
- Pesan simulasi terkirim ke nomor selain `WA_ADMIN_NUMBER`.
- Agen produksi ikut membalas pesan dari nomor admin selama simulasi aktif, atau simulasi menelan pesan nasabah sungguhan.
- Pesan simulasi tampak seperti pesan resmi tanpa penanda.

## Batasan
- Hanya worker production yang mengirim sungguhan (Baileys). Simulasi WhatsApp hanya bisa dimulai bila worker terhubung (bukan mock) dan `WA_ADMIN_NUMBER` terisi. Bila tidak, tampil pesan yang jelas, dan simulasi di layar yang sudah ada tetap tersedia.
- Templat produksi tidak diubah isinya. Templat baru hanya untuk penerimaan dokumen.
- Jam tenang, batas satu pesan per 24 jam, dan batas per menit tidak berlaku di simulasi (waktu simulasi dikendalikan tombol). Jeda acak 1–3 detik antar pesan tetap dipakai supaya terasa natural dan tidak membanjiri.
- Hanya peran admin SiapKPR (`organization_admin`) yang bisa memulai, sama seperti Simulasi chat sekarang.

## Pendekatan yang dipertimbangkan
| | Cara | Untung | Rugi | Keputusan |
|---|---|---|---|---|
| A | Simulator di worker, transport sungguhan, nasabah karangan di memori, nomor nasabah = nomor admin | Dua arah sungguhan, bisa diulang dari awal, waktu bisa dipercepat, database aman | Hilang saat worker restart; satu sesi | **Dipilih** |
| B | Lead uji sungguhan di database dengan HP = nomor admin | Paling mirip produksi | Waktu nyata (hari, jam tenang); data uji masuk laporan dan audit; sulit diulang; penerimaan dokumen tetap belum ada | Ditolak |
| C | Simulasi di layar, pesan hanya disalin ke WhatsApp | Cepat | Tidak dua arah | Ditolak |

## Rancangan
### Di mana simulasi hidup
- Satu sesi `Simulator` di **proses worker**, karena transport ada di sana. Nasabah karangan "Budi Contoh" memakai nomor `WA_ADMIN_NUMBER` sebagai nomor HP di `MemoryStore` simulasi.
- Pesan keluar: `dispatch(simStore, transport, now)` dengan transport sungguhan. Penerima selalu `WA_ADMIN_NUMBER`; transport wrapper menolak nomor lain.
- Pesan masuk: di `transport.onMessage` worker, bila sesi simulasi aktif dan `normalizePhone(from) === WA_ADMIN_NUMBER`, pesan diteruskan ke `sim.inbound(...)` dan **tidak** ke `handleInbound` produksi. Selain itu tetap ke produksi seperti sekarang.
- Klasifikasi jawaban bebas memakai hook `llm` yang sama dengan produksi (`classifyText` + pengaturan AI dari database).

### Endpoint worker (token worker yang sama)
- `POST /sim` dengan `{ action: "start", kind }`, `{ action: "run", command }`, atau `{ action: "stop" }`.
- `GET /sim` mengembalikan tampilan sesi (bentuk `SimView` yang sudah ada, ditambah `channel: "whatsapp"` dan `stage`).
- Web: `app/api/agent/sim` meneruskan ke worker bila `channel: "whatsapp"` (lewat `workerCall`), dan tetap memakai simulator memori lokal untuk simulasi di layar.

### Tahap baru: onboarding dokumen (di simulator)
- Status awal simulasi WhatsApp: program **belum aktif**, daftar dokumen kurang dari kebijakan dokumen bawaan aplikasi. Untuk karyawan: rekening koran 3 bulan, slip gaji, KTP, sesuai daftar yang sudah dipakai `docs_request`.
- Saat mulai: kirim `onboarding_docs` dengan `{dokumen}` = daftar kurang.
- Foto atau PDF yang masuk saat tahap ini dianggap dokumen pengajuan, bukan bukti atau surat:
  - Jenis dokumen dikenali dari keterangan (kata kunci, mis. "rekening koran", "rek koran", "slip", "gaji", "ktp", "npwp"). Bila tidak jelas, AI memilih di antara dokumen yang masih kurang. Bila tetap tidak jelas, agen bertanya.
  - Templat baru:
    - `doc_received`: "{nama}, {dokumen} sudah kami terima. Masih kurang: {sisa}. Kirim ke chat ini ya."
    - `doc_which`: "{nama}, berkas ini dokumen apa? Contoh: rekening koran, slip gaji, atau KTP."
    - `docs_complete`: "{nama}, berkas Anda sudah lengkap. Tim kami lanjut memeriksa dan mengabari langkah berikutnya."
- Teks bebas di tahap ini dijawab templat yang ada (`reply_greeting`, `reply_clarify`, dsb.).
- **Majukan hari** saat tahap ini menjalankan playbook tagih dokumen yang sama (`docs_request`, lalu `docs_followup` setelah 2 hari).
- Setelah berkas lengkap, tombol **Aktifkan program** (langkah admin) memindahkan simulasi ke tahap program dan mengirim `program_welcome`. Sejak itu berlaku alur simulator yang sudah ada.

### Tahap program (yang sudah ada)
- Bukti bayar dari foto: dibaca OCR worker seperti produksi. Bila nominal tidak terbaca, simulasi memakai nominal jatuh tempo, ditandai "nominal simulasi" di halaman. Bila keterangan foto memuat "kurang", nominal dibuat kurang Rp100.000 untuk menguji ketidakcocokan.
- PDF atau foto saat ada surat menunggu tanda tangan dianggap surat bertanda tangan, sama seperti produksi.

### Penanda simulasi
Setiap pesan simulasi diawali `[SIMULASI] `. Isi templat tidak berubah.

### Halaman Simulasi chat
- Tambah pilihan **Lewat WhatsApp ke nomor admin (•••• 1234)**. Tidak aktif, dengan alasan, bila worker belum terhubung atau `WA_ADMIN_NUMBER` kosong.
- Saat sesi WhatsApp aktif: transkrip diperbarui tiap 3 detik, ada tombol langkah admin, dan tombol **Hentikan simulasi**. Tombol "berperan sebagai nasabah" (kirim teks, bukti, surat) disembunyikan, karena perannya dilakukan dari HP.
- Sesi otomatis berakhir setelah 2 jam tanpa aktivitas.

## Diserahkan ke pembangun (keputusan saya, bisa dikoreksi)
- Penanda `[SIMULASI] ` di awal pesan.
- Jeda 1–3 detik antar pesan simulasi.
- Batas 2 jam tanpa aktivitas.
- Nominal cadangan bukti dan kata "kurang" untuk menguji ketidakcocokan.
- Daftar kata kunci jenis dokumen.

## Pengujian
- Unit: simulator tahap onboarding (minta, terima per jenis, tanya bila tidak jelas, lengkap, aktifkan program), pemilihan rute pesan masuk di worker (admin ke sim, lainnya ke produksi), transport simulasi menolak nomor selain admin, tidak ada tulisan ke store produksi.
- Manual di production: mulai simulasi, kirim rekening koran dari HP admin, terima balasan sisa, lengkapi, aktifkan program, majukan ke jatuh tempo, kirim foto bukti, dan hentikan.

## Tambahan (disetujui pemilik 10 Des 2026): balasan sesuai konteks dan langkah berikutnya
Latar: di production nasabah uji membalas "Ok" atas pesan perpanjangan persetujuan BI Checking ("Balas pesan ini kalau mau kami bantu perpanjang"), lalu agen diam. Aturan 8 Des menganggap "ok/siap/terima kasih" sebagai tanda terima yang tidak dibalas.
1. **"ok/ya/mau" sebagai jawaban.** Bila balasan pendek (intent `ack`) datang ≤ 72 jam setelah pesan agen yang meminta jawaban, ia dibaca sebagai "ya":
   - setelah `consent_renewal` atau `consent_expired`: balas templat `consent_yes`, lalu buat tugas admin "Nasabah setuju perpanjang persetujuan BI Checking";
   - setelah `recovery_offer` (playbook pemulihan): balas templat `recovery_yes`, lalu teruskan ke admin "Nasabah menerima jadwal baru".
   Tanpa pesan bertanya seperti itu, "ok" tetap tidak dibalas, kecuali poin 2 berlaku.
2. **Langkah berikutnya.** Setelah poin 1, atau setelah "ok" biasa bila nasabah masih punya hal yang harus dilakukan, agen mengirim templat `next_steps` berisi daftar bernomor dari data. Paling banyak sekali per 24 jam per nasabah. Isi daftar:
   - dokumen kurang (`missingDocuments`, `documentList`);
   - surat menunggu tanda tangan (`pendingDeclarations`);
   - pembayaran berikutnya (`nextPayment`);
   - bila belum ada program: "tim kami akan menghubungi Anda untuk memilih program: Pelunasan utang (melunasi pinjaman bermasalah supaya riwayat kredit membaik) atau Save to Own (menabung DP rumah 6 atau 12 bulan)".
3. **Lepas pesan tertahan saat opt-in.** Saat `syncContacts` membuat atau memperbarui kontak, tindakan ke nasabah itu yang berstatus `ditahan` dengan alasan "Nomor belum opt-in atau sudah berhenti." dan belum lewat `not_after` dikembalikan ke `disetujui`. Relevansi tetap diperiksa `dispatch` seperti biasa.
