// Prospek siap dibuatkan program dan surat (Fase 3B langkah 7). Agen TIDAK membuat program atau surat sendiri: surat pernyataan terikat pada
// program (rekening, jadwal, nominal) dan surat Save to Own hanya boleh dibuat admin. Yang dikerjakan di sini: mengumpulkan syarat dan
// menaruh satu tugas "Periksa dan buat program" di Hari ini begitu syaratnya terpenuhi. Draf surat lalu dibuat otomatis oleh layar program.
import { documentGaps } from "../financial-documents";
import { wibDate } from "../agent/policy";
import { escalateToAdmin } from "../agent/queue";
import type { AgentStore } from "../agent/store";

export async function prospectReady(store: AgentStore, now: Date) {
  const [prospects, customers] = await Promise.all([store.prospects(), store.customers()]);
  const today = wibDate(now);
  let n = 0;
  for (const p of prospects.filter((x) => x.status === "aktif" && x.funnel.slik_at && x.agreed_at && x.path && !x.funnel.program_at)) {
    const c = customers.find((x) => x.lead_id === p.lead_id);
    if (!c) continue;
    let gaps: string[] = [];
    try { gaps = c.state ? documentGaps(c.state, "borrower", today, true) : ["semua dokumen"]; } catch { gaps = []; }
    const docs = gaps.length ? `Dokumen yang belum ada: ${gaps.slice(0, 4).join(", ")}${gaps.length > 4 ? `, dan ${gaps.length - 4} lainnya` : ""}.` : "Dokumen penghasilan sudah ada.";
    const row = await escalateToAdmin(store, { lead_id: p.lead_id, key: `prospect-ready:${p.lead_id}`, reason: `Prospek setuju mengikuti program. SLIK selesai, jalur yang disarankan: ${p.path}. ${docs} Profil dan dokumen sedang dilengkapi nasabah lewat obrolan. Buka detail lead, periksa data yang masuk, lalu simpan program yang sesuai; draf surat pernyataan dibuat otomatis begitu program tersimpan.`, trigger: "Prospek siap dibuatkan program" }, now);
    if (row) n++;
  }
  return n;
}
