# Save to Own terpadu: rancangan

Tanggal: 10 Des 2026. Status: disetujui pemilik (10 Des 2026).

## Maksud dan alasan

Pelunasan utang adalah bagian dari Save to Own, bukan program terpisah. Pemilik ingin satu program yang:

1. disusun otomatis dari data yang sudah ada (SLIK, profil, master proyek):
   - utang yang masih berjalan diurutkan prioritasnya;
   - utang dijadwalkan lunas per bulan;
   - setoran tabungan DP berjalan bersamaan setiap bulan.
2. menghasilkan milestone bulanan seperti tabel di contoh SP (`SP SiapKPR Aziz.pdf`):
   - setoran tabungan tepat waktu pada tanggal tetap;
   - tidak menambah utang;
   - melunasi utang tertentu dan melampirkan bukti lunas;
   - tugas lain, misalnya membuka rekening bank program.
3. mencetak Surat Pernyataan (SP) dari rencana itu dan meminta tanda tangan sebelum program jalan:
   - program dan SP bisa disetujui lebih dulu;
   - rekening koran, slip gaji, dan sejenisnya boleh menyusul.
4. dipantau dan di-follow-up agen WhatsApp berdasarkan milestone yang sama.

Alasan bisnisnya: nasabah langsung terikat program sejak awal, dan tim tidak perlu menyusun jadwal dan SP secara manual.

## Tujuan

- Program baru jenis `sto` dengan satu jadwal bulanan. Setiap baris bulan berisi:
  - setoran tabungan;
  - biaya program (2%, aturan yang sudah ada);
  - nol atau lebih pelunasan utang;
  - checklist milestone.
- Perencana otomatis:
  - membaca fasilitas SLIK yang masih berutang;
  - mengusulkan urutan prioritas, jadwal lunas per utang, dan setoran per bulan;
  - admin bisa mengubah lalu menyimpan sebagai draf.
- SP mengikuti format contoh:
  - nomor surat `NNN/SPKK/SiapKPR/<bulan Romawi>/<tahun>`;
  - data nasabah dan pekerjaan;
  - daftar utang;
  - nama program dan bank;
  - periode;
  - tabel milestone per bulan;
  - klausul pernyataan.
  - Diterbitkan dan dikirim untuk ditandatangani lewat alur surat pernyataan dan WhatsApp yang sudah ada.
- Aktivasi hanya mensyaratkan SP sudah ditandatangani dan diverifikasi. Dokumen keuangan tidak menghalangi aktivasi.
- Agen:
  - pengingat setoran sebelum tanggal setor;
  - pengingat pelunasan utang yang jatuh di bulan itu, sekaligus meminta bukti lunas;
  - menagih tugas milestone yang belum selesai;
  - eskalasi ke admin bila terlambat.

## Bukan tujuan

- Role bank (BTN) atau role lain. **Seluruh fitur ini hanya untuk admin SiapKPR**:
  - hanya muncul di portal `siapkpr` (`useInternal()`), tidak di portal BTN;
  - server menolak aksi `sto-*` dari pengguna yang bukan anggota internal SiapKPR.

- Memverifikasi "tidak menambah utang" secara otomatis. Tetap berupa pernyataan dan checklist; pengecekan ulang SLIK lewat rescore yang sudah ada.
- Membuat angka rencana dengan LLM. Angka dan tanggal dihitung pasti oleh kode. AI hanya menjelaskan rencana ke nasabah dan membantu follow-up.
- Mengubah atau memigrasi program Pelunasan utang / Save to Own lama. Keduanya tetap tampil dan berjalan seperti sekarang.
- Negosiasi atau quote pelunasan dengan kreditur sebagai syarat aktivasi.

## Anti-tujuan (gagal walau secara teknis jalan)

- SP, tab program, dan pesan agen menunjukkan angka atau tanggal yang berbeda.
- SP terkirim berisi data salah, karena dokumen bermaterai mengikat nasabah. SP wajib ditinjau admin sebelum dikirim, sesuai alur yang sudah ada.
- Salinan SP di WhatsApp memuat NIK penuh atau data kreditur. Aturan penyamaran salinan chat tetap berlaku.

## Batasan

- Mesin program ada di `lib/v4/engine.ts` dan memakai event-sourced state.
  - `debt-save` saat ini mewajibkan fasilitas KOL 1/5 dari `obligations` dan quote yang diverifikasi Finance.
  - Jenis `sto` tidak memakai syarat quote. Nilai utang memakai baki debet (outstanding) SLIK. Quote boleh dilampirkan opsional.
- Fasilitas SLIK berasal dari `obligations`, lewat "Ambil Fasilitas dari SkorPintar".
  - Perencana memakai fasilitas yang belum ditutup dan outstanding > 0, tanpa dibatasi KOL.
  - Admin boleh mengeluarkan fasilitas dari rencana.
- Bank program dan developer berasal dari master proyek (`bank_name`, `developer`).
- Pembayaran memakai `payments` dengan `allocation {saving, fee, debt}` yang sudah ada.
- Surat pernyataan:
  - memakai `lib/v4/declarations.ts` dan `declaration-pdf.ts` (pdf-lib, logo SiapKPR);
  - tanda tangan diminta lewat agen dengan `signature_request`.
- Tampilan admin mengikuti design system SiapKPR (`app/siapkpr-ds.css`). Portal BTN tetap berwarna BTN.
- Tidak ada git untuk riwayat lama. Pengujian memakai `npm test`, `npx tsc --noEmit`, `npm run build`.

## Pendekatan

| | Pendekatan | Untung | Rugi |
|---|---|---|---|
| **A (dipilih)** | Jenis program baru `sto`, satu jadwal berisi setoran + utang + checklist; SP dan agen membaca jadwal yang sama | Satu sumber kebenaran; bentuknya persis seperti SP | Perubahan mesin program paling besar |
| B | Dua program lama dibuat sekaligus, SP menggabungkan | Cepat | Dua jadwal, dua aktivasi, bukti bayar dipecah; justru yang ingin dihilangkan |
| C | LLM menyusun rencana bebas | Fleksibel | Angka/tanggal bisa meleset di dokumen bermaterai |

Pemilik memilih A.

## Keputusan yang sudah diambil pemilik

- Khusus admin SiapKPR, bukan role bank/BTN atau role lain.
- Periode program 3, 6, atau 12 bulan. Setoran per bulan = target DP dibagi periode, ditentukan SiapKPR, bukan bank.
- Satu program, utang dan tabungan **bersamaan** setiap bulan, seperti contoh SP.
- Milestone dari utang SLIK yang masih ada, diprioritaskan, menjadi jadwal pembayaran utang dan tabungan.
- SP dibuat seperti contoh PDF dan disetujui sebelum program jalan. Data rekening koran, slip gaji, dan sejenisnya boleh menyusul.
- Agen menganalisis dan mem-follow-up program ini.

## Rancangan

### 1. Perencana (`lib/v4/sto-plan.ts`, fungsi murni)

Masukan:
- fasilitas aktif (owner, id, lender, kol, outstanding);
- periode program: **hanya 3, 6, atau 12 bulan** (default 3);
- tanggal setor (1–28, default 5);
- tanggal mulai;
- target DP. **Setoran tabungan per bulan = (target DP − saldo awal terverifikasi) ÷ periode**, dibagi rata dengan aturan `allocate` yang ada (rekonsiliasi di bulan terakhir). Nominal setoran ditentukan SiapKPR, bukan bank;
- anggaran bulanan (default dari penghasilan − biaya hidup − cicilan berjalan bila tersedia, bisa diubah);
- dasar biaya 2% (harga properti / plafon, seperti sekarang).

Urutan prioritas utang:
1. KOL terburuk dulu (5 → 1);
2. lalu outstanding terkecil;
3. lalu nama kreditur (supaya stabil).

Penjadwalan:
- Setiap bulan setoran tabungan tetap jalan.
- Utang ditempatkan berurutan ke bulan paling awal yang sisa anggarannya (anggaran − setoran − biaya) cukup.
- Utang yang lebih besar dari sisa anggaran satu bulan dicicil ke beberapa bulan berturut-turut.
- Bila sisa penghasilan (gaji − biaya hidup − cicilan) tidak cukup untuk setoran plus pelunasan, atau utang tidak muat dalam periode, perencana memberi peringatan dan menyarankan periode berikutnya yang lebih panjang (3 → 6 → 12). Rencana tidak diubah diam-diam.

Keluaran:
- baris per bulan: `{ month, due, saving, fee, debts: [{facility, lender, amount, final}], total, tasks[] }`;
- ringkasan total.

Checklist bawaan per bulan:
- "Setoran tabungan tepat waktu setiap tanggal N";
- "Tidak menambah utang dalam bentuk apa pun";
- "Melunasi <kreditur> dan melampirkan bukti lunas" untuk utang yang lunas di bulan itu;
- bulan 1 ditambah "Membuka rekening <bank program> untuk pendebetan".

Admin bisa menambah, menghapus, atau mengubah tugas sebelum menyimpan.

### 2. Mesin program (`engine.ts`)

- `kind: "sto"` dengan aksi `sto-save` (draf dari keluaran perencana, divalidasi ulang di server). Aksi `activate` dan `payment` yang sudah ada diperluas untuk `sto`.
- Status milestone per tugas:
  - tugas setoran dan pelunasan selesai otomatis saat pembayaran atau bukti lunas diverifikasi;
  - tugas lain dicentang admin, dengan catatan opsional.
- Aktivasi `sto` mensyaratkan SP (`declaration type: "sto"`) berstatus `verified`. Rekening koran dan slip gaji tidak disyaratkan.
- Fasilitas dalam program `sto` aktif dikunci seperti aturan program utang sekarang.

### 3. SP (`declarations.ts`, `declaration-pdf.ts`)

- Tipe baru `sto` berjudul "Surat Pernyataan Kesanggupan Mengikuti Program Menabung <Bank>".
- Isi template mengikuti contoh: identitas, pekerjaan, daftar utang, nama program, periode, tabel milestone (No / Tahapan / Target Waktu / Status / Catatan), klausul, dan "Materai 10.000".
- Nama developer dan bank diambil dari master proyek.
- Nomor surat berurutan per organisasi per tahun.
- PDF ditambah renderer tabel milestone.
- Salinan chat tetap menyamarkan NIK dan menyembunyikan baki debet.
- Alur draf → tinjau isi → terbit → minta tanda tangan → unggah bertanda tangan → verifikasi tetap seperti yang sudah ada.

### 4. Tampilan admin (tab Program di detail nasabah)

- Tab "Pelunasan utang" dan "Save to Own" diganti satu tab **Save to Own** untuk program baru. Program lama tetap tampil di tab yang sama dengan label "program lama".
- Langkah di dalam tab:
  1. **Susun rencana**: tombol "Susun otomatis" mengisi semua dari SLIK dan profil. Tampil daftar utang berurutan prioritas, setoran per bulan, dan tabel milestone yang bisa diubah.
  2. **SP**: pratinjau, terbitkan, kirim untuk tanda tangan, status tanda tangan.
  3. **Aktifkan**: tombol aktif setelah SP terverifikasi.
  4. **Berjalan**: kartu per bulan berisi setoran, utang yang harus lunas, checklist, status, dan bukti.
- Kekurangan data (rekening koran, slip gaji) tampil sebagai pengingat, bukan penghalang.

### 5. Agen WhatsApp

Template baru, semuanya otomatis sesuai keputusan "otonom semua":
- `sto_deposit_reminder` (H-3 dan hari H tanggal setor);
- `sto_debt_due` (utang yang harus lunas bulan ini, minta bukti lunas);
- `sto_task_pending` (tugas milestone belum selesai menjelang akhir bulan);
- `sto_overdue` (lewat tanggal, dengan eskalasi tanpa jeda ke admin).

Selain itu:
- `next-steps` membaca milestone bulan berjalan, sehingga jawaban "ok" atau "apa selanjutnya" menyebut tugas bulan ini.
- Bukti bayar atau bukti lunas yang masuk lewat WhatsApp dipetakan ke bulan atau utang yang sesuai lewat pemetaan berkas yang sudah ada.

## Diserahkan ke pembuat

- Bentuk penyimpanan nomor surat SP (tabel/kolom baru atau penghitung di state).
- Rincian teks template pesan agen, dengan gaya yang sama seperti template `reply_*` yang ada.
- Tata letak detail kartu bulan, dalam batas design system.

## Keputusan pembuat (bisa dikoreksi pemilik)

- Biaya program 2% tetap dihitung seperti program Save to Own sekarang.
- Default periode 3 bulan (pilihan 3/6/12), tanggal setor 5, dan prioritas utang KOL terburuk → outstanding terkecil.
- Nilai utang memakai baki debet SLIK. Quote kreditur opsional dan tidak menghalangi aktivasi.
