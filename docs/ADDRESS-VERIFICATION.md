# Address verification dan skor geolokasi

Status: layanan address verification belum aktif. Modul memakai layanan dummy.

## Yang dihitung
- Jarak rumah saat ini ke kantor (km, garis lurus).
- Jarak rumah proyek yang diinginkan ke kantor (km), saat alamat proyek diisi.
- Jarak rumah saat ini ke rumah proyek (informasi).

Koordinat dummy berasal dari hash alamat, jadi hasilnya konsisten tetapi bukan lokasi nyata. Hasil dummy ditandai `dummy: true` dan diberi catatan di UI. Koordinat manual (`points`) mengalahkan geocoder.

## Skor
Bobot geolokasi 2%. Pita km dari `rac-source.json`:

| Jarak | Skor |
|---|---|
| kurang dari 10 km | 100 |
| 10 sampai 11 km | 75, **sementara** (`km_10_11`) |
| 11 sampai 20 km | 75 |
| 20 sampai 25 km | 50, **sementara** (`km_20_25`) |
| 25 sampai 40 km | 50 |
| lebih dari 40 km | 25 |

Sumber RAC tidak mengisi 10 sampai 11 dan 20 sampai 25 km. Pemilik produk memutuskan nilai sementara memakai pita tetangga yang lebih hati-hati (75 dan 50). UI menampilkan penanda "Nilai sementara" dan hasilnya ditandai `provisional`.

**TODO: ganti dengan nilai resmi BTN** (`geolocationGapDefaults` di `lib/v4/simple-rac.ts`, atau konfigurasi `km_10_11` dan `km_20_25`), lalu hapus penanda sementara. Kontribusi = skor x 2 / 100.
Kontribusi RAC resmi tetap menunggu kajian aturan dan fairness (indikator sensitif).

## Konfigurasi
- `ADDRESS_VERIFICATION_MODE`: `dummy` (default) atau `live` (belum aktif, tidak memanggil apa pun).
- `GEOLOCATION_BASIS`: `home_to_office` (default), `project_to_office`, atau `both` (rata-rata).

Jika km belum ada, skor memakai menit manual lama (`distance_minutes`).

## Mengganti ke layanan nyata
Implementasikan `AddressProvider` di `lib/v4/address-verification.ts`, lalu panggil `verifyAddresses(input, provider)`. Tes di `tests/address-verification.test.ts`.
