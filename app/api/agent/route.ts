// API admin SiapKPR untuk agen WhatsApp. Web hanya mengantrekan; pengiriman dilakukan worker (scripts/wa-worker.ts).
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { HttpError, audit, context, lead, write, type Context } from "@/lib/v2/server";
import { isInternal } from "@/lib/v2/portal";
import { approve, optIn, optOut, reject, release, sendManual, sendTest, takeover } from "@/lib/v4/agent/engine";
import { syncContacts } from "@/lib/v4/agent/contacts";
import { WA_FILE_CATEGORIES, matchMessageFiles } from "@/lib/v4/agent/files";
import { buildInbox, normalizeLabels } from "@/lib/v4/agent/inbox";
import { declarationCopy } from "@/lib/v4/agent/journey";
import { earlyWarnings, priorities } from "@/lib/v4/agent/insights";
import { companionBoard } from "@/lib/v4/companion/board";
import { inboxStage, inboxStageLabels, journeySteps, type InboxStage } from "@/lib/v4/companion/inbox-stage";
import { buildPlans, buildReport, recentCorrections, replyMedian } from "@/lib/v4/companion/insight";
import { salaryOf, shortStep, type CustomerTableRow } from "@/lib/v4/companion/customer-table";
import { nextSteps, pendingDocuments } from "@/lib/v4/agent/next-steps";
import { stageOf } from "@/lib/v4/companion/lifecycle";
import { confirmIdentity, releaseWave, startOpening } from "@/lib/v4/companion/opening";
import { importNumbers, numbersView } from "@/lib/v4/companion/numbers";
import { createBiRunner } from "@/lib/v4/agent/bi-runner";
import { executeBiCheck } from "@/lib/v4/companion/bi-flow";
import { computeMetrics } from "@/lib/v4/companion/metrics";
import { isPembukaan } from "@/lib/v4/companion/opening";
import { SOURCES, funnelCounts, prospectStage, registerProspects } from "@/lib/v4/companion/prospect";
import { customerNote } from "@/lib/v4/companion/notes";
import { confirmGraduation, graduationList, slikOf } from "@/lib/v4/companion/slik-cycle";
import { lettersForAdmin } from "@/lib/v4/companion/letters";
import { approvePersona, discardPersonaDraft, personaView, savePersonaDraft } from "@/lib/v4/companion/persona-admin";
import { factLabels, mergeFacts, type FactKind } from "@/lib/v4/companion/memory";
import { approveRelief, rejectRelief, validatePolicy } from "@/lib/v4/companion/relief";
import { levelsView, reviewSample, setLevelLock } from "@/lib/v4/companion/autonomy-admin";
import { diagnose } from "@/lib/v4/companion/diagnose";
import { traceView } from "@/lib/v4/companion/traces";
import { nextActions } from "@/lib/v4/companion/lifecycle";
import { adminMapDocument, dismissDocRoute } from "@/lib/v4/companion/document-intake";
import { approveKnowledge, discardKnowledge, importKnowledge, knowledgeView, removeKnowledgeItem, saveKnowledgeItem, syncKnowledgeFromSite } from "@/lib/v4/companion/knowledge-admin";
import { AGENTS } from "@/lib/agents/registry";
import { flagProof, retryProof, reverseProof, validateProof } from "@/lib/v4/agent/validation";
import { openRows } from "@/lib/v4/agent/proof";
import { findProject, projectSchema } from "@/lib/v4/projects";
import { capabilities, resolvePolicies, wibDate } from "@/lib/v4/agent/policy";
import { queueSlikPdf } from "@/lib/v4/companion/slik-pdf-send";
import { decidePortalApproval, portalPanel, portalSummary } from "@/lib/v4/companion/portal-flow";
import { AgentNotMigratedError, SupabaseStore } from "@/lib/v4/agent/supabase-store";
import { defaultTemplates, render } from "@/lib/v4/agent/text";
import { listDueActions, optedIn } from "@/lib/v4/agent/tools";
import { workerCall } from "@/lib/v4/agent/worker-client";
import { aiEnv, aiView, listModels, saveAi, testAi } from "@/lib/v4/agent/ai-config";
import type { AgentAction } from "@/lib/v4/agent/types";

export const dynamic = "force-dynamic";
const synced = new Map<string, number>();
const ok = (data: unknown) => NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
function fail(error: unknown) {
  if (error instanceof AgentNotMigratedError) return NextResponse.json({ error: error.message }, { status: 503 });
  if (error instanceof HttpError) return NextResponse.json({ error: error.message }, { status: error.status });
  if (error instanceof ZodError) return NextResponse.json({ error: "Isian tidak valid." }, { status: 422 });
  return NextResponse.json({ error: error instanceof Error ? error.message : "Permintaan gagal." }, { status: 422 });
}
async function internal(req: Request) {
  const c = await context(req);
  if (!isInternal(c.role)) throw new HttpError(403, "Agen AI hanya untuk admin SiapKPR.");
  return c;
}

// Data contoh untuk pratinjau templat.
const sample = { nama: "Contoh", ke: "3", nominal: "Rp 8.333.333", tanggal: "18 Des 2026", total: "Rp 16.666.666", persen: "33%", target: "Rp 50.000.000", sisa: "Rp 33.333.334", berikutnya: "Rp 8.333.333 pada 18 Des 2026", selesai: "5", jumlah: "9", tersisa: "4", bulan: "2", arah: "membaik", usulan: "3", eskalasi: "2", ditahan: "1", gagal: "0", prioritas: "Contoh Satu, Contoh Dua" };

/** Berkas WhatsApp yang menunggu admin: jenis tidak yakin, bukan milik nasabah, atau pertanyaan belum dijawab. */
const docQueue = (actions: AgentAction[], customers: { lead_id: string; state: { financial_documents?: { path: string; status: string }[] } | null }[]) => {
  const by = new Map(customers.map((x) => [x.lead_id, x]));
  return actions
    .filter((a) => a.kind === ("doc_route" as AgentAction["kind"]) && a.status === "ditahan" && ["antrean", "menunggu_jawaban"].includes(String(a.data.state)))
    // Sudah dipetakan manual lewat tab Dokumen: tidak perlu lagi di antrean.
    .filter((a) => !(by.get(a.lead_id ?? "")?.state?.financial_documents ?? []).some((d) => d.path === a.data.path && d.status !== "superseded"));
};

const view = (a: AgentAction, names: Map<string, string>) => ({ id: a.id, lead_id: a.lead_id, name: a.lead_id ? names.get(a.lead_id) || "Nasabah" : "Admin", kind: a.kind, trigger: a.trigger, status: a.status, reason: a.reason, body: a.body, recipient: a.recipient, created_at: a.created_at, sent_at: a.sent_at, attachment: !!a.data.attach });

export async function GET(req: Request) {
  try {
    const c = await internal(req),
      q = new URL(req.url).searchParams,
      resource = q.get("resource") || "overview";
    const store = new SupabaseStore(c.db, c.org);
    try {
      // Semua berkas WhatsApp lintas nasabah (halaman Dokumen dari WhatsApp). Hanya baca; pemetaan tetap di detail nasabah.
      const allWaFiles = async (onlyLead?: string) => {
        const [{ data, error }, customers] = await Promise.all([c.db.from("v2_documents").select("id,lead_id,path,name,mime,size,category,created_at").eq("organization_id", c.org).in("category", [...WA_FILE_CATEGORIES]).order("created_at", { ascending: false }).limit(300), store.customers()]);
        const list = onlyLead ? (data ?? []).filter((f: any) => f.lead_id === onlyLead) : (data ?? []);
        if (error) throw new HttpError(500, "Berkas WhatsApp gagal dibaca.");
        const by = new Map(customers.map((x) => [x.lead_id, x] as const));
        return list.map((f: any) => {
          const cust = by.get(f.lead_id);
          const doc = (cust?.state?.financial_documents ?? []).find((d: any) => d.path === f.path && d.status !== "superseded") as { kind: string; month: string; periods?: string[] } | undefined;
          return { ...f, customer: cust?.name ?? "Nasabah", mapped: doc ? { kind: doc.kind, month: doc.month, periods: doc.periods } : null };
        });
      };
      if (resource === "files-all") return ok({ files: await allWaFiles() });
      if (resource === "nav") {
        // Inbox: jumlah percakapan dengan pesan nasabah yang belum dibaca.
        const [messages, consents, conversations] = await Promise.all([store.messages(), store.consents(), store.conversations()]);
        const unread = buildInbox({ customers: [], consents, messages, conversations }).filter((r) => r.unread).length;
        const proofsWaiting = (await store.proofs()).filter((p) => p.status === "perlu_cek").length;
        // Berkas WhatsApp yang belum dipetakan ikut dihitung di menu Dokumen (gagal baca tidak boleh mematahkan menu).
        const unmapped = await allWaFiles().then((f) => f.filter((x) => !x.mapped && x.category !== "payment_proof").length, () => 0);
        return ok({ waiting: (await store.actions()).filter((a) => a.status === "diusulkan").length, proofs: proofsWaiting, docs: proofsWaiting + unmapped, inbox: unread });
      }
      // Inbox WhatsApp: semua percakapan, label yang pernah dipakai, dan apakah tabel inbox sudah dimigrasi.
      if (resource === "inbox") {
        const [customers, consents, messages, conversations, prospects, settings] = await Promise.all([store.customers(), store.consents(), store.messages(), store.conversations(), store.prospects().catch(() => []), store.settings()]);
        const probe = await c.db.from("wa_conversation").select("lead_id").eq("organization_id", c.org).limit(1);
        // Tahap per nasabah untuk saringan folder dan label di daftar (hanya tampilan).
        const stopped = new Set(consents.filter((x) => !!x.opted_out_at).map((x) => x.lead_id));
        const graduated = new Set(settings.graduated ?? []);
        const today = wibDate(new Date());
        const stages = Object.fromEntries(customers.map((x) => [x.lead_id, inboxStage(stageOf(x, today, { stopped, graduated }), prospects.find((p) => p.lead_id === x.lead_id), consents.find((k) => k.lead_id === x.lead_id))]));
        const rows = buildInbox({ customers: customers.map((x) => ({ lead_id: x.lead_id, name: x.name })), consents, messages, conversations, stages });
        return ok({ migrated: !probe.error, rows, labels: [...new Set(conversations.flatMap((x) => x.labels))].sort() });
      }
      // Insight Jennie: laporan 24 jam dan rencana per nasabah (hanya baca; semua dihitung dari data yang tercatat).
      if (resource === "insight") {
        const [customers, consents, messages, conversations, prospects, settings, actions] = await Promise.all([store.customers(), store.consents(), store.messages(), store.conversations(), store.prospects().catch(() => []), store.settings(), store.actions()]);
        const now = new Date(), today = wibDate(now);
        const stopped = new Set(consents.filter((x) => !!x.opted_out_at).map((x) => x.lead_id));
        const graduated = new Set(settings.graduated ?? []);
        const stages = Object.fromEntries(customers.map((x) => [x.lead_id, inboxStage(stageOf(x, today, { stopped, graduated }), prospects.find((p) => p.lead_id === x.lead_id), consents.find((k) => k.lead_id === x.lead_id))])) as Record<string, InboxStage>;
        const handlers = Object.fromEntries(buildInbox({ customers: customers.map((x) => ({ lead_id: x.lead_id, name: x.name })), consents, messages, conversations, stages }).map((r) => [r.lead_id, r.handler]));
        const lastOut: Record<string, string> = {}, lastIn: Record<string, string> = {};
        for (const m of messages) { const map = m.direction === "out" ? lastOut : lastIn; if (!map[m.lead_id] || map[m.lead_id] < m.at) map[m.lead_id] = m.at; }
        const live = customers.filter((x) => !graduated.has(x.lead_id));
        const planned = nextActions(live, today, { lastOut, lastIn, summaryDay: settings.summaryDay, actions, ctx: { graduated }, stopped }).filter((a) => a.template).map((a) => ({ lead_id: a.lead_id, trigger: a.trigger }));
        const risk = Object.fromEntries(earlyWarnings(live, today, { lastOut, lastIn }, { medium: settings.riskMedium, high: settings.riskHigh }).filter((w) => w.level !== "Rendah").map((w) => [w.lead_id, { level: w.level as "Sedang" | "Tinggi", reasons: w.reasons }]));
        const docsByLead: Record<string, number> = {};
        for (const a of docQueue(actions, customers)) if (a.lead_id) docsByLead[a.lead_id] = (docsByLead[a.lead_id] ?? 0) + 1;
        const biWaiting = new Set(actions.filter((a) => (a.kind === ("ktp_job" as never) && a.data.step === "ready_check") || (a.dedupe_key.startsWith("slik-recheck:") && a.data.runnable === true && !a.data.done)).map((a) => a.lead_id ?? ""));
        const plans = buildPlans({ customers, stages, handlers, planned, actions, risk, steps: (x) => nextSteps(x, today), docsByLead, biWaiting });
        const silentProspects = prospects.filter((p) => p.status === "aktif" && messages.filter((m) => m.lead_id === p.lead_id).sort((a, b) => b.at.localeCompare(a.at))[0]?.direction === "out").length;
        return ok({ migrated: true, report: buildReport({ messages, actions, plans, silentProspects, now }), plans });
      }
      // Tabel Nasabah: tahap, penanganan, penghasilan, langkah berikutnya (hanya baca).
      if (resource === "customer-table") {
        const [customers, consents, messages, conversations, prospects, settings] = await Promise.all([store.customers(), store.consents(), store.messages(), store.conversations(), store.prospects().catch(() => []), store.settings()]);
        const stopped = new Set(consents.filter((x) => !!x.opted_out_at).map((x) => x.lead_id));
        const graduated = new Set(settings.graduated ?? []);
        const today = wibDate(new Date());
        const stages = Object.fromEntries(customers.map((x) => [x.lead_id, inboxStage(stageOf(x, today, { stopped, graduated }), prospects.find((p) => p.lead_id === x.lead_id), consents.find((k) => k.lead_id === x.lead_id))]));
        const inbox = new Map(buildInbox({ customers: customers.map((x) => ({ lead_id: x.lead_id, name: x.name })), consents, messages, conversations, stages }).map((r) => [r.lead_id, r]));
        const rows: CustomerTableRow[] = customers.map((x) => {
          const consent = consents.find((k) => k.lead_id === x.lead_id);
          const sal = salaryOf(x.state as never);
          const pr = prospects.find((q) => q.lead_id === x.lead_id);
          return {
            kpr: pr?.portal?.app_no ? { app_no: pr.portal.app_no, house: pr.project ?? null, stage: pr.portal.stage } : null,
            lead_id: x.lead_id, name: x.name, phone: consent ? "•••• " + consent.phone.slice(-4) : null,
            stage: stages[x.lead_id], handler: inbox.get(x.lead_id)?.handler ?? "none",
            next: stages[x.lead_id] === "berhenti" ? null : shortStep(nextSteps(x, today)[0]),
            gaps: pendingDocuments(x, today).length, salary: sal.amount, salary_verified: sal.verified,
          };
        });
        return ok({ rows });
      }
      // Salinan surat persis seperti yang akan dikirim, untuk ditinjau sebelum disetujui.
      if (resource === "attachment") {
        const action = (await store.actions()).find((a) => a.id === q.get("id") && a.data.attach);
        const customer = action && (await store.customers()).find((x) => x.lead_id === action.lead_id);
        const file = action && customer ? await declarationCopy(customer, String(action.data.declarationId)) : null;
        if (!file) throw new HttpError(404, "Lampiran tidak tersedia.");
        return new Response(Buffer.from(file.bytes), { headers: { "Content-Type": "application/pdf", "Cache-Control": "no-store" } });
      }
      if (resource === "projects") {
        const [projects, customers] = await Promise.all([store.projects(), store.customers()]);
        const used = customers.map((x) => findProject(x.state, projects)?.id);
        return ok({ migrated: true, projects: projects.map((p) => ({ ...p, customers: used.filter((id) => id === p.id).length })) });
      }
      // Nomor dari data nasabah langsung menjadi kontak, tanpa dicatat manual.
      // Sinkron membuka semua data nasabah: paling sering sekali semenit.
      if (c.role !== "auditor" && Date.now() - (synced.get(c.org) ?? 0) > 60_000) {
        await syncContacts(store, new Date());
        synced.set(c.org, Date.now());
      }
      if (resource === "proofs") {
        const [settings, proofs, customers] = await Promise.all([store.settings(), store.proofs(), store.customers()]);
        const today = wibDate(new Date());
        const row = (p: (typeof proofs)[number]) => {
          const customer = customers.find((x) => x.lead_id === p.lead_id);
          const open = customer ? openRows(customer, today) : null;
          const due = open?.rows.find((x) => x.month === p.month);
          return { id: p.id, lead_id: p.lead_id, name: customer?.name || "Nasabah", status: p.status, amount: p.amount, date: p.date, reason: p.reason, late_days: p.late_days, received_at: p.received_at, expected: due ? due.total - due.paid : null, label: p.month ? `Pembayaran ke-${p.month}` : "Belum ada tagihan" };
        };
        const todays = proofs.filter((p) => wibDate(new Date(p.received_at)) === today);
        const times = proofs.filter((p) => p.status === "otomatis" && p.decided_at).map((p) => (Date.parse(p.decided_at!) - Date.parse(p.received_at)) / 1000).filter((n) => n >= 0 && n < 3600);
        const queue = await Promise.all(
          proofs.filter((p) => p.status === "perlu_cek").reverse().slice(0, 30).map(async (p) => {
            const signed = p.path ? await c.db.storage.from("lead-documents").createSignedUrl(p.path, 300) : null;
            return { ...row(p), url: signed?.data?.signedUrl ?? null };
          }),
        );
        return ok({
          migrated: true,
          accountsReady: customers.filter((x) => x.accounts?.length).length,
          customers: customers.length,
          threshold: settings.proofThreshold,
          agentReady: !!process.env.WA_AGENT_USER_ID,
          stats: { today: todays.length, auto: todays.filter((p) => p.status === "otomatis").length, seconds: times.length ? Math.round(times.reduce((a, n) => a + n, 0) / times.length) : null },
          recent: proofs.filter((p) => ["otomatis", "manual", "dibatalkan"].includes(p.status)).reverse().slice(0, 20).map(row),
          queue,
        });
      }
      // Basis pengetahuan: draf, versi disetujui, perbedaan, dan riwayat. Hanya membaca.
      if (resource === "knowledge") return ok({ migrated: true, ...(await knowledgeView(store)) });
      // Dokumen masuk: berkas WhatsApp yang menunggu admin (jenis tidak yakin, bukan milik nasabah, atau pertanyaan belum dijawab).
      if (resource === "docs") {
        const [actions, customers] = await Promise.all([store.actions(), store.customers()]);
        const by = new Map(customers.map((x) => [x.lead_id, x]));
        const items = docQueue(actions, customers)
          .reverse()
          .slice(0, 100)
          .map((a) => ({ id: a.id, lead_id: a.lead_id, name: by.get(a.lead_id ?? "")?.name ?? "Nasabah", created_at: a.created_at, state: a.data.state, file: a.data.name, has_file: !!a.data.path, path: a.data.path ?? null, kind: a.data.kind ?? null, owner: a.data.owner ?? null, periods: a.data.periods ?? [], confidence: a.data.confidence ?? 0, evidence: a.data.evidence ?? [], problem: a.data.problem ?? null, flags: a.data.flags ?? [], candidates: a.data.candidates ?? [], joint: !!by.get(a.lead_id ?? "")?.state?.enrichment?.data?.co_borrower?.name }));
        return ok({ migrated: true, items });
      }
      // Agen pendamping: papan nasabah per tahap siklus dan registri agen. Hanya membaca.
      if (resource === "levels") return ok(await levelsView(store, new Date()));
      if (resource === "persona") return ok(await personaView(store));
      if (resource === "numbers") return ok({ migrated: true, ...(await numbersView(store, new Date())) });
      if (resource === "companion") {
        const [settings, actions, messages, customers, consents] = await Promise.all([store.settings(), store.actions(), store.messages(), store.customers(), store.consents()]);
        const lastOut: Record<string, string> = {},
          lastIn: Record<string, string> = {};
        for (const m of messages) {
          const map = m.direction === "out" ? lastOut : lastIn;
          if (!map[m.lead_id] || map[m.lead_id] < m.at) map[m.lead_id] = m.at;
        }
        const stopped = new Set(consents.filter((x) => !!x.opted_out_at).map((x) => x.lead_id));
        const today = wibDate(new Date());
        const names = new Map(customers.map((x) => [x.lead_id, x.name]));
        // Pesan yang terjadwal hari ini beserta alasannya (sebelum diperiksa opt-in dan jam tenang saat dikirim).
        const planned = nextActions(customers.filter((x) => !(settings.graduated ?? []).includes(x.lead_id)), today, { lastOut, lastIn, summaryDay: settings.summaryDay, actions, ctx: { graduated: new Set(settings.graduated ?? []) }, stopped }).filter((a) => a.template).slice(0, 100).map((a) => ({ lead_id: a.lead_id, name: names.get(a.lead_id) ?? "Nasabah", capability: a.capability, template: a.template, why: a.why, stage: a.stage }));
        const board = companionBoard(customers, today, { lastOut, lastIn, summaryDay: settings.summaryDay, actions, stopped, graduated: new Set(settings.graduated ?? []), risk: { medium: settings.riskMedium, high: settings.riskHigh } });
        return ok({ migrated: true, settings, ...board, planned, letters: lettersForAdmin(customers), graduation: await graduationList(store, customers, today), biWaiting: actions.filter((a) => (a.kind === ("ktp_job" as never) && (a.data.step === "ready_check")) || (a.dedupe_key.startsWith("slik-recheck:") && a.data.runnable === true && !a.data.done)).map((a) => ({ lead_id: a.lead_id, name: names.get(a.lead_id ?? "") ?? "Nasabah", kind: a.kind === ("ktp_job" as never) ? "ktp" : "recheck", why: a.reason ?? "" })), docsPending: docQueue(actions, customers).length, agents: AGENTS.map(({ id, label, displayName, status, phase, human_checkpoint, model }) => ({ id, label, displayName: displayName ?? null, status, phase, human_checkpoint, model })) });
      }
      if (resource === "prospects") {
        const [settings, prospects, consents, messages, customers, actions] = await Promise.all([store.settings(), store.prospects(), store.consents(), store.messages(), store.customers(), store.actions()]);
        const rows = prospects.map((p) => {
          const consent = consents.find((x) => x.lead_id === p.lead_id) ?? null;
          const last = messages.filter((m) => m.lead_id === p.lead_id).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
          const next = actions.filter((a) => a.lead_id === p.lead_id && a.recipient === "customer" && ["disetujui", "ditahan", "diusulkan"].includes(a.status)).sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null;
          return { lead_id: p.lead_id, name: p.nickname ?? customers.find((x) => x.lead_id === p.lead_id)?.name ?? "Prospek", source: SOURCES[p.source]?.label ?? p.source, project: p.project, stage: prospectStage(p, consent), status: consent?.opted_out_at ? "berhenti" : p.status, paused: !!consent?.paused, path: p.path ?? null, registered_at: p.funnel.registered_at ?? null, phone: consent ? "•••• " + consent.phone.slice(-4) : null, last: last ? { at: last.at, direction: last.direction, body: last.body.slice(0, 90) } : null, next: next ? { text: next.trigger, held: next.status === "ditahan" ? next.reason : null } : null };
        });
        return ok({ migrated: true, approved: settings.prospectApproved, coldPerDay: settings.coldPerDay, sources: Object.entries(SOURCES).map(([key, v]) => ({ key, label: v.label })), projects: (await store.projects().catch(() => [])).filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, developer: p.developer, kind: p.kind, units: p.units.map((u) => ({ type: u.type, price: u.price })) })), funnel: funnelCounts(prospects), rows: rows.sort((a, b) => String(b.registered_at).localeCompare(String(a.registered_at))).slice(0, 300) });
      }
      if (resource === "performance") {
        const [settings, actions, messages, customers, consents] = await Promise.all([store.settings(), store.actions(), store.messages(), store.customers(), store.consents()]);
        const today = wibDate(new Date());
        const lastOut: Record<string, string> = {}, lastIn: Record<string, string> = {};
        for (const m of messages) { const map = m.direction === "out" ? lastOut : lastIn; if (!map[m.lead_id] || map[m.lead_id] < m.at) map[m.lead_id] = m.at; }
        const graduated = settings.graduated ?? [];
        const notes = [];
        for (const cu of customers) {
          if (!(cu.state?.programs ?? []).some((p) => p.status === "active" || p.status === "completed") || graduated.includes(cu.lead_id)) continue;
          const s = await slikOf(store, cu);
          const n = customerNote(cu, today, { messages, actions, cmp: s.cmp, lastOut, lastIn, limit: { medium: settings.riskMedium, high: settings.riskHigh } });
          if (n) notes.push(n);
        }
        return ok({ migrated: true, reply: replyMedian(messages, new Date()), corrections: recentCorrections(actions), funnel: funnelCounts(await store.prospects()), metrics: computeMetrics({ actions, messages, customers, consents, graduated, now: new Date(), isPembukaan }), notes: notes.slice(0, 100) });
      }
      if (resource === "overview") {
        const [settings, policyRows, actions, messages, customers] = await Promise.all([store.settings(), store.policies(), store.actions(), store.messages(), store.customers()]);
        const names = new Map(customers.map((x) => [x.lead_id, x.name]));
        const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
        const recent = actions.filter((a) => a.created_at >= since);
        const out = messages.filter((m) => m.direction === "out" && m.at >= since);
        const reached = new Set(out.map((m) => m.lead_id));
        const replied = new Set(messages.filter((m) => m.direction === "in" && m.at >= since && reached.has(m.lead_id)).map((m) => m.lead_id));
        const policies = resolvePolicies(policyRows);
        const waiting = actions.filter((a) => a.status === "diusulkan" || a.status === "gagal" || (a.status === "ditahan" && a.recipient === "customer"));
        const escalations = actions.filter((a) => a.recipient === "admin" && a.status === "ditahan" && (a.kind === "escalation" || a.kind === "late_risk"));
        const today = wibDate(new Date());
        const lastOut: Record<string, string> = {},
          lastIn: Record<string, string> = {};
        for (const m of messages) {
          const map = m.direction === "out" ? lastOut : lastIn;
          if (!map[m.lead_id] || map[m.lead_id] < m.at) map[m.lead_id] = m.at;
        }
        const proofs = await store.proofs();
        const pending: Record<string, number> = {};
        for (const p of proofs) if (p.status === "perlu_cek") pending[p.lead_id] = (pending[p.lead_id] ?? 0) + 1;
        return ok({
          migrated: true,
          settings,
          priorities: policies.daily_priority.active ? priorities(customers, today, { pending }) : null,
          warnings: policies.early_warning.active ? earlyWarnings(customers, today, { lastOut, lastIn }, { medium: settings.riskMedium, high: settings.riskHigh }).filter((w) => w.level !== "Rendah") : null,
          stats: {
            sent: out.length,
            replyRate: reached.size ? Math.round((replied.size / reached.size) * 100) : null,
            proofs: proofs.filter((p) => p.received_at >= since && ["otomatis", "manual"].includes(p.status)).length,
            proofsWaiting: proofs.filter((p) => p.status === "perlu_cek").length,
            escalations: recent.filter((a) => a.kind === "escalation").length,
            escalationsOpen: actions.filter((a) => a.kind === "escalation" && a.status === "ditahan").length,
          },
          queue: waiting.reverse().slice(0, 50).map((a) => view(a, names)),
          escalations: escalations.reverse().slice(0, 50).map((a) => view(a, names)),
          history: [...actions].reverse().slice(0, 50).map((a) => view(a, names)),
          capabilities: capabilities.map((x) => ({ ...x, active: policies[x.kind].active, autonomy: policies[x.kind].autonomy })),
        });
      }
      if (resource === "ai") return ok(await aiView(store));
      if (resource === "ai-models") return ok({ models: await listModels(await aiEnv(store)) });
      if (resource === "ai-test") return ok(await testAi(await aiEnv(store)));
      if (resource === "whatsapp") {
        const [settings, consents, actions, customers] = await Promise.all([store.settings(), store.consents(), store.actions(), store.customers()]);
        const today = wibDate(new Date());
        const opted = consents.filter(optedIn).length,
          stopped = consents.filter((x) => x.opted_out_at).length;
        return ok({
          migrated: true,
          settings,
          adminNumber: store.adminPhone ? "•••• " + store.adminPhone.slice(-4) : null,
          coverage: { total: customers.length, optedIn: opted, stopped, none: customers.length - opted - stopped, shared: consents.filter((x) => optedIn(x) && consents.filter((y) => optedIn(y) && y.phone_hash === x.phone_hash).length > 1).length },
          sentToday: actions.filter((a) => a.sent_at && wibDate(new Date(a.sent_at)) === today).length,
          queued: actions.filter((a) => a.status === "disetujui").length,
          worker: await workerCall("status"),
          templates: Object.entries({ ...defaultTemplates, ...(await store.templates()) }).map(([code, text]) => ({ code, preview: render(text as string, sample).body ?? text })),
        });
      }
      // Berkas yang dikirim nasabah lewat WhatsApp (tersimpan di storage + v2_documents).
      const waFiles = async (id: string) => {
        const { data, error } = await c.db.from("v2_documents").select("id,path,name,mime,size,category,created_at").eq("organization_id", c.org).eq("lead_id", id).in("category", [...WA_FILE_CATEGORIES]).order("created_at", { ascending: false });
        if (error) throw new HttpError(500, "Berkas WhatsApp gagal dibaca.");
        return data ?? [];
      };
      if (resource === "files") {
        const id = z.uuid().parse(q.get("lead_id"));
        await lead(c, id);
        return ok({ files: await waFiles(id) });
      }
      // Panel kanan Inbox: tahap, perjalanan, data singkat, dokumen (kiriman nasabah dan buatan sistem), riwayat. Hanya baca.
      if (resource === "lead-panel") {
        const id = z.uuid().parse(q.get("lead_id"));
        await lead(c, id);
        const [customers, consents, prospects, actions, settings, files] = await Promise.all([store.customers(), store.consents(), store.prospects().catch(() => []), store.actions(), store.settings(), allWaFiles(id)]);
        const customer = customers.find((x) => x.lead_id === id);
        const consent = consents.find((x) => x.lead_id === id) ?? null;
        const prospect = prospects.find((x) => x.lead_id === id) ?? null;
        const stopped = new Set(consents.filter((x) => !!x.opted_out_at).map((x) => x.lead_id));
        const stage = customer ? inboxStage(stageOf(customer, wibDate(new Date()), { stopped, graduated: new Set(settings.graduated ?? []) }), prospect, consent) : "data";
        const declarations = (customer?.state?.declarations ?? []).map((d) => ({ id: d.id, type: d.type, status: d.status, title: d.template?.title ?? d.type }));
        return ok({
          stage,
          stage_label: inboxStageLabels[stage],
          journey: journeySteps(stage, prospect),
          facts: {
            phone: consent ? "•••• " + consent.phone.slice(-4) : null,
            source: prospect?.source ?? null,
            project: prospect?.project ?? customer?.state?.project_label?.name ?? null,
            program: prospect?.program?.period ? prospect.program.period + " bulan" : null,
            programs: (customer?.state?.programs ?? []).filter((p) => p.status === "active").length,
          },
          files,
          generated: declarations,
          portal: await portalPanel(store, id),
          history: actions.filter((a) => a.lead_id === id).slice(0, 15).map((a) => ({ id: a.id, at: a.sent_at ?? a.created_at, text: a.trigger || a.kind, status: a.status })),
        });
      }
      // Ringkasan pengajuan KPR portal (tab Ringkasan nasabah BRI). Hanya baca.
      if (resource === "portal-summary") {
        const id = z.uuid().parse(q.get("lead_id"));
        await lead(c, id);
        return ok({ summary: await portalSummary(store, id, new Date()) });
      }
      // Antrian Meja Analis: nasabah portal di organisasi ini beserta ringkasannya. Hanya baca.
      if (resource === "analyst-queue") {
        const [prospects, customers] = await Promise.all([store.prospects(), store.customers()]);
        const names = new Map(customers.map((x) => [x.lead_id, x.name]));
        const now = new Date();
        const rows = await Promise.all(prospects.filter((p) => p.portal).slice(0, 50).map(async (p) => ({ lead_id: p.lead_id, name: names.get(p.lead_id) ?? p.nickname ?? "Nasabah", summary: await portalSummary(store, p.lead_id, now).catch(() => null) })));
        return ok({ rows: rows.filter((r) => r.summary) });
      }
      if (resource === "conversation") {
        const id = z.uuid().parse(q.get("lead_id"));
        await lead(c, id);
        const [settings, consent, messages, actions, customers, files, conversations] = await Promise.all([store.settings(), store.consent(id), store.messages(id), store.actions(), store.customers(), waFiles(id), store.conversations()]);
        const customer = customers.find((x) => x.lead_id === id);
        let next: { date: string; trigger: string } | null = null;
        for (let i = 0; customer && !next && i < 60; i++) {
          const date = wibDate(new Date(Date.now() + i * 86_400_000));
          const due = listDueActions([customer], date, { lastOut: {}, lastIn: {} }, settings.summaryDay).find((d) => d.template);
          if (due && !actions.some((a) => a.dedupe_key === due.key)) next = { date, trigger: due.trigger };
        }
        return ok({
          migrated: true,
          enabled: settings.enabled,
          // Nomor yang sama di nasabah lain: agen tidak menjawab nomor bersama (data bisa milik orang lain).
          inbox: conversations.find((x) => x.lead_id === id) ?? { labels: [], read_at: null, resume_at: null },
          name: customer?.name ?? null,
          sharedWith: consent ? (await store.consentsByPhone(consent.phone_hash)).filter((x: { lead_id: string; opted_in_at: string | null; opted_out_at: string | null }) => x.lead_id !== id && x.opted_in_at && !x.opted_out_at).length : 0,
          consent: consent ? { phone: "•••• " + consent.phone.slice(-4), opted_in_at: consent.opted_in_at, opted_out_at: consent.opted_out_at, source: consent.source, paused: consent.paused, paused_reason: consent.paused_reason } : null,
          messages: (() => {
            const linked = matchMessageFiles(messages, files);
            return messages.map(({ id: mid, direction, author, body, status, at }) => ({ id: mid, direction, author, body, status, at, file: linked[mid] ?? null }));
          })(),
          // Berkas yang menunggu admin ada di Agen pendamping > Dokumen masuk, bukan di daftar pesan menunggu.
          traces: traceView(actions, id),
          memory: await store.memory(id).catch(() => []),
          plan: customer ? diagnose(customer, wibDate(new Date()), { consent, graduated: ((await store.settings()).graduated ?? []).includes(customer.lead_id) }) : null,
          pending: actions.filter((a) => a.lead_id === id && (a.kind as string) !== "doc_route" && ["diusulkan", "disetujui", "ditahan", "gagal"].includes(a.status)).map((a) => view(a, new Map([[id, customer?.name || ""]]))),
          next,
        });
      }
      throw new HttpError(404, "Sumber tidak dikenal.");
    } catch (e) {
      if (e instanceof AgentNotMigratedError) return ok({ migrated: false, message: e.message });
      throw e;
    }
  } catch (e) {
    return fail(e);
  }
}

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("settings"), prospectApproved: z.boolean().optional(), slikNoticeApproved: z.boolean().optional(), slikPdfApproved: z.boolean().optional(), autoBi: z.object({ enabled: z.boolean(), perDay: z.number().int().min(0).max(200), perMonth: z.number().int().min(0).max(5000) }).optional(), enabled: z.boolean().optional(), transport: z.enum(["mock", "baileys", "cloud-api"]).optional(), perMinute: z.number().int().min(1).max(30).optional(), docAuto: z.number().int().min(50).max(100).optional(), docAsk: z.number().int().min(30).max(95).optional(), docAi: z.boolean().optional(), convAi: z.boolean().optional(), reliefPolicy: z.object({ enabled: z.boolean(), maxDays: z.number().int().min(1).max(14), oncePerProgram: z.boolean() }).optional(), openingApproved: z.boolean().optional(), waveSize: z.number().int().min(1).max(200).optional(), perDay: z.number().int().min(1).max(2000).optional(), coldPerDay: z.number().int().min(0).max(200).optional(), quietStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), quietEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), summaryDay: z.number().int().min(1).max(28).optional(), proofThreshold: z.number().min(50).max(100).optional(), riskMedium: z.number().int().min(1).max(20).optional(), riskHigh: z.number().int().min(1).max(30).optional(), manualMinutes: z.number().int().min(1).max(120).optional(), mode: z.enum(["normal", "simulasi", "bayangan"]).optional(), smartSend: z.boolean().optional(), payday: z.number().int().min(0).max(31).optional(), holidays: z.array(z.iso.date()).max(100).optional() }),
  z.object({ action: z.literal("ai-save"), base_url: z.string().max(300), model: z.string().max(120), api_key: z.string().max(400).optional(), clear_key: z.boolean().optional() }),
  z.object({ action: z.literal("project-save"), project: projectSchema }),
  z.object({ action: z.literal("proof-validate"), id: z.uuid(), amount: z.number().int().positive(), date: z.iso.date() }),
  z.object({ action: z.literal("proof-reverse"), id: z.uuid() }),
  z.object({ action: z.literal("proof-retry"), id: z.uuid() }),
  z.object({ action: z.literal("proof-flag"), id: z.uuid() }),
  z.object({ action: z.literal("policy"), kind: z.string(), active: z.boolean(), autonomy: z.enum(["otomatis", "usulan", "mati"]) }),
  z.object({ action: z.literal("approve"), id: z.uuid(), body: z.string().max(1000).optional(), correction: z.enum(["libur", "sudah_dihubungi", "isi", "cek", "lain"]).optional() }),
  z.object({ action: z.literal("reject"), id: z.uuid(), correction: z.enum(["libur", "sudah_dihubungi", "isi", "cek", "lain"]).optional() }),
  z.object({ action: z.literal("doc-map"), id: z.uuid(), kind: z.enum(["statement", "salary", "employment", "ktp", "kk", "nib", "other"]), owner: z.enum(["borrower", "co_borrower"]), periods: z.array(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)).max(12) }),
  z.object({ action: z.literal("doc-dismiss"), id: z.uuid() }),
  z.object({ action: z.literal("knowledge-import"), markdown: z.string().min(10).max(100_000) }),
  z.object({ action: z.literal("knowledge-item"), item: z.object({ id: z.string().trim().min(1).max(60), title: z.string().trim().min(1).max(200), text: z.string().trim().min(1).max(1500), tags: z.array(z.string().max(40)).max(10).optional(), conflict: z.string().max(300).nullable().optional(), source: z.enum(["situs", "manual", "impor"]).default("manual") }) }),
  z.object({ action: z.literal("knowledge-remove"), id: z.string().min(1).max(60) }),
  z.object({ action: z.literal("knowledge-approve"), version: z.number().int().positive() }),
  z.object({ action: z.literal("knowledge-discard"), version: z.number().int().positive() }),
  z.object({ action: z.literal("knowledge-sync") }),
  z.object({ action: z.literal("takeover"), lead_id: z.uuid() }),
  z.object({ action: z.literal("slik-pdf-send"), lead_id: z.uuid() }),
  z.object({ action: z.literal("portal-decision"), lead_id: z.uuid(), decision: z.enum(["setuju", "info"]), note: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("release"), lead_id: z.uuid() }),
  z.object({ action: z.literal("inbox-read"), lead_id: z.uuid() }),
  z.object({ action: z.literal("labels"), lead_id: z.uuid(), labels: z.array(z.string().max(60)).max(20) }),
  z.object({ action: z.literal("optin"), lead_id: z.uuid(), phone: z.string().max(30), source: z.string().min(3).max(200) }),
  z.object({ action: z.literal("prospects-import"), dry: z.boolean(), attested: z.boolean(), rows: z.array(z.object({ phone: z.string().max(30), nickname: z.string().max(40).nullish(), source: z.string().max(40).nullish(), project: z.string().max(120).nullish(), master_id: z.uuid().nullish(), unit: z.string().max(80).nullish() })).min(1).max(500) }),
  z.object({ action: z.literal("prospect-pause"), lead_id: z.uuid(), pause: z.boolean() }),
  z.object({ action: z.literal("number-set"), lead_id: z.uuid(), phone: z.string().max(30) }),
  z.object({ action: z.literal("numbers-import"), dry: z.boolean(), rows: z.array(z.object({ lead_id: z.uuid().or(z.string().max(60)), phone: z.string().max(30) })).min(1).max(500) }),
  z.object({ action: z.literal("wave-release") }),
  z.object({ action: z.literal("graduate"), lead_id: z.uuid() }),
  z.object({ action: z.literal("bi-run"), lead_id: z.uuid(), recheck: z.boolean().default(false) }),
  z.object({ action: z.literal("persona-draft"), text: z.string().max(2000), examples: z.array(z.object({ customer: z.string().max(300), jennie: z.string().max(400) })).max(5).optional() }),
  z.object({ action: z.literal("persona-approve") }),
  z.object({ action: z.literal("level-lock"), kind: z.string().max(60), lock: z.number().int().min(0).max(3).nullable() }),
  z.object({ action: z.literal("audit-review"), id: z.uuid(), verdict: z.enum(["ok", "kurang_tepat", "pelanggaran"]) }),
  z.object({ action: z.literal("persona-discard") }),
  z.object({ action: z.literal("memory-add"), lead_id: z.uuid(), kind: z.enum(Object.keys(factLabels) as [FactKind, ...FactKind[]]), value: z.string().trim().min(1).max(120) }),
  z.object({ action: z.literal("memory-remove"), lead_id: z.uuid(), id: z.string().min(1).max(40) }),
  z.object({ action: z.literal("opening-confirm"), lead_id: z.uuid() }),
  z.object({ action: z.literal("optout"), lead_id: z.uuid() }),
  z.object({ action: z.literal("send"), lead_id: z.uuid(), text: z.string().min(1).max(1000) }),
  z.object({ action: z.literal("test") }),
  z.object({ action: z.literal("link"), method: z.enum(["qr", "pairing"]), phone: z.string().max(30).optional() }),
  z.object({ action: z.literal("unlink") }),
]);

async function act(c: Context, v: z.infer<typeof body>) {
  const store = new SupabaseStore(c.db, c.org),
    now = new Date();
  if ("lead_id" in v) await lead(c, v.lead_id);
  switch (v.action) {
    case "settings": {
      const { action, ...patch } = v;
      // Ambang bertanya harus di bawah ambang simpan otomatis, kalau tidak pertanyaan tidak pernah dipakai.
      const cur = await store.settings();
      if ((patch.docAsk ?? cur.docAsk) >= (patch.docAuto ?? cur.docAuto)) throw new HttpError(422, "Ambang bertanya ke nasabah harus lebih rendah dari ambang simpan otomatis.");
      const quietTouched = patch.quietStart !== undefined || patch.quietEnd !== undefined || patch.mode !== undefined;
      if (quietTouched && (patch.mode ?? cur.mode) === "normal" && (patch.quietStart ?? cur.quietStart) === (patch.quietEnd ?? cur.quietEnd)) throw new HttpError(422, "Jam tenang pesan proaktif tidak boleh kosong di mode normal.");
      return store.saveSettings(patch);
    }
    case "ai-save": {
      const { action, ...input } = v;
      return saveAi(store, input);
    }
    case "policy":
      if (!capabilities.some((x) => x.kind === v.kind && !x.fixed)) throw new HttpError(422, "Kemampuan ini tidak bisa diubah.");
      return store.savePolicy(v.kind, v.active, v.autonomy);
    case "approve": {
      const row = (await store.actions()).find((x) => x.id === v.id);
      if (row?.kind === "relief_request" && row.data.relief) return approveRelief(store, v.id, { id: c.user, role: c.role }, now);
      return approve(store, v.id, c.user, v.body, v.correction);
    }
    case "reject": {
      const row = (await store.actions()).find((x) => x.id === v.id);
      if (row?.kind === "relief_request" && row.data.relief) return rejectRelief(store, v.id, { id: c.user, role: c.role }, now);
      return reject(store, v.id, c.user, v.correction);
    }
    case "doc-map": return void (await adminMapDocument(store, v.id, { id: c.user, role: c.role }, { kind: v.kind, owner: v.owner, periods: v.periods }, now));
    case "doc-dismiss": return dismissDocRoute(store, v.id, c.user, now);
    case "knowledge-import": return void (await importKnowledge(store, v.markdown, c.user, now));
    case "knowledge-item": return void (await saveKnowledgeItem(store, v.item, c.user, now));
    case "knowledge-remove": return void (await removeKnowledgeItem(store, v.id, c.user, now));
    case "knowledge-approve": return approveKnowledge(store, v.version, c.user, now);
    case "knowledge-discard": return discardKnowledge(store, v.version);
    case "knowledge-sync": return void (await syncKnowledgeFromSite(store, fetch, c.user, now));
    case "portal-decision": {
      const out = await decidePortalApproval(store, v.lead_id, v.decision, c.user, now, v.note);
      if (!out.ok) throw new HttpError(422, out.reason);
      return out;
    }
    case "slik-pdf-send": {
      const out = await queueSlikPdf(store, v.lead_id, c.user, now);
      if (!out.ok) throw new HttpError(422, out.reason);
      return out;
    }
    case "takeover": return takeover(store, v.lead_id, c.user);
    case "release": return release(store, v.lead_id, c.user);
    case "inbox-read": return store.saveConversation(v.lead_id, { read_at: now.toISOString() });
    case "labels": {
      const labels = normalizeLabels(v.labels);
      await store.saveConversation(v.lead_id, { labels });
      await store.audit({ actor: c.user, lead_id: v.lead_id, action_id: null, kind: "label", body: null, reason: labels.join(", ") || null, result: "label diperbarui" });
      return { labels };
    }
    case "optin": return optIn(store, v.lead_id, v.phone, v.source, c.user, now);
    case "prospects-import": return { result: await registerProspects(store, v.rows, { attested: v.attested, dry: v.dry }, c.user, now) };
    case "prospect-pause": {
      const cur = await store.consent(v.lead_id);
      if (!cur) throw new HttpError(404, "Prospek tidak ditemukan.");
      return store.saveConsent({ ...cur, paused: v.pause, paused_reason: v.pause ? "Dijeda admin" : null });
    }
    case "number-set": return void (await startOpening(store, v.lead_id, v.phone, c.user, now));
    case "numbers-import": return { result: await importNumbers(store, v.rows, { dry: v.dry }, c.user, now) };
    case "bi-run": {
      // Klik admin = persetujuan eksplisit atas pemeriksaan berbayar. Pagar 30 hari, persetujuan nasabah, dan saldo token tetap berlaku.
      if (!process.env.WA_AGENT_USER_ID) throw new HttpError(422, "WA_AGENT_USER_ID belum diatur.");
      const out = await executeBiCheck(store, createBiRunner(c.db, c.org, process.env.WA_AGENT_USER_ID), v.lead_id, { explicit: true, recheck: v.recheck, key: crypto.randomUUID(), actor: c.user }, now);
      if (out.status === "blocked") throw new HttpError(422, (out.blockers ?? []).join(" "));
      if (out.status !== "ok") throw new HttpError(502, `BI Checking ${out.status === "uncertain" ? "belum pasti hasilnya; jangan diulang, rekonsiliasi di Cek SLIK" : "gagal"}. ${out.message ?? ""}`);
      const job = (await store.actions()).find((a) => a.dedupe_key === `ktp-job:${v.lead_id}`);
      for (const p of (await store.actions()).filter((a) => a.lead_id === v.lead_id && a.dedupe_key.startsWith("slik-recheck:") && a.data.runnable)) await store.updateAction(p.id, { data: { ...p.data, done: true } as never });
      if (job) await store.updateAction(job.id, { data: { ...job.data, step: "done" } as never, reason: "BI Checking dijalankan admin." });
      return;
    }
    case "graduate": return confirmGraduation(store, v.lead_id, c.user, new Date());
    case "persona-draft": return savePersonaDraft(store, v.text, c.user, v.examples);
    case "level-lock": return setLevelLock(store, v.kind, v.lock as 0 | 1 | 2 | 3 | null, c.user, now);
    case "audit-review": return reviewSample(store, v.id, v.verdict, c.user);
    case "persona-approve": return approvePersona(store, c.user);
    case "persona-discard": return discardPersonaDraft(store);
    case "memory-add": return store.saveMemory(v.lead_id, mergeFacts(await store.memory(v.lead_id), [{ kind: v.kind, value: v.value, at: now.toISOString(), source: "admin" }]));
    case "memory-remove": return store.saveMemory(v.lead_id, (await store.memory(v.lead_id)).filter((f) => f.id !== v.id));
    case "wave-release": return { result: { released: await releaseWave(store, now, c.user) } };
    case "opening-confirm": return confirmIdentity(store, v.lead_id, c.user, now);
    case "optout": return optOut(store, v.lead_id, c.user, now);
    case "send": return sendManual(store, v.lead_id, v.text, c.user, now);
    case "project-save": return store.saveProject(v.project);
    case "proof-validate": return validateProof(store, v.id, { amount: v.amount, date: v.date }, { id: c.user, role: c.role }, now);
    case "proof-reverse": return reverseProof(store, v.id, { id: c.user, role: c.role }, now);
    case "proof-retry": return retryProof(store, v.id, { id: c.user, role: c.role }, now);
    case "proof-flag": return flagProof(store, v.id, { id: c.user, role: c.role }, now);
    case "test":
      if (!store.adminPhone) throw new HttpError(422, "Isi WA_ADMIN_NUMBER di env server dan worker dulu.");
      return sendTest(store, c.user, now);
    case "link": {
      await store.settings(); // memastikan migrasi sudah ada
      const r = await workerCall("link", { method: v.method, phone: v.phone });
      if (!r.reachable) throw new HttpError(503, r.error || "Worker WhatsApp tidak berjalan.");
      return;
    }
    case "unlink": {
      const r = await workerCall("unlink", {});
      if (!r.reachable) throw new HttpError(503, r.error || "Worker WhatsApp tidak berjalan.");
      return;
    }
  }
}

export async function POST(req: Request) {
  try {
    const c = await internal(req);
    write(c);
    const raw = await req.text();
    if (raw.length > 100_000) throw new HttpError(413, "Permintaan terlalu besar.");
    const v = body.parse(JSON.parse(raw));
    const r = await act(c, v);
    await audit(c, "agent:" + v.action, "lead_id" in v ? v.lead_id : undefined);
    return ok({ ok: true, ...(r && typeof r === "object" && "result" in r ? { result: (r as { result: unknown }).result } : {}) });
  } catch (e) {
    return fail(e);
  }
}
