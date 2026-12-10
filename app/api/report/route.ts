// Laporan & Analitik admin SiapKPR. State nasabah terenkripsi, jadi agregasi dilakukan server setelah dekripsi;
// browser hanya menerima ringkasan dan satu halaman tabel. Ekspor memakai saringan yang sama.
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { HttpError, audit, context, write, type Context } from "@/lib/v2/server";
import { decrypt } from "@/lib/v2/crypto";
import { isInternal } from "@/lib/v2/portal";
import type { State } from "@/lib/v4/engine";
import { upgradeRules } from "@/lib/v4/rac";
import { wibDate } from "@/lib/v4/agent/policy";
import { AgentNotMigratedError, SupabaseStore } from "@/lib/v4/agent/supabase-store";
import { buildReport, exportTable, parseReportQuery, reportRange, scopeReport, toCsv } from "@/lib/v4/report-analytics";
import { automationImpact } from "@/lib/v4/report-impact";
import { loadReportLeads } from "@/lib/v4/report-data";
import { scheduleSchema, type ReportSchedule } from "@/lib/v4/report-schedule";
import { xlsx } from "@/lib/v4/xlsx";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store" };
const ok = (data: unknown) => NextResponse.json(data, { headers: noStore });
function fail(error: unknown) {
  if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message || "Isian tidak valid." }, { status: 422 });
  return NextResponse.json({ error: error instanceof Error ? error.message : "Permintaan gagal." }, { status: error instanceof AgentNotMigratedError ? 503 : 422 });
}
async function internal(req: Request): Promise<Context> {
  const c = await context(req);
  if (!isInternal(c.role)) throw new HttpError(403, "Laporan ini hanya untuk admin SiapKPR.");
  return c;
}

export async function GET(req: Request) {
  try {
    const c = await internal(req),
      params = new URL(req.url).searchParams,
      query = parseReportQuery(params),
      format = params.get("format"),
      now = new Date(),
      today = wibDate(now),
      store = new SupabaseStore(c.db, c.org);
    const { leads, unreadable } = await loadReportLeads(c.db, c.org, store, today, (cipher) => {
      const s = decrypt(cipher) as State;
      return { ...s, rules: upgradeRules(s.rules) };
    });

    if (format === "csv" || format === "xlsx") {
      const table = exportTable(leads, query, today);
      await audit(c, "report:export-" + format);
      const range = reportRange(query, today);
      const name = `siapkpr-laporan-${range.from}-sd-${range.to}.${format}`;
      return new Response(format === "csv" ? toCsv(table) : new Uint8Array(xlsx(table)), {
        headers: { ...noStore, "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"` },
      });
    }

    const range = reportRange(query, today);
    // Tabel agen boleh belum ada: kartu dampak disembunyikan, laporan tetap tampil.
    const agent = await Promise.all([store.proofs(), store.settings(), store.impactLog(range.from, range.to), store.config<ReportSchedule>("_report_schedule")]).catch((e) => {
      if (e instanceof AgentNotMigratedError) return null;
      throw e;
    });
    const proofReceived = Object.fromEntries((agent?.[0] ?? []).filter((p) => p.payment_id).map((p) => [p.payment_id!, p.received_at]));
    const report = buildReport(leads, query, today, { proofReceived, now });
    const impact = agent
      ? automationImpact({ leads: scopeReport(leads, query).map((r) => r.lead), ...agent[2], range, today, minutesPerAction: agent[1].manualMinutes })
      : null;
    const projects = [...new Map(leads.map((l) => [l.project.id, l.project])).values()].sort((a, b) => a.name.localeCompare(b.name, "id"));
    const { projects: byProject, ...rest } = report;
    return ok({ query: { ...query, page: report.table.page }, ...rest, byProject, impact, projects, unreadable, schedule: agent?.[3]?.frequency ? agent[3] : null, canSchedule: !!agent && c.role !== "auditor" });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  try {
    const c = await internal(req);
    write(c);
    const raw = await req.text();
    if (raw.length > 10_000) throw new HttpError(413, "Permintaan terlalu besar.");
    const v = z.discriminatedUnion("action", [z.object({ action: z.literal("schedule"), schedule: scheduleSchema }), z.object({ action: z.literal("schedule-remove") })]).parse(JSON.parse(raw));
    const store = new SupabaseStore(c.db, c.org);
    await store.saveConfig("_report_schedule", v.action === "schedule" ? { ...v.schedule, updated_at: new Date().toISOString(), updated_by: c.user } : {});
    await audit(c, "report:" + v.action);
    return ok({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
