// Papan "Nasabah dalam program" di halaman Agen pendamping: satu kolom per tahap siklus.
// Fungsi murni; datanya dari nasabah, log pesan, dan antrean tindakan yang sudah dimuat server.
import { earlyWarnings } from "../agent/insights";
import { nextSteps } from "../agent/next-steps";
import type { AgentAction, Customer } from "../agent/types";
import { nextActions, STAGES, stageLabels, stageOf, stageWork, type Stage } from "./lifecycle";

export type BoardCard = {
  lead_id: string;
  name: string;
  stage: Stage;
  /** tingkat risiko dari peringatan dini; hanya penanda admin */
  risk: "Tinggi" | "Sedang" | null;
  /** langkah berikutnya untuk nasabah ini, dalam satu kalimat */
  next: string | null;
  /** jumlah pesan terjadwal hari ini */
  today: number;
};
export type BoardColumn = { stage: Stage; label: string; work: string; cards: BoardCard[] };
export type BoardInput = {
  lastOut: Record<string, string>;
  lastIn: Record<string, string>;
  summaryDay: number;
  actions: AgentAction[];
  stopped: ReadonlySet<string>;
  graduated?: ReadonlySet<string>;
  risk: { medium: number; high: number };
};

const rank = { Tinggi: 0, Sedang: 1 } as const;

export function companionBoard(customers: Customer[], today: string, input: BoardInput): { columns: BoardColumn[]; total: number } {
  const ctx = { stopped: input.stopped, graduated: input.graduated };
  const planned = new Map<string, number>();
  for (const a of nextActions(customers, today, { ...input, ctx, stopped: input.stopped })) planned.set(a.lead_id, (planned.get(a.lead_id) ?? 0) + 1);
  const risk = new Map(earlyWarnings(customers, today, { lastOut: input.lastOut, lastIn: input.lastIn }, input.risk).filter((w) => w.level !== "Rendah").map((w) => [w.lead_id, w.level as "Tinggi" | "Sedang"]));
  const columns: BoardColumn[] = STAGES.map((stage) => ({ stage, label: stageLabels[stage], work: stageWork[stage], cards: [] }));
  for (const c of customers) {
    const stage = stageOf(c, today, ctx);
    const steps = stage === "berhenti" ? [] : nextSteps(c, today);
    columns.find((col) => col.stage === stage)!.cards.push({ lead_id: c.lead_id, name: c.name, stage, risk: risk.get(c.lead_id) ?? null, next: steps[0] ?? null, today: planned.get(c.lead_id) ?? 0 });
  }
  for (const col of columns)
    col.cards.sort((a, b) => (a.risk ? rank[a.risk] : 2) - (b.risk ? rank[b.risk] : 2) || b.today - a.today || a.name.localeCompare(b.name, "id"));
  return { columns, total: customers.length };
}
