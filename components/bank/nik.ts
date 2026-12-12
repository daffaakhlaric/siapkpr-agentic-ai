// NIK sudah dipakai: penanda galat dari SkorPintar dan pencarian nasabah lama dengan NIK yang sama.
import { api } from "@/lib/v2/client";

export const nikUsedError = (e: unknown) => /(400)|(409)|(422)|sudah|already|digunakan|terdaftar|duplicate|exist/i.test(e instanceof Error ? e.message : String(e));
export async function duplicateLead(leadId: string): Promise<string | null> {
  try { const r = await api<{ lead_id: string | null }>({ action: "find-duplicate-lead", lead_id: leadId }, "POST"); return r.lead_id; } catch { return null; }
}
/** Lead lama dan pihaknya (pemohon utama atau pasangan) yang memegang NIK yang sama. */
export async function duplicateMatch(leadId: string): Promise<{ id: string; party: "borrower" | "co_borrower" } | null> {
  try { const r = await api<{ lead_id: string | null; party?: "borrower" | "co_borrower" | null }>({ action: "find-duplicate-lead", lead_id: leadId }, "POST"); return r.lead_id ? { id: r.lead_id, party: r.party ?? "borrower" } : null; } catch { return null; }
}
