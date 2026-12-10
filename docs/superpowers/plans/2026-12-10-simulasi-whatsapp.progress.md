# SDD ledger — plan: docs/superpowers/plans/2026-12-10-simulasi-whatsapp.md
Ruling: tidak ada repo git — langkah commit/BASE/skrip workspace dilewati, cadangan berkas di tmp/sim-wa-backup/, ledger manual — biaya bila salah: tidak ada riwayat untuk mundur selain cadangan.
Ruling: urutan Task 0 dulu (disetujui pemilik), lalu 1–7.
Pre-flight: T1 docItems/matchDocument dipakai T2; T2 Simulator.create(opts)/receive dipakai T4; T3 SimTransport dipakai T4; T4 /sim dipakai T5; T5 channel dipakai T6. Tidak ada konflik.
Task 0: Ruling: nextSteps ditaruh di lib/v4/agent/next-steps.ts (bukan tools.ts) — tools diimpor journey/playbook-engine, akan impor melingkar — biaya: tidak ada.
Task 0: Ruling: templat baru diberi awalan reply_ (reply_consent_yes, reply_recovery_yes, reply_next_steps) — test lama agent-core mewajibkan balasan tanpa STOP berawalan reply_/answer_ — berlaku juga untuk templat dokumen Task 1 (reply_doc_received, reply_doc_which, reply_docs_complete).
Task 0: Ruling: pelepasan tertahan dijalankan untuk semua kontak opt-in setiap sync (bukan hanya kontak yang baru berubah) — kasus production: kontak sudah ada saat pesan ditahan — biaya: satu pembacaan actions per sync (≤ 1/menit).
Task 0: complete (tests: npx tsx --test tests/agent-context-reply.test.ts → 7/7; npm test → 396/396)
Task 1: complete (tests: npx tsx --test tests/agent-doc-intake.test.ts → 3/3; npm test → 399/399)
Task 2: Ruling: pilihan jenis berkas oleh AI lewat opsi pickDocument(caption, labels slug) — classifyText hanya menerima label [a-z_], InboundDeps.llm mengembalikan intent — biaya: tidak ada.
Task 2: Ruling: Simulator.wa tetap MockTransport (dipakai tes lama), dispatch memakai this.out (transport dari opsi) — biaya: tidak ada.
Task 2: Ruling: Aktifkan program menandai sambutan program data.approved — tanpa itu batas 1 pesan otomatis/24 jam menahannya setelah pesan minta berkas — biaya: di simulasi sambutan bisa keluar di hari yang sama dengan pesan minta berkas (sama seperti admin menekan Setujui dan kirim).
Task 2: Ruling: settings simulasi tanpa jam tenang (quietStart=quietEnd=00:00) dan batas harian tinggi — waktu simulasi dikendalikan tombol, worker memakai jam asli — biaya: pesan simulasi bisa keluar malam hari ke HP admin.
Task 2: complete (tests: agent-sim-onboarding 6/6 + agent-journey; npm test → 405/405)
Task 3: complete (tests: agent-sim-transport 1/1)
Task 4: Ruling: simulasi tidak memakai readProof worker (mengunggah ke storage + v2_documents); simulator punya simProof (OCR opsional lewat ocrProof, tak terbaca = nominal jatuh tempo, "kurang" = -Rp100.000) — anti-tujuan "tidak menulis database" — biaya: nominal bukti di simulasi bisa berbeda dari foto.
Task 4: Ruling: SimSession membungkus transport lewat delegasi yang membaca transport worker tiap kirim — worker bisa mengganti transport — biaya: tidak ada.
Task 4: complete (tests: agent-sim-session 6/6, agent-sim-onboarding 7/7; npm test → 413/413)
Task 5: complete (tests: agent-sim-route 1/1; npm test → 414/414)
Task 6: complete (tsc bersih; npm test → 414/414; screenshot docs/ui-check/design-system/sim-simulasi.png tanpa galat halaman, 503 konsol karena worker lokal mati)
Task 7: complete (tsc bersih; npm test → 414/414; npm run build sukses; docs/AGEN-WA.md diperbarui)
Final review: subagent (opus) — 1 Critical, 5 Important, 11 Minor.
Final: fixed C1 syncContacts melepas pesan usulan langsung terkirim — "[review] pesan tertahan yang butuh persetujuan admin…" RED→GREEN
Final: fixed I3/I4 next_steps meminta berkas ke program aktif & menawarkan program ke program selesai — "[review] next_steps: program aktif…" RED→GREEN (test lama nextSteps disesuaikan: ia mengunci perilaku salah)
Final: fixed I5 "terima kasih" dibaca setuju, "mau/setuju" tidak — "[review] 'terima kasih' bukan persetujuan…" RED→GREEN (regex YES terpisah)
Final: fixed I6 "ok" di onboarding simulasi menyebut ulang berkas — "[review] 'ok' di tahap onboarding…" RED→GREEN
Final: fixed I2 perintah simulasi tidak berurutan & menahan antrean nasabah — "[review] perintah simulasi berurutan…" RED→GREEN; worker: pesan simulasi tidak lagi di rantai inbox produksi
Final: minor (deferred): pesan yang dilepas tidak memakai waktu kirim terjadwal; baris tanpa not_after dilepas walau lama
Final: minor (deferred): konteks "ya" hanya melihat pesan agen terakhir (balasan sapaan di antaranya memutus konteks)
Final: minor (deferred): halaman simulasi bisa menyembunyikan sesi WhatsApp aktif bila GET layar selesai belakangan
Final: minor (deferred): batas 90 detik web vs perintah panjang (next_day banyak hari) tampil sebagai "worker tidak berjalan"
Final: minor (deferred): JSON rusak ke /sim → 500
Final: minor (deferred): berkas dikirim setelah lengkap → "Contoh: ." kosong
Final: minor (deferred): aktifkan program setelah majukan hari → jadwal langsung terlambat
Final: minor (deferred): tanda baca pesan simulasi memanggil updateMessageStatus produksi (no-op)
Final: minor (deferred): cloud-api ikut dianggap tersedia
Final: minor (deferred): kalimat next_steps/pilihan program tidak bisa diubah dari pengaturan templat
Final: minor (deferred): onboarding tidak mengirim docs_request; opsi WhatsApp di selector tidak dinonaktifkan
