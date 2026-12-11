// API Pusat otomasi (admin SiapKPR). Persetujuan dan pengaturan pagar memakai /api/agent yang sama.
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { HttpError, audit, context, lead, write, type Context } from "@/lib/v2/server";
import { isInternal } from "@/lib/v2/portal";
import { reference } from "@/lib/v4/bank-queue";
import { shiftDay } from "@/lib/v4/report-analytics";
import { automationImpact } from "@/lib/v4/report-impact";
import { automationView, kindName, playbookInput } from "@/lib/v4/agent/automation-view";
import { resumePdf } from "@/lib/v4/agent/resume-pdf";
import { packagePdf } from "@/lib/v4/agent/package-pdf";
import { stopAll } from "@/lib/v4/agent/playbook-engine";
import { needsApproval, resolvePlaybooks, ruleLabels, type Playbook, type PlaybookRow, type Rule } from "@/lib/v4/agent/playbooks";
import { resolvePolicies, wibDate } from "@/lib/v4/agent/policy";
import { AgentNotMigratedError, SupabaseStore } from "@/lib/v4/agent/supabase-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const noStore = { "Cache-Control": "no-store" };
const ok = (data: unknown) => NextResponse.json(data, { headers: noStore });
function fail(error: unknown) {
  if (error instanceof AgentNotMigratedError) return NextResponse.json({ error: error.message }, { status: 503 });
  if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message || "Isian tidak valid." }, { status: 422 });
  return NextResponse.json({ error: error instanceof Error ? error.message : "Permintaan gagal." }, { status: 422 });
}
async function internal(req: Request): Promise<Context> {
  const c = await context(req);
  if (!isInternal(c.role)) throw new HttpError(403, "Pusat otomasi hanya untuk admin SiapKPR.");
  return c;
}
const missing = <T,>(fallback: T) => (e: unknown) => {
  if (e instanceof AgentNotMigratedError) return fallback;
  throw e;
};

export async function GET(req: Request) {
  try {
    const c = await internal(req),
      q = new URL(req.url).searchParams,
      store = new SupabaseStore(c.db, c.org),
      now = new Date();
    if (q.get("resource") === "package") {
      const id = z.uuid().parse(q.get("lead_id"));
      await lead(c, id);
      const customer = (await store.customers()).find((x) => x.lead_id === id);
      if (!customer) throw new HttpError(404, "Nasabah tidak ditemukan.");
      await audit(c, "automation:package-pdf", id);
      return new Response(Buffer.from(await packagePdf(customer, reference(id), wibDate(now))), { headers: { ...noStore, "Content-Type": "application/pdf" } });
    }
    if (q.get("resource") === "resume") {
      const id = z.uuid().parse(q.get("lead_id"));
      await lead(c, id);
      const customer = (await store.customers()).find((x) => x.lead_id === id);
      if (!customer) throw new HttpError(404, "Nasabah tidak ditemukan.");
      await audit(c, "automation:resume-pdf", id);
      return new Response(Buffer.from(await resumePdf(customer, wibDate(now))), { headers: { ...noStore, "Content-Type": "application/pdf" } });
    }
    let base;
    try {
      base = await Promise.all([store.settings(), store.policies(), store.actions(), store.proofs(), store.customers()]);
    } catch (e) {
      if (e instanceof AgentNotMigratedError) return ok({ agentReady: false, message: e.message });
      throw e;
    }
    const [settings, policyRows, actions, proofs, customers] = base;
    const [rows, runs] = await Promise.all([store.playbooks().catch(missing(null)), store.runs().catch(missing([]))]);
    const books = resolvePlaybooks(rows ?? [], resolvePolicies(policyRows));
    const names = new Map(customers.map((x) => [x.lead_id, x.name]));
    // Hitungan yang sama dengan kartu Dampak otomasi di Laporan (30 hari).
    const today = wibDate(now);
    const range = { from: shiftDay(today, -29), to: today };
    const impact = automationImpact({ leads: customers.map((x) => ({ id: x.lead_id, state: x.state })), ...(await store.impactLog(range.from, range.to)), range, today, minutesPerAction: settings.manualMinutes });
    const queue = actions
      // Pesan playbook yang tertahan ikut tampil supaya run-nya tidak menggantung diam-diam.
      .filter((a) => a.status === "diusulkan" || (a.status === "ditahan" && a.kind === "playbook"))
      .reverse()
      .slice(0, 50)
      .map((a) => ({ id: a.id, lead_id: a.lead_id, name: a.lead_id ? names.get(a.lead_id) || "Nasabah" : "Admin", label: kindName(a, books), title: a.reason || a.trigger, trigger: a.trigger, body: a.body, recipient: a.recipient, created_at: a.created_at, package: a.kind === "playbook_approval" }));
    return ok({
      agentReady: true,
      // Tabel playbook belum ada: hanya playbook yang dikerjakan kemampuan agen yang bisa diatur.
      migrated: rows !== null,
      canEdit: c.role !== "auditor",
      settings,
      queue,
      ...automationView({ books, actions, runs, proofs, settings, now, hoursSaved: impact.hoursSaved }),
    });
  } catch (e) {
    return fail(e);
  }
}

const code = z.string().regex(/^[a-z0-9_]{3,60}$/);
const rule = z.enum(Object.keys(ruleLabels) as [Rule, ...Rule[]]);
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("toggle"), code, active: z.boolean() }),
  z.object({ action: z.literal("autonomy"), code, autonomy: z.enum(["otomatis", "usulan", "mati"]) }),
  z.object({ action: z.literal("save"), playbook: playbookInput }),
  z.object({ action: z.literal("rule"), code, rule, on: z.boolean() }),
  z.object({ action: z.literal("kill") }),
]);

const toRow = (p: Playbook): PlaybookRow => ({ code: p.code, name: p.name, trigger: p.trigger, stop_on: p.stopOn, steps: p.steps, autonomy: p.autonomy, active: p.active, version: p.version, rules: p.rules });

export async function POST(req: Request) {
  try {
    const c = await internal(req);
    write(c);
    const raw = await req.text();
    if (raw.length > 40_000) throw new HttpError(413, "Permintaan terlalu besar.");
    const v = body.parse(JSON.parse(raw));
    const store = new SupabaseStore(c.db, c.org);
    if (v.action === "kill") {
      await stopAll(store, c.user);
    } else {
      const policies = resolvePolicies(await store.policies());
      const find = async (id: string) => {
        const found = resolvePlaybooks(await store.playbooks().catch(missing([])), policies).find((p) => p.code === id);
        if (!found) throw new HttpError(404, "Playbook tidak ditemukan.");
        return found;
      };
      if (v.action === "toggle" || v.action === "autonomy") {
        const p = await find(v.code);
        const next = v.action === "toggle" ? { ...p, active: v.active, autonomy: v.active && p.autonomy === "mati" ? ("usulan" as const) : p.autonomy } : { ...p, autonomy: v.autonomy };
        if (next.autonomy === "otomatis" && needsApproval(next.steps)) throw new HttpError(422, "Usulan jadwal ulang mengubah nominal setoran, jadi selalu perlu persetujuan admin.");
        if (p.handledBy) await store.savePolicy(p.handledBy, next.active, next.autonomy);
        else await store.savePlaybook(toRow(next));
      } else if (v.action === "rule") {
        const p = await find(v.code);
        await store.savePlaybook({ ...toRow(p), rules: v.on ? [...new Set([...p.rules, v.rule])] : p.rules.filter((r) => r !== v.rule), version: p.version + 1 });
      } else {
        const input = v.playbook;
        if (input.autonomy === "otomatis" && needsApproval(input.steps)) throw new HttpError(422, "Usulan jadwal ulang selalu perlu persetujuan admin. Pilih otonomi Usulan.");
        const current = input.code ? await find(input.code) : null;
        if (current?.handledBy) throw new HttpError(422, "Langkah playbook ini dikerjakan kemampuan agen dan tidak bisa diubah di sini.");
        // Playbook baru dibuat nonaktif supaya bisa ditinjau dulu.
        await store.savePlaybook({ code: current?.code ?? "khusus_" + Date.now().toString(36), name: input.name, trigger: input.trigger, stop_on: input.stopOn, steps: input.steps, autonomy: input.autonomy, active: current?.active ?? false, version: (current?.version ?? 0) + 1, rules: current?.rules ?? [] });
      }
    }
    await audit(c, "automation:" + v.action + ("code" in v ? ":" + v.code : ""));
    return ok({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
