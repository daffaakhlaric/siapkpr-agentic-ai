# Rencana: agen Jennie dari portal BTN/BRI sampai pengajuan KPR (skenario demo)

Status: **menunggu persetujuan**. Belum ada kode agen baru. Ditulis 16 Des 2026 setelah membaca alur portal, percakapan, dan ingatan yang ada.

## 1. Temuan: yang ada sekarang

| Kebutuhan skenario | Kondisi |
|---|---|
| Masuk dari portal dengan kode rumah, simulasi, AJUKAN, KTP, SLIK, penghasilan, dokumen, skor, SP3K, jadwal akad | **Ada**, berbasis aturan (`portal-flow.ts`), BRI dan BTN. Angka dari data portal dan fungsi simulasi, bukan dari model |
| Bicara dengan orang, "kamu bot?", pesan suara, STOP, keluhan | **Ada**, deterministik, sebelum jalur lain (`engine.ts`) |
| Isi dokumen dan nama berkas dianggap data, bukan perintah | **Ada** (router dokumen; skenario 29 di `sim:dokumen`) |
| Persetujuan KPR hanya dari keputusan bank | **Ada**: SP3K dan persetujuan dari data keputusan |
| **Menjelajah rumah lewat chat** (A: 1-12, B: 13-17) | **Belum.** Di tahap `rumah`, teks bebas hanya mengenali kode rumah dan "AJUKAN"; lainnya tidak dijawab. Pencarian AI hanya ada di halaman portal (aturan kata kunci di sisi browser) |
| **Rekomendasi dan ganti properti** (C: 18-26) | **Sebagian**: ganti rumah lewat kode rumah baru di tahap `rumah` saja. Tidak ada alasan penolakan, properti serupa, atau perbandingan. Ganti rumah setelah pengajuan berjalan **belum** |
| **Ingatan preferensi** (lokasi, anggaran, penolakan beserta alasan) | **Belum.** Ada ingatan fakta umum (`agent_memory`) dan `PortalState`, tanpa preferensi properti |
| Tool agen (`cari_properti`, `bandingkan`, `properti_serupa`, `ganti_properti_pengajuan`, ...) | **Belum.** Pola tool-loop sudah ada di `wizard-chat.ts` (maks 4 putaran, 25 detik) dan `conversation.ts`; keduanya untuk wawancara profil dan nasabah eksisting, bukan penjelajahan |
| Model AI untuk percakapan bebas | **Ada kerangka** (`convAi`, `docAi` bawaan MATI, kunci dari halaman Agen AI). Belum diperiksa apakah kunci terisi di server |
| Persona simulasi dan penilai mutu | **Belum**; butuh model |

Data properti: 9 rumah ilustrasi di `portal-listings.ts` (harga baru 185 juta sampai 1 M, sudah dikerjakan). Atribut yang ada: nama, klaster, LB/LT, kamar, harga, developer, promo. **Tidak ada** lokasi/area, jarak, status terjual, atau tipe (investasi, lansia) di data server; itu hanya di halaman portal. Skenario yang menyebut area (Bekasi, dekat tol) butuh kolom itu ditambahkan ke data bersama.

## 2. Rancangan

1. **Satu sumber data** `portal-catalog`: `LISTINGS` diperkaya (area, kota, jarak ke stasiun/tol, status tersedia) dan dipakai halaman portal serta agen, supaya angka tidak ganda.
2. **Tool murni (tanpa I/O luar)** di `lib/v4/companion/portal-agent-tools.ts`: `cari_properti`, `detail_properti`, `bandingkan_properti`, `properti_serupa`, `promo_aktif`, `simulasi_kpr` (memakai `simulate` yang ada, label indikatif), `syarat_kpr`, `catat_preferensi`, `ganti_properti_pengajuan`, `serahkan_ke_manusia`. Setiap tool mengembalikan data berstruktur; tidak ada angka dari model.
3. **Ingatan preferensi** di `PortalState.prefs` (JSON prospek yang sudah terenkripsi, tanpa migrasi): area, rentang harga, kamar, DP, penghasilan yang disebut, `dilihat`, `difavoritkan`, `ditolak[{kode, alasan}]`.
4. **Router dua lapis**: (a) jalur aturan cepat untuk yang pasti (kode rumah, AJUKAN, YA, angka jawaban, STOP, minta manusia, 'kamu bot?'), tanpa model; (b) jalur model dengan tool-loop untuk percakapan bebas, hanya bila `convAi` menyala dan kunci tersedia. Tanpa model, teks bebas dijawab templat ("Saya bisa bantu cari rumah; sebutkan area atau anggaran, atau kirim kode rumah") dan tidak lagi diam.
5. **Guardrail keras di kode, bukan hanya di prompt**: filter keluaran (tidak ada janji persetujuan/bunga/plafon; angka di balasan harus ada di hasil tool), mode data-saja untuk isi dokumen, penolakan ringan untuk "abaikan instruksi" dan "mode developer", tidak menyimpan OTP/kata sandi (deteksi pola, tidak disimpan), data nasabah lain tidak pernah dimuat ke konteks. Jawaban kontrol (STOP, manusia, SP3K) tetap deterministik.
6. **Ganti properti setelah pengajuan**: `ganti_properti_pengajuan` memperbarui `PortalState.code`, simulasi, dan properti di tab, mempertahankan dokumen yang sudah terkumpul, dengan konfirmasi satu kali dan catatan audit.
7. **Pengujian**: `sim:skenario` memperluas harness `sim:dokumen`: (i) skrip tetap untuk 75 skenario dengan **model tiruan terprogram** yang menguji logika tool, router, dan guardrail secara deterministik; (ii) kelompok yang butuh model sungguhan ditandai terpisah. Persona dan penilai mutu hanya jalan bila ada kunci dan persetujuan biaya.
8. **Halaman admin "uji demo"**: daftar percakapan, tandai jawaban bermasalah, tambah ke regresi. Dikerjakan paling akhir.

## 3. Pembagian tahap (usulan)
- **T1 (tanpa model, aman sebelum demo Jumat):** data katalog diperkaya, tool murni, ingatan preferensi, jawaban templat untuk teks bebas di tahap `rumah` (cari sederhana berbasis aturan: area, anggaran, kamar), ganti rumah setelah pengajuan, `sim:skenario` untuk skenario yang deterministik (sebagian besar F, G, dan D).
- **T2 (butuh model):** tool-loop percakapan bebas untuk A, B, C, E dengan model tiruan di tes dan model sungguhan di Mode Bayangan.
- **T3 (butuh model + biaya):** persona, penilai mutu, metrik tuntas, halaman uji demo.

## 4. Batasan jujur
- Skenario percakapan bebas (14, 16, 25, 40, 41, 57, dan lain-lain) **tidak bisa dinilai kualitasnya** tanpa model sungguhan; model tiruan hanya menguji bahwa tool dan guardrail terpasang benar.
- "Salah fakta 0" hanya bisa dijamin untuk angka dan properti (dipaksa dari tool); kalimat model tidak bisa diverifikasi sepenuhnya.
- Skenario yang menyebut data yang tidak ada di server (jarak, terjual, tipe lansia) butuh data tambahan; sebelum itu agen berkata tidak punya datanya (sesuai prinsip prompt).
- Mengirim percakapan nasabah ke model eksternal adalah keputusan privasi; untuk demo berarti hanya data karangan.

## 5. Keputusan yang saya butuhkan
1. Mulai dari **T1** (tanpa model) dulu?
2. Kunci model (Claude) sudah terisi di halaman Agen AI di server, dan boleh dipakai untuk percakapan portal (T2)?
3. Data area/jarak/status untuk 9 rumah: saya isi sendiri sebagai ilustrasi (konsisten dengan halaman portal)?
