// Memuat nasabah untuk laporan: satu kueri per tabel (tanpa N+1), dekripsi di server.
import type { State } from "./engine";
import { queueRow, reference } from "./bank-queue";
import { programRow } from "./program-summary";
import { findProject } from "./projects";
import { UNMAPPED, type ReportLead } from "./report-analytics";

type NamedProject = { id: string; name: string };
const looksLikeId = (v: string) => /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(v) || /^[0-9a-f]{24,}$/i.test(v);

/**
 * Nama proyek: Master proyek (pilihan nasabah), lalu proyek SkorPintar (leads.project_id), lalu isian bebas di data
 * properti. ID mentah tidak pernah dijadikan nama. Nama yang sama dari sumber berbeda digabung jadi satu proyek.
 */
export function projectResolver(master: NamedProject[], external: { external_id: string; name: string }[]) {
  const byName = new Map<string, { id: string; name: string }>();
  const named = (id: string, name: string) => {
    const key = name.trim().toLowerCase();
    if (!byName.has(key)) byName.set(key, { id, name: name.trim() });
    return byName.get(key)!;
  };
  for (const p of master) named(p.id, p.name);
  const ext = new Map(external.map((p) => [p.external_id, p.name]));
  return (state: State | null, projectId: string | null) => {
    const chosen = findProject(state, master);
    if (chosen) return named(chosen.id, chosen.name);
    const name = projectId ? ext.get(projectId) : undefined;
    if (name && !looksLikeId(name)) return named(projectId!, name);
    const typed = String(state?.enrichment?.data?.property?.project || "").trim();
    if (typed && typed !== "unmapped" && !looksLikeId(typed)) return named("nama:" + typed.toLowerCase(), typed);
    return { id: UNMAPPED, name: "Belum dipetakan" };
  };
}

export async function loadReportLeads(db: any, org: string, store: { projects(): Promise<NamedProject[]> }, today: string, open: (cipher: string) => State): Promise<{ leads: ReportLead[]; unreadable: number }> {
  const all = async (table: string, columns: string, order: string) => {
    const out: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from(table).select(columns).eq("organization_id", org).order(order).range(from, from + 999);
      if (error) throw new Error(`Data laporan gagal dimuat (${table}).`);
      out.push(...(data || []));
      if (!data || data.length < 1000) return out;
    }
  };
  const [leads, journeys, external, master] = await Promise.all([
    all("leads", "id,name,external_id,intake_status,journey_status,project_id,assigned_sales,last_checked_at,created_at,updated_at", "id"),
    all("v4_journeys", "lead_id,ciphertext", "lead_id"),
    all("projects", "external_id,name", "external_id"),
    store.projects().catch(() => [] as NamedProject[]), // tabel master proyek boleh belum ada
  ]);
  const states = new Map<string, State | null>();
  // Data yang gagal dibuka tidak dihitung, tetapi jumlahnya ditampilkan supaya angka tidak diam-diam berkurang.
  const broken = new Set<string>();
  for (const j of journeys)
    try {
      states.set(j.lead_id, open(j.ciphertext));
    } catch {
      broken.add(j.lead_id);
    }
  const project = projectResolver(master, external);
  const rows = leads.filter((l: any) => !broken.has(l.id)).map((l: any) => {
    const state = states.get(l.id) ?? null;
    const row = queueRow({ lead: l, state, ledger: [], metered: false }, today);
    return { id: l.id, name: l.name, reference: reference(l.id), external_id: l.external_id ?? null, project: project(state, l.project_id), state, program: programRow(state, row, today) };
  });
  return { leads: rows, unreadable: broken.size };
}
