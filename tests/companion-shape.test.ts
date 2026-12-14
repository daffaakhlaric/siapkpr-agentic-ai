// Bentuk pesan ala chat, variasi pembuka, dan pesan suara (Fase 3D).
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { handleInbound, optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { splitBubbles, typingDelay, varyOpener } from "../lib/v4/companion/message-shape";

test("splitBubbles: pesan pendek utuh, panjang dipecah di batas kalimat, maksimal 3, isi tidak berubah", () => {
  assert.deepEqual(splitBubbles("Halo Budi, setoran Rp1.500.000 jatuh tempo 5 Januari."), ["Halo Budi, setoran Rp1.500.000 jatuh tempo 5 Januari."]);
  const long = Array.from({ length: 9 }, (_, i) => `Kalimat nomor ${i + 1} berisi keterangan yang cukup panjang agar total melebihi batas.`).join(" ");
  const parts = splitBubbles(long);
  assert.ok(parts.length >= 2 && parts.length <= 3, String(parts.length));
  assert.equal(parts.join(" "), long);
  assert.ok(typingDelay(10) >= 600 && typingDelay(10000) <= 3500);
});

test("varyOpener: 20 pengingat berturut-turut tidak punya pembuka sama dengan pesan sebelumnya", () => {
  const prev: string[] = [];
  let last = "";
  for (let i = 0; i < 20; i++) {
    const body = varyOpener("Halo Budi, setoran jatuh tempo besok.", "Budi", prev.slice(-3));
    const opener = body.split("Budi")[0];
    assert.notEqual(opener, last, `pesan ${i}`);
    last = opener;
    prev.push(body);
  }
  assert.equal(varyOpener("Terima kasih kak.", "Budi", []), "Terima kasih kak.");
});

test("pesan suara: dibalas sopan meminta teks, admin diberi tahu, tidak ada transkripsi palsu", async () => {
  const store = new MemoryStore([{ lead_id: "l1", name: "Budi Santoso", state: emptyState() as any, bi_consent_expires: null, created_at: "2026-10-01T00:00:00+07:00" }]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal" } as any;
  await optIn(store, "l1", "081200000001", "formulir", "a", new Date("2026-12-01T09:00:00+07:00"));
  assert.equal(await handleInbound(store, { from: "6281200000001", text: "", wa_id: "v1", audio: true }, new Date("2026-12-11T10:00:00+07:00")), "answered");
  assert.ok(store.actionRows.some((a) => /pesan suara/i.test(a.body ?? "")));
  assert.ok(store.actionRows.some((a) => a.kind === "escalation" && /suara/i.test(a.reason ?? "")));
});

test("daftar bernomor atau berpoin tidak dipotong jadi beberapa gelembung", () => {
  const daftar = "Kabar baik, pengajuan bisa lanjut. Mohon lengkapi dokumen berikut:\n1. Kartu Keluarga\n2. KTP pasangan & buku nikah\n3. NPWP\n4. Slip gaji 3 bulan terakhir\n5. Rekening koran 6 bulan\n6. Surat keterangan kerja\n7. Kontak HRD (nama, email, telepon)\n\nKirim fotonya di chat ini, boleh sekaligus.";
  assert.deepEqual(splitBubbles(daftar), [daftar]);
  const poin = "Terima kasih sudah mengajukan. Dari hasil pengecekan, ada fasilitas yang menunggak.\n\nYang bisa Bapak lakukan:\n• Melunasi tunggakan dan meminta surat keterangan lunas\n• Menunggu status diperbarui\n\nPetugas kami juga akan menghubungi Bapak untuk membantu.";
  assert.equal(splitBubbles(poin).length, 1);
});
