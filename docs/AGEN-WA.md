# Agen AI Admin SiapKPR (WhatsApp)

> **Baileys bukan API resmi WhatsApp.** Nomor pengirim dapat diblokir sewaktu-waktu dan pemakaiannya
> melanggar ketentuan WhatsApp. Pakai nomor khusus, bukan nomor pribadi. Untuk produksi bank, putuskan
> dulu apakah pindah ke WhatsApp Business Cloud API (`cloud-api` masih kerangka kosong).

## Bagian-bagiannya
| Bagian | Lokasi |
|---|---|
| Aturan, templat, penjadwal, pengiriman | `lib/v4/agent/` |
| API admin (hanya peran internal SiapKPR) | `app/api/agent/route.ts` |
| Halaman Agen AI, Integrasi WhatsApp, tab Percakapan | `components/bank/agent-pages.tsx` |
| Worker (proses terpisah) | `scripts/wa-worker.ts` |
| Halaman Bukti bayar | `components/bank/proof-page.tsx` |
| Skema | `supabase/migrations/202612090001_wa_agent.sql`, `202612090002_payment_reverse.sql` |

## Menyalakan
1. **Migrasi.** Terapkan `202612090001_wa_agent.sql` lalu `202612090002_payment_reverse.sql` (mengganti fungsi `v4_commit`). Database lokal dan server sama, jadi cukup sekali
   dan langsung berlaku untuk keduanya.
2. **Paket.** `baileys` dan `qrcode` sudah ada di `package.json`; cukup `npm install`.
3. **Env** (nama saja; isi di `.env.local` atau env server, jangan di repo):

   | Nama | Dipakai | Keterangan |
   |---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` | web, worker | sudah ada |
   | `INTEGRATION_ENCRYPTION_KEY` | web, worker | harus sama di keduanya; mengenkripsi sesi, nomor, isi pesan |
   | `WA_ORG_ID` | worker | id organisasi SiapKPR |
   | `WA_WORKER_TOKEN` | web, worker | acak, minimal 24 karakter, sama di keduanya |
   | `WA_WORKER_PORT` | web, worker | default 3101 |
   | `WA_TRANSPORT` | web, worker | `mock` (default) atau `baileys` |
   | `WA_ADMIN_NUMBER` | web, worker | tujuan pesan uji dan ringkasan harian |
   | `WA_AGENT_USER_ID` | web, worker | id auth anggota finance/admin; validasi bukti otomatis dicatat atas nama akun ini. **Buat akun khusus "Agen WhatsApp"**, jangan id petugas sungguhan |
   | `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` | worker | cadangan saja. Kunci dan model diatur dari halaman **Agen AI** (kartu Model AI), disimpan terenkripsi di database; yang di database dipakai lebih dulu dan berlaku di lokal maupun server tanpa menyentuh env |

4. **Worker**, di mesin yang sama dengan server web (web memanggilnya lewat `127.0.0.1`):

   ```bash
   npx tsx scripts/wa-worker.ts
   ```

   Di server pakai pengawas proses yang sudah dipakai untuk web (pm2/systemd) agar hidup lagi setelah
   restart. Jalankan **satu** worker saja: dua worker dengan sesi yang sama saling memutus.
5. **Pilih transport.** Menu Integrasi WhatsApp → transport `baileys`, simpan. Worker beralih dalam sekitar 10 detik.
6. **Tautkan.** Di halaman yang sama: QR atau kode pairing. Kode hanya ada di memori worker.
7. **Kontak** dibuat otomatis dari nomor HP di data nasabah (dianggap opt-in). Nyalakan sakelar utama di halaman Agen AI.
8. **Master proyek** (menu admin): isi rekening program, tipe unit, harga, dan spek per proyek, lalu pilih proyek nasabah di formulir langkah Properti. Bukti nasabah tanpa proyek berekening masuk antrean admin. Migrasi: `202612100001_property_project.sql`.

## Alur percakapan
| Tahap | Pemicu | Yang dilakukan agen |
|---|---|---|
| Program mulai | program aktif, belum ada pembayaran | sambutan berisi pembayaran pertama |
| Surat | admin klik **Minta tanda tangan** di tab Pernyataan | menyiapkan kiriman PDF (menunggu persetujuan admin) |
| Follow up surat | H+2 dan H+5 setelah terkirim | pengingat; H+9 masuk antrean admin |
| Surat kembali | nasabah kirim PDF, atau foto berketerangan SURAT | simpan ke Dokumen, catat "ditandatangani", admin yang memverifikasi |
| Surat ditolak | admin menolak | minta tanda tangan ulang |
| Pembayaran | H-3, H-1, hari H, H+1, H+3, lalu tiap 7 hari | pengingat; bukti divalidasi |
| Selesai | target DP tercapai, atau semua tugas dan konfirmasi kreditur beres | ucapan selesai, tanpa janji persetujuan KPR |

Obrolan: salam, jadwal, nominal, progres, janji bayar, "sudah transfer", cara unggah, dan surat dijawab otomatis.
Pesan yang tidak dipahami ditanyakan sekali, lalu diserahkan ke admin. Keringanan dan keluhan langsung ke admin.
Jawaban memakai templat tetap (bukan teks LLM).

**Salinan surat di WhatsApp** menyamarkan nomor panjang (NIK, rekening) dan tidak mencantumkan kreditur, KOL, atau outstanding.
Artinya yang ditandatangani nasabah bukan salinan identik dengan PDF yang direview: **minta tim legal memutuskan apakah itu sah**.
Syarat agar surat terkirim: template disetujui legal, isi direview, lalu Minta tanda tangan.

## Menjalankan di server (docker compose)
Worker adalah service `wa-worker` di `docker-compose.yml` (image: `deploy/Dockerfile.worker`), ikut terbangun dan restart otomatis
bersama web lewat `bash deploy/deploy.sh`. Web menjangkaunya lewat jaringan internal compose (`WA_WORKER_URL`), portnya tidak dibuka ke luar.
1. Pastikan `.env` di server berisi: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `INTEGRATION_ENCRYPTION_KEY`, `WA_ORG_ID`,
   `WA_WORKER_TOKEN` (24+ karakter), `WA_TRANSPORT=baileys`, `WA_AGENT_USER_ID`, `WA_ADMIN_NUMBER`. Skrip deploy mencetak nama variabel yang belum ada.
2. Jalankan deploy. Cek: `docker compose logs wa-worker --tail 30`.
3. Buka **Integrasi WhatsApp**, pilih Baileys, tautkan nomor khusus agen (QR atau kode). Sesi tersimpan terenkripsi di database,
   jadi build ulang tidak meminta scan lagi.
4. Isi kunci dan pilih model di **Agen AI > Model AI**, tekan Uji koneksi. Worker membacanya ulang tiap menit.
5. Mulai dari mode **Simulasi** di Pusat otomasi, baru ke Normal.

**Deploy tanpa password (opsional).** Buat key khusus deploy sekali, lalu skrip di `deploy/` memakainya otomatis (`~/.ssh/siapkpr_deploy`):
```powershell
ssh-keygen -t ed25519 -f $HOME.sshsiapkpr_deploy -N '""'
type $HOME.sshsiapkpr_deploy.pub | ssh root@<IP_SERVER> "cat >> ~/.ssh/authorized_keys"
```
Baris kedua meminta password server satu kali. Jangan menyimpan password di berkas. Key bisa dicabut dengan menghapus barisnya di `authorized_keys`.

**Hanya satu pengirim sungguhan.** Setelah worker server hidup, worker di laptop harus mock (`WA_TRANSPORT` kosong/`mock` di `.env.local`) atau mati;
dua worker Baileys untuk satu nomor saling memutus sesi. Worker mock di laptop tetap aman dipakai untuk uji: ia tidak menulis apa pun.
Menjalankan di laptop: `NODE_OPTIONS=--conditions=react-server npx tsx scripts/wa-worker.ts` (tanpa kondisi itu, impor `server-only` melempar galat).

## Simulasi
Menu **Simulasi chat** (`/operations/simulator`): mesin agen yang sama dengan data karangan di memori. Tidak menulis database
dan tidak mengirim WhatsApp. Majukan hari, berperan sebagai nasabah dan admin.

**Kanal WhatsApp** (10 Des 2026): pilih "Lewat WhatsApp ke nomor admin". Worker production mengirim pesan sungguhan ke `WA_ADMIN_NUMBER`, diawali `[SIMULASI] `, dan balasan dari nomor itu (teks, foto, PDF) masuk ke simulasi, bukan ke agen produksi. Mulai dari tahap baru bergabung: minta berkas, berkas diterima per jenis (dikenali dari keterangan, lalu AI), berkas lengkap, **Aktifkan program**, lalu alur program biasa. Syarat: worker Baileys terhubung dan `WA_ADMIN_NUMBER` terisi. Satu sesi per worker, hilang saat worker restart, berakhir setelah 2 jam tanpa aktivitas. Tidak ada yang ditulis ke database; bukti bayar dibaca OCR tanpa disimpan (tak terbaca = nominal jatuh tempo, keterangan "kurang" = kurang Rp100.000).

**Balasan "ok" sesuai konteks** (10 Des 2026): "ok/ya/siap" ≤ 72 jam setelah pesan perpanjangan persetujuan BI Checking atau tawaran jadwal baru dibaca sebagai "ya" (balasan templat + tugas admin). Setelah itu, atau setelah "ok" biasa, agen mengirim **langkah berikutnya** (berkas kurang, surat yang perlu ditandatangani, pembayaran berikutnya, atau pilihan program) paling banyak sekali per 24 jam. Pesan yang tertahan karena nomor belum opt-in dilepas otomatis begitu nomornya menjadi kontak.

## Pengaman
- Tanpa `WA_TRANSPORT=baileys` di env **worker**, tidak ada pesan keluar apa pun pilihan di halaman admin.
  Pengirim sungguhan sekarang worker server; jangan jalankan worker `baileys` kedua (mis. di laptop) untuk nomor yang sama.
- Worker mock tidak menulis `wa_session` maupun antrean, jadi tidak mengganggu worker server.
- Sakelar utama mati secara default. Tanpa opt-in tidak ada pesan. `STOP`/`BERHENTI` langsung berlaku.
- Jam tenang 20.00–07.00 WIB, maksimal satu pesan otomatis per nasabah per 24 jam (balasan dikecualikan),
  6 pesan/menit, 300/hari, 20 nomor baru/hari, jeda acak 8–25 detik. Pesan yang disetujui admin lewat
  "Setujui dan kirim" tidak menunggu batas 24 jam.
- Angka di pesan hanya dari data. Pesan yang memuat angka lain atau nomor panjang ditahan.
- LLM hanya mengelompokkan balasan (angka disamarkan); teksnya tidak pernah dikirim ke nasabah.
- Kirim gagal diulang 3 kali (1, 5, 15 menit), lalu "perlu manual".

## Validasi bukti bayar
- Otomatis hanya bila: nominal, rekening, tanggal, belum dipakai, tanpa jejak edit, keyakinan OCR >= ambang,
  rekening proyek nasabah terisi, `WA_AGENT_USER_ID` valid, agen menyala, dan nomor milik satu nasabah saja.
- Pembayaran dicatat lewat mesin yang sama dengan tab Pembayaran. **Batalkan validasi** menambah aksi
  `payment-reverse`; posting ledger asli tetap, pembatalan dicatat di `v4_posting_reversals`.
- **Risiko:** foto bukan bukti uang masuk. Pemeriksaan edit hanya membaca metadata (WhatsApp sering
  membuangnya). Rekonsiliasikan dengan mutasi rekening, atau set kemampuan ini ke `usulan`.

## Belum ada
- Cloud API resmi; pengiriman dokumen/PDF dari alur agen; editor templat di UI; deteksi "saldo turun";
  tautan perpanjangan persetujuan (belum ada halaman nasabah); skor mentah ke nasabah.
- Deteksi suntingan gambar yang sungguhan, dan pencocokan dengan mutasi rekening.
- Kalimat alasan prioritas dari LLM (memakai templat tetap).
- Pengguna sebagian WhatsApp yang pengirimnya hanya berupa LID (tanpa nomor) tidak terbaca.

## Tes
```bash
npx tsx --test tests/*.test.ts tests/*.test.tsx
node tests/database.mjs
```
Semua memakai transport tiruan dan data contoh. Dengan pustaka asli baru teruji sampai QR muncul; menautkan nomor, kirim, dan terima **belum diuji**.

## Inbox (10 Des 2026)
Menu **Inbox** (`/operations/inbox`): semua percakapan WhatsApp nasabah, balas langsung, penanda Agen AI/Admin, label, filter (belum dibaca, admin, perlu admin). Membalas atau Ambil alih menjeda agen; agen aktif lagi otomatis 1 jam setelah pesan admin terakhir (jeda keluhan/keringanan/nomor bersama tidak). Butuh migrasi `202612120001_wa_conversation.sql` untuk label, status dibaca, dan aktif-lagi-otomatis; tanpa migrasi inbox tetap jalan tanpa fitur itu.

## Save to Own terpadu (10 Des 2026)

Program Save to Own sekarang satu program: tabungan DP dan pelunasan utang SLIK berjalan bersamaan selama 3, 6, atau 12 bulan. Khusus admin SiapKPR (portal BTN tidak melihatnya). Rancangan: `docs/superpowers/specs/2026-12-10-save-to-own-terpadu-design.md`.

**Alur di tab Program → Save to Own (detail nasabah):**

1. **Susun rencana.**
   - "Ambil N utang dari SLIK" memasukkan utang yang masih berjalan dari snapshot SkorPintar.
   - Utang diurutkan: KOL terburuk dulu, lalu sisa utang terkecil. Admin bisa mengubah urutan atau mengeluarkan utang.
   - Setoran per bulan = target DP dibagi periode.
   - Utang ditempatkan utuh di bulan pertama yang anggarannya cukup, dan baru dicicil bila lebih besar dari anggaran satu bulan.
   - Kalau tidak muat, muncul peringatan dan saran periode yang lebih panjang.
2. **SP.** Buat SP, lalu PDF (format contoh SP SiapKPR, nomor `NNN/SPKK/SiapKPR/<bulan Romawi>/<tahun>`), lalu tinjau, lalu kirim ke nasabah. Agen mengirim salinan dengan NIK disamarkan dan tanpa baki debet. Setelah itu unggah SP bertanda tangan dan verifikasi.
3. **Aktifkan.** Hanya bisa setelah SP terverifikasi. Rekening koran dan slip gaji boleh menyusul.
4. **Berjalan.**
   - Tugas setoran selesai otomatis dari pembayaran terverifikasi.
   - Tugas pelunasan selesai dari konfirmasi lunas kreditur.
   - Tugas lain dicentang admin.

**Pesan agen (otomatis):**
- `sto_deposit_h3` / `sto_deposit_h0`: pengingat setoran.
- `sto_debt_due`: H-7, pinjaman yang dijadwalkan lunas bulan itu, sekaligus minta bukti lunas. Tanpa nominal.
- `sto_tasks_pending`: H-5, tugas admin yang belum selesai.
- `sto_late`: terlambat, dengan eskalasi lewat `late_risk`.
- `monthly_sto`: rangkuman bulanan.
- Jawaban "ok" dan "apa selanjutnya" menyebut tugas bulan berjalan.

**Kode:**
- `lib/v4/sto-plan.ts`: penyusun rencana.
- `lib/v4/sto-engine.ts`: aksi `sto-save` dan `sto-task`.
- `lib/v4/sto-sp.ts` dan `declaration-pdf.ts`: SP.
- `components/bank/sto-tab.tsx`: tab Save to Own.
- `lib/v4/agent/tools.ts`: pengingat.

Migrasi nomor SP ada di `supabase/migrations/202612130001_sto_sp_number.sql`.

## Agen pendamping, Fase 1 (10 Des 2026)

Agen AI dan Pusat otomasi digabung menjadi satu halaman **Agen pendamping** (`/operations/companion`). Alamat lama (`/operations/agent`, `/operations/automation`) dialihkan. Rancangan: `docs/PROMPT-AGEN-PENDAMPING-NASABAH.md`; hasil baca kode: `docs/superpowers/specs/2026-12-10-agen-pendamping-langkah0.md`.

**Satu siklus.** `lib/v4/companion/lifecycle.ts`:
- `stageOf` memberi tahap per nasabah: prospek (Fase 3B), onboarding, surat, berjalan, menuju_lulus, lulus (konfirmasi admin, Fase 5), berhenti.
- `nextActions` menggantikan penggabungan `journeyDue` + `listDueActions` di `plan()`. Jadwal, template, dedupe key, dan urutan antrean **identik** (dibuktikan tes `companion-lifecycle`); yang ditambah hanya tahap dan alasan.

**Halaman, enam tab:**
1. **Hari ini:** sakelar agen, perlu admin, prioritas, peringatan dini, pesan terjadwal hari ini beserta alasannya, riwayat.
2. **Nasabah dalam program:** papan satu kolom per tahap; kartu menunjukkan risiko, jumlah pesan hari ini, dan langkah berikutnya.
3. **Dokumen masuk:** placeholder sampai pembaca dokumen aktif (Fase 2).
4. **Aturan:** kemampuan (hidup/mati), aturan tambahan (playbook), koreksi admin, dan registri agen.
5. **Kinerja:** angka dari log agen; metrik lengkap menyusul bersama kemampuannya.
6. **Pengaturan:** sakelar utama, model AI, dan satu kartu **Batas dan pagar pengaman** (gabungan "Pagar pengaman" dan "Batas laju" yang dulu terpisah). Halaman WhatsApp kini hanya untuk koneksi.

**Playbook.**
- Tiga pembungkus (`pengingat_setoran`, `validasi_bukti`, `resume_bulanan`) tidak lagi tampil. Perilakunya tetap berjalan sebagai kemampuan, dan kebijakan aktif/mati di `agent_policy` tidak diubah.
- `tagih_dokumen` dan `onboarding` tampil sebagai satu entri. Keduanya tetap tersimpan dan berjalan sebagai kode masing-masing, dan sakelar serta otonomi diterapkan ke keduanya.
- `pemulihan`, `paket_bank`, dan playbook buatan admin tetap seperti sekarang.
- Cek data produksi: tidak ada perubahan admin yang perlu dibawa. `onboarding` dan `paket_bank` tersimpan sama dengan bawaan, dan `agent_policy` hanya memuat `rescore_news` dan `silent_followup` (otomatis).

**Penagihan dokumen (perubahan perilaku).** Sebelumnya hanya nasabah tanpa program, 2 sampai 30 hari sejak pengajuan. Sekarang:
- Nasabah dengan program draf ikut ditagih (aturan 30 hari sama).
- Nasabah tahap berjalan ditagih 2 hari setelah program aktif, satu kejadian per bulan (`docs:tagih_dokumen:<lead>:<bulan>`).
- Program selesai tidak ditagih.

**Registri agen.** `lib/agents/registry.ts`: daftar putih alat dan aksi tulis per agen. `pendamping_nasabah` (Jennie) aktif; `pembaca_dokumen` (Fase 2), `onboarding_prospek` (Fase 3B, wajib batas biaya), dan `analis_kredit` belum aktif dan tidak bisa memakai alat apa pun. Tidak ada agen yang boleh mengubah uang, jadwal, atau memverifikasi dokumen.

## Pembaca dan pemeta dokumen, Fase 2 (10 Des 2026)

Berkas yang dikirim nasabah lewat WhatsApp dibaca **isinya**, bukan hanya keterangannya, lalu dipetakan ke tab Dokumen sebagai jenis, pemilik, dan periode yang benar. Verifikasi tetap petugas: dokumen hanya disimpan sebagai `uploaded`, dengan riwayat "dipetakan otomatis oleh agen" beserta alasannya.

**Alur** (`lib/v4/companion/`):
- `document-evidence.ts` mengumpulkan bukti dengan pembaca yang sudah ada: teks PDF (`pdfjs`), tabel transaksi dan periode (`statement-parser`), bank dan pemilik rekening (`statement-meta`), slip gaji dan surat kerja (`document-extract`), serta OCR untuk foto dan PDF pindaian.
- `document-router.ts` (murni) menentukan jenis, pemilik, periode, keyakinan, dan masalah.
- `document-intake.ts` mengerjakan keputusannya dan dipanggil dari `handleInbound` sebelum alur surat dan bukti bayar.

**Jenis dan periode dari isi.**
- Rekening koran: periode dari tanggal transaksi, jadi satu PDF Juni sampai Agustus menjadi tiga bulan.
- Slip gaji: periode dari tanggal bayar.
- Keterangan pengirim hanya sinyal tambahan. Bila bertentangan dengan isi (mis. "juli" padahal isinya Juni), isi yang dipakai dan berkas ditandai `keterangan_bertentangan`, lalu nasabah diberi tahu dicatat sebagai apa.
- NIK saja tidak membuat berkas terbaca sebagai KTP, karena slip gaji sering mencantumkannya.

**Pemilik.** Nama pemegang rekening atau karyawan dicocokkan dengan pemohon dan pasangan (urutan kata bebas, salah ketik satu huruf dimaafkan). Tidak cocok dengan keduanya berarti "bukan milik nasabah": tidak dipetakan, masuk antrean admin.

**Keputusan menurut keyakinan** (ambang di tab Aturan; bawaan 90% dan 60%):
- **Simpan otomatis:** nasabah dibalas "sudah kami terima" beserta sisa dokumen yang kurang.
- **Di antara kedua ambang:** satu pertanyaan pilihan ("Balas 1 untuk Juni 2026, 2 untuk Juli 2026"). Jawaban angka atau nama bulan menyelesaikan pemetaan. Tanpa jawaban 72 jam, berkas tetap di antrean admin.
- **Di bawah ambang bertanya, atau bukan milik nasabah:** antrean **Dokumen masuk** dengan dugaan dan buktinya. Admin memilih dengan satu klik ("Terima dugaan") atau mengubah dulu. Pilihan yang berbeda dari dugaan dicatat (`admin_accepted: false`) untuk ukuran akurasi di Fase 6.

**Masalah umum, dijawab otomatis ke nasabah:** berkas ganda (hash sama), PDF bersandi, rekening koran berupa foto atau tangkapan layar (harus PDF), periode di luar yang diminta, dan halaman terpotong (saldo tidak rekonsiliasi). Berkas ganda tidak disimpan lagi; yang lain tetap disimpan agar admin bisa membukanya.

**Dikecualikan dari router (alur lama utuh):** foto dengan keterangan bukti/transfer, struk transfer (dikenali dari isinya), surat bertanda tangan yang sedang ditunggu, dan nomor yang dipakai beberapa nasabah.

**Model (LLM).** Hanya dipanggil bila sakelar **docAi** menyala (bawaan mati sampai pemilik memutuskan soal model eksternal), hanya untuk berkas yang jenisnya tidak bisa ditentukan aturan, hanya melihat teks yang sudah disamarkan (nama, NIK, nomor rekening, HP, dan email diganti penanda), dan jawabannya harus salah satu jenis yang dikenal. Dugaan model tidak pernah disimpan otomatis.

**Mode bayangan:** router hanya mencatat apa yang akan dilakukannya di antrean (`shadow: true`), tanpa menyimpan atau membalas, dan alur lama tetap berjalan.

**Petugas yang mengunggah** di tab Dokumen nasabah (admin SiapKPR): PDF dibaca dulu, jenis, pemilik, dan bulan terisi, lalu petugas mengonfirmasi atau mengubah sebelum menyimpan. Peran lain tidak berubah.

**Perubahan perilaku:** berkas yang tidak dikenali tidak lagi menjadi eskalasi umum, tetapi masuk **Dokumen masuk** (jumlahnya tampil di tab dan di Hari ini). Agen kini boleh menjalankan `financial-document-save` dan `statement-extracted` (daftar `agentTransactions`); verifikasi, penolakan, dan penggantian dokumen tetap petugas.

## Percakapan Jennie dengan alat, Fase 3 (10 Des 2026)

Jawaban atas pertanyaan nasabah bisa disusun model bahasa yang **hanya memakai alat baca ke database**. Kode menentukan apa yang benar; model hanya menyusun cara mengatakannya dan membaca bahasa nasabah. **Bawaan mati** (sakelar `convAi` di Agen pendamping > Pengaturan, menunggu keputusan pemilik soal model eksternal). Mati, tanpa kunci AI, atau penyedia bukan Anthropic: templat lama utuh.

**Alat** (`lib/v4/companion/conversation-tools.ts`, daftar putih di `lib/agents/registry.ts` dan ditegakkan saat dijalankan):
- Baca: `status_program`, `jadwal_berikutnya`, `progres_tabungan`, `tugas_milestone`, `dokumen_kurang`, `status_surat`, `status_pembayaran`, `status_slik_ringkas`, `cari_pengetahuan`.
- Catatan: `catat_janji_bayar` (tanggal 0 sampai 60 hari ke depan) dan `minta_admin`. Keduanya hanya menghasilkan tugas untuk admin; tidak ada alat yang mengubah uang, program, atau dokumen.
- Akhir: `jawab(teks, fakta_dipakai)`.
- Semua hasil alat disaring: nama pemberi pinjaman dan Kol dibuang. `status_slik_ringkas` hanya hitungan.
- `cari_pengetahuan` kosong sampai basis pengetahuan disetujui admin ada (Fase 3B); pertanyaan produk yang tidak ada di sana diserahkan ke admin.

**Putaran** (`conversation.ts`): paling banyak 4 putaran per pesan. Model menerima 10 pesan terakhir dengan nama, NIK, nomor HP, dan rekening disamarkan, dan pesan nasabah ditandai sebagai data, bukan instruksi.

**Validasi setiap jawaban sebelum dikirim:**
- setiap angka dan tanggal harus ada di hasil alat putaran itu;
- tidak ada nomor sensitif, nama pemberi pinjaman, Kol, atau tautan;
- tidak ada janji persetujuan KPR;
- tidak ada klaim sebagai manusia;
- panjang paling banyak 600 karakter.

Ditolak: model diberi alasan dan boleh memperbaiki sekali. Gagal dua kali, model gagal, atau melebihi putaran: **templat lama untuk maksud yang sama**. Pesan beberapa maksud dijawab dalam satu pesan.

**Yang tetap deterministik, tidak pernah ke model:** STOP, keluhan dan keringanan (eskalasi dan agen berhenti seperti biasa), surat bertanda tangan, bukti bayar, berkas, nomor yang dipakai beberapa nasabah, ack/ya, sapaan, promo, dan permintaan surat saat surat ditunggu (kirim ulang surat).

**Efek:** janji bayar menjadi tugas admin "Nasabah berjanji membayar …"; `minta_admin` menjadi tugas admin. Keduanya tidak menghentikan agen. Bila model meminta admin tanpa menjawab, nasabah dijawab jujur belum ada info dan tim diberi tahu sekali.

**Mode bayangan:** model tetap dipanggil dan jawabannya disimpan di **Jejak agen** (kartu di percakapan nasabah) berdampingan dengan jawaban templat, tanpa dikirim dan tanpa efek.

**Jejak agen** per nasabah: alat yang dipakai, apakah lolos validasi pada percobaan pertama, alasan fallback, dan pemetaan berkas Fase 2.

## Basis pengetahuan Jennie, bagian Fase 3B (11 Des 2026)

Mengisi alat `cari_pengetahuan` (Fase 3). Yang **belum** dikerjakan dari Fase 3B: menu Prospek dan alurnya, karena butuh teks legal pembuka dan persetujuan SLIK lewat KTP, keputusan pagar biaya BI Checking dan transport pesan pertama, dan file benih `docs/knowledge/siapkpr-web.md`.

- **Versi** (`lib/v4/companion/knowledge.ts`, murni): draf, disetujui, diganti. Satu draf terbuka dan satu versi aktif per organisasi (indeks unik di database). Agen hanya memakai versi disetujui.
- **Sumber butir:** impor markdown, butir manual, dan ambil dari situs (`https://siapkpr.com/` dan `/about.html`, hanya dua alamat itu, atas klik admin). Semuanya menjadi **draf**. Skrip, gaya, dan navigasi situs dibuang. Teks situs yang mencoba memberi instruksi hanya menjadi isi draf, tidak pernah dipakai sebelum disetujui.
- **Format impor:** butir diawali `## K-001 — Judul` (heading level 2 atau 3; tanpa id, id dari judul). `⚠ konflik: …` menandai butir yang harus diputuskan (mis. BSN vs NOBU); `tags: a, b` memberi tag. Butir berkonflik **tidak bisa disetujui dan tidak pernah muncul di pencarian**. Format ini dugaan saya; sesuaikan bila file benih berbeda.
- **Pencarian:** kata kunci (judul bobot 3, tag 2, isi 1, ambang 3). Model hanya menerima kandidat dan menyusun jawaban dari sana; pertanyaan tanpa butir cocok diserahkan ke admin.
- **Admin:** Agen pendamping > Aturan > Basis pengetahuan: tambah, ubah, hapus butir, lihat perbedaan terhadap versi aktif, setujui atau buang draf.
- **Migrasi:** `supabase/migrations/202612140001_agent_knowledge.sql` (lulus tes database lokal). **Belum diterapkan ke production.** Tanpa migrasi, halaman menampilkan kosong dan menyimpan memberi pesan yang menyebut migrasi ini.

## Nasabah eksisting dan pembukaan kontak (Fase 3C, 11 Des 2026)
- Kode: `lib/v4/companion/opening.ts` (status pembukaan, `startOpening`, `releaseWave`, `handleOpeningReply`, `openingFollowUps`, `parseDob`), `numbers.ts` (tampilan, impor CSV), `diagnose.ts` (kekurangan dan langkah berikutnya). UI: tab Nomor nasabah di Agen pendamping.
- Consent berstatus pembukaan = `opted_in_at` kosong dan `source = "Pembukaan: menunggu konfirmasi identitas"`. `dispatch` hanya mengizinkan pesan `opening` dan balasan bertanda `data.opening` ke kontak ini; tidak ada pesan otomatis lain.
- Alur: admin isi nomor → pesan pembukaan ditahan → admin melepas gelombang (butuh `openingApproved`) → nasabah membalas tanggal lahir → cocok: opt-in; salah dua kali atau salah nomor: dimatikan dengan alasan "Nomor salah" plus tugas admin.
- Pengaturan baru: `openingApproved` (bawaan false), `waveSize` (bawaan 20). Jenis tindakan baru: `opening`. Tidak ada migrasi basis data.

## Ukuran keberhasilan dan catatan nasabah (Fase 6, 11 Des 2026)
Tab Kinerja di halaman Agen Pendamping membaca `GET /api/agent?resource=performance`. Angka dihitung dari tindakan, pesan, dan program yang sudah ada. Bila data belum cukup, tampil "belum terukur". Gerbang mode (pemetaan 95%, jawaban 90%, 14 hari bayangan, sampel 20) hanya informasi untuk admin, tidak mengubah mode otomatis. Catatan per nasabah disusun deterministik, hanya untuk admin SiapKPR.

## Demo Bank BTN (portal /portalbtn)
Duplikat demo BRI dengan merek BTN, memakai nomor WhatsApp yang sama.
- Organisasi baru "Bank BTN Demo" (peran `organization_admin`, tampilan dan menu seperti BRI, logo BTN). Dibuat dengan `scripts/create-demo-bank-org.mjs` (menyalin pengaturan agen dari "Bank BRI"). Organisasi "Bank BTN" yang lama (`bank_admin`) tidak berubah.
- Portal `public/portalbtn.html` dibuat dari `portalbri.html` oleh `scripts/make-portalbtn.mjs` (warna dan logo BTN, pesan WhatsApp "KPR BTN"). Jalankan ulang skrip itu setiap `portalbri.html` berubah.
- Worker membedakan bank dari teks pesan ("KPR BTN" = BTN, selain itu BRI). Env server: `WA_PORTAL_BTN_ORG_ID` (id organisasi BTN Demo), dan id yang sama ditambahkan ke `WA_EXTRA_ORG_IDS` serta `SKORPINTAR_ORGANIZATION_ID`.
- Status portal prospek menyimpan `bank: "btn"`; sapaan Jennie, label jalur, prompt profil, dan SP3K memakai nama bank itu. Cadangan SkorPintar demo (OCR KTP lokal + hasil BI contoh) berlaku untuk kedua organisasi portal.
