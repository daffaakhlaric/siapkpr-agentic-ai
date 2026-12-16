// Daftar kebutuhan dokumen berbasis slot, khusus jalur WhatsApp. Murni (tanpa I/O): diturunkan dari dokumen yang sudah tersimpan
// dan jejak router. Sengaja TIDAK mengubah documentGaps, supaya aturan aktivasi program V4 dan antrean bank tidak ikut berubah.
import { coverageMonths, documentStatus, expectedMonths, type FinancialDocument } from "../financial-documents";
import type { AgentAction, Customer } from "../agent/types";
import { kindLabels, monthLabel, type DocKind, type Owner } from "./document-router";

export type SlotStatus = "kosong" | "terisi_otomatis" | "terisi_admin" | "menunggu_konfirmasi" | "perlu_admin" | "ditolak";
export type Slot = { key: string; kind: DocKind; owner: Owner; period: string | null; label: string; status: SlotStatus; doc_id?: string; reason?: string };

const salariedRe = /tetap|kontrak|karyawan|pegawai|permanent|contract/i;

function docType(d: FinancialDocument): DocKind {
  const t = (d.metadata as Record<string, unknown> | undefined)?.doc_type;
  return t === "npwp" || t === "buku_nikah" ? t : (d.kind as DocKind);
}

/** Slot yang dibutuhkan, dihitung dari tanggal hari ini (bulan = bulan penuh terakhir, sama seperti documentGaps). */
export function buildSlots(c: Customer, today: string, traces: AgentAction[] = []): Slot[] {
  const s: any = c.state;
  const profile = s?.profiles?.find((p: any) => p.owner === "borrower") ?? s?.enrichment?.data?.borrower;
  const salaried = salariedRe.test(profile?.employment ?? "");
  const spouse = !!s?.enrichment?.data?.co_borrower?.name || s?.enrichment?.data?.application === "joint";
  const cov = coverageMonths(s);
  const slots: Slot[] = [];
  const add = (kind: DocKind, owner: Owner, period: string | null, label: string) => slots.push({ key: `${kind}:${owner}:${period ?? "-"}`, kind, owner, period, label, status: "kosong" });
  add("ktp", "borrower", null, "KTP");
  if (spouse) add("ktp", "co_borrower", null, "KTP pasangan");
  add("kk", "borrower", null, "Kartu keluarga");
  if (spouse) add("buku_nikah", "borrower", null, "Buku nikah");
  add("npwp", "borrower", null, "NPWP");
  if (salaried) for (const m of expectedMonths(today, cov.salary)) add("salary", "borrower", m, `Slip gaji ${monthLabel(m)}`);
  for (const m of expectedMonths(today, cov.statement)) add("statement", "borrower", m, `Rekening koran ${monthLabel(m)}`);
  if (salaried) add("employment", "borrower", null, "Surat keterangan kerja");

  const docs: FinancialDocument[] = (s?.financial_documents ?? []).filter((d: FinancialDocument) => !["superseded", "rejected", "expired"].includes(documentStatus(d, today)));
  for (const slot of slots) {
    const d = docs.find((x) => docType(x) === slot.kind && x.owner === slot.owner && (slot.period ? x.periods?.includes(slot.period) || x.month === slot.period : true));
    if (!d) continue;
    slot.doc_id = d.id;
    slot.status = d.history.some((h) => /dipetakan otomatis/.test(h.action)) ? "terisi_otomatis" : "terisi_admin";
  }
  // Berkas yang menunggu jawaban nasabah atau admin menandai slot kosong sejenis (tanpa memilih bulannya sendiri).
  const pending = traces.filter((a) => a.kind === ("doc_route" as never) && a.lead_id === c.lead_id && ["menunggu_jawaban", "menunggu_jenis", "antrean"].includes(String(a.data.state)) && ["ditahan", "diusulkan"].includes(a.status));
  for (const a of pending) {
    const kind = a.data.kind as DocKind | null;
    const slot = slots.find((x) => x.status === "kosong" && (!kind || x.kind === kind));
    if (slot) slot.status = a.data.state === "antrean" ? "perlu_admin" : "menunggu_konfirmasi";
  }
  return slots;
}

/** Slot yang belum terisi sebagai teks gaya documentGaps ("Rekening koran 2026-09", "NPWP"), untuk dikelompokkan documentList. */
export function missingSlotGaps(slots: Slot[]): string[] {
  return slots.filter((x) => x.status === "kosong" || x.status === "ditolak").map((x) => (x.period ? `${kindLabels[x.kind]} ${x.period}` : x.label));
}

export const slotSummary = (slots: Slot[]) => ({ total: slots.length, terisi: slots.filter((x) => x.status.startsWith("terisi")).length, kosong: slots.filter((x) => x.status === "kosong").length, menunggu: slots.filter((x) => x.status === "menunggu_konfirmasi" || x.status === "perlu_admin").length });
