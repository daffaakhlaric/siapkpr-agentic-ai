// Sapaan nasabah portal KPR BRI: "Bapak"/"Ibu" dari jenis kelamin di KTP (hasil OCR), netral "Bapak/Ibu" bila tidak terbaca.
import { ocrFieldsFor } from "../prefill";
import type { AgentStore } from "../agent/store";
import { firstName } from "../agent/tools";

const PLACEHOLDER = /^(draf|draft|prospek\b|nama belum tersedia)/i;
const MALE = /^(l|lk|laki|pria|male|m)\b/i;
const FEMALE = /^(p|pr|perempuan|wanita|female|f)\b/i;

export type PortalWho = { sapa: string; sebut: string; nama: string };

/** sapa: "Bapak"; sebut: "Pak Andi" (atau "Bapak/Ibu Andi" bila jenis kelamin tidak terbaca); nama: nama depan atau "". */
export async function portalWho(store: AgentStore, leadId: string, rawName?: string | null): Promise<PortalWho> {
  const detail = (await store.snapshot(leadId, "detail").catch(() => null)) as Record<string, any> | null;
  const ocr = ocrFieldsFor(await store.snapshot(leadId, "ocr").catch(() => null), "borrower") ?? {};
  const ktp: Record<string, unknown> = { ...ocr, ...(detail?.id_card_extract ?? {}) };
  const raw = [ktp.gender, ktp.jenis_kelamin, ktp.sex].find((v) => typeof v === "string" && v.trim());
  const g = typeof raw === "string" ? raw.trim() : "";
  const nama = rawName && !PLACEHOLDER.test(rawName.trim()) ? firstName(rawName).split(/\s+/)[0] : "";
  const sapa = MALE.test(g) ? "Bapak" : FEMALE.test(g) ? "Ibu" : "Bapak/Ibu";
  const gelar = sapa === "Bapak" ? "Pak" : sapa === "Ibu" ? "Bu" : "Bapak/Ibu";
  return { sapa, sebut: nama ? `${gelar} ${nama}` : sapa, nama };
}
