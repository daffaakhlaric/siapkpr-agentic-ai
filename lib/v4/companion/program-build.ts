// Agen menyiapkan DRAF program Save to Own dan SP-nya untuk prospek yang sudah setuju dan datanya lengkap (Fase 3B langkah 7).
// Yang dikerjakan agen: impor utang dari SLIK (debitur dan pasangan), susun rencana dengan mesin yang sama dengan layar program,
// simpan draf, buat dan unggah PDF SP. YANG TETAP MANUSIA: admin memeriksa isi SP (Tinjau), lalu meminta tanda tangan; baru
// jalur surat yang ada mengirimnya ke nasabah. Aktivasi program juga oleh admin.
import { initialEnrichment } from "../enrichment";
import { milestoneInput, type MilestoneAi } from "./milestones-ai";
import { SUBSIDY_SAVING_HINT, dpProgram, periodAllowed } from "../dp-program";
import { jakartaDate } from "../birth-date";
import { declarationPdf } from "../declaration-pdf";
import { smartDocument } from "../smart-document";
import { stoBudget, planSto, prioritizeDebts, slikDebtsToImport, type StoDebtInput } from "../sto-plan";
import { spNumber } from "../sto-sp";
import { createHash } from "node:crypto";
import { missingDocuments } from "../agent/playbook-engine";
import { escalateToAdmin } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import type { Customer } from "../agent/types";
import type { Prospect } from "./prospect";

type Result = { ok: true; programId: string; /** kosong bila hanya draf program yang dibuat (SP menunggu dokumen lengkap) */ declarationId?: string; warnings: string[] } | { ok: false; reason: string };
const DEPOSIT_DAY = 5;

/** Bulan setoran pertama: bulan ini bila tanggal setor belum lewat, selain itu bulan depan (sama dengan layar program). */
function firstMonth(day: number, now: string) {
  const [y, m, d] = now.split("-").map(Number);
  return new Date(Date.UTC(y, d >= day ? m : m - 1, 1)).toISOString().slice(0, 7);
}
const fresh = async (store: AgentStore, lead: string) => (await store.customers()).find((x) => x.lead_id === lead)!;

export async function buildProgramDraft(store: AgentStore, c: Customer, p: Prospect, now: Date, opts: { sp?: boolean; milestones?: MilestoneAi } = {}): Promise<Result> {
  const withSp = opts.sp !== false;
  const actor = store.agentActor;
  if (!actor) return { ok: false, reason: "Akun agen belum diatur." };
  const lead = c.lead_id, today = jakartaDate(now);
  let cur = await fresh(store, lead);
  if (!cur.state) return { ok: false, reason: "Data nasabah belum ada." };
  if (cur.state.programs.some((x) => x.kind === "sto" && x.status !== "draft")) return { ok: false, reason: "Sudah ada program Save to Own yang berjalan." };
  // Draf yang sudah dibuat agen dipakai ulang (program lebih dulu, SP menyusul setelah dokumen lengkap); tidak membuat draf kedua.
  const reuse = p.program?.draft_id ? cur.state.programs.find((x) => x.id === p.program!.draft_id && x.kind === "sto" && x.status === "draft") : undefined;
  const e = initialEnrichment(cur.state);
  // Proyek: bank dan developer di SP harus dari master proyek yang cocok, bukan dari proyek lead lain.
  const projects = await store.projects().catch(() => []);
  const want = String(e.property?.project || p.project || "").trim().toLowerCase();
  const project = projects.find((x) => x.id === p.master_id) ?? projects.find((x) => x.id === e.property?.master_id) ?? (want ? projects.find((x) => x.name.trim().toLowerCase() === want) : undefined);
  const period = p.program?.period;
  // Harga dari unit master proyek bila prospek dipasangkan ke satu unit; target DP komersil = 5% harga (subsidi diisi admin).
  const unit = project?.units.find((u) => u.type === p.unit);
  const subsidy = project?.kind === "subsidy";
  const price = Number(e.property?.price) || unit?.price || 0;
  // Komersil: target = DP 5% harga. Subsidi: menabung di bank ±Rp 1,5 juta per bulan. Fee SiapKPR 2% dari harga berlaku untuk keduanya.
  const target = Number(e.property?.target) || (subsidy ? (period ? SUBSIDY_SAVING_HINT * period : 0) : price && period ? dpProgram({ price, period, kind: project?.kind }).dp : 0);
  if (!period || !price || !target) return { ok: false, reason: "Periode, harga rumah, atau target DP belum lengkap." };
  if (!periodAllowed(project?.kind, period)) return { ok: false, reason: `Periode ${period} bulan tidak tersedia untuk proyek ${project?.kind === "subsidy" ? "subsidi (3 atau 6 bulan)" : "komersil (6 atau 12 bulan)"}. Pilih ulang periode di tab Program Save to Own.` };
  // Master proyek tidak wajib (sama seperti wizard): tanpa master, perumahan dari jawaban nasabah. Bank hanya dari master; nasabah tidak ditanya.
  const bank = project?.bank_name?.trim() || "";
  const developer = (project?.developer?.trim() || p.program?.developer?.trim() || String(e.property?.project || p.project || "").trim());
  if (!bank || !developer) return { ok: false, reason: bank ? "Nama perumahan belum diketahui. Lengkapi di tab Program Save to Own." : "Bank program belum ditentukan (proyek tidak ada di master proyek). Pilih bank di tab Program Save to Own, lalu program dan SP dibuat dari sana." };
  // Utang dari SLIK: debitur dan pasangan (utang pasangan ikut masuk SP).
  for (const owner of ["borrower", "co_borrower"] as const) {
    const snap = (await store.snapshot(lead, `credits-${owner}`)) as { credits?: unknown[] } | null;
    cur = await fresh(store, lead);
    for (const d of slikDebtsToImport(snap?.credits ?? [], cur.state!.obligations, owner, today))
      await store.transact(lead, actor, "obligation-save", d as never);
  }
  cur = await fresh(store, lead);
  const state = cur.state!;
  const open = state.obligations.filter((o) => !o.closed && o.outstanding > 0);
  const debts: StoDebtInput[] = open.map((o) => ({ owner: o.owner, id: o.id, lender: o.lender, kol: o.kol, outstanding: o.outstanding }));
  const b = e.borrower as Record<string, any>;
  const profile = state.profiles.find((x) => x.owner === "borrower") ?? { salary: Number(b.salary) || 0, additional: Number(b.additional) || 0, expenses: Number(b.expenses) || 0 };
  const budget = stoBudget(profile, open.reduce((a, o) => a + (o.monthly || 0), 0));
  const month = firstMonth(DEPOSIT_DAY, today);
  const warnings: string[] = [];
  let programId: string | undefined = reuse?.id;
  if (!reuse) {
    const plan = planSto({ period, deposit_day: DEPOSIT_DAY, start: `${month}-${String(DEPOSIT_DAY).padStart(2, "0")}`, target, initial: 0, fee_basis_amount: price, budget, bank, debts: prioritizeDebts(debts) });
    // Tugas tambahan per bulan yang disesuaikan dengan kondisi nasabah (usulan model, hanya bila diizinkan). Gagal tidak menghalangi program.
    if (opts.milestones) {
      const short = plan.warnings.some((w) => /tidak cukup/.test(w));
      const got = await opts.milestones(milestoneInput(plan.rows, period, subsidy ? "subsidy" : "commercial", short, open.map((o) => ({ id: o.id, kol: o.kol })), missingDocuments(cur, today, true))).catch(() => new Map<number, string[]>());
      for (const r of plan.rows) (got.get(r.month) ?? []).forEach((label, i) => r.tasks.push({ id: `m${r.month}-ai-${i + 1}`, kind: "custom", label }));
    }
    const saved = await store.transact(lead, actor, "sto-save", { period, deposit_day: DEPOSIT_DAY, start: plan.rows[0].due, target, initial: 0, fee_basis: "property", fee_basis_amount: price, bank, developer, rows: plan.rows });
    programId = [...saved.state.programs].reverse().find((x) => x.kind === "sto" && x.status === "draft")?.id;
    warnings.push(...plan.warnings, ...(plan.suggestedPeriod && plan.suggestedPeriod !== period ? [`Periode yang disarankan mesin: ${plan.suggestedPeriod} bulan (dipilih nasabah: ${period}).`] : []));
    const latest = (await store.prospects()).find((x) => x.lead_id === lead);
    if (latest && programId) await store.saveProspect({ ...latest, program: { ...latest.program, draft_id: programId } });
  }
  if (!programId) return { ok: false, reason: "Program tidak terbaca setelah disimpan." };
  // Surat pernyataan baru disusun setelah dokumen wajib lengkap (urutan onboarding: dokumen lalu surat); programnya sudah bisa dilihat admin.
  if (!withSp) return { ok: true, programId, warnings };
  const savedState = (await fresh(store, lead)).state!;
  // SP: isian dari KTP (OCR SkorPintar) dan profil, sama dengan "buat SP otomatis" di layar program.
  const detail = (await store.snapshot(lead, "detail")) as Record<string, unknown> | null;
  const doc = smartDocument(savedState, { name: cur.name }, detail, { type: "sto", program: programId, date: today });
  if (doc.missing.length) return { ok: false, reason: `Draf program tersimpan, tetapi SP belum bisa dibuat. Lengkapi: ${doc.missing.join(", ")}.` };
  const seq = await store.nextSpNumber(Number(today.slice(0, 4)));
  doc.fields.number = spNumber(seq, doc.fields.date);
  const created = await store.transact(lead, actor, "declaration-create", { type: doc.type, program: doc.program, fields: doc.fields, new_inquiry: doc.new_inquiry });
  const sp = [...created.state.declarations!].reverse().find((d) => d.type === ("sto" as never) && d.status === "draft");
  if (!sp) return { ok: false, reason: "SP tidak terbaca setelah dibuat." };
  const bytes = await declarationPdf(sp, sp.program_snapshot);
  const file = await store.saveFile(lead, bytes, "application/pdf", sp.template.title + ".pdf", "declaration-generated");
  await store.transact(lead, actor, "declaration-generated", { id: sp.id, path: file.path, hash: createHash("sha256").update(bytes).digest("hex") });
  return { ok: true, programId, declarationId: sp.id, warnings };
}

/** Dari plan(): prospek yang setuju dan datanya lengkap dibuatkan draf program dan SP, sekali; gagal dicoba lagi paling cepat 6 jam. */
export async function programCycle(store: AgentStore, now: Date, deps: { milestones?: MilestoneAi } = {}) {
  let n = 0;
  const [prospects, customers] = await Promise.all([store.prospects(), store.customers()]);
  for (const p of prospects.filter((x) => x.status === "aktif" && !x.portal && x.agreed_at && x.funnel.data_at && x.funnel.slik_at && !x.program?.built_at)) {
    const c = customers.find((x) => x.lead_id === p.lead_id);
    if (!c) continue;
    // Draf program (dan milestone-nya) dibuat lebih dulu; surat pernyataan baru disusun setelah dokumen wajib lengkap.
    const docsOk = missingDocuments(c, jakartaDate(now), true).length === 0;
    if (!docsOk && p.program?.draft_id) continue;
    // Gagal dicoba lagi paling cepat 6 jam, kecuali SP yang tinggal menunggu dokumen lengkap.
    if (p.program?.tried_at && now.getTime() - Date.parse(p.program.tried_at) < 6 * 3_600_000 && !(docsOk && p.program.draft_id)) continue;
    await store.saveProspect({ ...p, program: { ...p.program, tried_at: now.toISOString() } });
    let r: Result;
    try { r = await buildProgramDraft(store, c, p, now, { sp: docsOk, milestones: deps.milestones }); } catch (e) { r = { ok: false, reason: e instanceof Error ? e.message : "Galat tak dikenal." }; }
    if (!r.ok) {
      await escalateToAdmin(store, { lead_id: p.lead_id, key: `program-build:${p.lead_id}:${now.toISOString().slice(0, 10)}`, reason: `Agen belum bisa menyiapkan program dan SP untuk prospek ini. ${r.reason} Perbaiki di detail lead; agen mencoba lagi otomatis.`, trigger: "Program prospek perlu admin" }, now);
      continue;
    }
    if (!r.declarationId) {
      await escalateToAdmin(store, { lead_id: p.lead_id, key: `prospect-draft:${p.lead_id}`, reason: `Draf program Save to Own beserta milestone per bulan sudah disiapkan agen (tab Program, status draf). SP disusun otomatis setelah dokumen wajib nasabah lengkap.${r.warnings.length ? " Catatan mesin: " + r.warnings.join(" ") : ""}`, trigger: "Draf program siap diperiksa" }, now);
      n++;
      continue;
    }
    const latest = (await store.prospects()).find((x) => x.lead_id === p.lead_id)!;
    await store.saveProspect({ ...latest, program: { ...latest.program, built_at: now.toISOString(), sp_id: r.declarationId } });
    await escalateToAdmin(store, { lead_id: p.lead_id, key: `prospect-sp:${p.lead_id}`, reason: `Draf program Save to Own dan SP prospek sudah disiapkan agen (SLIK, profil, dan rencana per bulan). Periksa isi SP di tab Program, tekan Tinjau, lalu Minta tanda tangan; Jennie lalu mengirimkannya ke nasabah.${r.warnings.length ? " Catatan mesin: " + r.warnings.join(" ") : ""}`, trigger: "SP prospek siap diperiksa" }, now);
    n++;
  }
  return n;
}
