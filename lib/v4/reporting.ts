import type { State } from "./engine";
export type ReportRow = {
  lead_id: string;
  external_id?: string;
  name: string;
  project_id?: string;
  state: State;
};
export type ReportFilter = {
  lead: string;
  project: string;
  program: string;
  status: string;
  from: string;
  to: string;
};
export function filterReport(rows: ReportRow[], f: ReportFilter) {
  return rows
    .filter(
      (r) =>
        (!f.lead ||
          r.name.toLowerCase().includes(f.lead.toLowerCase()) ||
          r.lead_id === f.lead) &&
        (!f.project ||
          r.project_id === f.project ||
          r.state.enrichment?.data.property.project === f.project),
    )
    .map((r) => {
      const programs = r.state.programs.filter(
        (p) =>
          (!f.program || p.kind === f.program) &&
          (!f.status || p.status === f.status),
      );
      const ids = new Set(programs.map((p) => p.id));
      const payments = r.state.payments.filter(
        (p) =>
          ids.has(p.program) &&
          (!f.from || p.date >= f.from) &&
          (!f.to || p.date <= f.to),
      );
      return { ...r, state: { ...r.state, programs, payments } };
    })
    .filter((r) => (!f.program && !f.status) || r.state.programs.length > 0);
}
