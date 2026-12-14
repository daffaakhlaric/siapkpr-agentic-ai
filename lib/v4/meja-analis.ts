// Meja Analis KPR (demo Bank BRI): tiga kasus contoh fiktif (A siap diputus, B wiraswasta, C perlu dicek) dan hitungan struktur kredit.
// Data ilustrasi, bukan nasabah nyata. Nasabah BRI nyata dari portal ditampilkan di antrian yang sama lewat portal-summary.
// Keputusan kredit tetap di manusia; modul ini tidak punya alat untuk menyetujui atau menolak.

export type Level = "OK" | "Perlu cek" | "Kurang";
export type Seg = { t: string; f?: string };
export type Fact = { label: string; value: string; doc: string; page: string; lines: string[]; note: string };
export type Check = { lv: Level; title: string; ev: string; ask?: string };
export type DemoCase = {
  id: "A" | "B" | "C";
  name: string; app: string; product: string; age: string; status: "siap" | "cek";
  sub: string; line: string; clock: string;
  tags: [string, "green" | "amber" | "red" | "grey" | "orange"][];
  stats: { l: string; v: string; n: string; tone?: "green" | "amber" | "red" }[];
  memo: { h: string; parts: Seg[] }[];
  checks: Check[];
  facts: Record<string, Fact>;
  ver: { d: string; a: string; an: string; c: string; cn: string; ref?: string }[];
  prof: { l: string; v: string; n: string; tone?: "green" | "amber" | "red" }[];
  cap: { l: string; n: string; v: string; tone?: "green" | "amber" | "red"; ref?: string; bold?: boolean }[];
  ratio: { l: string; pct: number; n: string }[];
  capital: { l: string; v: string; tone?: "green" | "amber" | "red" }[];
  c5: { n: string; d: string; lv: string; t: string; refs: string[] }[];
  iv: { need: string; why: string; tone: "green" | "amber" | "red"; qs: { q: string; why: string; ans: string; via: string; st: string }[]; third: { who: string; what: string; st: string }[] };
  asks: { q: string; a: string; refs: string[] }[];
  docs: { n: string; m: string; st: "Ada" | "Kurang" | "Cek" }[];
  rs: { incL: string; inc: number; plafons: [number, number][]; def: number; conds: boolean; block?: string; note: string; condText: string };
  wsS: Record<"ver" | "cap" | "c5" | "iv" | "memo", [("ok" | "warn" | "bad"), string]>;
};

const f = (label: string, value: string, doc: string, page: string, lines: string[], note: string): Fact => ({ label, value, doc, page, lines, note });
const t = (x: string): Seg => ({ t: x });
const n = (x: string, ref: string): Seg => ({ t: x, f: ref });

export const DEMO_CASES: DemoCase[] = [
  {
    id: "A", name: "Andi Pratama", app: "KPR-2612-0187", product: "KPR Non Subsidi", age: "2 mnt", status: "siap",
    sub: "Kirana Residence · plafon Rp 886,5 jt · 20 th", line: "Karyawan tetap PT Arunika Data · 36 th · menikah · rumah pertama",
    clock: "masuk 13 Des 10.12 · dokumen lengkap 10.31 · memo siap dalam 14 dtk · dibuka 2 mnt lalu",
    tags: [["Siap diputus", "green"], ["Kol 1", "grey"], ["RAC 9/9", "grey"]],
    stats: [
      { l: "SLIK", v: "Kol 1", n: "24 bulan", tone: "green" }, { l: "DBR", v: "23,9%", n: "bunga promo" }, { l: "DBR stress", v: "35,2%", n: "bunga 11% · batas 40%", tone: "green" },
      { l: "RAC bank", v: "9 / 9", n: "terpenuhi", tone: "green" }, { l: "LTV", v: "90%", n: "rumah pertama" }, { l: "Perlu cek", v: "0", n: "dari 5 pemeriksaan", tone: "green" }, { l: "Dokumen", v: "8 / 8", n: "lengkap", tone: "green" },
    ],
    memo: [
      { h: "RINGKASAN", parts: [t("Andi Pratama, karyawan tetap PT Arunika Data sejak 2020, mengajukan KPR Rp 886,5 jt untuk Kirana Residence. Penghasilan bersih "), n("Rp 30,25 jt", "a1"), t(" sesuai kredit gaji di rekening "), n("Rp 30,18 jt", "a2"), t(" yang masuk dari perusahaan setiap tanggal 25.")] },
      { h: "KEWAJIBAN & SLIK", parts: [t("Riwayat kredit "), n("Kol 1 selama 24 bulan", "a3"), t(", satu kartu kredit dengan kewajiban ± Rp 1,5 jt per bulan. Tidak ada cicilan lain di mutasi.")] },
      { h: "KEMAMPUAN BAYAR", parts: [t("DBR "), n("23,9%", "a4"), t("; stress test bunga 11% menjadi "), n("35,2%", "a4"), t(", di bawah batas 40%. Saldo terendah 3 bulan "), n("Rp 31,2 jt", "a5"), t(", cukup untuk DP dan biaya.")] },
      { h: "AGUNAN", parts: [t("LTV "), n("90%", "a6"), t(" untuk rumah pertama, sesuai batas. Developer mitra terdaftar.")] },
    ],
    checks: [
      { lv: "OK", title: "Slip gaji cocok dengan kredit gaji di mutasi (selisih 0,2%)", ev: "a2" }, { lv: "OK", title: "Nama perusahaan sama di slip, surat keterangan kerja, dan mutasi", ev: "a2" },
      { lv: "OK", title: "Tidak ada setoran besar menjelang pengajuan", ev: "a5" }, { lv: "OK", title: "SLIK cocok dengan mutasi: hanya kartu kredit", ev: "a3" }, { lv: "OK", title: "Tidak ada pinjaman baru setelah tanggal SLIK", ev: "a3" },
    ],
    facts: {
      a1: f("Penghasilan bersih", "Rp 30.250.000", "Slip gaji Nov 2026.pdf", "Hal. 1", ["PT ARUNIKA DATA", "Periode       November 2026", "Gaji pokok        26.500.000", "Tunjangan          6.200.000", "Potongan BPJS/PPh (2.450.000)", "*Take home pay    30.250.000"], "Dibaca otomatis dari PDF digital. Nama karyawan disamarkan di log."),
      a2: f("Kredit gaji rata-rata", "Rp 30.180.000", "Rek koran Jun–Nov 2026.pdf", "Hal. 3 · baris 14", ["25/09 TRF PT ARUNIKA DATA GAJI  30.180.000", "*25/10 TRF PT ARUNIKA DATA GAJI  30.180.000", "25/11 TRF PT ARUNIKA DATA GAJI  30.250.000"], "Pengirim: rekening perusahaan, sama dengan nama di slip."),
      a3: f("Kolektibilitas SLIK", "Kol 1 · 24 bulan", "Hasil SLIK 05 Des 2026", "Hal. 1", ["*Kartu kredit · Bank Contoh · Kol 1 (24 bln)", "Plafon 25.000.000 · baki debet 4.120.000", "Kewajiban per bulan ± 1.500.000", "Fasilitas lain: tidak ada"], "Tanggal tarik SLIK 5 Des 2026."),
      a4: f("Debt burden ratio", "23,9% · stress 35,2%", "Perhitungan agen", "dari F01, F03", ["*(5,73 jt + 1,50 jt) / 30,25 jt = 23,9%", "Stress 11%: (9,15 jt + 1,50 jt) / 30,25 jt = 35,2%", "Batas RAC bank: 40%"], "Dihitung oleh kode, bukan oleh model AI."),
      a5: f("Saldo terendah 3 bulan", "Rp 31.200.000", "Rek koran Jun–Nov 2026.pdf", "Hal. 6", ["Saldo rata-rata Sep–Nov    48.600.000", "*Saldo terendah (14/10)    31.200.000", "Saldo 30/11               142.600.000"], "DP 10% Rp 98,5 jt + biaya ± Rp 25 jt tercukupi."),
      a6: f("Loan to value", "90%", "PPJB Kirana Residence.pdf", "Hal. 2", ["Harga jual         985.000.000", "*Plafon diajukan    886.500.000  (90%)", "Status: rumah pertama"], "Batas LTV rumah pertama di aturan bank: 90%."),
      a7: f("Pengeluaran rutin", "Rp 11.400.000 / bln", "Rek koran Jun–Nov 2026.pdf", "ringkasan kategori", ["Belanja & e-wallet        5.200.000", "Listrik, air, internet    1.350.000", "Sekolah anak              2.400.000", "*Lain-lain rutin 2.450.000 · total 11.400.000"], "Dikelompokkan dari debit rutin 6 bulan; cicilan dihitung terpisah."),
      a8: f("Masa kerja", "6 tahun", "Surat keterangan kerja.pdf", "Hal. 1", ["PT ARUNIKA DATA", "Jabatan: Senior Analyst", "*Bekerja sejak: 3 Februari 2020", "Status: karyawan tetap"], "Dikonfirmasi HRD lewat email 13 Des."),
    },
    ver: [
      { d: "KTP", a: "Valid", an: "NIK cocok data kependudukan (simulasi)", c: "Cocok", cn: "nama & tgl lahir sama di semua dokumen" },
      { d: "Slip gaji", a: "Asli", an: "PDF dari sistem payroll", c: "Cocok", cn: "selisih 0,2% dengan mutasi", ref: "a1" },
      { d: "Surat ket. kerja", a: "Asli", an: "kop & tanda tangan · HRD konfirmasi", c: "Cocok", cn: "jabatan & masa kerja sesuai", ref: "a8" },
      { d: "Mutasi rekening", a: "Asli", an: "e-statement, metadata utuh", c: "Cocok", cn: "6/6 bulan · gaji dari perusahaan", ref: "a2" },
      { d: "PPJB", a: "Asli", an: "dari developer mitra", c: "Cocok", cn: "harga & unit sesuai pengajuan", ref: "a6" },
    ],
    prof: [{ l: "Masa kerja", v: "6 tahun", n: "syarat ≥ 2 th", tone: "green" }, { l: "Status kerja", v: "Karyawan tetap", n: "Senior Analyst", tone: "green" }, { l: "Bidang pemberi kerja", v: "Teknologi informasi", n: "stabil · beroperasi 9 th", tone: "green" }, { l: "Usia saat lunas", v: "56 th", n: "batas 60 th", tone: "green" }],
    cap: [
      { l: "Pendapatan bersih", n: "slip = kredit gaji di mutasi", v: "Rp 30,25 jt", ref: "a1", bold: true }, { l: "Pengeluaran rutin", n: "rata-rata 6 bln dari mutasi", v: "− Rp 11,40 jt", ref: "a7" },
      { l: "Cicilan aktif", n: "kartu kredit (SLIK)", v: "− Rp 1,50 jt", ref: "a3" }, { l: "Cicilan KPR baru", n: "fix 4,75% · 20 th · plafon 886,5 jt", v: "− Rp 5,73 jt", ref: "a4" },
      { l: "Sisa per bulan", n: "setelah semua kewajiban", v: "Rp 11,62 jt", tone: "green", bold: true },
    ],
    ratio: [{ l: "DBR (bunga promo)", pct: 23.9, n: "(5,73 + 1,50) / 30,25" }, { l: "DBR stress (bunga 11%)", pct: 35.2, n: "(9,15 + 1,50) / 30,25" }],
    capital: [{ l: "DP 10% + biaya", v: "Rp 123,5 jt" }, { l: "Dana tersedia", v: "Rp 142,6 jt" }, { l: "Selisih", v: "+ Rp 19,1 jt", tone: "green" }],
    c5: [
      { n: "Character", d: "Reputasi & riwayat bayar", lv: "Kuat", t: "Kol 1 selama 24 bulan tanpa tunggakan; alamat dan pekerjaan stabil.", refs: ["a3"] },
      { n: "Capacity", d: "Kemampuan finansial", lv: "Kuat", t: "DBR 23,9%, stress 35,2%; sisa penghasilan Rp 11,6 jt per bulan.", refs: ["a4", "a7"] },
      { n: "Capital", d: "DP & tabungan", lv: "Kuat", t: "DP dari dana sendiri; saldo terendah 3 bulan Rp 31,2 jt, saldo akhir Rp 142,6 jt.", refs: ["a5"] },
      { n: "Collateral", d: "Nilai & kelayakan agunan", lv: "Cukup", t: "LTV 90% rumah pertama; harga sesuai pasaran cluster. Taksasi KJPP menyusul sebelum akad.", refs: ["a6"] },
      { n: "Condition", d: "Ekonomi & sektor", lv: "Kuat", t: "Sektor teknologi informasi; pemberi kerja beroperasi 9 tahun.", refs: ["a8"] },
    ],
    iv: {
      need: "Wawancara tidak wajib", why: "Profil risiko rendah; cukup konfirmasi singkat lewat Jennie dan HRD.", tone: "green",
      qs: [
        { q: "Rumah akan dihuni sendiri atau disewakan?", why: "memastikan tujuan rumah pertama", ans: "Dihuni sendiri bersama istri dan 1 anak.", via: "WhatsApp · Jennie", st: "Terjawab" },
        { q: "Ada rencana pelunasan dipercepat?", why: "menentukan tenor", ans: "Ingin melunasi sebagian setelah tahun ke-5 dari bonus.", via: "WhatsApp · Jennie", st: "Terjawab" },
      ],
      third: [{ who: "HRD PT Arunika Data", what: "konfirmasi status kerja & gaji", st: "Terkonfirmasi · email 13 Des" }],
    },
    asks: [
      { q: "Ada pinjaman baru setelah tanggal SLIK?", a: "Tidak ditemukan. Tidak ada dana masuk dari lembaga pembiayaan di mutasi 5–13 Des.", refs: ["a3", "a5"] },
      { q: "Berapa saldo terendah 3 bulan terakhir?", a: "Rp 31,2 jt pada 14 Okt. Rata-rata Sep–Nov Rp 48,6 jt.", refs: ["a5"] },
      { q: "Kalau tenor 25 tahun, DBR jadi berapa?", a: "Cicilan Rp 5,05 jt → DBR 21,7%; stress bunga 11% 33,7%. Masih di bawah 40%.", refs: ["a4", "a1"] },
    ],
    docs: [["KTP", "dikonfirmasi 13 Des"], ["Kartu Keluarga", "13 Des"], ["NPWP", "13 Des"], ["Slip gaji Sep–Nov", "3 file · PDF digital"], ["Rekening koran Jun–Nov", "6/6 bulan"], ["Surat keterangan kerja", "PT Arunika Data"], ["Buku nikah", "13 Des"], ["PPJB developer", "dari developer"]].map(([n, m]) => ({ n, m, st: "Ada" as const })),
    rs: { incL: "gaji", inc: 30.25, plafons: [[886.5, 1.5]], def: 0, conds: false, note: "tanpa syarat tambahan", condText: "tidak ada syarat tambahan." },
    wsS: { ver: ["ok", "5/5 cocok"], cap: ["ok", "DBR 23,9%"], c5: ["ok", "4 kuat · 1 cukup"], iv: ["ok", "tidak wajib"], memo: ["ok", "siap diteruskan"] },
  },
  {
    id: "B", name: "Sari Wulandari", app: "KPR-2612-0194", product: "KPR Non Subsidi", age: "1 jam", status: "cek",
    sub: "Puri Anggrek · plafon Rp 576 jt · 20 th", line: "Pedagang sembako sejak 2017 · 38 th · menikah · tanpa slip gaji",
    clock: "masuk 13 Des 08.40 · dokumen 7/8 · memo siap dalam 19 dtk · dibuka 1 jam lalu",
    tags: [["Perlu cek 3", "amber"], ["Wiraswasta", "grey"], ["Kurang 1 dok", "orange"]],
    stats: [
      { l: "SLIK", v: "Kol 1", n: "KUR mikro", tone: "green" }, { l: "Penghasilan", v: "13,8–19,5", n: "jt/bln · tengah 16,9" }, { l: "DBR stress", v: "42,6%", n: "di atas 40%", tone: "red" },
      { l: "RAC bank", v: "8 / 9", n: "DBR stress", tone: "amber" }, { l: "LTV", v: "90%", n: "rumah pertama" }, { l: "Perlu cek", v: "3", n: "dari 5 pemeriksaan", tone: "amber" }, { l: "Dokumen", v: "7 / 8", n: "SKU kurang", tone: "amber" },
    ],
    memo: [
      { h: "RINGKASAN", parts: [t("Sari Wulandari, pedagang sembako sejak 2017, mengajukan KPR Rp 576 jt untuk Puri Anggrek. Tanpa slip gaji; penghasilan bersih diperkirakan dari mutasi 12 bulan: "), n("Rp 13,8–19,5 jt, tengah Rp 16,9 jt", "b1"), t(". Pola musiman: "), n("tertinggi Maret, terendah Juli", "b2"), t(".")] },
      { h: "KEWAJIBAN & SLIK", parts: [n("KUR mikro Kol 1", "b3"), t(", cicilan Rp 1,25 jt per bulan, sisa 14 bulan. Cocok dengan debit rutin di mutasi.")] },
      { h: "KEMAMPUAN BAYAR", parts: [t("DBR dengan penghasilan bawah "), n("36,0%", "b4"), t(", namun stress test bunga 11% "), n("42,6%", "b4"), t(" melewati batas 40%. Dengan DP 20%, stress test turun ke "), n("38,7%", "b5"), t(".")] },
      { h: "SYARAT YANG DISARANKAN", parts: [t("DP 20% (plafon Rp 512 jt); lengkapi surat keterangan usaha atau NIB, dan rekening koran bank lain atas nama sendiri.")] },
    ],
    checks: [
      { lv: "OK", title: "Arus usaha konsisten 12 bulan (312 transaksi masuk)", ev: "b1" },
      { lv: "Perlu cek", title: "2 transfer dari rekening atas nama sendiri di bank lain (Rp 18 jt) dikecualikan dari penghasilan", ev: "b6", ask: "Kak Sari, ada transfer dari rekening Kakak di bank lain. Boleh kirim rekening koran bank itu 6 bulan terakhir?" },
      { lv: "Kurang", title: "Surat keterangan usaha atau NIB belum ada", ev: "b1", ask: "Kak, boleh minta foto surat keterangan usaha dari kelurahan atau NIB?" },
      { lv: "Perlu cek", title: "Stress test DBR 42,6% di atas batas 40%", ev: "b4" },
      { lv: "OK", title: "SLIK cocok dengan mutasi: hanya KUR", ev: "b3" },
    ],
    facts: {
      b1: f("Penghasilan bersih (dari mutasi)", "Rp 13,8–19,5 jt / bln", "Rek koran Des 2025–Nov 2026.pdf", "12 bulan · 38 hal.", ["Kredit usaha 12 bln: 312 transaksi", "Dikecualikan: 2 transfer dari rek sendiri (18 jt)", "Belanja stok rata-rata 61% dari omzet", "*Bersih/bln: bawah 13,8 · tengah 16,9 · atas 19,5 jt"], "Metode Income Intelligence. Daftar transaksi yang dihitung bisa dibuka."),
      b2: f("Pola musiman", "Tertinggi Mar · terendah Jul", "Rek koran Des 2025–Nov 2026.pdf", "ringkasan bulanan", ["*Tertinggi Mar 2026 (menjelang Lebaran)  24,1 jt", "Terendah Jul 2026                       12,4 jt", "Koefisien variasi                       22%"], "Bulan sepi tetap di atas cicilan + kewajiban."),
      b3: f("SLIK", "KUR mikro · Kol 1", "Hasil SLIK 06 Des 2026", "Hal. 1", ["*KUR Mikro · Bank Contoh · Kol 1 (24 bln)", "Cicilan 1.250.000/bln · sisa 14 bln", "Fasilitas lain: tidak ada"], "Debit 1.250.000 tiap tgl 10 terlihat di mutasi."),
      b4: f("Debt burden ratio", "36,0% · stress 42,6%", "Perhitungan agen", "dari F01, F03", ["*Bawah, bunga promo: (3,72 + 1,25) / 13,8 = 36,0%", "Stress 11%, tengah: (5,95 + 1,25) / 16,9 = 42,6%", "Batas RAC bank: 40%"], "Dihitung oleh kode, bukan oleh model AI."),
      b5: f("Simulasi DP 20%", "Stress 38,7%", "Perhitungan agen", "simulate_structure", ["DP 20% → plafon 512 jt", "*Stress 11%: (5,29 + 1,25) / 16,9 = 38,7%", "Batas RAC bank: 40%"], "Saran struktur, keputusan di pemutus."),
      b6: f("Transfer dari rekening sendiri", "Rp 18.000.000", "Rek koran Des 2025–Nov 2026.pdf", "Hal. 9 & 21", ["*14/06 TRF DARI SARI W (BANK LAIN)   9.000.000", "02/09 TRF DARI SARI W (BANK LAIN)    9.000.000"], "Tidak dihitung sebagai penghasilan sampai ada rekening koran bank asal."),
      b7: f("Pengeluaran rumah tangga", "Rp 5.600.000 / bln", "Rek koran Des 2025–Nov 2026.pdf", "ringkasan kategori", ["Belanja rumah tangga      3.100.000", "Listrik, air, pulsa         900.000", "*Sekolah & lain-lain 1.600.000 · total 5.600.000"], "Dipisahkan dari belanja stok usaha."),
      b8: f("Tabungan & deposito", "Rp 165.200.000", "Rek koran + bilyet deposito", "per 30 Nov", ["Saldo tabungan 30/11        92.700.000", "*Deposito (jatuh tempo Jan) 72.500.000", "Total                      165.200.000"], "Cukup untuk DP 20% Rp 128 jt + biaya ± Rp 18 jt."),
      b9: f("Lama & lokasi usaha", "9 tahun · Pasar Serpong", "Foto tempat usaha (3) + GPS", "12 Des", ["Toko sembako \"Sari Jaya\" · sejak 2017", "Lokasi GPS foto cocok dengan alamat usaha", "*2 pegawai · buka setiap hari"], "Foto dan lokasi dari WhatsApp; SKU/NIB belum ada."),
    },
    ver: [
      { d: "KTP", a: "Valid", an: "NIK cocok data kependudukan (simulasi)", c: "Cocok", cn: "nama sama di KK dan rekening" },
      { d: "Mutasi rekening", a: "Asli", an: "e-statement 12 bulan", c: "Sebagian", cn: "2 transfer dari rek sendiri di bank lain", ref: "b6" },
      { d: "Laporan usaha", a: "Perlu cek", an: "foto toko & GPS ada; catatan penjualan belum", c: "Cocok", cn: "lokasi foto = alamat usaha", ref: "b9" },
      { d: "SKU / NIB", a: "Kurang", an: "belum dikirim", c: "–", cn: "sudah diminta lewat Jennie" },
      { d: "PPJB", a: "Asli", an: "dari developer mitra", c: "Cocok", cn: "harga & unit sesuai" },
    ],
    prof: [{ l: "Lama usaha", v: "9 tahun", n: "sejak 2017", tone: "green" }, { l: "Bidang usaha", v: "Sembako", n: "kebutuhan pokok · stabil", tone: "green" }, { l: "Stabilitas omzet", v: "Variasi 22%", n: "musiman Lebaran", tone: "amber" }, { l: "Usia saat lunas", v: "58 th", n: "batas 60 th", tone: "green" }],
    cap: [
      { l: "Pendapatan bersih", n: "dari mutasi · nilai tengah (bawah 13,8)", v: "Rp 16,90 jt", ref: "b1", bold: true }, { l: "Pengeluaran rumah tangga", n: "dipisah dari belanja stok", v: "− Rp 5,60 jt", ref: "b7" },
      { l: "Cicilan aktif", n: "KUR mikro (SLIK = mutasi)", v: "− Rp 1,25 jt", ref: "b3" }, { l: "Cicilan KPR baru", n: "fix 4,75% · 20 th · plafon 576 jt", v: "− Rp 3,72 jt", ref: "b4" },
      { l: "Sisa per bulan", n: "nilai tengah · bila bawah: Rp 3,23 jt", v: "Rp 6,33 jt", tone: "amber", bold: true },
    ],
    ratio: [{ l: "DBR (penghasilan bawah)", pct: 36.0, n: "(3,72 + 1,25) / 13,8" }, { l: "DBR stress (bunga 11%)", pct: 42.6, n: "(5,95 + 1,25) / 16,9" }],
    capital: [{ l: "DP 20% + biaya (disarankan)", v: "Rp 146 jt" }, { l: "Dana tersedia", v: "Rp 165,2 jt" }, { l: "Selisih", v: "+ Rp 19,2 jt", tone: "amber" }],
    c5: [
      { n: "Character", d: "Reputasi & riwayat bayar", lv: "Kuat", t: "KUR mikro lancar Kol 1 selama 24 bulan; usaha di lokasi yang sama 9 tahun.", refs: ["b3", "b9"] },
      { n: "Capacity", d: "Kemampuan finansial", lv: "Perlu perhatian", t: "Penghasilan dari mutasi Rp 13,8–19,5 jt; stress test 42,6% melewati batas 40%.", refs: ["b1", "b4"] },
      { n: "Capital", d: "DP & tabungan", lv: "Cukup", t: "Tabungan dan deposito Rp 165,2 jt; cukup untuk DP 20% dengan sisa dana tipis.", refs: ["b8"] },
      { n: "Collateral", d: "Nilai & kelayakan agunan", lv: "Cukup", t: "LTV 90%, turun ke 80% bila DP 20%.", refs: ["b5"] },
      { n: "Condition", d: "Ekonomi & sektor", lv: "Cukup", t: "Kebutuhan pokok relatif tahan krisis; omzet musiman (puncak Maret, sepi Juli).", refs: ["b2"] },
    ],
    iv: {
      need: "Wawancara disarankan", why: "Wiraswasta tanpa slip gaji: pastikan omzet, pengeluaran, dan kesanggupan DP 20%.", tone: "amber",
      qs: [
        { q: "Berapa rata-rata penjualan per hari, dan bulan apa paling sepi?", why: "menguji perkiraan penghasilan dari mutasi", ans: "Rata-rata Rp 2–2,5 jt/hari; sepi setelah Lebaran sampai Juli.", via: "WhatsApp · Jennie", st: "Terjawab" },
        { q: "Untuk apa rekening di bank lain? Bisa dikirim rekening korannya?", why: "transfer Rp 18 jt yang dikecualikan", ans: "Untuk bayar grosir; rekening koran dikirim minggu ini.", via: "WhatsApp · Jennie", st: "Sebagian" },
        { q: "Sanggup DP 20% (Rp 128 jt)? Dari dana mana?", why: "struktur yang disarankan", ans: "", via: "", st: "Belum" },
        { q: "Siapa yang mengelola toko bila Ibu berhalangan?", why: "kesinambungan usaha", ans: "", via: "", st: "Belum" },
      ],
      third: [{ who: "Pengelola pasar / RT setempat", what: "konfirmasi lokasi & lama usaha", st: "Opsional · belum" }],
    },
    asks: [
      { q: "Berapa penghasilan bersih bulan terendah?", a: "Juli 2026: Rp 12,4 jt. Masih di atas cicilan Rp 3,72 jt + KUR Rp 1,25 jt.", refs: ["b2"] },
      { q: "Cicilan apa yang ada di mutasi tapi tidak di SLIK?", a: "Tidak ada. Satu-satunya debit rutin adalah KUR Rp 1,25 jt yang juga tercatat di SLIK.", refs: ["b3"] },
      { q: "Kalau DP 20%, DBR stress jadi berapa?", a: "Plafon Rp 512 jt, cicilan stress Rp 5,29 jt → 38,7%, di bawah batas 40%.", refs: ["b5"] },
    ],
    docs: [{ n: "KTP", m: "dikonfirmasi", st: "Ada" }, { n: "Kartu Keluarga", m: "12 Des", st: "Ada" }, { n: "NPWP", m: "12 Des", st: "Ada" }, { n: "Rekening koran 12 bulan", m: "Des 2025–Nov 2026", st: "Ada" }, { n: "Foto tempat usaha", m: "3 foto · lokasi cocok", st: "Ada" }, { n: "Surat keterangan usaha / NIB", m: "belum dikirim", st: "Kurang" }, { n: "Buku nikah", m: "12 Des", st: "Ada" }, { n: "PPJB developer", m: "dari developer", st: "Ada" }],
    rs: { incL: "penghasilan tengah", inc: 16.9, plafons: [[576, 1.25], [512, 1.25]], def: 1, conds: true, note: "syarat: DP 20%, SKU/NIB, rekening koran bank lain", condText: "DP 20% (plafon Rp 512 jt), surat keterangan usaha/NIB, rekening koran bank lain." },
    wsS: { ver: ["warn", "1 kurang · 1 cek"], cap: ["bad", "stress 42,6%"], c5: ["warn", "1 perlu perhatian"], iv: ["warn", "2/4 terjawab"], memo: ["warn", "dengan syarat"] },
  },
  {
    id: "C", name: "Rudi Hartono", app: "KPR-2612-0201", product: "KPR Non Subsidi", age: "35 mnt", status: "cek",
    sub: "Sentosa Garden · plafon Rp 684 jt · 20 th", line: "Karyawan PT Sentosa Logistik · 33 th · lajang · rumah pertama",
    clock: "masuk 13 Des 09.05 · dokumen lengkap 09.20 · memo siap dalam 17 dtk · dibuka 35 mnt lalu",
    tags: [["Perlu cek 5", "red"], ["Kol 1", "grey"], ["Gaji tak cocok", "red"]],
    stats: [
      { l: "SLIK", v: "Kol 1", n: "tanpa fasilitas aktif" }, { l: "Gaji slip vs mutasi", v: "12 vs 9,1", n: "jt · selisih 24%", tone: "red" }, { l: "DBR (mutasi)", v: "61,2%", n: "slip: 36,8%", tone: "red" },
      { l: "RAC bank", v: "6 / 9", n: "3 tidak terpenuhi", tone: "red" }, { l: "LTV", v: "90%", n: "rumah pertama" }, { l: "Perlu cek", v: "5", n: "dari 7 pemeriksaan", tone: "red" }, { l: "Dokumen", v: "8 / 8", n: "lengkap", tone: "green" },
    ],
    memo: [
      { h: "RINGKASAN", parts: [t("Rudi Hartono, karyawan PT Sentosa Logistik, mengajukan KPR Rp 684 jt untuk Sentosa Garden. Slip gaji menyebut "), n("Rp 12 jt", "c1"), t(", tetapi kredit gaji di rekening "), n("Rp 9,1 jt dari rekening pribadi", "c2"), t(", bukan dari perusahaan.")] },
      { h: "KEWAJIBAN & SLIK", parts: [t("SLIK "), n("tanpa fasilitas aktif", "c6"), t(", namun mutasi menunjukkan "), n("cicilan paylater Rp 1,15 jt/bln", "c4"), t(" dan "), n("dana pinjaman Rp 15 jt setelah tanggal SLIK", "c5"), t(".")] },
      { h: "KEMAMPUAN BAYAR", parts: [t("DBR menurut slip 36,8%, menurut mutasi "), n("61,2%", "c7"), t(". Ada "), n("setoran tunai Rp 40 jt", "c3"), t(" 10 hari sebelum pengajuan, sumbernya belum jelas.")] },
      { h: "SYARAT YANG DISARANKAN", parts: [t("Klarifikasi sumber gaji dan setoran; slip dari HRD/payroll; lunasi paylater dan pinjaman sebelum akad; SLIK ulang setelah lunas.")] },
    ],
    checks: [
      { lv: "Perlu cek", title: "Gaji masuk dari rekening pribadi, bukan perusahaan; nominal 24% di bawah slip", ev: "c2", ask: "Kak Rudi, gaji di rekening masuk dari rekening atas nama Kakak, bukan dari PT Sentosa Logistik. Boleh dijelaskan, dan kirim rekening tempat gaji pertama kali masuk?" },
      { lv: "Perlu cek", title: "Setoran tunai Rp 40 jt, 4× rata-rata kredit bulanan", ev: "c3", ask: "Kak, ada setoran tunai Rp 40 jt tanggal 3 Des. Boleh dijelaskan sumbernya?" },
      { lv: "Perlu cek", title: "Cicilan paylater di mutasi tidak tercatat di SLIK", ev: "c4", ask: "Kak, ada cicilan bulanan Rp 1,15 jt ke layanan paylater. Boleh kirim tangkapan layar sisa tagihannya?" },
      { lv: "Perlu cek", title: "Dana pinjaman Rp 15 jt masuk setelah tanggal tarik SLIK", ev: "c5", ask: "Kak, ada dana masuk Rp 15 jt dari layanan pinjaman tanggal 8 Des. Boleh kirim rincian pinjamannya?" },
      { lv: "Perlu cek", title: "Metadata slip gaji: dibuat dengan editor gambar, diubah 2 hari sebelum dikirim", ev: "c1", ask: "Kak, boleh minta slip gaji langsung dari HRD atau aplikasi payroll kantor?" },
      { lv: "OK", title: "Nama perusahaan sama di slip dan surat keterangan kerja", ev: "c1" },
      { lv: "OK", title: "Lokasi kantor terverifikasi", ev: "c6" },
    ],
    facts: {
      c1: f("Take home di slip", "Rp 12.000.000", "Slip gaji Nov 2026.pdf", "Hal. 1 · metadata", ["PT SENTOSA LOGISTIK", "*Take home pay      12.000.000", "Producer: editor gambar", "Diubah: 11/12/2026 · dikirim 13/12/2026"], "Hanya penanda untuk dicek, bukan kesimpulan."),
      c2: f("Kredit gaji di mutasi", "Rp 9.100.000", "Rek koran Jun–Nov 2026.pdf", "Hal. 2 · baris 8", ["*25/09 TRF DARI RUDI H          9.100.000", "25/10 TRF DARI RUDI H           9.100.000", "25/11 TRF DARI RUDI H           9.100.000"], "Pengirim rekening atas nama nasabah sendiri, bukan perusahaan."),
      c3: f("Setoran tunai", "Rp 40.000.000", "Rek koran Jun–Nov 2026.pdf", "Hal. 5 · baris 3", ["*03/12 SETORAN TUNAI             40.000.000", "Rata-rata kredit/bln (6 bln)     9.400.000", "Tanggal pengajuan               13/12/2026"], "4,3× rata-rata kredit bulanan, 10 hari sebelum pengajuan."),
      c4: f("Cicilan paylater", "Rp 1.150.000 / bln", "Rek koran Jun–Nov 2026.pdf", "Hal. 4", ["*05/09 PAYLTR*CICILAN            1.150.000", "05/10 PAYLTR*CICILAN             1.150.000", "05/11 PAYLTR*CICILAN             1.150.000"], "Debit rutin sejak Sep; tidak ada di hasil SLIK."),
      c5: f("Dana pinjaman setelah SLIK", "Rp 15.000.000", "Rek koran Jun–Nov 2026.pdf", "Hal. 6 · baris 2", ["SLIK ditarik 05/12/2026", "*08/12 TRF DARI FINTECH MAJU      15.000.000"], "Pinjaman baru belum tercermin di SLIK."),
      c6: f("SLIK", "Tanpa fasilitas aktif", "Hasil SLIK 05 Des 2026", "Hal. 1", ["*Fasilitas aktif: tidak ada", "Riwayat 24 bln: Kol 1", "Tanggal tarik 05/12/2026"], "Paylater dan pinjaman 8 Des tidak terlihat di SLIK ini."),
      c7: f("Debt burden ratio", "61,2% (mutasi)", "Perhitungan agen", "dari F01–F04", ["Pakai slip: 4,42 / 12,0 = 36,8%", "*Pakai mutasi + paylater: (4,42 + 1,15) / 9,1 = 61,2%", "Batas RAC bank: 40%"], "Dihitung oleh kode, bukan oleh model AI."),
      c8: f("Masa kerja", "1 tahun 6 bulan", "Surat keterangan kerja.pdf", "Hal. 1", ["PT SENTOSA LOGISTIK", "Jabatan: Staf Gudang Senior", "*Bekerja sejak: 2 Juni 2025", "Status: kontrak → tetap (Jan 2026)"], "Di bawah syarat masa kerja 2 tahun."),
      c9: f("Pengeluaran rutin", "Rp 4.100.000 / bln", "Rek koran Jun–Nov 2026.pdf", "ringkasan kategori", ["Kos & listrik              1.800.000", "Belanja & e-wallet         1.700.000", "*Lain-lain 600.000 · total 4.100.000"], "Setelah KPR, biaya kos hilang tetapi muncul biaya rumah ± Rp 0,9 jt."),
      c10: f("Dana untuk DP", "Rp 52.300.000", "Rek koran Jun–Nov 2026.pdf", "saldo 30/11 + setoran 3/12", ["Saldo 30/11                12.300.000", "*Setoran tunai 03/12        40.000.000", "Kebutuhan DP 10% + biaya ± 88.400.000"], "Dana belum cukup, dan sebagian besar dari setoran yang belum jelas sumbernya."),
    },
    ver: [
      { d: "KTP", a: "Valid", an: "NIK cocok data kependudukan (simulasi)", c: "Cocok", cn: "nama sama di semua dokumen" },
      { d: "Slip gaji", a: "Perlu cek", an: "dibuat dengan editor gambar, diubah 11/12", c: "Tidak cocok", cn: "Rp 12 jt vs kredit Rp 9,1 jt", ref: "c1" },
      { d: "Surat ket. kerja", a: "Asli", an: "kop & tanda tangan", c: "Sebagian", cn: "masa kerja 1 th 6 bln (< 2 th)", ref: "c8" },
      { d: "Mutasi rekening", a: "Asli", an: "e-statement, metadata utuh", c: "Tidak cocok", cn: "gaji dari rekening pribadi", ref: "c2" },
      { d: "PPJB", a: "Asli", an: "dari developer mitra", c: "Cocok", cn: "harga & unit sesuai" },
    ],
    prof: [{ l: "Masa kerja", v: "1 th 6 bln", n: "syarat ≥ 2 th", tone: "red" }, { l: "Status kerja", v: "Tetap sejak Jan 2026", n: "sebelumnya kontrak", tone: "amber" }, { l: "Bidang pemberi kerja", v: "Logistik", n: "cukup stabil" }, { l: "Usia saat lunas", v: "53 th", n: "batas 60 th", tone: "green" }],
    cap: [
      { l: "Pendapatan bersih", n: "kredit gaji di mutasi (slip: 12 jt)", v: "Rp 9,10 jt", ref: "c2", bold: true }, { l: "Pengeluaran rutin", n: "rata-rata 6 bln dari mutasi", v: "− Rp 4,10 jt", ref: "c9" },
      { l: "Cicilan aktif", n: "paylater (tidak ada di SLIK)", v: "− Rp 1,15 jt", ref: "c4" }, { l: "Cicilan KPR baru", n: "fix 4,75% · 20 th · plafon 684 jt", v: "− Rp 4,42 jt", ref: "c7" },
      { l: "Sisa per bulan", n: "setelah semua kewajiban", v: "− Rp 0,57 jt", tone: "red", bold: true },
    ],
    ratio: [{ l: "DBR (mutasi + paylater)", pct: 61.2, n: "(4,42 + 1,15) / 9,1" }, { l: "DBR stress (bunga 11%)", pct: 90.2, n: "(7,06 + 1,15) / 9,1" }],
    capital: [{ l: "DP 10% + biaya", v: "Rp 88,4 jt" }, { l: "Dana tersedia", v: "Rp 52,3 jt" }, { l: "Selisih", v: "− Rp 36,1 jt", tone: "red" }],
    c5: [
      { n: "Character", d: "Reputasi & riwayat bayar", lv: "Perlu perhatian", t: "SLIK Kol 1, tetapi ada paylater dan pinjaman baru yang tidak disebut di pengajuan.", refs: ["c4", "c5"] },
      { n: "Capacity", d: "Kemampuan finansial", lv: "Lemah", t: "Penghasilan di mutasi Rp 9,1 jt; DBR 61,2% dan sisa penghasilan negatif.", refs: ["c7", "c9"] },
      { n: "Capital", d: "DP & tabungan", lv: "Perlu perhatian", t: "Dana Rp 52,3 jt, kurang Rp 36,1 jt untuk DP + biaya; Rp 40 jt dari setoran tunai yang belum jelas.", refs: ["c10", "c3"] },
      { n: "Collateral", d: "Nilai & kelayakan agunan", lv: "Cukup", t: "LTV 90% rumah pertama; harga sesuai pasaran cluster.", refs: [] },
      { n: "Condition", d: "Ekonomi & sektor", lv: "Cukup", t: "Sektor logistik cukup stabil; masa kerja 1 tahun 6 bulan di bawah syarat 2 tahun.", refs: ["c8"] },
    ],
    iv: {
      need: "Wawancara wajib", why: "5 temuan perlu dicek dan selisih gaji 24%. Konfirmasi HRD wajib sebelum rekomendasi.", tone: "red",
      qs: [
        { q: "Kenapa gaji masuk dari rekening atas nama sendiri, bukan dari perusahaan?", why: "selisih slip vs mutasi", ans: "Gaji masuk ke rekening lama, lalu saya pindahkan ke rekening ini.", via: "WhatsApp · Jennie", st: "Perlu bukti" },
        { q: "Dari mana setoran tunai Rp 40 jt tanggal 3 Des?", why: "sumber dana DP", ans: "", via: "", st: "Belum" },
        { q: "Berapa sisa paylater dan pinjaman Rp 15 jt, kapan dilunasi?", why: "kewajiban yang tidak ada di SLIK", ans: "", via: "", st: "Belum" },
        { q: "Bagaimana rencana membayar bila cicilan naik setelah 3 tahun?", why: "kemampuan bayar setelah bunga floating", ans: "", via: "", st: "Belum" },
      ],
      third: [{ who: "HRD PT Sentosa Logistik", what: "konfirmasi gaji, status, masa kerja", st: "Wajib · belum dihubungi" }, { who: "Rekening gaji asal", what: "rekening koran 3 bulan", st: "Diminta lewat Jennie" }],
    },
    asks: [
      { q: "Ada pinjaman baru setelah tanggal SLIK?", a: "Ya. Rp 15 jt masuk dari FINTECH MAJU pada 8 Des; SLIK ditarik 5 Des.", refs: ["c5", "c6"] },
      { q: "Dari mana gaji masuk?", a: "Tiga bulan terakhir dari rekening atas nama RUDI H, Rp 9,1 jt, bukan dari PT Sentosa Logistik. Slip menyebut Rp 12 jt.", refs: ["c2", "c1"] },
      { q: "Cicilan apa di mutasi yang tidak ada di SLIK?", a: "Paylater Rp 1,15 jt/bln setiap tanggal 5 sejak September.", refs: ["c4"] },
    ],
    docs: [{ n: "KTP", m: "dikonfirmasi", st: "Ada" }, { n: "NPWP", m: "13 Des", st: "Ada" }, { n: "Slip gaji Sep–Nov", m: "3 file · 1 ditandai", st: "Cek" }, { n: "Rekening koran Jun–Nov", m: "6/6 bulan", st: "Ada" }, { n: "Surat keterangan kerja", m: "PT Sentosa Logistik", st: "Ada" }, { n: "Kontak HRD", m: "belum dihubungi", st: "Ada" }, { n: "Kartu Keluarga", m: "13 Des", st: "Ada" }, { n: "PPJB developer", m: "dari developer", st: "Ada" }],
    rs: { incL: "gaji di mutasi", inc: 9.1, plafons: [[684, 1.15], [350, 0]], def: 0, conds: true, block: "Tunda: belum dapat direkomendasikan sampai wawancara & konfirmasi HRD selesai", note: "plafon Rp 350 jt hanya bila gaji Rp 9,1 jt terbukti dan paylater/pinjaman lunas", condText: "klarifikasi gaji & setoran, slip dari HRD, lunasi paylater & pinjaman, SLIK ulang sebelum akad." },
    wsS: { ver: ["bad", "5 perlu cek"], cap: ["bad", "DBR 61,2%"], c5: ["bad", "1 lemah · 2 perhatian"], iv: ["bad", "wajib · 1/4"], memo: ["warn", "tunda"] },
  },
];

/** Cicilan anuitas per bulan (satuan sama dengan pokok). */
export const annuity = (principal: number, rate: number, years: number) => {
  const i = rate / 12, m = years * 12;
  return (principal * i) / (1 - Math.pow(1 + i, -m));
};

export const DBR_STRESS_LIMIT = 40;

/** Struktur kredit yang dipilih analis: cicilan promo 4,75% dan stress 11%, DBR dari penghasilan kasus, dan rekomendasi dari aturan. */
export function structure(c: Pick<DemoCase, "rs">, plafonIdx: number, tenor: number) {
  const { rs } = c, [plafon, other] = rs.plafons[plafonIdx] ?? rs.plafons[rs.def];
  const c1 = annuity(plafon, 0.0475, tenor), c2 = annuity(plafon, 0.11, tenor);
  const d1 = ((c1 + other) / rs.inc) * 100, d2 = ((c2 + other) / rs.inc) * 100;
  let rec: string, tone: "green" | "red";
  if (rs.block) { rec = rs.block; tone = "red"; }
  else if (d2 <= DBR_STRESS_LIMIT) { rec = rs.conds ? "Setujui dengan syarat" : "Setujui"; tone = "green"; }
  else { rec = "Tidak direkomendasikan pada struktur ini"; tone = "red"; }
  return { plafon, c1, c2, d1, d2, rec, tone };
}

export const WORK_TABS = [
  ["ver", "Verifikasi", "Verifikasi dokumen & profil", "Keaslian, kesesuaian data, masa kerja, dan stabilitas usaha"],
  ["cap", "Kapasitas", "Analisis kemampuan bayar", "Pendapatan, pengeluaran rutin, cicilan aktif, DP, dan rasio cicilan"],
  ["c5", "5C", "Prinsip analisis kredit 5C", "Character, Capacity, Capital, Collateral, Condition"],
  ["iv", "Wawancara", "Wawancara & konfirmasi", "Pertanyaan disusun dari temuan; jawaban tercatat"],
  ["memo", "Memo", "Memo & rekomendasi kredit", "Klik angka untuk melihat sumbernya"],
] as const;
export type WorkTab = (typeof WORK_TABS)[number][0];

/** Keputusan pemutus hanya dicatat sebagai catatan demo; tidak mengubah status kredit nyata. */
export const DECISIONS = {
  ok: { title: "Disetujui · menunggu tanda tangan pemutus", text: "Dicatat oleh pemutus · memo v1 · data tidak berubah sejak memo. Draf SP3K terbit; Jennie mengabari nasabah setelah ditandatangani.", tone: "green" },
  cond: { title: "Disetujui dengan syarat · menunggu tanda tangan pemutus", text: "", tone: "blue" },
  back: { title: "Dikembalikan ke analis", text: "Berkas kembali ke antrian \"Perlu dicek\" dengan catatan pemutus.", tone: "grey" },
  no: { title: "Ditolak · alasan wajib diisi", text: "Opsi: tawarkan program pendampingan SiapKPR agar nasabah bisa mengajukan lagi saat siap.", tone: "red" },
} as const;
export type DecisionKey = keyof typeof DECISIONS;
