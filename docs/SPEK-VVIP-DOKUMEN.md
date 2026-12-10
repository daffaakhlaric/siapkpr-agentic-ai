# Spesifikasi: jalur nasabah VVIP (profil, dokumen, OCR, analisis)

Status: usulan untuk didiskusikan dengan BTN. Tanda "(sementara)" berarti nilai belum dikonfirmasi BTN.

## 1. Mengapa berubah total
Semua nasabah BTN di SiapKPR adalah VVIP (keputusan sebelumnya). Mereka kebanyakan direksi, pemilik usaha, dan profesional, bukan karyawan bergaji. Form, dokumen, dan analisis yang berbasis slip gaji dan rekening koran pribadi terlalu tipis untuk mereka. Jalur ini menggantikan model karyawan sebagai model utama, bukan menjadi cabang tambahan. Kriteria RAC 14 indikator dan bobotnya tetap berlaku sampai BTN memberi tabel baru (lihat bagian 6).

## 2. Tipe profil penghasilan (dipilih di langkah 4)
| Tipe | Sumber penghasilan utama |
|---|---|
| Direksi atau karyawan senior | Gaji, bonus, tantiem |
| Pemilik usaha | Laba usaha, dividen, gaji dari perusahaan sendiri |
| Profesional | Honor praktik (dokter, notaris, konsultan, dll.) |
| Campuran | Lebih dari satu tipe di atas (boleh dipilih lebih dari satu) |

Tipe yang dipilih menentukan daftar dokumen wajib, bukan hanya tampilan.

## 3. Dokumen per tipe dan data yang diekstrak
| Dokumen | Tipe | Field utama |
|---|---|---|
| Rekening koran pribadi (6-12 bln) | Semua | saldo awal/akhir, mutasi, sumber kredit, kewajiban rutin |
| Rekening koran perusahaan (6-12 bln) | Pemilik usaha, Campuran | omzet masuk, pengeluaran operasional, transfer ke pemilik |
| SPT Tahunan OP + bukti penerimaan elektronik | Semua | penghasilan neto, harta, utang |
| Bukti potong 1721-A1 | Direksi, Campuran | penghasilan bruto, PPh 21 |
| SPT Badan | Pemilik usaha | peredaran usaha, laba fiskal |
| Laporan keuangan 2-3 tahun (neraca, laba rugi) | Pemilik usaha | aset, utang, ekuitas, laba, arus kas |
| Akta, SK Kemenkumham, NIB, NPWP badan | Pemilik usaha | pemegang saham, direksi, umur usaha |
| Bukti dividen / risalah RUPS | Pemilik usaha | nilai dividen, tanggal |
| Izin praktik, bukti praktik | Profesional | jenis, masa berlaku |
| Tagihan kartu kredit 3-6 bln, semua penerbit | Semua | total tagihan, kategori belanja, pembayaran minimum vs penuh |
| Daftar aset dan liabilitas | Semua | aset likuid, properti, kendaraan, cicilan |

## 4. Pipeline dokumen
1. Unggah, lalu klasifikasi jenis dokumen otomatis (nasabah boleh mengoreksi).
2. Pembacaan: PDF berlapis teks dibaca langsung tanpa OCR (modul yang sudah ada diperluas). Dokumen pindai atau foto dikirim ke OCR. KTP memakai layanan SkorPintar yang sudah ada. OCR untuk jenis dokumen lain memakai Advance AI, atas persetujuan nasabah, setelah endpoint per jenis dokumen dipastikan dari dokumentasi resmi.
3. Ekstraksi ke skema terstruktur per jenis dokumen, dengan tingkat keyakinan per field. Field berkeyakinan rendah ditandai untuk ditinjau petugas.
4. Validasi silang antar dokumen (bagian 5).
5. Analisis dan laporan (bagian 5 dan 7).
Semua langkah analisis dan orkestrasi dibangun sendiri di inti SiapKPR. Vendor hanya dipakai untuk OCR, lewat adapter yang bisa diganti.

## 5. Analisis (dibangun sendiri)
- **Arus kas rekening**: pendapatan berulang vs sekali-masuk, konsistensi bulanan, transfer antar rekening sendiri dikeluarkan dari penghasilan.
- **Segitiga penghasilan**: bandingkan penghasilan yang diklaim, yang terlihat di rekening, yang dilaporkan di pajak, dan yang diturunkan dari laporan keuangan. Tandai selisih di atas batas (sementara 25%, BTN menetapkan).
- **Pemilik usaha**: DSCR (arus kas usaha / cicilan usaha + KPR), tren omzet 2-3 tahun, rasio utang terhadap ekuitas.
- **Kekayaan bersih dan likuiditas**: aset dikurangi liabilitas, aset likuid dibanding cicilan KPR.
- **Belanja**: pola belanja dari tagihan kartu kredit dan kategori mutasi, rasio belanja terhadap penghasilan terverifikasi.
- **Tanda risiko (usulan)**: saldo berjalan tidak cocok dengan mutasi, metadata PDF janggal, angka antar dokumen tidak konsisten, setoran besar tanpa sumber, nama pemilik rekening berbeda.

## 6. Skor
Sementara tetap memakai 14 indikator RAC dengan bobot dari tabel BTN. Hasil analisis VVIP (segitiga, DSCR, kekayaan bersih, tanda risiko) ditampilkan sebagai indikator pendukung tanpa bobot sampai BTN memberi tabel bobot untuk VVIP. Jangan mengarang bobot baru.

## 7. Laporan "Ringkasan kemampuan bayar VVIP"
Halaman di detail lead dan di PDF resume: tipe profil, tabel segitiga penghasilan dengan tanda selisih, arus kas, DSCR (pemilik usaha), kekayaan bersih, belanja, kelengkapan dokumen, tanda risiko, dan log persetujuan.

## 8. Perubahan form (8 langkah tetap)
- Langkah 4 menjadi "Profil penghasilan": pilih tipe, lalu muncul isian dan daftar dokumen sesuai tipe.
- Langkah 6 menjadi "Rekening dan kewajiban": banyak rekening (pribadi dan perusahaan), kartu kredit, aset dan liabilitas.
- Langkah 8 menampilkan kelengkapan dokumen per tipe di "Yang masih kurang".
- Token dan paket tidak diubah. Apakah analisis VVIP memakan token tambahan belum diputuskan.

## 9. Privasi dan keamanan
Persetujuan nasabah dicatat per sumber (OCR vendor, pengambilan data rekening). NIK dan nomor rekening dimasker di tampilan dan log. Dokumen asli tidak masuk log. Kredensial vendor hanya di environment server dan tidak pernah ditulis di repo atau chat. Nama vendor tidak tampil di UI bank.

## 10. Fase
1. Skema dan pembaca PDF berlapis teks: rekening koran, SPT, 1721-A1, laporan keuangan PDF, tagihan kartu kredit.
2. Adapter OCR (antarmuka, mock, lalu Advance AI) untuk pindai dan foto.
3. Mesin analisis dan laporan.
4. UI form dan halaman laporan, mengikuti mockup.

## 11. Masih terbuka (perlu BTN atau pengecekan)
- Batas selisih segitiga penghasilan.
- Bobot dan kriteria RAC khusus VVIP.
- Endpoint Advance AI untuk OCR jenis dokumen selain KTP, dan apakah ada pembacaan laporan keuangan.
- Jalur resmi memverifikasi SPT nasabah (DJP, Coretax).
- Biaya analisis VVIP dalam paket token.
