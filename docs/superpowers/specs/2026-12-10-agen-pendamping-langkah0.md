# Agen Pendamping (Jennie): Langkah 0, hasil baca kode

Tanggal: 10 Des 2026. Sumber tugas: `docs/PROMPT-AGEN-PENDAMPING-NASABAH.md`. Tidak ada perilaku yang diubah di langkah ini.

## Baseline

| Pemeriksaan | Hasil |
|---|---|
| `npx tsx --test tests/*.test.ts` dan `npm test` | 487 tes, semua lulus |
| `node tests/database.mjs` | lulus (RLS, token, agen WA, pembatalan bayar, playbook) |
| `npx tsc --noEmit` | bersih |

Prompt menyebut baseline 438. Angka sebenarnya 487 setelah Save to Own terpadu. Pakai 487 sebagai batas bawah.

## Beda prompt dengan kode

1. Templat di `text.ts` berjumlah **66**, bukan 53 (ada 6 templat Save to Own terpadu dan 7 templat balasan konteks).
2. `docs/PROMPT-AGEN-ANALIS-KREDIT.md` dan `docs/knowledge/siapkpr-web.md` **tidak ada di repo**. Fase 3B butuh benih basis pengetahuan itu, dan Fase 1 menyebut prompt analis kredit. Perlu dikirim pemilik sebelum Fase 3B.
3. `dispatch` (`engine.ts:104`) mengembalikan `null` selama `isQuiet`, **tanpa membedakan balasan**. Jadi benar: balasan malam sekarang tertahan sampai pagi. Perubahan 24 jam (Fase 3D) harus menyentuh titik ini.
4. `Inbound` (`transport.ts:2`) hanya punya `text`, `image`, `document`. **Belum ada pesan lokasi** di transport maupun Baileys.
5. Surat bertanda tangan sudah otomatis dikirim setelah admin menekan tombol; yang belum ada adalah draf surat otomatis saat program aktif (Fase 4).

## Peta 17 capability ke tahap siklus

| Capability | Tahap | Catatan |
|---|---|---|
| `answer_question`, `relief_request`, `consent_renewal`, `admin_digest`, `daily_priority`, `score_explain` | lintas tahap | tidak dimiliki satu tahap |
| `signature_request` | `surat` | juga dipakai `journey.ts` (kirim, follow up H+2 dan H+5, eskalasi H+9) |
| `program_update` | `surat`, `berjalan`, `lulus` | sambutan, surat terverifikasi, program selesai |
| `saving_reminder`, `milestone_reminder`, `monthly_summary`, `payment_proof` | `berjalan` | pengingat sto memakai dua capability ini |
| `silent_followup` | `berjalan` | 14 hari tanpa respons |
| `late_risk`, `early_warning` | penanda `berisiko` | `late_risk` selalu eskalasi, tidak bisa dibuat otomatis |
| `rescore_news`, `readiness_pack` | `menuju_lulus` | `readiness_pack` hanya untuk admin |
| (belum ada) | `prospek` | seluruhnya baru di Fase 3B |
| (belum ada) | `onboarding` penuh | hanya dua playbook (di bawah) |

## Playbook bawaan: bungkus dan tumpang tindih

Tujuh playbook bawaan (`playbooks.ts:78-127`).

| Playbook | Jenis | Temuan |
|---|---|---|
| `pengingat_setoran` | pembungkus `saving_reminder` | **duplikat murni**, tanpa langkah sendiri |
| `validasi_bukti` | pembungkus `payment_proof` | **duplikat murni** |
| `resume_bulanan` | pembungkus `monthly_summary` | **duplikat murni** |
| `tagih_dokumen` | langkah sendiri: `docs_request`, tunggu 2 hari, `docs_followup`, tugas admin hari ke-7 | **tumpang tindih** dengan `onboarding` (sama-sama meminta dokumen) |
| `onboarding` | `onboarding_docs`, tunggu sampai dokumen lengkap 14 hari, cek persetujuan BI, tugas admin | **tumpang tindih** dengan `tagih_dokumen`; dua templat berbeda meminta hal yang sama |
| `pemulihan` | `recovery_offer`, `recovery_ask`, status `berisiko_putus`, tugas admin | tumpang tindih sebagian dengan `late_risk`, `early_warning`, `silent_followup` (semua pemicu risiko) |
| `paket_bank` | susun paket, minta persetujuan, status `siap_diajukan` | tumpang tindih dengan `readiness_pack` (sama-sama paket kesiapan) |

Usulan untuk dilaporkan sebelum dihapus dari UI (Fase 1, tidak dihapus sekarang):
- **Sembunyikan** tiga pembungkus (`pengingat_setoran`, `validasi_bukti`, `resume_bulanan`). Capability-nya tetap jalan.
- **Gabung** `tagih_dokumen` dan `onboarding` menjadi satu langkah `onboarding` siklus.
- **Tetap** `pemulihan` dan `paket_bank` sampai Fase 5 mengambil alih kelulusan.

## Templat per tahap (66)

- `prospek`: belum ada.
- `onboarding`: `docs_request`, `docs_followup`, `onboarding_docs`, `reply_doc_received`, `reply_doc_which`, `reply_docs_complete`, `reply_docs_partial`, `image_unclear`.
- `surat`: `sign_request`, `sign_redo`, `sign_follow_1`, `sign_follow_2`, `sign_received`, `sign_verified`, `sign_unreadable`.
- `berjalan`: `program_welcome`, `saving_*` (6), `sto_*` (6), `monthly_*` (3), `task_*`, `quote_expiry`, `proof_*`, `consent_*`, `silent_followup`.
- `menuju_lulus` dan `lulus`: `rescore_news`, `program_done_saving`, `program_done_debt`, `debt_paid_waiting`.
- `berisiko`: `recovery_offer`, `recovery_ask`.
- Balasan percakapan: `reply_*` (14), `answer_*` (5), `escalation_reply`.
- Lain: `admin_digest`, `test`.

## Urutan cabang `handleInbound` (`engine.ts:189`)

1. Lepas jeda admin yang sudah lewat 1 jam (`autoResume`).
2. Tidak cocok nasabah: `ignored`, tidak disimpan.
3. Simpan pesan; duplikat: `duplicate`.
4. Klasifikasi regex (`classify`).
5. **STOP**: batalkan semua aksi terbuka, eskalasi, `stopped`.
6. Belum opt-in: `recorded`.
7. Hitung `shared` (satu nomor, beberapa nasabah opt-in).
8. **Surat bertanda tangan** (PDF, atau foto dengan kata SURAT): `receiveSigned`.
9. Foto saat surat ditunggu tanpa keterangan bukti: tanya (`image_unclear`).
10. **Foto bukti bayar** (kebijakan aktif): `recordPaymentProof`, lima pemeriksaan.
11. **Berkas lain**: `keepFile` (folder `whatsapp-masuk`), admin memetakan manual.
12. Agen dijeda: `recorded`. Agen mati: eskalasi.
13. "ya/ok" dengan pertanyaan terbuka, atau `ack`: `acknowledge`.
14. Pembicaraan berkas pengajuan: `reply_docs_partial`.
15. Promo: `reply_no_promo`.
16. Jawaban templat per maksud; tidak dipahami dua kali: `reply_unknown`; keringanan, keluhan, nomor bersama: eskalasi.

Fase 2 menyentuh langkah 11 (dan sebagian 9). Fase 3 menggantikan langkah 14 sampai 16. Langkah 1 sampai 10 harus tetap deterministik.

## API dokumen yang dipakai tab Dokumen

- Simpan: `financial-document-save` (`/api/v4`, memeriksa PDF untuk rekening koran).
- Metadata: `financial-document-metadata`.
- Baca: `financial-document-read` (ke `financial-document-readout`, dihitung server) dan `financial-document-confirm-readout`.
- Alur status: `financial-document-submit`, `-verify`, `-reject`.
- Rekening koran: `statement-extract`, `statement-correct`, `statement-accept-suggestions`, `statement-score`.
- Kebijakan: `document-policy`.
- Berkas WhatsApp yang sudah ada: kategori `whatsapp-masuk`, dipetakan lewat kartu "Berkas dari WhatsApp" (`wa-files.tsx`) dengan `files.ts` `matchMessageFiles`.

## Halaman admin yang akan digabung (Fase 1)

Menu sekarang: **Inbox**, **Pusat otomasi** (`automation.tsx`, `playbook-editor.tsx`), **Agen AI** (`agent-pages.tsx`), **WhatsApp** (`agent-pages.tsx`). Tautan lama harus dialihkan ke halaman Agen pendamping.

## Titik yang berisiko dan harus dites ulang di Fase 1

- Jadwal dan `dedupe_key` pesan harian harus sama persis sebelum dan sesudah refaktor (`listDueActions` + `journeyDue` + playbook).
- `engine.ts` baris 49 sampai 51 menggabungkan `journeyDue` dan `listDueActions`; di sinilah `nextActions` menggantikannya.
- Pagar yang harus tetap utuh: opt-in, STOP, jam tenang (proaktif), batas laju, nomor bersama, lima pemeriksaan bukti.
