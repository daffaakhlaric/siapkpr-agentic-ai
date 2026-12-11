// Catatan agen per nasabah untuk admin (Fase 6). Semua angka dari data; satu tindakan paling berguna dipilih aturan tetap.
import { documentGaps } from "../financial-documents";
import { earlyWarnings } from "../agent/insights";
import type { AgentAction, Customer, Message } from "../agent/types";
import { payerTone } from "../agent/tools";
import { getStoStatus, getSavingsSummary, getMilestoneStatus } from "../agent/tools";
import type { SlikComparison } from "./slik";

export type CustomerNote = { lead_id: string; name: string; payment: string; replySpeed: string; docs: string; slik: string; risk: string; action: string; narrative: string };

function replyMinutes(messages: Message[], leadId: string): number | null {
  const ms = messages.filter((m) => m.lead_id === leadId).sort((a, b) => a.at.localeCompare(b.at));
  const gaps: number[] = [];
  for (let i = 0; i < ms.length; i++) {
    if (ms[i].direction !== "out" || ms[i].author !== "agent") continue;
    const next = ms.slice(i + 1).find((m) => m.direction === "in");
    if (next) gaps.push((Date.parse(next.at) - Date.parse(ms[i].at)) / 60_000);
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  return Math.round(gaps[Math.floor((gaps.length - 1) / 2)]);
}
const human = (min: number) => (min < 90 ? `${min} menit` : min < 2880 ? `${Math.round(min / 60)} jam` : `${Math.round(min / 1440)} hari`);

export function customerNote(c: Customer, today: string, ctx: { messages: Message[]; actions: AgentAction[]; cmp: SlikComparison | null; lastOut: Record<string, string>; lastIn: Record<string, string>; limit: { medium: number; high: number } }): CustomerNote | null {
  const sto = getStoStatus(c, today), saving = getSavingsSummary(c, today), debt = getMilestoneStatus(c, today);
  const view = sto ?? saving ?? debt;
  if (!view) return null;
  const rows = view.rows as { month: number; due: string; status: string }[];
  const late = rows.filter((r) => r.status === "overdue").length;
  const tone = payerTone(c, view.programId, rows);
  const payment = late ? `${late} pembayaran lewat jatuh tempo` : tone === "tepat" ? "tepat waktu" : tone === "sering_telat" ? "sering terlambat" : "berjalan biasa";
  const rm = replyMinutes(ctx.messages, c.lead_id);
  const gaps = c.state ? documentGaps(c.state, "borrower", today, true).length : 0;
  const openEsc = ctx.actions.filter((a) => a.lead_id === c.lead_id && a.kind === "escalation" && a.status === "ditahan").length;
  const cmp = ctx.cmp;
  const slik = !cmp ? "belum ada hasil SLIK" : `${cmp.settled} dari ${cmp.targets} pinjaman target lunas${cmp.newFacilities.length ? `, ${cmp.newFacilities.length} fasilitas baru` : ""}${cmp.kolWorse.length ? `, Kol memburuk pada ${cmp.kolWorse.length}` : ""}`;
  const w = earlyWarnings([c], today, { lastOut: ctx.lastOut, lastIn: ctx.lastIn }, ctx.limit)[0];
  const risk = w && w.level !== "Rendah" ? `${w.level}: ${w.reasons.join("; ")}` : "rendah";
  // Satu tindakan paling berguna, urutan prioritas tetap.
  const action = cmp?.newFacilities.length ? "Tinjau fasilitas baru di SLIK dan hubungi nasabah"
    : late ? "Hubungi nasabah soal pembayaran yang terlambat"
    : openEsc ? "Selesaikan eskalasi yang menunggu"
    : cmp?.kolWorse.length ? "Tinjau Kol yang memburuk di tab SLIK"
    : gaps ? "Bantu nasabah melengkapi dokumen yang kurang"
    : cmp && cmp.settled > 0 ? "Konfirmasi pinjaman yang lunas di SLIK ke kreditur"
    : "Tidak ada tindakan khusus; biarkan agen berjalan";
  const narrative = `Pembayaran ${payment}. ${rm === null ? "Belum ada balasan yang bisa diukur." : `Biasanya membalas dalam ${human(rm)}.`} ${gaps ? `${gaps} dokumen masih kurang.` : "Dokumen lengkap."} SLIK: ${slik}. Risiko putus ${risk}. Tindakan minggu ini: ${action}.`;
  return { lead_id: c.lead_id, name: c.name, payment, replySpeed: rm === null ? "belum terukur" : human(rm), docs: gaps ? `${gaps} kurang` : "lengkap", slik, risk, action, narrative };
}
