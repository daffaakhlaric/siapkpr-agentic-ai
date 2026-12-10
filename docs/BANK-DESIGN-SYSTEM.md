# Design system Bank BTN

Semua halaman peran `bank_admin` memakai design system sendiri, terpisah dari komponen lama SiapKPR (`v2-*`, `ws-*`, `ds-*`, `pkg-*`).

- **Token dan gaya**: `app/bank-ds.css` (prefiks `bk-`). Warna (`--bk-blue` #0851EF, `--bk-red` #E5202E, hijau, kuning, abu), radius (kartu 16px, lembar 22px), jarak, huruf (Poppins, angka mono).
- **Komponen React**: `components/bank/ui.tsx`
  - Tata letak: `Page`, `Sheet` (lembar putih besar), `PageHeader`, `Grid` (2/3/4/split), `Section` (judul kecil bergaris), `Card`, `Stat`.
  - Aksi: `Button` (primary, secondary, ghost, danger, light; bisa `href`), `TextLink`, `ActionBar` (Kembali/Simpan draf | aksi utama).
  - Status: `Badge`, `Provisional` (badge "sementara", wajib untuk nilai yang belum ditetapkan BTN), `Count`, `Avatar`.
  - Isian: `Field`, `Fields`, `Input`, `MoneyInput`, `Select`, `Check`, `Segmented`, `MonthInputs` (enam bulan, kosong bukan nol), `Dropzone`.
  - Navigasi: `Pills` (tab berbentuk pil dengan jumlah), `Tabs` (garis bawah).
  - Data visual: `Progress`, `StageBar` (5 segmen tahap), `Dots` (titik verifikasi), `Meter`, `Donut`, `KeyValue`.
  - Umpan balik: `Notice` (info, warn, error, success), `Empty`, `Skeleton`, `QueryState`.
  - Format: `fmtNum`, `fmtRp`, `fmtJt`, `fmtWhen`, `fmtDate`, `riskTone`, `toneFor`.
- **Komponen domain bank** (memakai `ui.tsx` saja):
  - `bank-sidebar.tsx`: kerangka (`BankFrame`), sidebar, lencana, kartu saldo token.
  - `bank-queue.tsx`: antrean.
  - `bank-form.tsx`: form 8 langkah.
  - `bank-detail.tsx`: detail lead, semua tab.
  - `bank-package.tsx`: paket dan token.
  - `bank-documents.tsx`: dokumen dan hasil baca.
  - `bank-pages.tsx`: token, lengkapi dokumen, riwayat, insight, VVIP, peringatan dini, audit.
- **Aturan**: halaman bank tidak boleh mengimpor dari `components/v2` atau `components/v4`. Logika bersama ada di `lib/` (mis. `lib/v4/client.ts` untuk `v4Request`, `lib/v4/event-names.ts`). Cek cepat: `grep -rn "@/components/(v2|v4)" components/bank` harus kosong.
- **Shell**: `components/v2/shell.tsx` merender `BankFrame` untuk `bank_admin` (tanpa topbar/sidebar lama).
