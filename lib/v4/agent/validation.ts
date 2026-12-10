// Validasi bukti bayar: otomatis bila lolos semua pemeriksaan, selain itu antrean admin. Pembayaran dicatat lewat
// mesin V4 yang sama dengan tab Pembayaran (simpan, ajukan, verifikasi), tidak pernah menulis state langsung.
import { createHash } from "node:crypto";
import { totals } from "../engine";
import { primaryKind, programView } from "../program-summary";
import { change, draftMessage, queueMessage } from "./queue";
import { checkProof, editSigns, emptyReading, openRows, type ProofReading } from "./proof";
import { wibDate } from "./policy";
import { firstName } from "./tools";
import { rupiah, tanggal, type TemplateCode, type Vars } from "./text";
import type { Inbound } from "./transport";
import type { AgentStore } from "./store";
import type { Actor, Autonomy, Proof } from "./types";

const audit = (store: AgentStore, p: Proof, result: string, actor: string) =>
  store.audit({ actor, lead_id: p.lead_id, action_id: null, kind: "validasi_bukti", body: JSON.stringify({ bukti: p.id, foto: p.path, nominal: p.amount, tanggal: p.date, rekening: p.account, pengirim: p.sender, referensi: p.reference, keyakinan: p.confidence, pemeriksaan: p.checks }), reason: p.reason, result });

type Posting = { programId: string; month: number; amount: number; date: string; sender: string | null; path: string; reference: string };
/** Simpan, ajukan, verifikasi. Id dicatat di bukti segera setelah tersimpan, supaya kegagalan di tengah dilanjutkan, bukan diulang. */
async function post(store: AgentStore, proof: Proof, actor: Actor, v: Posting) {
  const leadId = proof.lead_id;
  const current = async () => (await store.customers()).find((c) => c.lead_id === leadId)!.state!;
  let id = proof.payment_id;
  if (!id) {
    id = (await store.transact(leadId, actor, "payment-save", { program: v.programId, month: v.month, date: v.date, amount: v.amount, method: "Transfer", bank: "Rekening program", sender: v.sender || "Tidak terbaca", reference: v.reference, proof: v.path, notes: "Bukti dikirim lewat WhatsApp" })).id;
    proof.payment_id = id;
    await store.updateProof(proof.id, { payment_id: id });
  }
  let state = await current();
  let payment = state.payments.find((p) => p.id === id)!;
  if (payment.status === "verified") return id;
  if (payment.status === "draft") state = (await store.transact(leadId, actor, "payment-submit", { id })).state;
  payment = state.payments.find((p) => p.id === id)!;
  v = { ...v, programId: payment.program, month: payment.month, amount: payment.amount };
  const row = state.programs.find((p) => p.id === v.programId)!.schedule.find((r: any) => r.month === v.month) as any;
  const prior = totals(state, v.programId, v.month);
  const allocation = { fee: 0, saving: 0, debt: 0, unapplied: v.amount };
  for (const key of ["fee", "saving", "debt"] as const) {
    const take = Math.max(0, Math.min(allocation.unapplied, (row[key] || 0) - prior[key]));
    allocation[key] = take;
    allocation.unapplied -= take;
  }
  await store.transact(leadId, actor, "payment-verify", { id, reconciliation: `WhatsApp ${v.reference}`, allocation });
  return id;
}

async function confirmation(store: AgentStore, p: Proof, now: Date) {
  const c = (await store.customers()).find((x) => x.lead_id === p.lead_id)!;
  const kind = primaryKind(c.state)!;
  const view = programView(c.state, kind, wibDate(now))!;
  const vars: Vars = { nama: firstName(c.name), nominal: rupiah(p.amount!), tanggal: tanggal(p.date!), total: rupiah(view.collected), persen: `${view.collectedPct}%`, selesai: String(view.tasksDone), jumlah: String(view.tasksTotal) };
  const template: TemplateCode = proofTemplate(kind);
  const draft = await draftMessage(store, template, vars);
  await queueMessage(store, { lead_id: p.lead_id, kind: "payment_proof", trigger: "Bukti divalidasi", dedupe_key: `proof-ok:${p.id}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { proof_id: p.id }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now);
}

/** Pesan yang dipicu keputusan admin: tetap terkirim walau saklar agen mati. */
async function notify(store: AgentStore, p: Proof, template: TemplateCode, key: string, actor: string, now: Date) {
  const consent = await store.consent(p.lead_id);
  if (!consent?.opted_in_at || consent.opted_out_at) return;
  const c = (await store.customers()).find((x) => x.lead_id === p.lead_id)!;
  const draft = await draftMessage(store, template, { nama: firstName(c.name), nominal: p.amount ? rupiah(p.amount) : "tersebut" });
  await queueMessage(store, { lead_id: p.lead_id, kind: "manual", trigger: "Keputusan bukti bayar", dedupe_key: `${key}:${p.id}`, status: draft.problem ? "ditahan" : "disetujui", autonomy: "otomatis", reason: draft.problem, body: draft.body, data: { proof_id: p.id }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now, actor);
}

export async function recordPaymentProof(
  store: AgentStore,
  leadId: string,
  msg: Inbound,
  read: ((image: NonNullable<Inbound["image"]>, leadId: string) => Promise<ProofReading>) | undefined,
  mode: { auto: boolean; reply: boolean; autonomy: Autonomy },
  now: Date,
) {
  const image = msg.image!;
  const reading = (await read?.(image, leadId).catch(() => null)) ?? emptyReading;
  const hash = createHash("sha256").update(image.bytes).digest("hex");
  const [customers, settings, used] = await Promise.all([store.customers(), store.settings(), store.proofs()]);
  const customer = customers.find((c) => c.lead_id === leadId)!;
  const result = checkProof({ ...reading, hash, edited: editSigns(image.bytes) }, customer, wibDate(now), settings, used);
  const reasons = [...result.reasons];
  if (result.pass && !mode.auto) reasons.push("Validasi otomatis tidak aktif untuk percakapan ini");
  else if (result.pass && !store.agentActor) reasons.push("Petugas agen belum diatur (WA_AGENT_USER_ID)");
  const proof = await store.insertProof({ lead_id: leadId, status: "perlu_cek", image_hash: hash, combo_hash: result.combo, amount: reading.amount, date: reading.date, account: reading.account, sender: reading.sender, reference: reading.reference, confidence: reading.confidence, path: reading.path, checks: result.checks, late_days: result.late_days, month: result.month, program_id: result.program_id, payment_id: null, reason: reasons.join(". ") || null, received_at: now.toISOString(), decided_at: null, decided_by: null });
  if (!reasons.length) {
    try {
      const payment_id = await post(store, proof, store.agentActor!, { programId: result.program_id!, month: result.month!, amount: reading.amount!, date: reading.date!, sender: reading.sender, path: reading.path!, reference: `WA-${hash.slice(0, 32)}` });
      const patch = { status: "otomatis" as const, payment_id, decided_at: new Date().toISOString(), decided_by: "agen" };
      await store.updateProof(proof.id, patch);
      Object.assign(proof, patch);
      await audit(store, proof, "lunas otomatis", "agen");
      await confirmation(store, proof, now);
      return proof;
    } catch (e) {
      proof.reason = `Gagal mencatat otomatis, periksa tab Pembayaran: ${e instanceof Error ? e.message : "galat"}`;
      await store.updateProof(proof.id, { reason: proof.reason });
    }
  }
  await audit(store, proof, "perlu cek admin", "agen");
  if (mode.reply) {
    const draft = await draftMessage(store, "proof_received", { nama: firstName(customer.name) });
    await queueMessage(store, { lead_id: leadId, kind: "payment_proof", trigger: "Foto bukti diterima", dedupe_key: `proof:${msg.wa_id}`, status: draft.problem ? "ditahan" : mode.autonomy === "usulan" ? "diusulkan" : "disetujui", autonomy: mode.autonomy, reason: draft.problem, body: draft.body, data: { proof_id: proof.id }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 86_400_000)) }, now);
  }
  return proof;
}

async function load(store: AgentStore, id: string, allowed: Proof["status"][]) {
  const p = (await store.proofs()).find((x) => x.id === id);
  if (!p) throw new Error("Bukti tidak ditemukan.");
  if (!allowed.includes(p.status)) throw new Error("Bukti ini sudah diproses.");
  return p;
}
async function decide(store: AgentStore, p: Proof, patch: Partial<Proof>, actor: Actor, result: string, now: Date) {
  const full = { ...patch, decided_at: now.toISOString(), decided_by: actor.id };
  await store.updateProof(p.id, full);
  Object.assign(p, full);
  await audit(store, p, result, actor.id);
}

export async function validateProof(store: AgentStore, id: string, input: { amount: number; date: string }, actor: Actor, now: Date) {
  const p = await load(store, id, ["perlu_cek"]);
  const c = (await store.customers()).find((x) => x.lead_id === p.lead_id)!;
  const { view, rows } = openRows(c, wibDate(now));
  const row = rows.find((r) => r.month === p.month) ?? rows[0];
  if (!view || !row) throw new Error("Tidak ada setoran yang menunggu pembayaran.");
  if (!p.path) throw new Error("Foto bukti tidak tersimpan. Catat lewat tab Pembayaran.");
  const payment_id = await post(store, p, actor, { programId: view.program.id, month: row.month, amount: input.amount, date: input.date, sender: p.sender, path: p.path, reference: `WA-M-${p.id}` });
  await decide(store, p, { status: "manual", payment_id, amount: input.amount, date: input.date, month: row.month, program_id: view.program.id }, actor, "divalidasi manual", now);
  await confirmation(store, p, now);
}

export async function reverseProof(store: AgentStore, id: string, actor: Actor, now: Date) {
  const p = await load(store, id, ["otomatis", "manual"]);
  await store.transact(p.lead_id, actor, "payment-reverse", { id: p.payment_id, reason: "Validasi bukti WhatsApp dibatalkan admin" });
  await decide(store, p, { status: "dibatalkan" }, actor, "validasi dibatalkan", now);
  for (const a of (await store.actions()).filter((x) => x.data.proof_id === p.id && ["diusulkan", "disetujui", "ditahan"].includes(x.status)))
    await change(store, a, { status: "dibatalkan", reason: "Validasi dibatalkan admin." }, actor.id);
  await notify(store, p, "proof_reversed", "proof-reverse", actor.id, now);
}

export async function retryProof(store: AgentStore, id: string, actor: Actor, now: Date) {
  const p = await load(store, id, ["perlu_cek"]);
  await decide(store, p, { status: "ulang" }, actor, "diminta kirim ulang", now);
  await notify(store, p, "proof_retry", "proof-retry", actor.id, now);
}
export async function flagProof(store: AgentStore, id: string, actor: Actor, now: Date) {
  const p = await load(store, id, ["perlu_cek"]);
  await decide(store, p, { status: "janggal" }, actor, "ditandai janggal", now);
}

/** Konfirmasi bukti bayar: program tabungan (Save to Own lama dan terpadu) melaporkan DP terkumpul; pelunasan lama melaporkan tugas. */
export const proofTemplate = (kind: string): TemplateCode => (kind === "debt" ? "proof_validated_debt" : "proof_validated");
