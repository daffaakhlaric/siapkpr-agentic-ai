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
Menjalankan di laptop: `npx tsx scripts/wa-worker.ts`.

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
