// Mesin playbook. Aman dijalankan berulang: kunci kejadian unik per run, kunci dedupe unik per langkah, dan semua pesan
// lewat antrean agen yang sama (opt-in, STOP, jam tenang, batas harian, dan pemeriksa angka berlaku di sana).
// Mesin ini tidak pernah memanggil transaksi V4: tidak ada langkah yang menyentuh uang.
import { documentGaps } from "../financial-documents";
import type { State } from "../engine";
import { earlyWarnings, readiness } from "./insights";
import { change, draftMessage, escalateToAdmin, queueMessage } from "./queue";
import { resolvePlaybooks, activeRun, stopEvents, conditions, type Playbook, type Run, type Step, type StopEvent } from "./playbooks";
import { recoveryPlan } from "./recovery";
import { sendAt } from "./send-time";
import { checkMessage, render, rupiah, tanggal, type Vars } from "./text";
import { wibDate, wibTime } from "./policy";
import { firstName, getMilestoneStatus, getSavingsSummary, nextPayment, optedIn } from "./tools";
import type { AgentStore } from "./store";
import type { Consent, Customer, Message, Proof, Settings } from "./types";

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY);
const blank = { profiles: [], financial_documents: [] } as unknown as State;

/** Dokumen yang belum ada. `uploaded` true: yang sudah diunggah dianggap ada walau belum diverifikasi. */
export const missingDocuments = (c: Customer, today: string, uploaded: boolean): string[] => documentGaps(c.state ?? blank, "borrower", today, uploaded);

const monthName = (ym: string) => tanggal(ym + "-01").slice(2);
/** "rekening koran (Jun 2026, Jul 2026), surat keterangan kerja" */
export function documentList(gaps: string[]) {
  const groups = new Map<string, string[]>();
  for (const g of gaps) {
    const m = /^(.*?) (\d{4}-\d{2})$/.exec(g);
    const label = (m ? m[1] : g).toLowerCase();
    groups.set(label, [...(groups.get(label) ?? []), ...(m ? [monthName(m[2])] : [])]);
  }
  return [...groups].map(([label, months]) => (months.length ? `${label} (${months.join(", ")})` : label)).join(", ");
}

type Context = { today: string; now: Date; settings: Settings; messages: Message[]; proofs: Proof[]; consents: Map<string, Consent>; risk: Set<string> };

const overdue = (c: Customer, today: string) => [...(getSavingsSummary(c, today)?.rows ?? []), ...(getMilestoneStatus(c, today)?.rows ?? [])].filter((r) => r.status === "overdue");

/** Kunci kejadian bila pemicu terpenuhi hari ini, selain itu null. */
export function triggerKey(p: Playbook, c: Customer, x: Pick<Context, "today" | "now" | "risk">): string | null {
  const t = p.trigger;
  const age = c.created_at ? daysBetween(wibDate(new Date(c.created_at)), x.today) : null;
  const programs = c.state?.programs ?? [];
  const id = `${p.code}:${c.lead_id}`;
  switch (t.type) {
    case "dokumen_kurang": {
      if (!missingDocuments(c, x.today, true).length) return null;
      // Tahap berjalan: dokumen bulanan yang kurang (mis. rekening koran) ditagih t.days hari setelah program aktif,
      // satu kejadian per bulan supaya tidak ditagih ganda.
      const activeSince = programs.filter((g) => g.status === "active").map((g) => g.activated_at ?? g.created_at).sort().at(-1);
      if (activeSince) return daysBetween(wibDate(new Date(activeSince)), x.today) >= t.days ? `docs:${id}:${x.today.slice(0, 7)}` : null;
      // Program selesai: tidak ditagih. Tahap onboarding (tanpa program atau baru draf): dibatasi 30 hari supaya
      // pengajuan lama tidak ditagih serentak saat playbook dinyalakan.
      if (programs.some((g) => g.status !== "draft")) return null;
      return age !== null && age >= t.days && age <= 30 ? `docs:${id}` : null;
    }
    case "pengajuan_baru":
      return age !== null && age <= 3 && !programs.length ? `new:${id}` : null;
    case "setoran_telat":
    case "risiko_tinggi": {
      const late = overdue(c, x.today).sort((a, b) => a.due.localeCompare(b.due))[0];
      const days = late ? daysBetween(late.due, x.today) : 0;
      if (late && (t.type === "setoran_telat" ? days >= t.days : days > t.days)) return `late:${id}:${late.due}`;
      return t.type === "risiko_tinggi" && x.risk.has(c.lead_id) ? `risk:${id}:${x.today.slice(0, 7)}` : null;
    }
    case "tanggal":
      return Number(x.today.slice(8)) === t.day && wibTime(x.now) >= "09:00" && programs.some((g) => g.status === "active") ? `date:${id}:${x.today.slice(0, 7)}` : null;
    case "dp_100": {
      const done = programs.find((g) => g.kind === "saving" && g.status !== "draft");
      const collected = done ? (done.terms?.calculation?.initial ?? 0) + (c.state!.payments || []).filter((v) => v.program === done.id && v.status === "verified").reduce((a, v) => a + (v.allocation?.saving ?? 0), 0) : 0;
      return done && done.terms?.target && collected >= done.terms.target && !missingDocuments(c, x.today, false).length ? `dp:${id}:${done.id}` : null;
    }
    default:
      return null; // jadwal_setoran dan bukti_masuk dikerjakan kemampuan agen
  }
}

function happened(event: StopEvent, c: Customer, run: Run, x: Context) {
  const since = run.data.since ?? run.created_at;
  if (event === "dokumen_lengkap") return !missingDocuments(c, x.today, true).length;
  if (event === "nasabah_membalas") return x.messages.some((m) => m.lead_id === c.lead_id && m.direction === "in" && m.at > since);
  // Pembayaran masuk: ada bukti atau verifikasi baru; untuk run karena telat, juga bila tunggakannya sudah habis.
  return (
    x.proofs.some((p) => p.lead_id === c.lead_id && p.received_at > since && p.status !== "ulang") ||
    (c.state?.payments ?? []).some((p) => p.status === "verified" && !!p.verified_at && p.verified_at > since) ||
    (run.key.startsWith("late:") && !overdue(c, x.today).length)
  );
}

/** Isi pesan satu langkah dari data nasabah; null bila tidak ada yang perlu dikirim. */
async function message(store: AgentStore, step: Extract<Step, { type: "kirim_wa" }>, c: Customer, x: Context) {
  const vars: Vars = { nama: firstName(c.name) };
  const gaps = missingDocuments(c, x.today, true);
  if (gaps.length) vars.dokumen = documentList(gaps);
  const next = nextPayment(c, x.today)?.next;
  if (next) Object.assign(vars, { nominal: rupiah(next.total), tanggal: tanggal(next.due) });
  if (step.text) {
    const template = step.text + " Balas STOP untuk berhenti.";
    const r = render(template, vars);
    return r.ok ? { body: r.body, problem: checkMessage(r.body!, template, vars) } : { body: null, problem: `Data belum lengkap untuk pesan ini (${r.missing.join(", ")}).` };
  }
  let template = step.template;
  if (!template) return null;
  if (["docs_request", "docs_followup", "onboarding_docs"].includes(template) && !gaps.length) return null;
  if (template === "recovery_offer") {
    const plan = recoveryPlan(getSavingsSummary(c, x.today), x.today);
    if (plan) Object.assign(vars, { kali: String(plan.count), nominal: rupiah(plan.amount), tanggal: tanggal(plan.first) });
    else template = "recovery_ask";
  }
  return draftMessage(store, template, vars);
}

/** Ringkasan paket bank untuk admin (disimpan terenkripsi sebagai isi tindakan). Bukan pesan ke nasabah. */
export function bankSummary(c: Customer, today: string) {
  const r = readiness(c.state, today);
  const saving = getSavingsSummary(c, today) ?? null;
  const missing = missingDocuments(c, today, false);
  return [
    `Paket pengajuan: ${c.name}`,
    saving ? `Tabungan DP ${rupiah(saving.collected)} dari ${rupiah(saving.target)} (${saving.percent}%)` : "Program tabungan DP selesai",
    missing.length ? `Dokumen belum valid: ${documentList(missing)}` : "Checklist dokumen: lengkap dan terverifikasi",
    `Catatan risiko: ${r?.blockers.length ? r.blockers.join("; ") : overdue(c, today).length ? "ada pembayaran lewat jatuh tempo" : "tidak ada penghalang dari data program"}`,
  ].join("\n");
}

const meets = (condition: keyof typeof conditions, c: Customer, x: Context) =>
  condition === "opt_in"
    ? optedIn(x.consents.get(c.lead_id))
    : condition === "dokumen_lengkap"
      ? !missingDocuments(c, x.today, true).length
      : condition === "persetujuan_bi"
        ? !!c.bi_consent_expires && c.bi_consent_expires.slice(0, 10) >= x.today
        : overdue(c, x.today).length > 0;

async function save(store: AgentStore, p: Playbook, run: Run, patch: Partial<Run>, note?: string) {
  Object.assign(run, patch);
  await store.updateRun(run.id, patch);
  if (note) await store.audit({ actor: "agen", lead_id: run.lead_id, action_id: null, kind: "playbook", body: null, reason: `${p.name} v${p.version}, pemicu ${run.key.split(":")[0]}, langkah ${run.step + 1}`, result: note });
}

async function advance(store: AgentStore, p: Playbook, run: Run, c: Customer, x: Context) {
  const consent = x.consents.get(c.lead_id);
  const cancel = async (reason: string) => {
    const a = run.data.action ? await store.actionByKey(run.data.action) : null;
    if (a && ["diusulkan", "disetujui", "ditahan"].includes(a.status)) await change(store, a, { status: "dibatalkan", reason });
  };
  if (consent?.opted_out_at) {
    await cancel("Nasabah berhenti menerima pesan.");
    return save(store, p, run, { status: "dihentikan", result: "Nasabah berhenti menerima pesan (STOP)." }, "dihentikan");
  }
  if (p.stopOn && happened(p.stopOn, c, run, x)) {
    await cancel(`Berhenti: ${stopEvents[p.stopOn]}.`);
    return save(store, p, run, { status: "selesai", result: `Berhenti: ${stopEvents[p.stopOn]}.` }, "selesai lebih awal");
  }
  const nextStep = () => save(store, p, run, { step: run.step + 1, status: "berjalan", next_at: null, data: { ...run.data, action: undefined, waitUntil: undefined } });

  if (run.status === "menunggu") {
    if (run.data.action) {
      const a = await store.actionByKey(run.data.action);
      if (a && ["terkirim", "selesai"].includes(a.status)) await nextStep();
      else if (a && (a.status === "ditolak" || a.status === "dibatalkan")) return save(store, p, run, { status: "dihentikan", result: a.reason ?? "Ditolak admin." }, "dihentikan");
      else if (a && a.status === "gagal") return save(store, p, run, { status: "gagal", result: a.reason ?? "Gagal kirim." }, "gagal");
      // Pesannya sempat disimulasikan (kuncinya dilepas): susun ulang untuk langkah yang sama.
      else if (!a) await save(store, p, run, { status: "berjalan", data: { ...run.data, action: undefined } });
      else return;
    } else if (run.data.waitUntil) {
      const step = p.steps[run.step];
      const early = step?.type === "tunggu" && step.until && happened(step.until, c, run, x);
      if (!early && Date.parse(run.data.waitUntil) > x.now.getTime()) return;
      await nextStep();
    }
  }

  while (run.step < p.steps.length) {
    const step = p.steps[run.step];
    const key = `pb:${run.id}:${run.step}${run.data.sim ? "~sim" : ""}`;
    if (step.type === "tunggu") {
      const until = new Date(x.now.getTime() + step.days * DAY).toISOString();
      return save(store, p, run, { status: "menunggu", next_at: until, data: { ...run.data, waitUntil: until } }, `menunggu ${step.days} hari`);
    }
    if (step.type === "kirim_wa" || step.type === "minta_persetujuan") {
      if (!(await store.actionByKey(key))) {
        const data = { playbook: p.code, run: run.id, ...(step.type === "kirim_wa" ? { template: step.template } : {}) };
        if (step.type === "minta_persetujuan") {
          await queueMessage(store, { lead_id: c.lead_id, kind: "playbook_approval", trigger: p.name, dedupe_key: key, status: "diusulkan", autonomy: "usulan", reason: step.title, body: bankSummary(c, x.today), data, recipient: "admin", reply: false, not_after: null }, x.now);
        } else {
          const draft = await message(store, step, c, x);
          if (!draft) {
            await nextStep();
            continue;
          }
          const propose = step.template === "recovery_offer" || p.autonomy === "usulan" || p.rules.includes("wajib_persetujuan");
          const held = draft.problem ?? (!optedIn(consent) ? "Nomor belum opt-in atau sudah berhenti." : consent!.paused ? "Percakapan diambil alih admin." : null);
          const at = sendAt(x.settings, { now: x.now, inbound: x.messages.filter((m) => m.lead_id === c.lead_id && m.direction === "in").map((m) => m.at), billing: step.template === "recovery_offer", skipHolidays: p.rules.includes("lewati_libur") });
          const row = await queueMessage(store, { lead_id: c.lead_id, kind: "playbook", trigger: p.name, dedupe_key: key, status: held ? "ditahan" : propose ? "diusulkan" : "disetujui", autonomy: propose ? "usulan" : "otomatis", reason: held ?? (propose ? `Pemicu: ${p.name.toLowerCase()}.` : null), body: draft.body, data, recipient: "customer", reply: false, not_after: wibDate(new Date((at ?? x.now).getTime() + 3 * DAY)) }, x.now);
          if (row && at && row.status === "disetujui") await store.updateAction(row.id, { next_attempt_at: at.toISOString() });
        }
      }
      return save(store, p, run, { status: "menunggu", data: { ...run.data, action: key } }, step.type === "kirim_wa" ? "pesan masuk antrean" : "menunggu persetujuan");
    }
    // Mode bayangan: hanya mencatat apa yang akan dilakukan.
    const shadow = x.settings.mode === "bayangan";
    const task = (title: string) => (shadow ? Promise.resolve(null) : escalateToAdmin(store, { lead_id: c.lead_id, key, reason: `${p.name}: ${title}`, trigger: p.name }, x.now));
    if (step.type === "cek_syarat" && !meets(step.condition, c, x)) {
      const reason = `Syarat belum terpenuhi: ${conditions[step.condition].toLowerCase()}.`;
      if (step.otherwise === "tugas") await task(reason);
      return save(store, p, run, { status: "selesai", result: reason }, "berhenti di syarat");
    }
    if (step.type === "buat_tugas_admin") await task(step.title);
    if (step.type === "ubah_status") await save(store, p, run, { data: { ...run.data, flags: [...new Set([...(run.data.flags ?? []), step.status])] } }, `status ${step.status}${shadow ? " (bayangan)" : ""}`);
    await nextStep();
  }
  return save(store, p, run, { status: "selesai", result: "Semua langkah selesai." }, "selesai");
}

/** Memulai run baru dari pemicu, lalu memajukan semua run aktif. Dipanggil worker bersama rencana harian. */
export async function tick(store: AgentStore, now: Date) {
  const settings = await store.settings();
  if (!settings.enabled || wibTime(now) < "08:00") return;
  const books = resolvePlaybooks(await store.playbooks()).filter((p) => !p.handledBy && p.active && p.autonomy !== "mati");
  if (!books.length) return;
  const [allCustomers, messages, proofs, consents, allRuns, prospects] = await Promise.all([store.customers(), store.messages(), store.proofs(), store.consents(), store.runs(), store.prospects()]);
  // Prospek portal KPR BRI punya alurnya sendiri (portal-flow); playbook SiapKPR (onboarding, tagih dokumen) tidak menyentuhnya.
  const portal = new Set(prospects.filter((p) => p.portal).map((p) => p.lead_id));
  const customers = allCustomers.filter((c) => !portal.has(c.lead_id));
  const runs = allRuns.filter((r) => !portal.has(r.lead_id));
  const today = wibDate(now);
  const last = (direction: "in" | "out") => Object.fromEntries(messages.filter((m) => m.direction === direction).map((m) => [m.lead_id, m.at]));
  const risk = new Set(earlyWarnings(customers, today, { lastOut: last("out"), lastIn: last("in") }, { medium: settings.riskMedium, high: settings.riskHigh }).filter((w) => w.level === "Tinggi").map((w) => w.lead_id));
  const x: Context = { today, now, settings, messages, proofs, consents: new Map(consents.map((c) => [c.lead_id, c])), risk };

  // Run simulasi/bayangan terpisah dari run asli: tidak memakan kunci kejadian dan ditutup saat kembali normal.
  const sim = settings.mode !== "normal";
  if (!sim)
    for (const r of runs.filter((r) => r.data.sim && activeRun(r.status))) {
      await store.updateRun(r.id, { status: "dihentikan", result: "Mode kembali normal." });
      r.status = "dihentikan";
    }

  for (const p of books)
    for (const c of customers) {
      const found = triggerKey(p, c, x);
      const key = found && sim ? found + "~sim" : found;
      if (!key || runs.some((r) => r.key === key || (r.playbook === p.code && r.lead_id === c.lead_id && activeRun(r.status)))) continue;
      const row = await store.insertRun({ playbook: p.code, lead_id: c.lead_id, key, status: "berjalan", step: 0, next_at: null, result: null, data: { since: now.toISOString(), ...(sim ? { sim: true } : {}) }, created_at: now.toISOString() });
      if (row) {
        runs.push(row);
        await store.audit({ actor: "agen", lead_id: c.lead_id, action_id: null, kind: "playbook", body: null, reason: `${p.name} v${p.version}, kunci ${key.split(":")[0]}`, result: "run dimulai" });
      }
    }

  for (const run of runs.filter((r) => activeRun(r.status) && !!r.data.sim === sim)) {
    const p = books.find((b) => b.code === run.playbook),
      c = customers.find((y) => y.lead_id === run.lead_id);
    if (!p || !c) continue; // playbook dimatikan: run ditahan di tempat
    try {
      await advance(store, p, run, c, x);
    } catch {
      const attempts = (run.data.attempts ?? 0) + 1;
      await save(store, p, run, attempts >= 3 ? { status: "gagal", result: "Gagal tiga kali, perlu diperiksa.", data: { ...run.data, attempts } } : { data: { ...run.data, attempts } }, attempts >= 3 ? "gagal" : "diulang");
    }
  }
}

/** Tombol "Hentikan semua agen": saklar mati, antrean otomatis ditahan, run aktif dihentikan. */
export async function stopAll(store: AgentStore, actor: string) {
  await store.saveSettings({ enabled: false });
  for (const a of (await store.actions()).filter((a) => a.status === "disetujui" && a.kind !== "manual" && a.kind !== "test"))
    await change(store, a, { status: "ditahan", reason: "Semua agen dihentikan admin." }, actor);
  const runs = await store.runs().catch(() => [] as Run[]); // tabel playbook boleh belum ada
  // Kunci kejadian dilepas supaya nasabah yang masih memenuhi pemicu diproses lagi setelah agen dinyalakan.
  for (const r of runs.filter((r) => activeRun(r.status))) await store.updateRun(r.id, { status: "dihentikan", result: "Semua agen dihentikan admin.", key: `${r.key}~stop-${r.id}` });
  await store.audit({ actor, lead_id: null, action_id: null, kind: "kendali", body: null, reason: null, result: "semua agen dihentikan" });
}
