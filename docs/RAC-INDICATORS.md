# Aturan indikator RAC (dokumen INDICATOR)

Berlaku untuk SiapKPR internal dan role BTN (mesin skor yang sama, `lib/v4/simple-rac.ts`).

| Indikator | Aturan | Kode |
|---|---|---|
| Usia | kurang dari 21 = 50; 21 sampai 40 = 100; 41 sampai 45 = 75; 46 ke atas = 25 (lembar bobot 3 Des) | `ageScore` |
| Tanggungan | 0 = 100; istri + 1 anak = 75; + 2 anak = 50; + 3 anak = 25 | `dependents` |
| Jarak | kurang dari 10 km = 100; 11 sampai 20 km = 75; 25 sampai 40 km = 50; lebih dari 40 km = 25 | `geolocationKmScore` |
| Pengajuan | single = 75; joint income = 100 (lembar bobot 3 Des) | `dual_income` |
| Masa kerja | kurang dari 3 tahun = 25; 3 sampai 5 = 50; lebih dari 5 = 100. Wirausaha/profesional memakai aturan yang sama | `tenure` |
| Status karyawan | kontrak = 50; tetap = 100 | `employee` |
| Bidang usaha | pemerintahan, pendidikan, well-known (bluechip) = 100; manufaktur/teknologi = 50; start-up, pertambangan, pelaut, profil risiko tinggi = 25 | `business` |
| Jejak digital | PayLater: lebih dari 2 = 50, lebih dari 5 = 25. OVO/GoPay: lebih dari 5 = 75, lebih dari 10 = 50, lebih dari 20 = 25 | `digitalActivityScore` |

## Keputusan saya atas bagian yang tidak jelas (sementara, perlu dikonfirmasi)
- Jarak "kurang dari 10 km = skor 10" dibaca sebagai 100 (salah ketik, sama dengan sumber RAC sebelumnya).
- Usia tepat 21 tidak disebut (kurang dari 21, lalu 22 sampai 40). Dianggap 100.
- Celah jarak 10 sampai 11 km dan 20 sampai 25 km memakai nilai sementara 75 dan 50 (lihat `docs/ADDRESS-VERIFICATION.md`).
- Jejak digital: skor akhir = yang terendah dari PayLater dan e-wallet yang diisi. Pemakaian di bawah ambang = 100. Periode hitungan ("sering") belum ditentukan dokumen.
- Gambar dokumen terpotong setelah poin 3.B (OVO/GoPay). Aturan setelahnya belum masuk.

## Yang berubah dari aturan lama
- Usia 46 dulu belum berskor. Sekarang pita: 41 sampai 45 = 75, 46 ke atas = 25 (3 Des).
- Joint vs individual: individual 75 (3 Des, mengikuti lembar bobot; gambar INDICATOR menulis 50).
- Bidang usaha: kategori 1 sampai 4 diganti tiga tingkat bernama. Nilai lama "1" sampai "4" tetap terbaca.
- Jejak digital: dulu ada/tidak ada (100/0), sekarang frekuensi. Penanda lama dipakai bila frekuensi belum diisi.
- Skor RAC yang sudah tersimpan tidak dihitung ulang otomatis.

## Bobot indikator (lembar bobot BTN, 3 Des)
Usia 2, Pekerjaan 3, Geolokasi 2, Pendidikan 3, Tanggungan 2, Status pernikahan 1, Sumber pendapatan 2, Konsistensi pendapatan 10, DTI 20, SLIK 20, Pengajuan kredit terbaru 5, Pola menabung 12,5, Perilaku pembayaran 15, Jejak digital 2,5. Total 100. Tes psikometri disembunyikan (3 Des): bobot 2,5 dipindah ke Pola menabung (10 jadi 12,5), jadi 14 kriteria.
Diputuskan 3 Des: ikuti lembar bobot. Usia memakai pita, single income = 75 (sebelumnya rumus usia dan 50 dari gambar INDICATOR).

## Struktur indikator (registri)
`lib/v4/indicators.ts` berisi satu fungsi skor per indikator (`indicatorRegistry`), sumber aturannya, dan penanda sementara. Fungsi memanggil mesin skor yang sama (`simple-rac.ts`), jadi tidak ada aturan ganda. Tes tabel: `tests/indicator-table.test.ts`.

Menambah aturan setelah bagian 3.B: tulis fungsi skor di `simple-rac.ts`, daftarkan di `indicatorRegistry` dengan sumber bagian dokumen, tambah baris di tabel tes, lalu hapus dari `pendingIndicatorSections`. Sampai dokumennya diterima, aturan tersebut tidak ditebak.

## Bobot 14 kriteria di kode
`racWeights` (`lib/v4/rac.ts`) sekarang 14 kriteria; Pola menabung 12,5. Aturan tersimpan lama (15 kriteria dengan psikometri) disesuaikan otomatis saat dibaca (`upgradeRules`): psikometri dibuang dan bobotnya ditambahkan ke Pola menabung, status review tidak berubah. Kartu rekening koran (`statementIndicators`) juga memakai 12,5.

## Multiplatform detection (bukan indikator RAC)
Hasil multiplatform (jumlah penanya di platform lain) hanya informasi pendukung analis dan tidak masuk skor. Pemetaan ke indikator "Pengajuan kredit terbaru" (bobot 5) menunggu keputusan BTN. Lihat `docs/VENDOR-VERIFICATION.md`.
