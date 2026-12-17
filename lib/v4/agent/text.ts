// Templat pesan dan pemeriksa angka. Semua angka berasal dari variabel hasil tool; LLM tidak menulis isi pesan.
export type Vars = Record<string, string>;
// Kalimat "Balas STOP" hanya ada di pesan pembuka (teks legal, tertulis langsung di templatnya); balasan dan pesan lanjutan tanpa itu.
const stop = "";
const stopOpening = " Balas STOP untuk berhenti.";
const hello = "Halo {nama}, ";

export const defaultTemplates = {
  program_welcome: hello + "program {program} Anda sudah aktif. Kami akan menemani sampai selesai. Pembayaran pertama {nominal}, jatuh tempo {tanggal}. Kalau ada yang ingin ditanyakan, balas saja di sini." + stop,
  saving_h3_tepat: hello + "terima kasih sudah rutin tepat waktu. Setoran Save to Own ke-{ke} sebesar {nominal} jatuh tempo tiga hari lagi ({tanggal}); terkumpul {total} ({persen} dari target DP)." + stop,
  saving_h0_tepat: hello + "hari ini ({tanggal}) setoran ke-{ke} sebesar {nominal}. Kirim foto buktinya dengan keterangan BUKTI kalau sudah transfer ya." + stop,
  saving_h3_bantu: hello + "setoran Save to Own ke-{ke} sebesar {nominal} jatuh tempo tiga hari lagi ({tanggal}). Kalau tanggal itu terasa berat, kabari kami lebih awal supaya bisa dicarikan jalannya bersama. Terkumpul {total} ({persen} dari target DP)." + stop,
  saving_h0_bantu: hello + "hari ini ({tanggal}) jadwal setoran ke-{ke} sebesar {nominal}. Kalau belum bisa hari ini, tidak apa-apa, kabari kami di sini. Kalau sudah transfer, kirim foto buktinya dengan keterangan BUKTI ya." + stop,
  sto_deposit_h3_tepat: hello + "terima kasih sudah rutin tepat waktu. Setoran Save to Own bulan ke-{bulan} sebesar {nominal} jatuh tempo tiga hari lagi ({tanggal})." + stop,
  sto_deposit_h0_tepat: hello + "hari ini ({tanggal}) setoran Save to Own bulan ke-{bulan} sebesar {nominal}. Kirim foto buktinya dengan keterangan BUKTI kalau sudah transfer ya." + stop,
  sto_deposit_h3_bantu: hello + "setoran Save to Own bulan ke-{bulan} sebesar {nominal} jatuh tempo tiga hari lagi ({tanggal}). Kalau tanggal itu terasa berat, kabari kami lebih awal supaya bisa dicarikan jalannya bersama." + stop,
  sto_deposit_h0_bantu: hello + "hari ini ({tanggal}) jadwal setoran Save to Own bulan ke-{bulan} sebesar {nominal}. Kalau belum bisa hari ini, tidak apa-apa, kabari kami di sini. Kalau sudah transfer, kirim foto buktinya dengan keterangan BUKTI ya." + stop,
  saving_h3: hello + "sekadar mengingatkan, setoran Save to Own ke-{ke} sebesar {nominal} jatuh tempo tiga hari lagi ({tanggal}). Sejauh ini sudah terkumpul {total} ({persen} dari target DP)." + stop,
  saving_h1: hello + "besok ({tanggal}) jatuh tempo setoran ke-{ke} sebesar {nominal}. Sudah terkumpul {total} ({persen} dari target DP), sedikit lagi bertambah." + stop,
  saving_h0: hello + "hari ini ({tanggal}) jadwal setoran ke-{ke} sebesar {nominal}. Setelah transfer, kirim foto buktinya ke sini dengan keterangan BUKTI ya." + stop,
  saving_late: hello + "setoran ke-{ke} sebesar {nominal} ({tanggal}) belum kami terima. Kalau sudah transfer, boleh kirim foto buktinya?" + stop,
  saving_late_2: hello + "kami cek lagi, setoran ke-{ke} sebesar {nominal} masih belum masuk. Ada kendala? Ceritakan saja, tim kami bantu carikan jalannya." + stop,
  saving_late_3: hello + "setoran ke-{ke} sebesar {nominal} yang jatuh tempo {tanggal} masih belum tercatat. Mohon kabari kami kapan bisa dibayarkan." + stop,
  monthly_saving: hello + "ini rangkuman Save to Own Anda bulan ini. Terkumpul {total} ({persen} dari target DP {target}), sisa {sisa}. Setoran berikutnya: {berikutnya}." + stop,
  monthly_debt: hello + "ini rangkuman program pelunasan Anda bulan ini. Tugas selesai {selesai} dari {jumlah}, tersisa {tersisa}. Pembayaran berikutnya: {berikutnya}." + stop,
  // Save to Own terpadu: setoran tabungan + pelunasan utang + tugas milestone dalam satu jadwal.
  sto_deposit_h3: hello + "sekadar mengingatkan, setoran Save to Own bulan ke-{bulan} sebesar {nominal} jatuh tempo tiga hari lagi ({tanggal}). Setelah transfer, kirim foto buktinya dengan keterangan BUKTI ya." + stop,
  sto_deposit_h0: hello + "hari ini ({tanggal}) jadwal setoran Save to Own bulan ke-{bulan} sebesar {nominal}. Setelah transfer, kirim foto buktinya ke sini dengan keterangan BUKTI ya." + stop,
  sto_debt_due: hello + "sesuai rencana program, {pinjaman} sesuai surat pernyataan dijadwalkan lunas bulan ke-{bulan} (paling lambat {tanggal}). Setelah dilunasi, kirim foto bukti bayar atau bukti lunasnya ke sini ya." + stop,
  sto_debt_h3: hello + "pengingat: {pinjaman} dijadwalkan lunas bulan ke-{bulan}, batasnya {tanggal} (3 hari lagi). Kalau sudah dilunasi, kirim bukti lunasnya ke sini ya." + stop,
  sto_debt_h0: hello + "hari ini batas pelunasan {pinjaman} untuk bulan ke-{bulan}. Setelah dilunasi, kirim bukti lunasnya ke sini ya, nanti kami catat. Kalau ada kendala, kabari kami." + stop,
  sto_tasks_pending: hello + "masih ada tugas program bulan ke-{bulan} yang belum selesai: {tugas} Batasnya {tanggal}. Kalau sudah, kabari kami di sini." + stop,
  sto_late: hello + "setoran Save to Own bulan ke-{bulan} sebesar {nominal} ({tanggal}) belum kami terima. Kalau sudah transfer, boleh kirim foto buktinya? Ada kendala? Ceritakan saja." + stop,
  monthly_sto: hello + "ini rangkuman Save to Own Anda bulan ini. DP terkumpul {total} ({persen} dari target {target}), pinjaman lunas {lunas} dari {utang}. Berikutnya: {berikutnya}." + stop,
  task_reminder: hello +"pengingat tugas pelunasan bulan ke-{bulan}: pembayaran {nominal} jatuh tempo {tanggal}. Setelah transfer, kirim foto buktinya dengan keterangan BUKTI ya." + stop,
  task_late: hello + "pembayaran {nominal} untuk tugas bulan ke-{bulan} ({tanggal}) belum kami terima. Kalau sudah transfer, boleh kirim foto buktinya?" + stop,
  quote_expiry: hello + "surat penawaran pelunasan dari kreditur Anda hanya berlaku sampai {tanggal}. Sebaiknya diselesaikan sebelum tanggal itu. Kalau perlu bantuan, balas saja di sini." + stop,
  sign_request: hello + "terlampir {judul}. Mohon dibaca, lalu beri tanda tangan di bagian bawah. Setelah itu kirim kembali ke sini sebagai PDF, atau foto dengan keterangan SURAT." + stop,
  sign_redo: hello + "{judul} yang kami terima belum bisa dipakai, jadi mohon ditandatangani ulang. Terlampir suratnya; kirim kembali ke sini sebagai PDF, atau foto dengan keterangan SURAT." + stop,
  sign_follow_1: hello + "{judul} bertanda tangan belum kami terima. Kalau sudah sempat, kirim ke sini ya. Ada bagian yang membingungkan? Tanyakan saja." + stop,
  sign_follow_2: hello + "kami masih menunggu {judul} bertanda tangan dari Anda; tanpa itu proses program belum bisa kami lanjutkan. Bisa dikirim dalam waktu dekat?" + stop,
  sign_received: "Terima kasih {nama}, {judul} sudah kami terima. Tim kami periksa dulu, hasilnya kami kabari di sini.",
  sign_verified: hello + "{judul} Anda sudah diverifikasi. Terima kasih, kita lanjut ke tahap berikutnya." + stop,
  sign_unreadable: "{nama}, berkasnya belum bisa kami buka. Mohon kirim ulang sebagai PDF atau foto yang jelas.",
  image_unclear: "{nama}, fotonya sudah masuk. Supaya tidak salah catat, mohon kirim ulang dengan keterangan SURAT (surat bertanda tangan) atau BUKTI (bukti transfer).",
  debt_paid_waiting: hello + "semua pembayaran program pelunasan Anda sudah tercatat. Tinggal menunggu konfirmasi resmi dari kreditur bahwa fasilitasnya ditutup; tim kami akan mengabari." + stop,
  ktp_notice: "Kak {nama}, boleh saya minta foto KTP Kakak? KTP-nya untuk melihat riwayat kredit Kakak, supaya kami bisa pilihkan program SiapKPR yang paling pas.\n\nInfo singkat sebelum kirim: riwayat kredit dicek lewat SLIK OJK oleh SiapKPR dan mitra pemeriksaan, berlaku 180 hari, dan Kakak bisa menolak atau menarik persetujuan kapan saja. Dengan mengirim foto KTP setelah pesan ini, Kakak menyetujui pemeriksaan tersebut.\n\nFotonya cukup yang jelas dan tidak silau ya, Kak 🙏",
  reply_ktp_early: "Kak {nama}, fotonya sudah saya simpan. Sebelum saya proses, mohon baca dulu pemberitahuan di atas ya: dengan mengirim foto KTP setelah pesan itu, Kakak menyetujui pemeriksaan SLIK. Balas LANJUT kalau setuju memakai foto tadi, atau kirim ulang fotonya.",
  reply_ktp_received: "KTP-nya sudah saya terima, Kak {nama}. Saya baca datanya dulu ya, sebentar.",
  reply_ktp_confirm: "Nama {nama_ktp}, lahir {tgl}, NIK berakhiran {nik4}. Sudah betul, Kak? Balas YA kalau betul. Kalau ada yang keliru, tulis koreksinya ya.",
  reply_ktp_unclear: "Kak {nama}, KTP-nya belum bisa saya baca penuh karena {alasan}. Mohon kirim ulang sebagai foto yang lurus, terang, dan tidak terpotong, ya.",
  reply_prospect_status: "{status}",
  reply_ktp_format: "Kak {nama}, KTP-nya belum bisa saya proses karena {alasan}. Mohon kirim ulang sebagai foto JPG atau PNG ya, maksimal 5 MB.",
  reply_ktp_done: "Siap, Kak {nama}. Riwayat kredit Kakak sedang saya periksa. Biasanya selesai hari ini, nanti hasilnya saya kirim di sini.",
  slik_progress: hello + "hasil pemeriksaan SLIK terbaru sudah kami catat: {ringkasan}. Terima kasih sudah menjalankan programnya." + stop,
  graduated_notice: hello + "selamat, seluruh tahapan program Anda sudah terpenuhi dan dikonfirmasi tim kami. Langkah berikutnya, tim kami akan membantu menyiapkan pengajuan ke bank. Persetujuan KPR sepenuhnya wewenang bank, jadi kami tidak dapat menjanjikannya." + stop,
  program_done_saving: hello + "selamat, target tabungan DP Anda sudah tercapai dengan total {total}. Tim kami akan menghubungi Anda untuk langkah berikutnya. Pengajuan KPR tetap dinilai oleh bank." + stop,
  program_done_debt: hello + "selamat, program pelunasan Anda sudah selesai. Tim kami akan menghubungi Anda untuk langkah berikutnya. Pengajuan KPR tetap dinilai oleh bank." + stop,
  proof_received: "Terima kasih {nama}, bukti pembayarannya sudah kami terima dan sedang diverifikasi. Kami kabari setelah terkonfirmasi.",
  consent_renewal: hello + "persetujuan cek ulang riwayat kredit Anda berlaku sampai {tanggal}. Balas pesan ini kalau mau kami bantu perpanjang." + stop,
  consent_expired: hello + "persetujuan cek ulang riwayat kredit Anda sudah berakhir pada {tanggal}. Balas pesan ini kalau mau kami bantu perbarui." + stop,
  proof_validated: "Sip {nama}, pembayaran {nominal} tanggal {tanggal} sudah tercatat. Total tertabung {total} ({persen} dari target DP).",
  proof_validated_debt: "Sip {nama}, pembayaran {nominal} tanggal {tanggal} sudah tercatat. Tugas selesai {selesai} dari {jumlah}.",
  proof_reversed: hello + "mohon maaf, pencatatan pembayaran {nominal} kami batalkan untuk diperiksa ulang. Tim kami akan menghubungi Anda.",
  proof_retry: hello + "boleh kirim ulang foto bukti pembayarannya? Pastikan nominal, tanggal, dan rekening tujuan terlihat jelas.",
  rescore_news: hello + "pemeriksaan ulang sudah selesai dan penilaian Anda {arah} dibanding sebelumnya. Tim kami siap membantu langkah berikutnya." + stop,
  silent_followup: hello + "apa kabar? Sudah agak lama kami belum mendengar dari Anda. Ada kendala dengan programnya?" + stop,
  reply_greeting: hello + "ada yang bisa kami bantu? Bisa tanya jadwal, nominal, progres program, atau soal surat.",
  reply_promise: "Baik {nama}, kami tunggu ya. Setelah transfer, kirim foto buktinya dengan keterangan BUKTI.",
  reply_paid_claim: "Terima kasih {nama}. Boleh kirim foto bukti transfernya dengan keterangan BUKTI? Supaya bisa langsung kami catat.",
  reply_resend: "Baik {nama}, suratnya kami kirim ulang sebentar lagi.",
  reply_no_document: "{nama}, saat ini tidak ada surat yang menunggu tanda tangan Anda. Kalau ada, kami kirim lewat sini.",
  reply_clarify: "Maaf {nama}, boleh dijelaskan maksudnya? Saya bisa bantu soal jadwal bayar, nominal, progres, bukti transfer, atau surat.",
  reply_clarify_prospect: "Maaf, Kak {nama}, boleh dijelaskan maksudnya? Saya bisa bantu cek kesiapan KPR Kakak langkah demi langkah.",
  answer_schedule: "{nama}, pembayaran berikutnya jatuh tempo {tanggal}, sebesar {nominal}.",
  answer_amount: "{nama}, nominal berikutnya {nominal}, jatuh tempo {tanggal}.",
  answer_tasks: "{nama}, tugas selesai {selesai} dari {jumlah}, tersisa {tersisa}. Pembayaran berikutnya: {berikutnya}.",
  answer_progress: "{nama}, sampai sekarang terkumpul {total} ({persen} dari target DP {target}), sisa {sisa}.",
  answer_upload: "{nama}, cukup kirim foto bukti transfer ke sini dengan keterangan BUKTI. Nanti kami verifikasi.",
  reply_consent_yes: "Baik {nama}, perpanjangan persetujuan cek riwayat kredit kami siapkan. Tim kami akan mengirim persetujuan barunya untuk Anda setujui.",
  reply_recovery_yes: "Terima kasih {nama}, jadwal baru kami catat. Tim kami akan mengonfirmasi rinciannya.",
  reply_next_steps: "{nama}, langkah berikutnya untuk Anda: {langkah} Kirim atau tanyakan semuanya lewat chat ini ya.",
  reply_no_promo: "{nama}, saat ini tidak ada promo dari SiapKPR. Saya bisa bantu soal jadwal dan nominal pembayaran, progres program, berkas, atau surat.",
  reply_unknown: "Maaf {nama}, untuk itu kami belum punya informasinya. Pertanyaan Anda sudah kami teruskan ke tim. Sementara itu saya bisa bantu soal jadwal dan nominal pembayaran, progres program, berkas, atau surat.",
  reply_docs_partial: "Tidak apa-apa, Kak {nama}, kirim yang ada dulu ke chat ini. Yang masih saya perlukan: {dokumen}. Kalau ada yang tidak bisa didapat, balas di sini, tim kami bantu cari penggantinya.",
  reply_doc_received: "{dokumen} sudah masuk, Kak {nama}. Masih kurang: {sisa}.",
  reply_doc_which: hello + "berkas ini dokumen apa? Contoh: {contoh}.",
  reply_doc_ask_kind: "Kak {nama}, berkasnya sudah masuk. Ini dokumen apa ya?\n{pilihan}\nBalas dengan nomornya.",
  reply_docs_complete: "Dokumen Kakak sudah lengkap, terima kasih Kak {nama}. Tim kami lanjut memeriksa dan saya kabari langkah berikutnya.",
  // Router dokumen (Fase 2): jawaban atas berkas yang dikirim nasabah.
  reply_doc_recorded_as: "{dokumen} sudah masuk dan saya catat sesuai isi berkasnya, bukan sesuai keterangan yang Kakak tulis. Masih kurang: {sisa}.",
  reply_payoff_received: hello + "bukti lunasnya sudah kami terima, terima kasih. Tim kami akan mengonfirmasinya ke pihak pemberi pinjaman; hasilnya kami kabari di sini.",
  reply_doc_ask_period: "Berkasnya sudah masuk, Kak {nama}. Ini {dokumen} bulan apa? Balas {pilihan}.",
  reply_doc_dup: "Kak {nama}, berkas ini sudah pernah masuk, jadi tidak perlu dikirim lagi. {sisa}",
  reply_doc_password: "Kak {nama}, PDF-nya dikunci sandi jadi belum bisa saya buka. Mohon kirim versi tanpa sandi, atau unduh ulang dari aplikasi bank lalu kirim lagi.",
  reply_doc_photo_statement: "Kak {nama}, rekening koran perlu berupa file PDF resmi dari bank, bukan foto atau tangkapan layar. Mohon unduh PDF-nya dari aplikasi atau internet banking lalu kirim ke sini.",
  reply_doc_not_yours: "Kak {nama}, nama di berkas ini belum cocok dengan data Kakak, jadi belum saya catat. Tim kami akan memeriksanya. Kalau ini berkas pasangan, kabari saya di sini.",
  reply_doc_wrong_period: "Kak {nama}, periode di berkas ini bukan yang kami butuhkan. Yang diperlukan: {dokumen}. Mohon kirim sesuai periode itu.",
  reply_doc_truncated: "Kak {nama}, saldo pada rekening koran ini tidak nyambung antar halaman, mungkin ada halaman yang terpotong. Mohon kirim PDF lengkap langsung dari bank.",
  prospect_opening: "Halo, saya Jennie dari SiapKPR, pendamping yang membantu orang mempersiapkan KPR. Nomor Anda kami terima dari {sumber}. Boleh kami lanjutkan lewat WhatsApp ini? Balas YA kalau setuju." + stopOpening,
  prospect_followup_1: "Halo, saya Jennie dari SiapKPR. Pesan kami kemarin belum sempat Anda balas. Kalau berkenan dibantu persiapan KPR lewat WhatsApp ini, balas YA." + stopOpening,
  prospect_followup_2: "Halo, Jennie dari SiapKPR lagi. Ini pesan terakhir dari kami: balas YA bila ingin dibantu, atau abaikan saja bila tidak." + stopOpening,
  reply_prospect_welcome: "Terima kasih, Kak {nama}. Saya Jennie dari SiapKPR.",
  reply_prospect_ask_yes: "Halo, saya Jennie dari SiapKPR. Sebelum melanjutkan, saya perlu persetujuan Anda untuk dihubungi lewat WhatsApp ini. Balas YA kalau setuju, atau STOP kalau tidak.",
  reply_prospect_agreed: "Terima kasih, Kak {nama}. Kami siapkan surat pernyataan untuk program {jalur}. Sambil menunggu, saya tanya beberapa data untuk melengkapi berkasnya ya.",
  reply_prospect_declined: "Baik, Kak {nama}, terima kasih sudah mempertimbangkan. Kami tidak melanjutkan program untuk saat ini. Kalau berubah pikiran, kabari saya kapan saja.",
  reply_prospect_info: "{jawaban} {langkah}",
  slik_pdf_cover: "Kak {nama}, ini ringkasan lengkap hasil pemeriksaan SLIK Kakak dalam bentuk PDF. Tim kami akan membahas langkah berikutnya bersama Kakak. Kalau ada yang ingin ditanyakan, balas saja di sini.",
  prospect_slik_result: "*Resume hasil pemeriksaan SLIK*\n{nama_lengkap} - disusun {tgl} oleh SiapKPR\n\n*Kondisi umum*\n- Status: {status}\n- Pinjaman aktif: {aktif}\n- Pinjaman bermasalah: {bermasalah}\n- Lama riwayat kredit: {riwayat}\n\n*Artinya untuk KPR Kakak*\n- {arti}\n\n*Jalur yang kami sarankan*\n- {jalur}\n\n*Langkah berikutnya*\n- Saya lanjut menanyakan beberapa data Kakak satu per satu lewat WhatsApp, lalu meminta dokumen pendukungnya.\n- Setelah semuanya lengkap, tim kami menyiapkan surat pernyataan programnya.\n- Rincian per pemberi pinjaman disampaikan tim kami langsung kepada Kakak.\n\nResume ini ringkasan, bukan keputusan bank. Persetujuan KPR sepenuhnya wewenang bank.",
  profile_start: "{pertanyaan}",
  reply_profile_question: "Siap, Kak, sudah saya catat. {pertanyaan}",
  docs_ask_one: "Berikutnya {dokumen}, Kak {nama}. {cara}",
  docs_ask_nudge: "Kak {nama}, {dokumen} masih saya tunggu ya. {cara} Kalau ada kendala, kabari saya di sini.",
  reply_profile_noted: "Siap, Kak: {rangkuman}. Kalau ada yang keliru, balas koreksinya ya. {pertanyaan}",
  reply_profile_retry: "Maaf, Kak, saya belum menangkap jawabannya. {pertanyaan}",
  reply_profile_confirm: "Saya menemukan lokasi: {tempat}. Apakah ini lokasinya? Balas YA atau TIDAK. Kalau tidak, kirim lokasi Kakak lewat WhatsApp atau tuliskan alamat yang lebih lengkap.",
  reply_profile_later: "Baik, tidak apa-apa. Saya ingatkan lagi dua hari lagi ya.",
  reply_profile_done: "Makasih, Kak, data yang saya butuhkan sudah lengkap. Berikutnya saya minta dokumen pendukungnya satu per satu ya.",
  opening_existing: "Halo, saya Jennie, pendamping program KPR dari SiapKPR. Lewat WhatsApp ini kami bisa membantu Anda memantau jadwal, progres, dan berkas program. Boleh balas pesan ini supaya kami tahu nomor ini aktif? Setelah itu kami akan memastikan dulu bahwa nomor ini memang milik Anda." + stopOpening,
  opening_followup_1: "Halo, saya Jennie dari SiapKPR. Pesan kami sebelumnya belum sempat Anda balas. Kalau nomor ini milik Anda, mohon balas pesan ini agar kami bisa mulai membantu." + stopOpening,
  opening_followup_2: "Halo, Jennie dari SiapKPR lagi. Ini pengingat terakhir dari kami: balas pesan ini bila ingin dibantu lewat WhatsApp ini. Bila tidak, abaikan saja pesan ini." + stopOpening,
  reply_ask_dob: "Halo, saya Jennie dari SiapKPR. Sebelum lanjut, boleh sebutkan tanggal lahir Anda (tanggal-bulan-tahun) untuk memastikan nomor ini milik Anda?",
  reply_dob_retry: "Maaf, tanggal lahir yang Anda sebutkan belum cocok dengan data kami. Boleh dicoba sekali lagi (tanggal-bulan-tahun)? Kalau nomor ini bukan milik Anda, balas salah nomor.",
  reply_identity_ok: "Terima kasih {nama}, identitas Anda sudah terkonfirmasi. Saya Jennie, pendamping Anda di SiapKPR. Tanya saja kapan pun soal jadwal, progres program, berkas, atau surat lewat chat ini.",
  reply_identity_manual: "Terima kasih. Tim kami akan memastikan identitas Anda terlebih dahulu, lalu saya lanjutkan lewat chat ini.",
  reply_is_bot: "Saya Jennie, asisten digital SiapKPR, bukan manusia. Saya bisa bantu soal jadwal dan nominal pembayaran, progres program, berkas, dan surat. Kalau Anda mau bicara dengan tim kami, balas minta orang ya.",
  reply_human_handoff: "Baik {nama}, saya sambungkan ke tim SiapKPR. Percakapan ini sekarang diambil alih tim kami dan akan dibalas pada jam kerja.",
  reply_is_bot_portal: "Saya Jennie, asisten digital KPR {bank}, bukan manusia. Saya bisa bantu cari rumah, simulasi KPR, dan proses pengajuan KPR Anda. Kalau Anda mau bicara dengan petugas, balas minta orang ya.",
  reply_human_handoff_portal: "Baik, saya sambungkan ke tim {bank}. Percakapan ini sekarang diambil alih petugas dan akan dibalas pada jam kerja. Berkas dan data yang sudah Anda kirim tetap aman tersimpan.",
  reply_complaint_portal: "Mohon maaf atas ketidaknyamanannya. Masukan Anda sudah saya teruskan ke tim {bank}. Saya tetap di sini untuk membantu cari rumah, simulasi, dan pengajuan KPR Anda. Kalau ingin bicara dengan petugas, balas minta orang.",
  reply_outofscope_portal: "Maaf, itu di luar yang bisa saya bantu. Saya bisa bantu cari rumah, simulasi KPR, dan proses pengajuan KPR {bank}. Kalau ingin bicara dengan petugas, balas minta orang.",
  reply_greeting_portal: "Halo! Saya Jennie, asisten KPR {bank}. Mau cari rumah, lihat simulasi KPR, atau lanjut pengajuan? Sebut saja kisaran harga atau area yang Anda cari.",
  reply_voice: "Maaf {nama}, saya belum bisa mendengarkan pesan suara. Boleh ditulis lewat teks ya? Tim kami juga sudah diberi tahu.",
  reply_relief_offer: "Baik {nama}, kami paham. Sesuai kebijakan, tanggal setoran ke-{ke} bisa digeser dari {dari} ke {sampai} ({hari} hari), satu kali untuk program ini. Mau? Balas YA, nanti kami ajukan ke tim untuk disetujui.",
  reply_relief_yes: "Baik {nama}, permintaan geser tanggal sudah kami ajukan ke tim. Kami kabari begitu ada keputusan.",
  reply_relief_done: "{nama}, permintaan Anda disetujui: setoran ke-{ke} sebesar {nominal} sekarang jatuh tempo {sampai}.",
  reply_relief_no: "{nama}, mohon maaf, permintaan geser tanggal belum bisa disetujui saat ini. Tim kami akan menghubungi Anda untuk membahas pilihan lain.",
  reply_doc_queued: "Kak {nama}, berkasnya sudah masuk dan saya catat. Bulan atau isinya saya cocokkan dulu, nanti saya kabari kalau ada yang perlu Kakak lengkapi.",
  escalation_reply: "Baik, sudah kami catat. Supaya ditangani dengan tepat, tim kami akan menghubungi Anda langsung.",
  docs_request: "Kak {nama}, berkas pengajuan Kakak masih kurang: {dokumen}. Kirim foto atau PDF-nya langsung ke chat ini ya." + stop,
  docs_followup: hello + "kami masih menunggu berkas berikut: {dokumen}. Tanpa itu pengajuan belum bisa kami proses. Kirim ke chat ini ya." + stop,
  onboarding_docs: hello + "terima kasih sudah mengajukan lewat SiapKPR. Berkas yang kami perlukan: {dokumen}. Kirim foto atau PDF-nya ke chat ini ya." + stop,
  recovery_offer: hello + "ada setoran yang terlewat. Supaya target DP tetap tercapai, kami usulkan jadwal baru: {kali} kali setoran sebesar {nominal} mulai {tanggal}. Kalau cocok, balas pesan ini; tim kami akan menindaklanjuti." + stop,
  recovery_ask: hello + "apakah ada kendala untuk melanjutkan program? Ceritakan saja, tim kami bantu bahas jalan keluarnya." + stop,
  test: "Ini pesan uji dari agen SiapKPR." + stop,
  admin_digest: "Ringkasan agen {tanggal}: {usulan} usulan menunggu persetujuan, {eskalasi} eskalasi belum ditangani, {ditahan} pesan ditahan, {gagal} gagal kirim. Prioritas: {prioritas}.",
} as const;
export type TemplateCode = keyof typeof defaultTemplates;

/** Nama sementara prospek (mis. "Prospek ····5033", draf) tidak pantas disapa; disapa "Kak" saja. */
const PLACEHOLDER_NAME = /^(draf|draft|prospek\b|nama belum tersedia)/i;
export function render(template: string, vars: Vars): { ok: boolean; body: string | null; missing: string[] } {
  const missing: string[] = [];
  const value = (k: string) => (k === "nama" && vars[k] && PLACEHOLDER_NAME.test(String(vars[k]).trim()) ? "Kak" : vars[k]);
  const body = template.replace(/\{(\w+)\}/g, (_, k) => (value(k) ? value(k) : (missing.push(k), ""))).replace(/\bKak Kak\b/g, "Kak");
  return { ok: !missing.length, body: missing.length ? null : body, missing };
}

const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) || []).map((n) => n.replace(/[.,]/g, ""));
/** NIK (16 digit) atau nomor rekening: deret panjang tanpa pemisah ribuan, boleh berspasi atau bertanda hubung. */
export const hasSensitiveNumber = (s: string) => /\d{9,}/.test(s.replace(/(?<=\d)[ -](?=\d)/g, ""));

/** null bila aman; selain itu alasan pesan ditahan. */
export function checkMessage(body: string, template: string, vars: Vars): string | null {
  if (hasSensitiveNumber(body)) return "Pesan memuat deret angka mirip NIK atau nomor rekening.";
  const allowed = new Set([...numbers(template.replace(/\{\w+\}/g, " ")), ...Object.values(vars).flatMap(numbers)]);
  const foreign = numbers(body).filter((n) => !allowed.has(n));
  return foreign.length ? "Pesan memuat angka yang tidak ada di data nasabah." : null;
}

const months = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export const rupiah = (n: number) => "Rp " + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export const tanggal = (isoDate: string) => {
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  return `${d} ${months[m - 1]} ${y}`;
};
