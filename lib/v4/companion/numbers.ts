// Tab "Nomor nasabah" (Fase 3C): daftar status kontak per nasabah, serta pengisian nomor satu per satu atau lewat CSV (id, nomor).
// CSV sengaja hanya memuat id nasabah dan nomor; tidak ada NIK atau data pribadi lain.
import { customerPhone } from "../agent/contacts";
import { wibDate } from "../agent/policy";
import type { AgentStore } from "../agent/store";
import type { AgentAction } from "../agent/types";
import { checkOpening, HELD_OPENING, isPembukaan, startOpening, WRONG_NUMBER } from "./opening";

export type NumberStatus = "tanpa_nomor" | "pembukaan" | "aktif" | "berhenti" | "nomor_salah";
export type NumberRow = { lead_id: string; name: string; status: NumberStatus; tail: string | null; program: boolean; opening: "menunggu" | "dilepas" | "terkirim" | "dibalas" | null };

const isOpening = (a: AgentAction) => a.kind === ("opening" as AgentAction["kind"]) && a.data.held === HELD_OPENING;

export async function numbersView(store: AgentStore, now: Date) {
  const [customers, consents, actions, messages, settings] = await Promise.all([store.customers(), store.consents(), store.actions(), store.messages(), store.settings()]);
  const today = wibDate(now);
  const rows: NumberRow[] = customers.map((c) => {
    const consent = consents.find((x) => x.lead_id === c.lead_id);
    const status: NumberStatus = !consent ? "tanpa_nomor" : consent.opted_out_at ? (consent.paused_reason === WRONG_NUMBER ? "nomor_salah" : "berhenti") : consent.opted_in_at ? "aktif" : "pembukaan";
    const op = actions.filter((a) => a.lead_id === c.lead_id && isOpening(a)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const replied = !!op?.sent_at && messages.some((m) => m.lead_id === c.lead_id && m.direction === "in" && m.at >= op.sent_at!);
    const opening = !op || status !== "pembukaan" ? null : replied ? "dibalas" : op.status === "terkirim" ? "terkirim" : op.status === "disetujui" ? "dilepas" : "menunggu";
    return { lead_id: c.lead_id, name: c.name, status, tail: consent ? consent.phone.slice(-4) : null, program: !!c.state?.programs?.length, opening };
  });
  return {
    rows: rows.slice(0, 500),
    total: rows.length,
    counts: { tanpa_nomor: rows.filter((r) => r.status === "tanpa_nomor").length, pembukaan: rows.filter((r) => r.status === "pembukaan").length, aktif: rows.filter((r) => r.status === "aktif").length, berhenti: rows.filter((r) => r.status === "berhenti" || r.status === "nomor_salah").length },
    held: actions.filter((a) => isOpening(a) && a.status === "ditahan" && isPembukaan(consents.find((c) => c.lead_id === a.lead_id))).length,
    releasedToday: actions.filter((a) => isOpening(a) && a.data.released_day === today).length,
    approved: !!(settings as { openingApproved?: boolean }).openingApproved,
    waveSize: Number((settings as { waveSize?: number }).waveSize ?? 20),
    /** nasabah yang punya nomor di profil tetapi belum tercatat sebagai kontak (diisi di tempat lain) */
    profileOnly: customers.filter((c) => !consents.some((x) => x.lead_id === c.lead_id) && customerPhone(c)).length,
  };
}

export type ImportRow = { lead_id: string; phone: string };
export type ImportResult = { lead_id: string; phone_tail: string | null; ok: boolean; problem: string | null };

/** Pratinjau (dry) atau impor nomor. Semua baris diperiksa; baris yang bermasalah dilewati, sisanya dibuka bila bukan dry. */
export async function importNumbers(store: AgentStore, rows: ImportRow[], opts: { dry: boolean }, actor: string, now: Date): Promise<ImportResult[]> {
  const known = new Set((await store.customers()).map((c) => c.lead_id));
  const seenPhone = new Set<string>(),
    seenLead = new Set<string>();
  const out: ImportResult[] = [];
  for (const r of rows.slice(0, 500)) {
    const check = known.has(r.lead_id) ? await checkOpening(store, r.lead_id, r.phone) : { problem: "Id nasabah tidak ditemukan.", phone: null as string | null };
    let problem = check.problem;
    if (!problem && check.phone) {
      const key = store.hashPhone(check.phone);
      if (seenPhone.has(key)) problem = "Nomor ganda di berkas ini.";
      else if (seenLead.has(r.lead_id)) problem = "Nasabah ganda di berkas ini.";
      seenPhone.add(key);
      seenLead.add(r.lead_id);
    }
    if (!problem && !opts.dry) {
      try {
        await startOpening(store, r.lead_id, r.phone, actor, now);
      } catch (e) {
        problem = e instanceof Error ? e.message : "Gagal.";
      }
    }
    out.push({ lead_id: r.lead_id, phone_tail: check.phone ? check.phone.slice(-4) : null, ok: !problem, problem });
  }
  return out;
}

/** Berkas CSV sederhana: kolom id dan nomor (dengan atau tanpa baris judul), dipisah koma, titik koma, atau tab. */
export function parseNumbersCsv(text: string): ImportRow[] {
  const rows: ImportRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(/[,;\t]/).map((x) => x.trim().replace(/^"|"$/g, ""));
    if (cells.length < 2 || !cells[0]) continue;
    if (/^(id|lead_?id)$/i.test(cells[0])) continue;
    rows.push({ lead_id: cells[0], phone: cells[1] });
  }
  return rows;
}
