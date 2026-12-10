# Inbox WhatsApp (omnichannel) untuk admin SiapKPR, rancangan

Disetujui pemilik 10 Des 2026.

## Maksud
Admin membalas chat WhatsApp nasabah dari satu layar, tanpa membuka detail nasabah, seperti Qontak atau Qiscus. Admin bisa melihat siapa yang menjawab (Agen AI atau Admin) dan memberi label untuk menandai percakapan. Tampilan mengikuti design system admin SiapKPR yang sekarang (`app/siapkpr-ds.css`, komponen `components/bank/ui.tsx`).

## Keputusan pemilik
- Admin membalas atau menekan Ambil alih: agen AI berhenti untuk nasabah itu, lalu **aktif lagi otomatis 1 jam setelah pesan admin terakhir**. Pesan admin baru memperpanjang jeda. Tujuannya supaya pengingat dan follow-up tetap jalan.
- Jeda karena keluhan, keringanan, atau nomor bersama **tidak** aktif lagi otomatis. Begitu admin membalas dari inbox, berlaku jeda 1 jam.
- Label bebas, boleh lebih dari satu per percakapan, ada saran dari label yang sudah dipakai.

## Tujuan
- Menu **Inbox** di grup Otomatisasi, dengan angka percakapan belum dibaca.
- **Daftar kiri:**
  - nama, cuplikan pesan terakhir, waktu, pengirim terakhir (Nasabah / Agen AI / Admin), titik belum dibaca, label, status (Agen AI / Admin sampai jam X / Perlu admin / Berhenti);
  - filter: Semua · Belum dibaca · Ditangani admin · Perlu admin;
  - pencarian nama dan filter label.
- **Panel kanan:**
  - pesan bertanda Nasabah / Agen AI / Admin, dengan berkas yang bisa diunduh;
  - kotak balas (dengan keterangan bahwa membalas menjeda agen 1 jam);
  - kepala percakapan: nama (tautan ke detail), status dan tombol Ambil alih / Kembalikan ke agen, label (tambah dan hapus).
- Membuka percakapan menandainya sudah dibaca (per organisasi).
- Diperbarui otomatis (polling).

## Bukan tujuan
- Kanal selain WhatsApp.
- Pembagian percakapan ke admin tertentu.
- Status dibaca per admin.

## Data
- Tabel baru `wa_conversation(organization_id, lead_id, labels text[], read_at, resume_at, updated_at)`, PK (organization_id, lead_id). Hanya service role, dengan pola RLS yang sama seperti tabel agen lain.
- Migrasi `supabase/migrations/202612120001_wa_conversation.sql`. **Dijalankan di production hanya dengan izin pemilik.**
- Sebelum migrasi, inbox tetap tampil tanpa label/dibaca/jeda otomatis, dengan keterangan "migrasi belum dijalankan".

## Batasan
- Label: maksimal 10 per percakapan, masing-masing maksimal 30 karakter, dirapikan (huruf kecil, tanpa spasi ganda).
- Balasan admin tetap lewat `sendManual` (cek angka sensitif, opt-in).
- Tidak mengubah tampilan atau perilaku portal BTN.
