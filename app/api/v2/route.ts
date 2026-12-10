import {SkorPintarAuthError} from "@/lib/v2/skorpintar-auth";
import { providerNameCandidates } from "@/lib/v2/provider-duplicate";
import { emptyState, State } from "@/lib/v4/engine";
import { completeness, initialEnrichment } from "@/lib/v4/enrichment";
const initialEnrichmentFor = (s: State) => initialEnrichment(s);
import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { validFileSignature } from "@/lib/v4/file-validation";
import { z } from "zod";
import {
  context,
  write,
  verify,
  admin,
  lead,
  insert,
  update,
  audit,
  connector,
  environmentConnection,
  snapshot,
  latestSnapshot,
  consent,
  spouseCreditAccess,
  evidence,
  sharedProvider,
  Context,
  HttpError,
} from "@/lib/v2/server";
import { encrypt, decrypt } from "@/lib/v2/crypto";
import { loadOrgCredentials } from "@/lib/v2/skorpintar-credentials";
import { ProviderError } from "@/lib/v2/skorpintar";
import {
  intakeSchema,
  consentSchema,
  partySchema,
  scoringSchema,
  financialSchema,
  savingSchema,
  rentSchema,
  debtSchema,
  taskSchema,
  mortgageSchema,
  paymentSchema,
  journey,
  Json,
} from "@/lib/v2/contracts";
import {
  scoreRac,
  validatePublish,
  mortgage,
  financialIndicators,
  monthDate,
} from "@/lib/v2/calculations";
import racSource from "@/lib/v2/rac-source.json";
import { milestoneInput, planMilestones } from "@/lib/v2/milestone-plan";
import {
  isCheckPackage,
  packageCatalog,
  packageRequiredFields,
  packageTokens,
  planUpgrade,
  upgradeOptions,
  upgradePricingProvisional,
  usageByPackage,
  leadTokens,
  validatePackageFields,
  validateAll,
  packagesFor,
  hasKyb,
  tokenErrorMessage,
  type LedgerRow,
} from "@/lib/v4/check-packages";
import { queueRow, queueSummary, sortQueue, riskBands, riskBandsProvisional, scoringEntries, employmentMix, alertList } from "@/lib/v4/bank-queue";
import { activeConsent, programRow } from "@/lib/v4/program-summary";
import { isInternal } from "@/lib/v2/portal";
import { dashboard, periods } from "@/lib/v4/admin-dashboard";
import { priorities } from "@/lib/v4/agent/insights";
import { resolvePolicies, wibDate } from "@/lib/v4/agent/policy";
import { SupabaseStore } from "@/lib/v4/agent/supabase-store";
import { workerCall } from "@/lib/v4/agent/worker-client";
import { earlyWarnings } from "@/lib/v4/bank-views";
/** Akun token organisasi, atau null bila organisasi tidak memakai token. */
async function tokenAccount(c: Context) {
  const { data, error } = await c.db
    .from("token_accounts")
    .select("label,quota")
    .eq("organization_id", c.org)
    .maybeSingle();
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code || "")) return null;
    throw new HttpError(503, "Akun token gagal dimuat.");
  }
  return data as { label: string; quota: number } | null;
}
function readPackageFields(cipher: unknown): Record<string, unknown> {
  if (typeof cipher !== "string" || !cipher) return {};
  try {
    const v = decrypt(cipher);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
import { advanceClient, advanceConfigFromEnv, liveOrSample, liveReady, VendorUncertainError, VendorConfigError } from "@/lib/v4/vendor/advance";
import { normalizePhone, validNik } from "@/lib/v4/vendor/multiplatform";
import { serviceViews } from "@/lib/v4/vendor/services";
import { supportedPhone, pointHash, runAddressVerification, addressOutcome, dummyAddress, bandVerdict } from "@/lib/v4/vendor/address";
import { phoneHash, runTruePhone, dummyTruePhone, phoneOutcome, summarizePhone } from "@/lib/v4/vendor/phone";
import { geocode } from "@/lib/v4/geocode";
import { COMPANY_PATH, COMPANY_URL, COMPANY_RESULT_PATH, buildCompanyPayload, mapEnhancedCheck, companyHash, companyOutcome, dummyCompany, summarizeCompany } from "@/lib/v4/vendor/company";
/** Bahan layanan verifikasi untuk satu lead: NIK terkonfirmasi (bukan OCR mentah), nomor HP, cek alamat, status token. */
async function vendorContext(c: Context, id: string) {
  const l = await lead(c, id);
  const identityConfirmed = ["ocr_confirmed", "bi_completed", "published"].includes(l.intake_status || "");
  const detail = (await latestSnapshot(c, id, "detail"))?.value as any;
  // Demo/cepat: NIK dari hasil OCR KTP dipakai walau belum dikonfirmasi petugas (tidak perlu langkah konfirmasi tambahan).
  let nik: string | null = validNik(detail?.id_card_extract?.nik) ? detail.id_card_extract.nik : null;
  if (!nik) {
    const ocr = (await latestSnapshot(c, id, "ocr"))?.value as any;
    const run = (Array.isArray(ocr) ? ocr : []).find((r: any) => ["borrower", "ktp"].includes(r?.scope));
    if (validNik(run?.extracted_fields?.nik)) nik = run.extracted_fields.nik;
  }
  const { data: j } = await c.db.from("v4_journeys").select("ciphertext").eq("organization_id", c.org).eq("lead_id", id).maybeSingle();
  let state: State | null = null;
  try { state = j ? (decrypt(j.ciphertext) as State) : null; } catch {}
  const e = state ? initialEnrichmentFor(state) : null;
  const account = await tokenAccount(c);
  const { data: charged } = account ? await c.db.rpc("token_lead_charged", { p_org: c.org, p_lead: id }) : { data: true };
  const { data: checks } = await c.db.from("vendor_checks").select("kind,status,vendor_code,pricing,summary,mode,superseded,created_at,updated_at").eq("organization_id", c.org).eq("lead_id", id).order("created_at", { ascending: false }).limit(50);
  const pt = (v: any) => (v && Number.isFinite(v.lat) && Number.isFinite(v.lng) ? { lat: v.lat as number, lng: v.lng as number } : null);
  return { l, nik, identityOk: !!nik, employer: ((e?.borrower as any)?.employer as string | undefined) || null, officeAddress: ((e?.borrower as any)?.address as string | undefined) || null, phone: (e?.borrower.phone as string | undefined) || null, addressCheck: (e?.borrower.address_check as any) || null, homePoint: pt((e?.borrower as any)?.home_point), officePoint: pt((e?.borrower as any)?.office_point), identityConfirmed, charged: !!charged, checks: checks || [], unmetered: !account };
}
/** Ubah galat fungsi token di database menjadi HttpError berbahasa Indonesia. */
function tokenFailure(error: { message?: string } | null): never {
  const msg = tokenErrorMessage(error?.message || "");
  throw new HttpError(msg?.startsWith("Saldo") ? 402 : msg ? 409 : 500, msg || "Potongan token gagal. Tidak ada token yang terpotong.");
}
export const runtime = "nodejs";
const tables = [
  "projects",
  "leads",
  "tasks",
  "lead_profiles",
  "bi_check_runs",
  "scoring_versions",
  "scoring_results",
  "saving_plans",
  "saving_transactions",
  "saving_milestones",
  "debt_recovery_plans",
  "debt_payments",
  "rent_to_own_contracts",
  "rent_payment_schedules",
  "rent_payments",
  "mortgage_simulations",
  "activities",
  "reminders",
  "v2_approval_requests",
  "ai_tool_executions",
  "v2_documents",
  "v2_audit_logs",
  "dbr_snapshots",
] as const;
type Table = (typeof tables)[number];
function fail(error: unknown) {
  const status =
    error instanceof SkorPintarAuthError ? 503 : error instanceof HttpError
      ? error.status
      : error instanceof ProviderError
        ? 502
        : error instanceof z.ZodError
          ? 422
          : 400;
  return NextResponse.json(
    {
      error:
        error instanceof z.ZodError
          ? error.issues
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .join("; ")
          : error instanceof Error
            ? error.message
            : "Permintaan gagal.",
    },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
function ok(data: unknown) {
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
export async function GET(req: Request) {
  try {
    const c = await context(req),
      q = new URL(req.url).searchParams,
      resource = q.get("resource") || "workspace";
    if (resource === "workspace") {
      const { data: org } = await c.db
        .from("organizations")
        .select("name")
        .eq("id", c.org)
        .single();
      return ok({
        organization_id: c.org,
        organization_name: org?.name,
        role: c.role,
        user_id: c.user,
      });
    }
    if (resource === "connection-auth-status") { admin(c);return ok(await (await connector(c)).authDiagnostics()); }
    if (resource === "connection") {
      admin(c);
      const own = await loadOrgCredentials(c.db, c.org);
      if (own) return ok({ connection: { origin: own.origin, source: "organization" }, credential_configured: true });
      const environment = environmentConnection(c);
      if (environment)
        return ok({ connection: environment, credential_configured: true });
      const { data } = await c.db
        .from("skorpintar_connections")
        .select("id,origin,rotated_at")
        .eq("organization_id", c.org)
        .maybeSingle();
      return ok({ connection: data, credential_configured: !!data });
    }
    if (resource === "intake-options") {
      write(c);
      const profile = await (await connector(c)).profile();
      const data = z
        .object({ company_id: z.string(), project_ids: z.array(z.string()) })
        .parse(profile.data);
      return ok({ company_id: data.company_id, project_ids: data.project_ids });
    }
    if (resource === "provider-mapping") {
      const external = z.string().min(1).max(200).parse(q.get("external_id"));
      const { data, error } = await c.db
        .from("leads")
        .select("id")
        .eq("organization_id", c.org)
        .eq("external_id", external)
        .maybeSingle();
      if (error) throw new HttpError(503, "Mapping lead gagal dimuat");
      return ok({ id: data?.id || null, role: c.role });
    }
    if (resource === "provider-leads") {
      const page = z.coerce
        .number()
        .int()
        .min(1)
        .parse(q.get("page") || 1);
      const result = await (
        await connector(c)
      ).leadPage(page, q.get("bi") === "true");
      const ids = (Array.isArray(result.data) ? result.data : []).map(
        (r: any) => String(r.lead_id),
      );
      if (!ids.length) return ok((await sharedProvider(c)) ? { ...result, data: [] } : result);
      const { data: local, error } = await c.db
        .from("leads")
        .select("id,external_id,intake_status")
        .eq("organization_id", c.org)
        .in("external_id", ids);
      if (error) throw new HttpError(503, "Status internal lead gagal dimuat");
      const { data: journeys, error: stateError } = local?.length
        ? await c.db
            .from("v4_journeys")
            .select("lead_id,ciphertext")
            .eq("organization_id", c.org)
            .in(
              "lead_id",
              local.map((l) => l.id),
            )
        : { data: [], error: null };
      if (stateError)
        throw new HttpError(503, "Kelengkapan internal gagal dimuat");
      // Organisasi yang menumpang akun SkorPintar hanya melihat lead yang ia buat sendiri.
      const shared = await sharedProvider(c);
      const visible = (Array.isArray(result.data) ? result.data : []).filter(
        (r: any) => !shared || local?.some((l) => l.external_id === String(r.lead_id)),
      );
      return ok({
        ...result,
        ...(shared ? { shared_scope: true } : {}),
        data: visible.map((r: any) => {
          const l = local?.find((l) => l.external_id === String(r.lead_id));
          const row = journeys?.find((j) => j.lead_id === l?.id),
            s = row ? (decrypt(row.ciphertext) as State) : emptyState();
          const complete = completeness(initialEnrichment(s));
          return {
            ...r,
            internal: {
              id: l?.id,
              completeness: complete.percent,
              rac: s.scores.at(-1)?.score ?? null,
              scored: s.scores.length > 0,
              intake_status: l?.intake_status ?? null,
                rac_ready:s.model_status==='published'&&s.scores.at(-1)?.data_coverage===100,
              program: s.programs
                .map((p) => p.kind + ":" + p.status)
                .join(", "),
              next_action:
                complete.percent < 100
                  ? "Lengkapi data"
                  : s.scores.at(-1)?.score == null
                    ? "Tinjau RAC"
                    : !s.programs.length
                      ? "Simulasi program"
                      : "Lihat progres",
            },
          };
        }),
      });
    }
    if (resource === "provider-lead-detail") {
      const externalId = z.string().min(1).max(200).parse(q.get("external_id"));
      if (await sharedProvider(c)) await ownedExternal(c, externalId);
      const provider = await connector(c);
      const detail = await provider.detail(externalId);
      const party = partySchema.parse(q.get("subject_type") || "borrower");
      if (party === "co_borrower") {
        const { data, error } = await c.db
          .from("leads")
          .select("id")
          .eq("organization_id", c.org)
          .eq("external_id", externalId)
          .maybeSingle();
        if (error) throw new HttpError(503, "Mapping gagal dimuat");
        if (!data)
          throw new HttpError(
            422,
            "Hubungkan lead dan lengkapi persetujuan pasangan dahulu",
          );
        await spouseCreditAccess(c, data.id);
      }
      const credits = await provider.credits(externalId, party);
      const dbr = await provider.dbr(externalId);
      await audit(c, "provider:detail-read");
      return ok({ lead: detail.data.lead, credits, dbr: dbr.data });
    }
    if (resource === "rac-template") return ok(racSource);
    if (resource === "snapshot") {
      const id = z.uuid().parse(q.get("lead_id"));
      await lead(c, id);
      const kind = z
        .enum([
          "detail",
          "ocr",
          "credits-borrower",
          "credits-co_borrower",
          "dbr",
        ])
        .parse(q.get("kind"));
      if (kind === "credits-co_borrower") await spouseCreditAccess(c, id);
      const s = await latestSnapshot(c, id, kind);
      await audit(c, `snapshot:read:${kind}`, id);
      return ok(s);
    }
    if (resource === "consents") {
      const id = z.uuid().parse(q.get("lead_id"));
      await lead(c, id);
      const { data, error } = await c.db
        .from("customer_consents")
        .select(
          "id,subject_type,version,method,expires_at,revoked_at,created_at,evidence_path",
        )
        .eq("organization_id", c.org)
        .eq("lead_id", id);
      if (error) throw new Error("Persetujuan gagal dimuat.");
      return ok({ rows: data });
    }
    if (resource === "geocode") {
      // Proksi pencarian alamat OpenStreetMap (Nominatim). Hanya pengguna terautentikasi; dibatasi 1 permintaan/detik.
      write(c);
      const qtext = z.string().min(5).max(300).parse(q.get("q"));
      return ok({ hits: await geocode(qtext), attribution: "© OpenStreetMap contributors" });
    }
    if (resource === "vendor-checks") {
      // Status layanan verifikasi untuk satu lead. NIK dan nomor HP tidak pernah dikirim ke browser.
      const id = z.uuid().parse(q.get("lead_id"));
      const v = await vendorContext(c, id);
      const cfg = advanceConfigFromEnv();
      // Diagnosis konfigurasi tanpa nilai: hanya apakah tiap syarat terpenuhi.
      const config = { mode_live: cfg.mode === "live", access_key_set: !!cfg.accessKey, secret_key_set: !!cfg.secretKey };
      const pkgs = packagesFor(v.l.check_package, v.unmetered);
      const kyb = hasKyb(pkgs);
      const own = readPackageFields(v.l.package_fields_cipher);
      return ok({ services: serviceViews({ checks: v.checks as any, phone: v.phone, addressCheck: v.addressCheck, charged: true, identityConfirmed: !!v.nik, kyb, kybReady: kyb && validateAll(pkgs, own).complete && !!(own.company_name || v.employer) }), mode: liveReady(cfg) ? "live" : "dummy", config });
    }
    if (resource === "bank-rules") {
      // Aturan kelayakan mitra bank (partner_banks.eligibility_rules), mis. batas DTI/DBR.
      const { data, error } = await c.db.from("partner_banks").select("name,eligibility_rules").eq("organization_id", c.org).order("created_at").limit(1).maybeSingle();
      if (error) throw new HttpError(503, "Aturan bank gagal dimuat.");
      return ok({ bank: data?.name || null, rules: data?.eligibility_rules || null });
    }
    if (resource === "bank-queue" || resource === "admin-dashboard") {
      if (resource === "admin-dashboard" && !isInternal(c.role)) throw new HttpError(403, "Dashboard ini hanya untuk admin SiapKPR.");
      // Antrean bank: baris dihitung dari data nyata (lib/v4/bank-queue.ts). Juga dipakai untuk lencana sidebar.
      const all = async (table: string, columns: string, extra?: (q: any) => any) => {
        const out: any[] = [];
        for (let from = 0; ; from += 500) {
          let q = c.db.from(table).select(columns).eq("organization_id", c.org).range(from, from + 499);
          if (extra) q = extra(q);
          const { data, error } = await q;
          if (error) throw new HttpError(503, "Antrean gagal dimuat (" + table + ").");
          out.push(...(data || []));
          if (!data || data.length < 500) return out;
        }
      };
      const account = await tokenAccount(c);
      const [leadsData, journeys, credits, projects, ledgerData] = await Promise.all([
        all("leads", "id,name,external_id,intake_status,journey_status,check_package,project_id,assigned_sales,last_checked_at,rac_score,readiness,next_action,created_at,updated_at"),
        all("v4_journeys", "lead_id,ciphertext"),
        all("provider_snapshots", "lead_id,ciphertext,created_at", (q) => q.eq("kind", "credits-borrower").order("created_at", { ascending: false })),
        all("projects", "external_id,name"),
        account ? all("token_ledger", "id,lead_id,package,from_package,amount,balance_after,reason,note,created_at") : Promise.resolve([]),
      ]);
      const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
      const creditFor = new Map<string, any>();
      for (const s of credits) if (!creditFor.has(s.lead_id)) try { creditFor.set(s.lead_id, (decrypt(s.ciphertext) as any)?.visible_summary || null); } catch {}
      const states = new Map<string, State | null>();
      for (const l of leadsData) {
        const j = journeys.find((x: any) => x.lead_id === l.id);
        let state: State | null = null;
        try { state = j ? (decrypt(j.ciphertext) as State) : null; } catch {}
        states.set(l.id, state);
      }
      const rowsOut = sortQueue(
        leadsData.map((l: any) => queueRow({ lead: l, state: states.get(l.id) ?? null, ledger: ledgerData as LedgerRow[], credit: creditFor.get(l.id), projectName: projects.find((p: any) => p.external_id === l.project_id)?.name, metered: !!account }, today)),
      );
      const history = leadsData.flatMap((l: any) => scoringEntries(l, states.get(l.id) ?? null)).sort((a, b) => b.at.localeCompare(a.at));
      const alerts = earlyWarnings(leadsData.map((l: any) => ({ id: l.id, name: l.name, rac_score: l.rac_score, readiness: l.readiness, last_checked_at: l.last_checked_at, next_action: l.next_action, updated_at: l.updated_at })));
      const notes = new Map<string, string[]>([...states.entries()].map(([id, st]) => [id, (st?.notes || []).map((n: any) => String(n.text || ""))]));
      const alertRows = alertList(alerts, rowsOut, notes);
      // Admin SiapKPR: ringkasan program dan status persetujuan cek ulang per lead.
      let programRows: any[] = rowsOut;
      if (isInternal(c.role)) {
        const consents = await all("customer_consents", "lead_id,subject_type,credit_check,revoked_at,expires_at");
        const now = new Date().toISOString();
        programRows = rowsOut.map((r) => ({ ...r, program: programRow(states.get(r.id) ?? null, r, today), consent: activeConsent(consents.filter((x: any) => x.lead_id === r.id), now) }));
      }
      if (resource === "admin-dashboard") {
        const consents = await all("customer_consents", "lead_id,subject_type,credit_check,revoked_at,expires_at");
        const projectName = (id: string) => (projects.find((p: any) => p.external_id === id)?.name as string | undefined) ?? null;
        const customers = programRows.map((r) => ({ id: r.id, name: r.name, project: projectName(leadsData.find((l: any) => l.id === r.id)?.project_id), state: states.get(r.id) ?? null, program: r.program, consents: consents.filter((x: any) => x.lead_id === r.id) }));
        // Data agen WhatsApp boleh belum ada (migrasi atau worker): bagian itu dikosongkan, dashboard tetap tampil.
        const store = new SupabaseStore(c.db, c.org);
        const [agent, worker] = await Promise.all([
          Promise.all([store.proofs(), store.policies(), store.settings(), store.actions(), store.customers()]).catch(() => null),
          workerCall("status"),
        ]);
        const proofs = agent?.[0] ?? [];
        const now = new Date();
        const day = wibDate(now);
        const pending: Record<string, number> = {};
        for (const p of proofs) if (p.status === "perlu_cek") pending[p.lead_id] = (pending[p.lead_id] ?? 0) + 1;
        const todays = proofs.filter((p) => wibDate(new Date(p.received_at)) === day);
        const filter = {
          period: z.enum(periods).catch("30d").parse(q.get("period")),
          project: q.get("project") || undefined,
          program: q.get("program") || undefined,
          q: (q.get("q") || "").slice(0, 100),
        };
        const result = dashboard(customers, proofs, filter, now);
        // priorities() hanya mengembalikan lima teratas, jadi saringan filter diterapkan sebelumnya.
        const shown = new Set(result.leadIds);
        return ok({
          ...result,
          projects: [...new Set(customers.map((x) => x.project).filter(Boolean))].sort(),
          health: {
            priorities: agent && resolvePolicies(agent[1]).daily_priority.active ? priorities(agent[4].filter((x) => shown.has(x.lead_id)), day, { pending }) : null,
            whatsapp: agent && worker.reachable && worker.status ? { state: worker.transport === "mock" ? "mock" : worker.status.state, sentToday: agent[3].filter((a) => a.sent_at && wibDate(new Date(a.sent_at)) === day).length, limit: agent[2].perDay } : null,
            proofs: agent ? { today: todays.length, auto: todays.filter((p) => p.status === "otomatis").length, waiting: proofs.filter((p) => p.status === "perlu_cek").length } : null,
          },
        });
      }
      const balance = account ? ledgerData.reduce((a: number, r: any) => a + r.amount, 0) : null;
      return ok({
        rows: programRows,
        summary: queueSummary(rowsOut),
        history,
        employment: employmentMix([...states.values()]),
        alerts: alertRows.filter((a) => !a.done).length,
        alertList: alertRows,
        risk_provisional: riskBandsProvisional,
        risk_bands: riskBands,
        token: account ? { label: account.label, quota: account.quota, balance, used: usageByPackage(ledgerData as LedgerRow[]).used } : null,
      });
    }
    if (resource === "tokens") {
      // Saldo dan buku besar token organisasi. metered=false: organisasi tidak memakai token.
      const account = await tokenAccount(c);
      if (!account) return ok({ metered: false });
      const [{ data: balance, error: be }, { data: rowsData, error: le }] = await Promise.all([
        c.db.rpc("token_balance", { p_org: c.org }),
        c.db
          .from("token_ledger")
          .select("id,lead_id,package,from_package,amount,balance_after,reason,note,created_at")
          .eq("organization_id", c.org)
          .order("created_at", { ascending: false })
          .limit(500),
      ]);
      if (be || le) throw new HttpError(503, "Buku besar token gagal dimuat. Pastikan migrasi paket sudah diterapkan.");
      const ledger = (rowsData || []) as LedgerRow[];
      const ids = [...new Set(ledger.map((r) => r.lead_id).filter(Boolean))] as string[];
      const names: Record<string, string> = {};
      if (ids.length) {
        const { data } = await c.db.from("leads").select("id,name").eq("organization_id", c.org).in("id", ids);
        for (const l of data || []) names[l.id] = l.name;
      }
      return ok({
        metered: true,
        label: account.label,
        quota: account.quota,
        balance: Number(balance) || 0,
        usage: usageByPackage(ledger),
        rows: ledger.map((r) => ({ ...r, lead_name: r.lead_id ? names[r.lead_id] || null : null })),
        upgrade_provisional: upgradePricingProvisional,
      });
    }
    if (resource === "package") {
      const id = z.uuid().parse(q.get("lead_id"));
      const l = await lead(c, id);
      const account = await tokenAccount(c);
      if (!isCheckPackage(l.check_package) && account) return ok({ metered: true, package: null });
      if (!account) {
        // Tanpa token (admin SiapKPR): paket hanya menandai tipe nasabah dan isian tambahannya. Isian KYB selalu terbuka agar bisa dilengkapi dan diuji.
        const pkgs = packagesFor(l.check_package, true);
        const own = validateAll(pkgs, readPackageFields(l.package_fields_cipher), { partial: true });
        return ok({ metered: false, package: isCheckPackage(l.check_package) ? l.check_package : "kyb", charged: false, balance: 0, lead_tokens: 0, ledger: [], fields: own.values, required: own.required, missing: own.missing, complete: own.complete, upgrades: [], upgrade_provisional: false });
      }
      if (!isCheckPackage(l.check_package)) return ok({ metered: true, package: null });
      const [{ data: balance }, { data: ledger }] = await Promise.all([
        c.db.rpc("token_balance", { p_org: c.org }),
        c.db
          .from("token_ledger")
          .select("id,lead_id,package,from_package,amount,balance_after,reason,created_at")
          .eq("organization_id", c.org)
          .eq("lead_id", id)
          .order("created_at"),
      ]);
      const fields = readPackageFields(l.package_fields_cipher);
      const check = validatePackageFields(l.check_package, fields, { partial: true });
      const { data: charged } = await c.db.rpc("token_lead_charged", { p_org: c.org, p_lead: id });
      return ok({
        metered: true,
        package: l.check_package,
        charged: !!charged,
        balance: Number(balance) || 0,
        lead_tokens: leadTokens((ledger || []) as LedgerRow[], id),
        ledger: ledger || [],
        fields: check.values,
        required: packageRequiredFields(l.check_package),
        missing: check.missing,
        complete: check.complete,
        upgrades: charged ? upgradeOptions(l.check_package) : [],
        upgrade_provisional: upgradePricingProvisional,
      });
    }
    if (!tables.includes(resource as Table))
      throw new HttpError(404, "Resource tidak tersedia.");
    let query = c.db
      .from(resource)
      .select("*", { count: "exact" })
      .eq("organization_id", c.org)
      .order("created_at", { ascending: false });
    const id = q.get("lead_id");
    if (id) {
      z.uuid().parse(id);
      await lead(c, id);
      query =
        resource === "leads" ? query.eq("id", id) : query.eq("lead_id", id);
    }
    const page = Math.max(1, Number(q.get("page") || 1)),
      limit = Math.min(100, Math.max(1, Number(q.get("limit") || 25)));
    if (!Number.isInteger(page) || !Number.isInteger(limit))
      throw new HttpError(422, "Pagination tidak valid.");
    if (resource === "leads") {
      const search = q.get("search");
      if (search)
        query = query.ilike("name", `%${search.replace(/[%_]/g, "")}%`);
      for (const f of [
        "intake_status",
        "program_status",
        "project_id",
        "assigned_sales",
      ])
        if (q.get(f)) query = query.eq(f, q.get(f)!);
    }
    const { data, error, count } = await query.range(
      (page - 1) * limit,
      page * limit - 1,
    );
    if (error)
      throw new HttpError(
        500,
        "Data gagal dimuat. Pastikan migrasi V2 sudah diterapkan.",
      );
    return ok({
      rows: resource === "leads" ? (data || []).map(({ package_fields_cipher: _hidden, ...l }: any) => l) : data,
      total: count,
      page,
      limit,
    });
  } catch (e) {
    return fail(e);
  }
}
async function operation(
  c: Context,
  id: string,
  kind: string,
  key: string,
  fn: () => Promise<unknown>,
) {
  const resource = `${id}:${kind}`;
  const existing = await c.db
    .from("integration_operations")
    .select("*")
    .eq("organization_id", c.org)
    .eq("request_key", key)
    .maybeSingle();
  if (existing.data) {
    if (existing.data.lead_id !== id || existing.data.operation !== kind)
      throw new HttpError(
        409,
        "Kunci permintaan telah dipakai untuk operasi lain.",
      );
    if (existing.data.status === "succeeded")
      return decrypt(existing.data.response_cipher);
    if (existing.data.status !== "failed")
      throw new HttpError(
        409,
        "Permintaan sudah diproses atau hasilnya belum pasti. Rekonsiliasi sebelum pengulangan.",
      );
  }
  const claim =
    existing.data?.status === "failed"
      ? c.db
          .from("integration_operations")
          .update({ status: "running", error_code: null })
          .eq("id", existing.data.id)
          .eq("organization_id", c.org)
          .eq("status", "failed")
      : c.db.from("integration_operations").insert({
          organization_id: c.org,
          lead_id: id,
          operation: kind,
          resource_key: resource,
          request_key: key,
          operator_id: c.user,
        });
  const { data: job, error } = await claim.select().single();
  if (error)
    throw new HttpError(
      409,
      "Operasi yang sama sedang berjalan atau membutuhkan rekonsiliasi.",
    );
  try {
    const result = await fn();
    await update(c, "integration_operations", job.id, {
      status: "succeeded",
      response_cipher: encrypt(result),
    });
    return result;
  } catch (e) {
    await update(c, "integration_operations", job.id, {
      status:
        e instanceof ProviderError
          ? e.uncertain
            ? "uncertain"
            : "failed"
          : e instanceof HttpError && e.status < 500
            ? "failed"
            : "uncertain",
      error_code:
        e instanceof ProviderError ? `HTTP_${e.status}` : "OPERATION_FAILED",
    });
    throw e;
  }
}
/** Pastikan lead SkorPintar ini milik organisasi pemanggil (dipakai saat akun SkorPintar dipakai bersama). */
async function ownedExternal(c: Context, externalId: string) {
  const { data, error } = await c.db
    .from("leads")
    .select("id")
    .eq("organization_id", c.org)
    .eq("external_id", externalId)
    .maybeSingle();
  if (error) throw new HttpError(503, "Mapping lead gagal dimuat");
  if (!data) throw new HttpError(404, "Lead SkorPintar tidak ditemukan di organisasi ini.");
  return data.id as string;
}
async function refresh(c: Context, id: string) {
  const l = await lead(c, id);
  if (!l.external_id)
    throw new HttpError(422, "Draft belum memiliki mapping SkorPintar.");
  const api = await connector(c);
  const r = await api.detail(l.external_id);
  if (r.data.lead.lead_id !== l.external_id)
    throw new HttpError(502, "Respons lead tidak sesuai.");
  await snapshot(c, id, "detail", r.data.lead);
  await update(c, "leads", id, {
    intake_status: r.data.lead.lifecycle_status || l.intake_status,
    next_action: r.data.lead.pipeline?.next_action ?? null,
    ...(r.data.lead.borrower_name ? { name: r.data.lead.borrower_name } : {}),
    ...(r.data.lead.sales_name
      ? { assigned_sales: r.data.lead.sales_name }
      : {}),
  });
  return r.data.lead;
}
async function rows(c: Context, table: string, id: string) {
  const { data, error } = await c.db
    .from(table)
    .select("*")
    .eq("organization_id", c.org)
    .eq("lead_id", id)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Data pendukung gagal dimuat.");
  return data || [];
}
/** Salin lead yang sudah ada di SkorPintar ke SiapKPR (tab "Dari SkorPintar" dan pencarian NIK ganda). */
async function importProviderLead(c: any, externalId: string): Promise<{ id: string; lifecycle_status: string | null }> {
  if (await sharedProvider(c)) await ownedExternal(c, externalId);
  const provider = await connector(c),
    remote = (await provider.detail(externalId)).data.lead;
  const profile = z
    .object({ company_id: z.string(), project_ids: z.array(z.string()) })
    .parse((await provider.profile()).data);
  const project =
    typeof remote.project_id === "string" ? remote.project_id : null;
  if (
    (project && !profile.project_ids.includes(project)) ||
    (remote.company_id && remote.company_id !== profile.company_id)
  )
    throw new HttpError(403, "Lead di luar akses organisasi provider");
  const date = remote.last_bi_checked_at || remote.last_checked_at;
  const { data: id, error } = await c.db.rpc("v42_import_lead", {
    p_org: c.org,
    p_user: c.user,
    p_external: externalId,
    p_data: {
      name: remote.borrower_name || null,
      project_id: project,
      company_id: profile.company_id,
      intake_status: remote.lifecycle_status || null,
      assigned_sales: remote.sales_name || null,
      next_action: remote.pipeline?.next_action || null,
      last_checked_at:
        typeof date === "string" && Number.isFinite(Date.parse(date))
          ? date
          : null,
    },
  });
  if (error || !id)
    throw new HttpError(
      503,
      "Impor lead gagal (" +
        (error?.code || "unknown") +
        "). Periksa migrasi V4.2 dan izin database.",
    );
  await snapshot(c, id, "detail", remote);
  // Tahap kelengkapan hanya ada di detail; daftar provider cuma memuat status pipeline.
  return { id, lifecycle_status: remote.lifecycle_status || null };
}

export async function POST(req: Request) {
  try {
    const c = await context(req);
    if (Number(req.headers.get("content-length") || 0) > 12 * 1024 * 1024)
      throw new HttpError(413, "Permintaan terlalu besar.");
    if (req.headers.get("content-type")?.includes("multipart/form-data")) {
      write(c);
      const f = await req.formData(),
        id = z.uuid().parse(f.get("lead_id")),
        file = f.get("file");
      await lead(c, id);
      if (
        !(file instanceof File) ||
        !["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(
          file.type,
        ) ||
        file.size > 10 * 1024 * 1024 ||
        file.size === 0
      )
        throw new HttpError(422, "Gunakan PDF/gambar maksimal 10 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!validFileSignature(bytes, file.type))
        throw new HttpError(422, "Isi berkas tidak sesuai tipe PDF/gambar.");
      const path = `${c.org}/${id}/${crypto.randomUUID()}`;
      const { error } = await c.db.storage
        .from("lead-documents")
        .upload(path, bytes, { contentType: file.type });
      if (error) throw new HttpError(500, "Upload dokumen gagal.");
      try {
        const doc = await insert(c, "v2_documents", {
          lead_id: id,
          path,
          name: file.name.slice(0, 200),
          mime: file.type,
          size: file.size,
          category: String(f.get("category") || "supporting"),
          sha256: createHash("sha256").update(bytes).digest("hex"),
        });
        await audit(c, "document:uploaded", id, doc.id);
        return ok(doc);
      } catch (e) {
        await c.db.storage.from("lead-documents").remove([path]);
        throw e;
      }
    }
    const raw = await req.text();
    if (raw.length > 2 * 1024 * 1024)
      throw new HttpError(413, "Payload JSON terlalu besar.");
    const b = JSON.parse(raw) as Json;
    const action = z.string().parse(b.action);
    if (action !== "document-url") write(c);
    if (action === "connection") {
      admin(c);
      const v = z
        .object({ origin: z.url(), token: z.string().min(10) })
        .parse(b);
      const { SkorPintar } = await import("@/lib/v2/skorpintar");
      new SkorPintar(v.origin, v.token);
      const { error } = await c.db.from("skorpintar_connections").upsert(
        {
          organization_id: c.org,
          origin: v.origin.replace(/\/$/, ""),
          token_cipher: encrypt(v.token),
          rotated_at: new Date().toISOString(),
        },
        { onConflict: "organization_id" },
      );
      if (error) throw new HttpError(500, "Koneksi gagal disimpan.");
      await audit(c, "connection:rotated");
      return ok({ saved: true });
    }
    if (action === "connection-test") {
      admin(c);
      const p = await (await connector(c)).profile();
      await audit(c, "connection:profile-read");
      return ok({ profile: p.data });
    }
    if (action === "project") {
      admin(c);
      const v = z
        .object({
          name: z.string().min(1),
          external_id: z.uuid(),
          company_id: z.uuid(),
        })
        .parse(b);
      return ok(await insert(c, "projects", v));
    }
    if (action === "create-draft") {
      const v = intakeSchema.parse(b);
      const key = z.uuid().parse(b.request_key);
      const previous = await c.db
        .from("integration_operations")
        .select("lead_id,status,response_cipher")
        .eq("organization_id", c.org)
        .eq("request_key", key)
        .maybeSingle();
      if (previous.data) {
        if (previous.data.status === "succeeded")
          return ok(decrypt(previous.data.response_cipher));
        throw new HttpError(
          409,
          "Pembuatan draft pernah dikirim. Periksa daftar draft sebelum mengulang.",
        );
      }
      const api = await connector(c);
      const profile = await api.profile();
      const p = z
        .object({ company_id: z.string(), project_ids: z.array(z.string()) })
        .parse(profile.data);
      if (
        p.company_id !== v.company_id ||
        !p.project_ids.includes(v.project_id)
      )
        throw new HttpError(
          403,
          "Proyek/perusahaan tidak termasuk akses koneksi SkorPintar.",
        );
      // Organisasi bertoken (Bank BTN): paket wajib dipilih di langkah 1. Draf GRATIS; token dipotong saat
      // "Jalankan dan potong N token" di langkah 8 (lihat bi-check).
      const account = await tokenAccount(c);
      const pkg = b.check_package;
      if (account && !isCheckPackage(pkg))
        throw new HttpError(422, "Pilih paket pemeriksaan di langkah 1.");
      const l = await insert(c, "leads", {
        name: v.name,
        project_id: v.project_id,
        company_id: v.company_id,
        ...(isCheckPackage(pkg) ? { check_package: pkg } : {}),
      });
      return ok(
        await operation(c, l.id, "create-draft", key, async () => {
          const r = await api.draft(v.project_id, v.company_id);
          await snapshot(c, l.id, "detail", r.data.lead);
          await update(c, "leads", l.id, {
            external_id: r.data.lead.lead_id,
            intake_status: r.data.lead.lifecycle_status || "draft",
            next_action: r.data.lead.pipeline?.next_action || null,
          });
          return { id: l.id };
        }),
      );
    }
    if (action === "vendor-run") {
      // Jalankan layanan verifikasi tambahan setelah pemeriksaan dijalankan. Berurutan dan tahan gagal; tidak memicu refund paket.
      // Hasil berbayar dipakai ulang kecuali petugas meminta periksa ulang dengan konfirmasi berbayar.
      const v0 = z.object({ lead_id: z.uuid(), force: z.boolean().optional(), confirm_paid: z.boolean().optional(), kinds: z.array(z.enum(["address", "phone", "company"])).min(1).optional() }).parse(b);
      const v = await vendorContext(c, v0.lead_id);
      const results: Record<string, unknown> = {};
      // "Periksa ulang" per kartu hanya menjalankan layanan kartu itu, agar satu klik tidak menagih semua layanan.
      const want = (k: "address" | "phone" | "company") => !v0.kinds || v0.kinds.includes(k);
      // Multiplatform detection dihapus (4 Des 2026): data pengajuan kredit dibaca dari SLIK. Tidak ada panggilan berbayar untuk layanan ini.
      // True Phone Check: kecocokan NIK dengan nomor HP dan usia nomor (pemohon). Hanya SUCCESS yang ditagih.
      if (!want("phone")) { /* tidak diminta */ }
      else if (!v.nik) results.phone = { status: "pending", message: "NIK belum terbaca dari KTP. Unggah KTP di langkah 1." };
      else {
        const phone = normalizePhone(v.phone);
        const consentOk = await consent(c, v0.lead_id, "borrower").then(() => true, () => false);
        if (!consentOk) results.phone = { status: "pending", message: "Persetujuan nasabah tidak berlaku. Catat ulang persetujuan lalu jalankan lagi." };
        else if (!phone) results.phone = { status: "failed", message: "Nomor HP belum diisi atau formatnya tidak valid (cek lokal, tidak ditagih)." };
        else {
          const cfg = advanceConfigFromEnv();
          const live = liveReady(cfg);
          const hash = phoneHash(c.org, v.nik, phone);
          const { data: found } = await c.db.from("vendor_checks").select("id,status,mode").eq("organization_id", c.org).eq("lead_id", v0.lead_id).eq("kind", "phone").eq("input_hash", hash).eq("superseded", false).in("status", ["running", "success", "no_record", "uncertain"]).maybeSingle();
          const staleSample = live && found && found.mode !== "live" && found.status !== "running";
          if (staleSample) await c.db.from("vendor_checks").update({ superseded: true }).eq("id", found.id).eq("organization_id", c.org);
          const active = staleSample ? null : found;
          if (active && !(v0.force && v0.confirm_paid && active.status !== "running")) results.phone = { status: active.status, reused: true, message: active.status === "uncertain" ? "Hasil sebelumnya belum pasti. Rekonsiliasi dulu." : "Memakai hasil tersimpan (tidak ditagih lagi)." };
          else {
            if (active) await c.db.from("vendor_checks").update({ superseded: true }).eq("id", active.id).eq("organization_id", c.org);
            const { data: claim, error: ce } = await c.db.from("vendor_checks").insert({ organization_id: c.org, lead_id: v0.lead_id, kind: "phone", status: "running", input_hash: hash, mode: live ? "live" : "dummy", created_by: c.user }).select("id").single();
            if (ce || !claim) results.phone = { status: "running", message: "Pemeriksaan yang sama sedang berjalan." };
            else {
              try {
                const { res, fell, liveRes } = await liveOrSample(live, () => runTruePhone(advanceClient(), v.nik!, phone), (r) => { const x = phoneOutcome(r); return x.status === "failed" ? x.message : null; }, () => dummyTruePhone(v.nik!, phone));
                const o = phoneOutcome(res);
                await c.db.from("vendor_checks").update({ mode: live && !fell ? "live" : "dummy", status: o.status, vendor_code: res.code, transaction_id: res.transactionId, pricing: res.pricing, summary: o.status === "failed" ? { message: o.message, retry_after: res.retryAfter } : { ...summarizePhone(o.status === "success" ? res.data : null), noRecord: o.status === "no_record", sample: !live || !!fell, fallback_reason: fell, live_transaction_id: liveRes?.transactionId ?? null, live_code: liveRes?.code ?? null } }).eq("id", claim.id);
                results.phone = { status: o.status, message: o.message, sample: !live || !!fell };
                await audit(c, `vendor:phone:${o.status}:${res.pricing || "-"}`, v0.lead_id, claim.id);
              } catch (e) {
                const uncertain = e instanceof VendorUncertainError;
                await c.db.from("vendor_checks").update({ status: uncertain ? "uncertain" : "failed", summary: { message: e instanceof VendorConfigError || uncertain ? e.message : "Pemeriksaan gagal." } }).eq("id", claim.id);
                results.phone = { status: uncertain ? "uncertain" : "failed", message: e instanceof Error ? e.message : "Pemeriksaan gagal." };
                await audit(c, `vendor:phone:${uncertain ? "uncertain" : "failed"}`, v0.lead_id, claim.id);
              }
            }
          }
        }
      }
      // Validasi perusahaan (KYB): hanya paket yang memuat KYB. NIB, NPWP badan, dan nama usaha dari profil dikirim ke layanan bisnis.
      if (want("company")) {
        const pkgs = packagesFor(v.l.check_package, v.unmetered);
        const kybFields = hasKyb(pkgs) ? validateAll(pkgs, readPackageFields(v.l.package_fields_cipher)) : null;
        if (!kybFields) results.company = { status: "not_in_package", message: "Paket ini tidak memuat KYB." };
        else if (!kybFields.complete) results.company = { status: "pending", message: "Isian KYB belum lengkap (NIB, nomor akta, NPWP badan)." };
        else if (!String(kybFields.values.company_name || v.employer || "").trim()) results.company = { status: "pending", message: "Isi Nama badan usaha di isian KYB (atau Nama perusahaan / usaha di langkah 4)." };
        else {
          const cfg = advanceConfigFromEnv();
          const live = liveReady(cfg);
          const input = { companyName: String(kybFields.values.company_name || v.employer).trim(), nib: String(kybFields.values.nib), npwp: kybFields.values.npwp_badan ? String(kybFields.values.npwp_badan) : null, address: kybFields.values.company_address ? String(kybFields.values.company_address) : v.officeAddress, established: kybFields.values.company_established ? String(kybFields.values.company_established) : null, legalType: kybFields.values.company_legal_type ? String(kybFields.values.company_legal_type) : null };
          const hash = companyHash(c.org, input);
          const { data: found } = await c.db.from("vendor_checks").select("id,status,mode,vendor_code,transaction_id").eq("organization_id", c.org).eq("lead_id", v0.lead_id).eq("kind", "company").eq("input_hash", hash).eq("superseded", false).in("status", ["running", "success", "no_record", "uncertain"]).maybeSingle();
          // Ambil hasil KYB yang belum selesai (IN_PROGRESS): GET checks/{id}, bukan panggilan berbayar baru.
          const pollCompany = async (id: string, tries: number) => {
            let last: { httpStatus: number; json: any } | null = null;
            for (let i = 0; i < tries; i++) {
              if (i > 0 || tries > 1) await new Promise((rr) => setTimeout(rr, 3000));
              const r = await advanceClient().business(COMPANY_RESULT_PATH + encodeURIComponent(id), null, "GET");
              last = { ...r, json: mapEnhancedCheck(r.json) };
              if (!(last.json?.details?.inProgress)) break;
            }
            return last!;
          };
          const storeCompany = async (rowId: string, res: { httpStatus: number; json: any }, live: boolean, fell: string | null, liveRes: { json: any } | null) => {
            const o = companyOutcome(res);
            const vendorCode = res.json?.details?.inProgress ? "IN_PROGRESS" : String(res.json?.status || res.json?.error?.type || res.httpStatus);
            await c.db.from("vendor_checks").update({ mode: live && !fell ? "live" : "dummy", status: o.status === "pending" ? "running" : o.status, vendor_code: vendorCode, transaction_id: res.json?.applicationId ? String(res.json.applicationId).slice(0, 80) : null, pricing: null, summary: o.status === "failed" ? { message: o.message } : { ...summarizeCompany(res.json), sample: !live || !!fell, fallback_reason: fell, live_request_id: liveRes?.json?.requestId ?? null, live_error: liveRes?.json?.error?.type ?? null } }).eq("id", rowId);
            const message = fell ? `${o.message} Ini DATA CONTOH: layanan live gagal (${String(fell).slice(0, 160)}).` : !live ? `${o.message} Ini DATA CONTOH (mode contoh, bukan hasil registri).` : o.status === "success" ? `${o.message} Rincian hasil registri tampil di kartu ini.` : o.message;
            return { o, message };
          };
          const staleSample = live && found && found.mode !== "live" && found.status !== "running";
          if (staleSample) await c.db.from("vendor_checks").update({ superseded: true }).eq("id", found.id).eq("organization_id", c.org);
          const active = staleSample ? null : found;
          if (active && active.status === "running" && active.vendor_code === "IN_PROGRESS" && active.transaction_id && active.mode === "live" && live) {
            try {
              const res = await pollCompany(active.transaction_id, 1);
              const { o, message } = await storeCompany(active.id, res, true, null, res);
              results.company = { status: o.status === "pending" ? "running" : o.status, message, sample: false };
              if (o.status !== "pending") await audit(c, `vendor:company:${o.status}`, v0.lead_id, active.id);
            } catch (e) {
              results.company = { status: "running", message: "Hasil registri belum bisa diambil. Coba lagi beberapa saat lagi (tanpa biaya tambahan)." };
            }
          } else if (active && !(v0.force && v0.confirm_paid && active.status !== "running")) results.company = { status: active.status, reused: true, message: "Memakai hasil tersimpan (tidak dipanggil lagi)." };
          else {
            if (active) await c.db.from("vendor_checks").update({ superseded: true }).eq("id", active.id).eq("organization_id", c.org);
            const { data: claim, error: ce } = await c.db.from("vendor_checks").insert({ organization_id: c.org, lead_id: v0.lead_id, kind: "company", status: "running", input_hash: hash, mode: live ? "live" : "dummy", created_by: c.user }).select("id").single();
            if (ce || !claim) results.company = { status: "running", message: "Pemeriksaan yang sama sedang berjalan." };
            else {
              try {
                const kybUrl = process.env.ADVANCE_KYB_API_BASE?.trim() ? COMPANY_PATH : COMPANY_URL;
                // Mode live: hasil HARUS dari layanan. Tidak ada cadangan data contoh; galat tampil apa adanya. Mode contoh (ADVANCE_MODE=dummy) tetap bertanda data contoh.
                const callLive = async () => {
                  let r = await advanceClient().business(kybUrl, buildCompanyPayload(input, true));
                  for (let tryNo = 0; (r.httpStatus === 429 || r.json?.error?.type === "service_busy") && tryNo < 2; tryNo++) {
                    await new Promise((rr) => setTimeout(rr, 2500 * (tryNo + 1)));
                    r = await advanceClient().business(kybUrl, buildCompanyPayload(input, true));
                  }
                  const m = { ...r, json: mapEnhancedCheck(r.json) };
                  // Hasil asinkron: tunggu sebentar lewat GET checks/{id} (maks. ~9 detik), sisanya diambil saat tombol ditekan lagi.
                  return m.json?.details?.inProgress && m.json?.applicationId ? await pollCompany(m.json.applicationId, 3) : m;
                };
                const res = live ? await callLive() : dummyCompany(input);
                const fell: string | null = null, liveRes = live ? res : null;
                const { o, message } = await storeCompany(claim.id, res, live, fell, liveRes);
                results.company = { status: o.status === "pending" ? "running" : o.status, message, sample: !live || !!fell };
                if (o.status !== "pending") await audit(c, `vendor:company:${o.status}`, v0.lead_id, claim.id);
              } catch (e) {
                const uncertain = e instanceof VendorUncertainError;
                await c.db.from("vendor_checks").update({ status: uncertain ? "uncertain" : "failed", summary: { message: e instanceof VendorConfigError || uncertain ? e.message : "Pemeriksaan gagal." } }).eq("id", claim.id);
                results.company = { status: uncertain ? "uncertain" : "failed", message: e instanceof Error ? e.message : "Pemeriksaan gagal." };
                await audit(c, `vendor:company:${uncertain ? "uncertain" : "failed"}`, v0.lead_id, claim.id);
              }
            }
          }
        }
      }
      // Verifikasi alamat: nomor HP + titik peta rumah dan kantor (dua panggilan). Tidak mengubah skor RAC.
      if (want("address")) {
        const phone = normalizePhone(v.phone);
        const points = ([["home", v.homePoint], ["office", v.officePoint]] as const).filter(([, p]) => p) as [string, { lat: number; lng: number }][];
        if (!phone || !supportedPhone(phone)) results.address = { status: "failed", message: "Nomor HP kosong atau operatornya belum didukung (cek lokal, tidak ditagih)." };
        else if (!points.length) results.address = { status: "pending", message: "Titik peta rumah atau kantor belum dipilih." };
        else {
          const cfg = advanceConfigFromEnv();
          const live = liveReady(cfg);
          const hash = pointHash(c.org, phone, { lat: points.reduce((a, [, p]) => a + p.lat, 0), lng: points.reduce((a, [, p]) => a + p.lng, 0) }) + ":" + points.map(([k]) => k).join(",");
          const { data: found } = await c.db.from("vendor_checks").select("id,status,mode").eq("organization_id", c.org).eq("lead_id", v0.lead_id).eq("kind", "address").eq("input_hash", hash).eq("superseded", false).in("status", ["running", "success", "no_record", "uncertain"]).maybeSingle();
          // Hasil contoh (dummy) tidak dipakai ulang setelah mode live aktif: ditandai usang lalu diperiksa live.
          const staleSample = live && found && found.mode !== "live" && found.status !== "running";
          if (staleSample) await c.db.from("vendor_checks").update({ superseded: true }).eq("id", found.id).eq("organization_id", c.org);
          const active = staleSample ? null : found;
          if (active && !(v0.force && v0.confirm_paid && active.status !== "running")) results.address = { status: active.status, reused: true, message: "Memakai hasil tersimpan (tidak ditagih lagi)." };
          else {
            if (active) await c.db.from("vendor_checks").update({ superseded: true }).eq("id", active.id).eq("organization_id", c.org);
            const { data: claim, error: ce } = await c.db.from("vendor_checks").insert({ organization_id: c.org, lead_id: v0.lead_id, kind: "address", status: "running", input_hash: hash, mode: live ? "live" : "dummy", created_by: c.user }).select("id").single();
            if (ce || !claim) results.address = { status: "running", message: "Pemeriksaan yang sama sedang berjalan." };
            else {
              const summary: Record<string, unknown> = { sample: !live };
              let uncertain = false, anyOk = false, pay = false, lastCode = "", lastTrx: string | null = null, fellAny: string | null = null;
              for (const [k, p] of points) {
                try {
                  const { res, fell, liveRes } = await liveOrSample(live, async () => {
                    let r = await runAddressVerification(advanceClient(), phone, p);
                    // Layanan sibuk (gratis): coba lagi sampai 2 kali dengan jeda singkat sebelum menyerah.
                    for (let tryNo = 0; ["RETRY_LATER", "SERVICE_BUSY"].includes(r.code) && tryNo < 2; tryNo++) {
                      await new Promise((rr) => setTimeout(rr, 2500 * (tryNo + 1)));
                      r = await runAddressVerification(advanceClient(), phone, p);
                    }
                    return r;
                  }, (r) => { const x = addressOutcome(r); return x.status === "failed" ? x.message : null; }, () => dummyAddress(phone, p));
                  if (fell) fellAny = fell;
                  const o = addressOutcome(res);
                  summary[k] = { status: o.status, band: o.band, verdict: bandVerdict(o.band), message: o.message, ...(liveRes ? { live_transaction_id: liveRes.transactionId, live_code: liveRes.code } : {}) };
                  anyOk ||= o.status !== "failed";
                  pay ||= res.pricing === "PAY";
                  lastCode = (liveRes || res).code;
                  lastTrx = (liveRes || res).transactionId;
                } catch (e) {
                  uncertain ||= e instanceof VendorUncertainError;
                  summary[k] = { status: e instanceof VendorUncertainError ? "uncertain" : "failed", message: e instanceof Error ? e.message : "Gagal." };
                }
              }
              const status = uncertain ? "uncertain" : anyOk ? "success" : "failed";
              if (fellAny) { summary.sample = true; summary.fallback_reason = fellAny; }
              await c.db.from("vendor_checks").update({ mode: live && !fellAny ? "live" : "dummy", status, vendor_code: lastCode || null, transaction_id: lastTrx, pricing: pay ? "PAY" : "FREE", summary }).eq("id", claim.id);
              const pointMsgs = [...new Set(points.map(([k]) => (summary[k] as any)?.message).filter(Boolean))];
              results.address = { status, summary, message: status === "success" ? (pointMsgs.join(" ") || "Selesai.") : pointMsgs.join(" ") || "Verifikasi alamat gagal." };
              await audit(c, `vendor:address:${status}`, v0.lead_id, claim.id);
            }
          }
        }
      }
      return ok({ results });
    }
    if (action === "package-set") {
      // Ganti paket selama draf belum dijalankan (belum ada potongan token aktif). Gratis.
      const v = z.object({ lead_id: z.uuid(), package: z.string() }).parse(b);
      if (!isCheckPackage(v.package)) throw new HttpError(422, "Paket tidak dikenal.");
      await lead(c, v.lead_id);
      const { data: charged, error } = (await tokenAccount(c)) ? await c.db.rpc("token_lead_charged", { p_org: c.org, p_lead: v.lead_id }) : { data: false, error: null };
      if (error) throw new HttpError(503, "Status token lead gagal dibaca.");
      if (charged) throw new HttpError(409, "Pengajuan sudah dijalankan. Gunakan Naik paket di detail lead.");
      await update(c, "leads", v.lead_id, { check_package: v.package });
      await audit(c, `package:set:${v.package}`, v.lead_id);
      return ok({ package: v.package, tokens: packageTokens(v.package) });
    }
    if (action === "package-upgrade") {
      // Naik paket: server membaca paket dan saldo sekarang, menghitung selisih, lalu memotong secara atomik.
      // SEMENTARA (TODO): aturan selisih menunggu penawaran resmi BTN.
      const v = z
        .object({ lead_id: z.uuid(), to: z.string(), request_key: z.uuid() })
        .parse(b);
      if (!isCheckPackage(v.to)) throw new HttpError(422, "Paket tujuan tidak dikenal.");
      if (!(await tokenAccount(c))) throw new HttpError(409, "Organisasi ini tidak memakai token.");
      const l = await lead(c, v.lead_id);
      if (!isCheckPackage(l.check_package))
        throw new HttpError(409, "Lead ini belum punya paket pemeriksaan.");
      const { data: balance, error: be } = await c.db.rpc("token_balance", { p_org: c.org });
      if (be) throw new HttpError(503, "Saldo token gagal dibaca.");
      const plan = planUpgrade(Number(balance) || 0, l.check_package, v.to);
      if (!plan.ok) throw new HttpError("shortBy" in plan ? 402 : 422, plan.reason);
      const { data, error } = await c.db.rpc("token_upgrade_package", {
        p_org: c.org,
        p_actor: c.user,
        p_request: v.request_key,
        p_lead: v.lead_id,
        p_from: l.check_package,
        p_to: v.to,
        p_cost: plan.cost,
      });
      if (error || !data) tokenFailure(error);
      await audit(c, `token:upgrade:${l.check_package}:${v.to}:${plan.cost}`, v.lead_id);
      return ok(data);
    }
    if (action === "package-fields") {
      // Simpan isian tambahan paket. Divalidasi di server sesuai paket lead; isian di luar paket dibuang.
      const v = z.object({ lead_id: z.uuid(), fields: z.record(z.string(), z.unknown()) }).parse(b);
      const l = await lead(c, v.lead_id);
      const pkgs = packagesFor(l.check_package, !(await tokenAccount(c)));
      if (!pkgs.length)
        throw new HttpError(409, "Lead ini belum punya paket pemeriksaan.");
      const merged = { ...readPackageFields(l.package_fields_cipher), ...v.fields };
      const check = validateAll(pkgs, merged, { partial: true });
      if (!check.ok) throw new HttpError(422, Object.values(check.errors).join(" "));
      await update(c, "leads", v.lead_id, { package_fields_cipher: encrypt(check.values) });
      await audit(c, "package:fields-saved", v.lead_id);
      return ok({ fields: check.values, missing: check.missing, complete: check.complete });
    }
    if (action === "scoring-save") {
      admin(c);
      const v = scoringSchema.parse(b);
      return ok(
        await insert(c, "scoring_versions", {
          name: v.name,
          criteria: v.criteria,
          bands: v.bands,
          status: "draft",
        }),
      );
    }
    if (action === "scoring-publish") {
      admin(c);
      const id = z.uuid().parse(b.version_id);
      const { data: v } = await c.db
        .from("scoring_versions")
        .select("*")
        .eq("id", id)
        .eq("organization_id", c.org)
        .single();
      if (!v) throw new HttpError(404, "Versi tidak ditemukan.");
      validatePublish(scoringSchema.parse(v).criteria);
      const { error } = await c.db.rpc("publish_scoring", {
        p_org: c.org,
        p_version: id,
        p_user: c.user,
      });
      if (error) throw new HttpError(409, "Versi gagal dipublikasikan.");
      await audit(c, "scoring:published", undefined, id);
      return ok({ published: true });
    }
    if (action === "sync-leads") {
      admin(c);
      const api = await connector(c);
      const incoming = await api.leads();
      let count = 0;
      for (const raw of incoming) {
        const id = z.string().parse(raw.lead_id);
        const { data: existing } = await c.db
          .from("leads")
          .select("id")
          .eq("organization_id", c.org)
          .eq("external_id", id)
          .maybeSingle();
        const detail = (await api.detail(id)).data.lead;
        if (!existing && (await sharedProvider(c))) continue; // jangan impor lead organisasi lain dari akun bersama
        if (!existing) {
          // Akun SkorPintar dipakai bersama: lead yang sudah dimiliki organisasi lain (misalnya BTN) tidak disalin.
          const { data: other, error: oe } = await c.db.from("leads").select("id").eq("external_id", id).neq("organization_id", c.org).limit(1);
          if (oe) throw new HttpError(503, "Kepemilikan lead gagal diperiksa.");
          if (other?.length) continue;
        }
        if (existing) {
          await snapshot(c, existing.id, "detail", detail);
          await update(c, "leads", existing.id, {
            intake_status: detail.lifecycle_status || "unknown",
            next_action: detail.pipeline?.next_action || null,
          });
          count++;
        } else {
          const p = z
            .object({ project_id: z.string(), company_id: z.string() })
            .safeParse(detail);
          if (!p.success) continue;
          const row = await insert(c, "leads", {
            external_id: id,
            name: detail.borrower_name || "Nama belum tersedia",
            project_id: p.data.project_id,
            company_id: p.data.company_id,
            intake_status: detail.lifecycle_status || "unknown",
            next_action: detail.pipeline?.next_action || null,
          });
          await snapshot(c, row.id, "detail", detail);
          count++;
        }
      }
      await audit(c, "leads:synchronized");
      return ok({
        count,
        total: incoming.length,
        note:
          count < incoming.length
            ? "Sebagian lead belum memiliki project_id/company_id yang terverifikasi dalam respons."
            : null,
      });
    }
    if (action === "import-provider-lead") {
      const externalId = z.string().min(1).max(200).parse(b.external_id);
      return ok(await importProviderLead(c, externalId));
    }
    const id = z.uuid().parse(b.lead_id);
    const l = await lead(c, id);
    if (action === "milestone-plan") {
      const input = milestoneInput.parse(b.input),
        result = planMilestones(input);
      const row = await insert(c, "ai_tool_executions", {
        lead_id: id,
        status: "proposed",
        data: {
          engine: "financial-plan-v1",
          input,
          result,
          source: "operator-reviewed",
          created_by: c.user,
        },
      });
      await audit(c, "milestone:proposed", id, row.id);
      return ok(row);
    }
    if (action === "document-url") {
      await evidence(c, id, z.string().parse(b.path));
      const { data, error } = await c.db.storage
        .from("lead-documents")
        .createSignedUrl(String(b.path), 60);
      if (error) throw new HttpError(500, "Dokumen gagal dibuka.");
      await audit(c, "document:access", id);
      return ok({ url: data.signedUrl });
    }
    if (action === "consent-attestation") {
      const id = z.uuid().parse(b.lead_id);
      await lead(c, id);
      z.literal(true).parse(b.confirmed);
      const party = partySchema.parse(b.subject_type || "borrower");
      const statement =
        "Operator menyatakan persetujuan tertulis konsumen telah diperoleh untuk pemrosesan KTP/OCR dan pemeriksaan riwayat kredit.";
      const record = {
        statement,
        operator_id: c.user,
        subject_type: party,
        recorded_at: new Date().toISOString(),
      };
      const attestation = await snapshot(c, id, "consent-attestation", record);
      const path = `attestation:${attestation.id}`;
      await insert(c, "customer_consents", {
        lead_id: id,
        subject_type: party,
        version: "operator-attestation-v1",
        method: "written_consent_attested",
        identity_cipher: encrypt({ operator_id: c.user }),
        evidence_path: path,
        data_processing: true,
        credit_check: true,
        operator_id: c.user,
        expires_at: new Date(Date.now() + 86400000).toISOString(),
      });
      await audit(c, "consent:operator-attestation", id);
      return ok({ recorded: true });
    }
    if (action === "consent") {
      const v = consentSchema.parse(b);
      if (Date.parse(v.expires_at) <= Date.now())
        throw new HttpError(422, "Masa persetujuan telah berakhir.");
      await evidence(c, id, v.evidence_path);
      const { identity, ...rest } = v;
      const row = await insert(c, "customer_consents", {
        ...rest,
        lead_id: id,
        identity_cipher: encrypt(identity),
        operator_id: c.user,
      });
      await audit(c, "consent:recorded", id, row.id);
      return ok({ id: row.id });
    }
    if (action === "revoke-consent") {
      const cid = z.uuid().parse(b.consent_id);
      const { data } = await c.db
        .from("customer_consents")
        .select("id")
        .eq("id", cid)
        .eq("lead_id", id)
        .eq("organization_id", c.org)
        .single();
      if (!data) throw new HttpError(404, "Persetujuan tidak ditemukan.");
      await update(c, "customer_consents", cid, {
        revoked_at: new Date().toISOString(),
      });
      return ok({ revoked: true });
    }
    if (action === "find-duplicate-lead") {
      // NIK sudah dipakai lead lain (SkorPintar menolak): cari lead SiapKPR dengan NIK yang sama agar proses dilanjutkan di lead itu sebagai rescore.
      const pickRun = (v: any) => (Array.isArray(v) ? v : []).find((r: any) => ["borrower", "ktp"].includes(r?.scope));
      let nik: any = pickRun((await latestSnapshot(c, id, "ocr"))?.value)?.extracted_fields?.nik;
      if (!validNik(nik) && l.external_id) {
        try { const runs = await (await connector(c)).ocrRuns(l.external_id); await snapshot(c, id, "ocr", runs.data.ocr_runs); nik = pickRun(runs.data.ocr_runs)?.extracted_fields?.nik; } catch { /* tanpa NIK tidak bisa dicocokkan */ }
      }
      if (!validNik(nik)) return ok({ lead_id: null });
      const { data: others } = await c.db.from("leads").select("id,intake_status,updated_at").eq("organization_id", c.org).neq("id", id).order("created_at", { ascending: false }).limit(200);
      const rank = (s: string | null) => (s === "published" ? 3 : s === "bi_completed" ? 2 : s === "ocr_confirmed" ? 1 : 0);
      const list = (others || []) as { id: string; intake_status: string | null; updated_at: string }[];
      const matches: typeof list = [];
      for (let i = 0; i < list.length; i += 20) {
        const hit = await Promise.all(list.slice(i, i + 20).map(async (o) => {
          const d = (await latestSnapshot(c, o.id, "detail"))?.value as any;
          const n = validNik(d?.id_card_extract?.nik) ? d.id_card_extract.nik : pickRun((await latestSnapshot(c, o.id, "ocr"))?.value)?.extracted_fields?.nik;
          return n === nik ? o : null;
        }));
        matches.push(...(hit.filter(Boolean) as typeof list));
      }
      // Pilih lead yang paling maju (identitas terkonfirmasi / BI selesai), bukan draf kosong hasil percobaan unggah ulang.
      const best = matches.filter((m) => rank(m.intake_status) > 0).sort((x, y) => rank(y.intake_status) - rank(x.intake_status) || String(y.updated_at).localeCompare(String(x.updated_at)))[0];
      if (best) return ok({ lead_id: best.id });
      // Tidak ada di SiapKPR: lead lama bisa hanya ada di SkorPintar (dibuat langsung di sana atau lewat organisasi lain).
      // Cari calon dari nama OCR di daftar SkorPintar, pastikan NIK sama lewat OCR lead itu, lalu salin ke SiapKPR.
      if (!l.external_id) return ok({ lead_id: null });
      try {
        const provider = await connector(c);
        const name = String(pickRun((await latestSnapshot(c, id, "ocr"))?.value)?.extracted_fields?.full_name ?? "");
        for (let page = 1; page <= 60; page++) {
          const rowsPage = ((await provider.leadPage(page, false)) as any).data;
          const list = Array.isArray(rowsPage) ? rowsPage : [];
          for (const ext of providerNameCandidates(list, name, String(l.external_id))) {
            const runs = await provider.ocrRuns(ext).catch(() => null);
            if (pickRun(runs?.data?.ocr_runs)?.extracted_fields?.nik !== nik) continue;
            const { data: mapped } = await c.db.from("leads").select("id").eq("organization_id", c.org).eq("external_id", ext).maybeSingle();
            const target = mapped?.id ?? (await importProviderLead(c, ext)).id;
            await audit(c, "intake:duplicate-nik-provider", id);
            return ok({ lead_id: target });
          }
          if (list.length < 10) break;
        }
      } catch {
        /* SkorPintar tidak bisa dicari: tampilkan galat asli */
      }
      return ok({ lead_id: null });
    }
    if (action === "refresh") {
      const detail = await refresh(c, id);
      return ok({ detail });
    }
    if (
      [
        "upload-ktp",
        "ocr-retry",
        "ocr-confirm",
        "bi-check",
        "finalize",
        "fetch-results",
        "ocr-runs",
      ].includes(action)
    ) {
      if (!l.external_id)
        throw new HttpError(422, "Mapping lead SkorPintar belum tersedia.");
      const api = await connector(c),
        party = partySchema.parse(b.subject_type || "borrower");
      if (
        ["upload-ktp", "ocr-retry", "ocr-confirm", "bi-check"].includes(action)
      )
        await consent(c, id, party);
      if (action === "ocr-runs") {
        const result = await api.ocrRuns(l.external_id);
        await snapshot(c, id, "ocr", result.data.ocr_runs);
        return ok(result.data);
      }
      if (action === "fetch-results") {
        if (party === "co_borrower") await spouseCreditAccess(c, id);
        const credits = await api.credits(l.external_id, party),
          dbr = await api.dbr(l.external_id);
        await snapshot(c, id, `credits-${party}`, credits);
        await snapshot(c, id, "dbr", dbr.data);
        await insert(c, "dbr_snapshots", {
          lead_id: id,
          status: "synced",
          data: {
            calculated_dbr_percent:
              (dbr.data as Json)?.calculated_dbr_percent ?? null,
          },
        });
        return ok({ credits, dbr: dbr.data });
      }
      const key = z.uuid().parse(b.request_key);
      // Langkah 8 "Jalankan dan potong N token": potong token paket SEKALI sebelum BI Checking debitur.
      // Gagal pasti -> token dikembalikan otomatis (refund di buku besar). Hasil belum pasti -> tidak dikembalikan, perlu rekonsiliasi.
      if (action === "bi-check" && party === "borrower" && isCheckPackage(l.check_package) && (await tokenAccount(c))) {
        const { data: already, error: ce } = await c.db.rpc("token_lead_charged", { p_org: c.org, p_lead: id });
        if (ce) throw new HttpError(503, "Status token lead gagal dibaca.");
        if (!already) {
          const fields = validatePackageFields(l.check_package, readPackageFields(l.package_fields_cipher));
          if (!fields.complete)
            throw new HttpError(422, "Isian paket belum lengkap: " + Object.values(fields.errors).join(" "));
          const { data: charged, error } = await c.db.rpc("token_charge_lead", {
            p_org: c.org,
            p_actor: c.user,
            p_request: z.uuid().parse(b.charge_request_key ?? key),
            p_lead: id,
            p_package: l.check_package,
            p_cost: packageTokens(l.check_package), // harga dari katalog server
          });
          if (error || !charged) tokenFailure(error);
          await audit(c, `token:package:${l.check_package}:${packageTokens(l.check_package)}`, id);
        }
      }
      const refundOnFailure = async (e: unknown) => {
        if (!(action === "bi-check" && party === "borrower" && isCheckPackage(l.check_package))) return;
        // 409 = operasi yang sama sedang berjalan atau perlu rekonsiliasi: jangan kembalikan token.
        const definite = (e instanceof ProviderError && !e.uncertain) || (e instanceof HttpError && e.status < 500 && e.status !== 409);
        if (!definite) return;
        const { data: refunded } = await c.db.rpc("token_refund_lead", {
          p_org: c.org,
          p_lead: id,
          p_note: "Pemeriksaan gagal: " + (e instanceof Error ? e.message : "galat").slice(0, 150),
        });
        if (refunded) await audit(c, `token:refund:${refunded}`, id);
      };
      if (action === "bi-check")
        try {
          return ok(await operation(c, id, `${action}:${party}`, key, () => intakeStep()));
        } catch (e) {
          await refundOnFailure(e);
          throw e;
        }
      return ok(await operation(c, id, `${action}:${party}`, key, () => intakeStep()));
      async function intakeStep() {
        {
          let result: unknown;
          if (action === "upload-ktp") {
            const path = z.string().parse(b.path);
            await evidence(c, id, path);
            const { data: doc } = await c.db
              .from("v2_documents")
              .select("*")
              .eq("organization_id", c.org)
              .eq("path", path)
              .single();
            if (
              !doc ||
              !["image/jpeg", "image/png", "image/webp"].includes(doc.mime) ||
              doc.size > 5 * 1024 * 1024
            )
              throw new HttpError(
                422,
                "KTP harus JPG, PNG, atau WEBP maksimal 5 MB.",
              );
            const { data: blob, error } = await c.db.storage
              .from("lead-documents")
              .download(path);
            if (error || !blob) throw new HttpError(500, "KTP gagal dibaca.");
            result = await api.upload(
              l.external_id,
              new File([blob], doc.name, { type: doc.mime }),
              party,
            );
          }
          if (action === "ocr-retry")
            result = await api.retryOcr(l.external_id, party);
          if (action === "ocr-confirm") {
            const run = z.string().parse(b.ocr_run_id);
            const history = await api.ocrRuns(l.external_id);
            const found = history.data.ocr_runs.find((r) => r.id === run);
            const scopes =
              party === "borrower"
                ? ["borrower", "ktp"]
                : ["co_borrower", "ktp_pasangan"];
            if (!found || !found.scope || !scopes.includes(found.scope))
              throw new HttpError(
                422,
                "OCR run bukan milik pihak yang dipilih.",
              );
            const corrections = z
              .record(z.string(), z.unknown())
              .parse(b.corrections || {});
            const original = (await api.detail(l.external_id)).data.lead;
            const reviewAudit = await insert(c, "ocr_audit_logs", {
              lead_id: id,
              status: "review_submitted",
              data: {
                run_id: run,
                party,
                operator_id: c.user,
                corrections_cipher: encrypt(corrections),
                original_cipher: encrypt(
                  (party === "borrower"
                    ? original.id_card_extract
                    : original.spouse_id_card_extract) ?? null,
                ),
              },
            });
            result = await api.confirm(l.external_id, run, corrections);
            await update(c, "ocr_audit_logs", reviewAudit.id, {
              status: "confirmed",
            });
          }
          if (action === "bi-check") {
            z.literal(true).parse(b.authorized_paid_check);
            const remote = (await api.detail(l.external_id)).data.lead;
            const confirmed =
              party === "borrower"
                ? remote.confirmed_ocr ||
                  remote.confirmed_ocr_run_id ||
                  ["ocr_confirmed", "bi_completed", "published"].includes(
                    remote.lifecycle_status || "",
                  )
                : remote.spouse_id_card_extract;
            if (!confirmed)
              throw new HttpError(
                422,
                "OCR pihak ini harus dikonfirmasi terlebih dahulu.",
              );
            const previous = await rows(c, "bi_check_runs", id);
            if (
              previous.some(
                (r) => r.status === "succeeded" && r.data.party === party,
              ) &&
              b.authorize_recheck !== true
            )
              throw new HttpError(
                422,
                "Pemeriksaan ulang memerlukan otorisasi eksplisit.",
              );
            const profile = await api.profile();
            const tokens = z
              .object({
                project_bi_tokens: z.array(
                  z.object({
                    project_id: z.string(),
                    total_remaining_tokens: z.number(),
                    periods: z.array(
                      z.object({
                        remaining_tokens: z.number(),
                        expires_at: z.string().nullable().optional(),
                      }),
                    ),
                  }),
                ),
              })
              .parse(profile.data);
            const balance = tokens.project_bi_tokens.find(
              (t) => t.project_id === l.project_id,
            );
            if (
              !balance ||
              balance.total_remaining_tokens <= 0 ||
              !balance.periods.some(
                (p) =>
                  p.remaining_tokens > 0 &&
                  (!p.expires_at || Date.parse(p.expires_at) > Date.now()),
              )
            )
              throw new HttpError(
                422,
                "Saldo token aktif proyek tidak mencukupi.",
              );
            const run = await insert(c, "bi_check_runs", {
              lead_id: id,
              status: "processing",
              data: {
                party,
                operator_id: c.user,
                authorized_at: new Date().toISOString(),
              },
            });
            try {
              result = await api.check(l.external_id, party);
              await snapshot(c, id, `bi-${party}`, result);
              await update(c, "bi_check_runs", run.id, { status: "succeeded" });
              await update(c, "leads", id, {
                last_checked_at: new Date().toISOString(),
                journey_status: "bi_completed",
              });
            } catch (e) {
              await update(c, "bi_check_runs", run.id, {
                status:
                  e instanceof ProviderError && e.uncertain
                    ? "uncertain"
                    : "failed",
              });
              throw e;
            }
          }
          if (action === "finalize") {
            if (isCheckPackage(l.check_package)) {
              const check = validatePackageFields(l.check_package, readPackageFields(l.package_fields_cipher));
              if (!check.complete)
                throw new HttpError(422, "Isian paket belum lengkap: " + Object.values(check.errors).join(" "));
            }
            const remote = (await api.detail(l.external_id)).data.lead;
            const localBI = (await rows(c, "bi_check_runs", id)).some(
              (r) => r.status === "succeeded" && r.data.party === "borrower",
            );
            if (
              !["bi_completed", "published"].includes(
                remote.lifecycle_status || "",
              ) ||
              (remote.lifecycle_status === "published" && !localBI)
            )
              throw new HttpError(
                422,
                "BI Checking harus terkonfirmasi selesai. Status published saja bukan bukti pemeriksaan kredit.",
              );
            const fields = z
              .object({
                phone: z.string().max(40).optional(),
                email: z.email().optional(),
                sales_name: z.string().max(150).optional(),
              })
              .parse(b.lead_fields || {});
            if (remote.lifecycle_status !== "published")
              await api.updateLead(l.external_id, fields);
            result =
              remote.lifecycle_status === "published"
                ? { data: { lead: remote } }
                : await api.finalize(l.external_id);
            const { error } = await c.db.rpc("v2_finalize_lead", {
              p_org: c.org,
              p_lead: id,
            });
            if (error)
              throw new HttpError(
                500,
                "Provider selesai; sinkronisasi lokal perlu dicoba ulang melalui Finalisasi.",
              );
          }
          await refresh(c, id);
          await audit(c, `intake:${action}:${party}`, id);
          return { result, lead_id: id };
        }
      }
    }
    if (action === "record") {
      const kind = z
        .enum([
          "financial",
          "saving",
          "debt",
          "rent",
          "mortgage",
          "task",
          "note",
          "saving-payment",
          "debt-payment",
          "rent-payment",
        ])
        .parse(b.kind);
      const schemas = {
        financial: financialSchema,
        saving: savingSchema,
        debt: debtSchema,
        rent: rentSchema,
        mortgage: mortgageSchema,
        task: taskSchema,
        note: z.object({ text: z.string().min(1).max(4000) }),
        "saving-payment": paymentSchema,
        "debt-payment": paymentSchema,
        "rent-payment": paymentSchema,
      };
      const tableMap = {
        financial: "lead_profiles",
        saving: "saving_plans",
        debt: "debt_recovery_plans",
        rent: "rent_to_own_contracts",
        mortgage: "mortgage_simulations",
        task: "tasks",
        note: "activities",
        "saving-payment": "saving_transactions",
        "debt-payment": "debt_payments",
        "rent-payment": "rent_payments",
      };
      let data: Json = schemas[kind].parse(b.data);
      if (kind === "mortgage")
        data = { ...data, ...mortgage(mortgageSchema.parse(data)) };
      if (kind === "rent") await evidence(c, id, String(data.contract_path));
      if (kind === "saving" || kind === "rent") {
        const { data: programId, error } = await c.db.rpc("v2_save_program", {
          p_org: c.org,
          p_lead: id,
          p_kind: kind,
          p_data: data,
        });
        if (error)
          throw new HttpError(
            422,
            "Program dan jadwal gagal dibuat. Target tabungan harus dapat dicapai dalam maksimal 120 bulan.",
          );
        await audit(c, `program:${kind}:created`, id, programId);
        return ok({ id: programId });
      }
      if (kind.endsWith("-payment")) {
        await evidence(c, id, String(data.evidence_path));
        const parentTable =
          kind === "saving-payment"
            ? "saving_plans"
            : kind === "debt-payment"
              ? "debt_recovery_plans"
              : "rent_to_own_contracts";
        const parent = (await rows(c, parentTable, id)).find(
          (r) => r.id === data.parent_id,
        );
        if (!parent)
          throw new HttpError(
            422,
            "Program pembayaran tidak ditemukan pada lead ini.",
          );
        if (parent.status === "terminated")
          throw new HttpError(422, "Kontrak telah diakhiri.");
        if (kind !== "debt-payment") {
          z.number().int().min(1).max(120).parse(data.month);
          const scheduled = (
            await rows(
              c,
              kind === "saving-payment"
                ? "saving_milestones"
                : "rent_payment_schedules",
              id,
            )
          ).find(
            (s) =>
              s.data.parent_id === data.parent_id &&
              s.data.month === data.month,
          );
          if (!scheduled)
            throw new HttpError(
              422,
              "Bulan pembayaran tidak terdapat dalam jadwal program.",
            );
        }
      }
      if (kind === "financial") {
        const existing = (await rows(c, "lead_profiles", id))[0];
        if (existing)
          return ok(
            await update(c, "lead_profiles", existing.id, {
              data,
              status: "reported",
            }),
          );
      }
      const row = await insert(c, tableMap[kind], {
        lead_id: id,
        status: kind.endsWith("-payment")
          ? "reported"
          : kind === "task"
            ? "pending"
            : kind === "financial"
              ? "reported"
              : "active",
        data,
      });
      await audit(c, `record:${kind}`, id, row.id);
      return ok(row);
    }
    if (action === "transition") {
      if (!["in_progress", "awaiting_evidence"].includes(String(b.status)))
        verify(c);
      const table = z
          .enum([
            "tasks",
            "saving_transactions",
            "debt_payments",
            "rent_payments",
            "rent_to_own_contracts",
            "v2_approval_requests",
          ])
          .parse(b.table),
        rid = z.uuid().parse(b.id);
      const row = (await rows(c, table, id)).find((r) => r.id === rid);
      if (!row) throw new HttpError(404, "Record tidak ditemukan.");
      if (
        [
          "verified",
          "rejected",
          "completed",
          "terminated",
          "approved",
        ].includes(row.status)
      )
        throw new HttpError(
          409,
          "Record sudah selesai diproses dan tidak dapat ditimpa.",
        );
      const status = z.string().parse(b.status);
      const permitted: Record<string, string[]> = {
        tasks: ["in_progress", "awaiting_evidence", "completed", "cancelled"],
        saving_transactions: ["verified", "rejected"],
        debt_payments: ["verified", "rejected"],
        rent_payments: ["verified", "rejected"],
        rent_to_own_contracts: ["active", "terminated"],
        v2_approval_requests: ["approved", "rejected"],
      };
      if (!permitted[table].includes(status))
        throw new HttpError(422, "Transisi tidak diizinkan.");
      if (
        status === "verified" ||
        (status === "completed" && row.data.requires_evidence)
      )
        await evidence(
          c,
          id,
          String(b.evidence_path || row.data.evidence_path || ""),
        );
      if (table === "v2_approval_requests" && status === "approved") {
        const { error } = await c.db.rpc("v2_approve_actions", {
          p_org: c.org,
          p_request: rid,
          p_user: c.user,
        });
        if (error)
          throw new HttpError(409, "Usulan sudah diproses atau tidak valid.");
        return ok({ approved: true });
      }
      const changed = await update(c, table, rid, {
        status,
        data: {
          ...row.data,
          ...(b.evidence_path
            ? { evidence_path: String(b.evidence_path) }
            : {}),
          verified_by: c.user,
          verified_at: new Date().toISOString(),
        },
      });
      if (table === "rent_to_own_contracts" && status === "active")
        await update(c, "leads", id, {
          program_status: "rent_active",
          journey_status: "saving_or_rent",
        });
      await audit(c, `transition:${table}:${status}`, id, rid);
      return ok(changed);
    }
    if (action === "journey") {
      verify(c);
      const status = z.enum(journey).parse(b.status);
      if (["approved", "rejected"].includes(status))
        await evidence(c, id, z.string().parse(b.evidence_path));
      await update(c, "leads", id, { journey_status: status });
      return ok(
        await insert(c, "activities", {
          lead_id: id,
          status: "recorded",
          data: {
            journey: status,
            note: z
              .string()
              .max(2000)
              .parse(b.note || ""),
            operator_id: c.user,
          },
        }),
      );
    }
    if (action === "score") {
      verify(c);
      const { data: v } = await c.db
        .from("scoring_versions")
        .select("*")
        .eq("organization_id", c.org)
        .eq("status", "published")
        .single();
      if (!v)
        throw new HttpError(
          422,
          "Belum ada versi scoring yang dipublikasikan.",
        );
      const inputs = z
        .record(z.string(), z.union([z.string(), z.number()]))
        .parse(b.inputs);
      const evidenceNote = z.string().min(5).parse(b.evidence_note);
      const result = scoreRac(scoringSchema.parse(v).criteria, inputs);
      await insert(c, "scoring_results", {
        lead_id: id,
        status: result.score === null ? "incomplete" : "calculated",
        data: {
          ...result,
          version_id: v.id,
          version_name: v.name,
          inputs,
          evidence_note: evidenceNote,
          reviewer: c.user,
        },
      });
      await update(c, "leads", id, { rac_score: result.score });
      return ok(result);
    }
    if (action === "agent") {
      const agents = [
        "credit",
        "rac",
        "financial",
        "saving",
        "debt",
        "rent",
        "readiness",
        "followup",
        "task",
        "management",
      ];
      const agent = z.enum(agents as [string, ...string[]]).parse(b.agent);
      const profile = (await rows(c, "lead_profiles", id))[0];
      const f = profile
        ? financialIndicators(financialSchema.parse(profile.data))
        : null;
      const score = (await rows(c, "scoring_results", id))[0];
      const gaps: string[] = [];
      if (!l.last_checked_at)
        gaps.push("Selesaikan BI Checking dengan persetujuan yang berlaku");
      if (!f) gaps.push("Lengkapi dan tinjau profil finansial");
      if (f && f.available <= 0)
        gaps.push("Tinjau arus kas sebelum menambah komitmen");
      if (!score || score.data.score === null)
        gaps.push("Lengkapi data dan aturan RAC yang telah dipublikasikan");
      if (!(await rows(c, "saving_plans", id)).length)
        gaps.push("Diskusikan target DP dan rencana tabungan");
      if (agent === "debt")
        gaps.push("Verifikasi inventaris utang dan bukti penyelesaian");
      if (agent === "rent")
        gaps.push("Tinjau kontrak dan persentase kredit sewa");
      const suggestions = (
        gaps.length
          ? gaps
          : ["Lakukan review manual kesiapan dan ketentuan mitra bank"]
      ).map((title) => ({
        title,
        description:
          "Usulan agen berbasis data yang tersedia. Perlu persetujuan staf.",
        assignee: c.user,
        priority: "medium",
        due_date: monthDate(new Date().toISOString().slice(0, 10), 1),
        recurrence: "none",
        requires_evidence: false,
        origin: "AI",
      }));
      const result = {
        agent,
        engine: "deterministic",
        summary: `${gaps.length} tindak lanjut teridentifikasi. ${f ? `Sisa arus kas Rp ${Math.round(f.available).toLocaleString("id-ID")}.` : ""} Penilaian internal; bukan persetujuan kredit.`,
        tasks: suggestions,
      };
      await insert(c, "ai_tool_executions", {
        lead_id: id,
        status: "proposed",
        data: result,
      });
      const approval = await insert(c, "v2_approval_requests", {
        lead_id: id,
        status: "draft",
        data: result,
      });
      return ok(approval);
    }
    throw new HttpError(404, "Tindakan tidak tersedia.");
  } catch (e) {
    return fail(e);
  }
}
