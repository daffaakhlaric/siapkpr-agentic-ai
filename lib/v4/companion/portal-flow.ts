// Alur KPR dari portal rumah (demo Bank BRI). Nasabah mengirim pesan dari portal dengan kode rumah; Jennie memandu 14 langkah:
// portal, kebutuhan, rumah, promo, pilih, ajukan, KTP, SLIK dan DBR, dokumen, RAC, skor, persetujuan, SP3K, akad.
// Langkah KTP, SLIK, pertanyaan profil (RAC), dan dokumen memakai mesin yang sudah ada; di sini hanya bagian depan dan belakangnya.
// Kol dibaca dari hasil SLIK nyata (tidak ada sakelar). RAC, skor, dan SP3K ilustrasi untuk demo; aturan uang/skor/RAC V4 tidak disentuh.
import { ageOn } from "../simple-rac";
import { initialEnrichment } from "../enrichment";
import { jakartaDate, sourceDob } from "../birth-date";
import { ktpAddress, ocrFieldsFor } from "../prefill";
import { facilities } from "../bank-detail";
import { indicativeSlikScore } from "../slik-indicative";
import { normalizePhone } from "../agent/inbound";
import { wibDate } from "../agent/policy";
import { escalateToAdmin, queueMessage } from "../agent/queue";
import type { AgentStore } from "../agent/store";
import { firstName } from "../agent/tools";
import type { Inbound } from "../agent/transport";
import type { AgentAction, Customer } from "../agent/types";
import { BANK_PROMOS, LISTINGS, SIM, listingByCode, listingFromText, rp, short, simChoice, simulate, type Listing, type PortalState } from "./portal-listings";
import type { Prospect } from "./prospect";
import { slikFacts, slikMessageVars, type SlikFacts } from "./recommend";
import { loadOnboarding } from "./onboarding";

export const PORTAL_SOURCE = "Portal rumah BRI: nasabah memulai percakapan";
const DAY = 86_400_000;
const APPLY = /\b(ajukan|ajuin|lanjut|lanjutkan|mau\s+ajukan|ya|iya|oke|ok|siap|setuju)\b/i;
const AGREE = /\b(setuju|ya|iya|oke|ok|siap|sepakat|terima)\b/i;

const appNoOf = (lead: string, now: Date) => {
  const digits = [...lead].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 10000, 7);
  return `KPR-${wibDate(now).slice(2, 7).replace("-", "")}-${String(digits).padStart(4, "0")}`;
};

const nameOf = (n?: string | null) => (n && !/^(draf|draft|prospek\b)/i.test(n.trim()) ? firstName(n) : "");
const greet = (n?: string | null) => (nameOf(n) ? `Kak ${nameOf(n)}` : "Kak");

async function say(store: AgentStore, lead: string, key: string, body: string, now: Date, extra: { kind?: AgentAction["kind"]; data?: Record<string, unknown> } = {}) {
  return queueMessage(store, { lead_id: lead, kind: (extra.kind ?? "answer_question") as never, trigger: "Portal KPR", dedupe_key: key, status: "disetujui", autonomy: "otomatis", reason: null, body, data: { prospect: true, portal: true, ...(extra.data ?? {}) }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + 3 * DAY)) }, now);
}

/* ---------- teks ---------- */
export function houseText(l: Listing) {
  return [
    `Halo Kak 👋 Saya Jennie, asisten KPR Bank BRI. Terima kasih sudah tertarik dengan *${l.name}*.`,
    `🏠 ${l.name}, ${l.cluster}\nLB ${l.lb} m² / LT ${l.lt} m² · ${l.kt} KT ${l.km} KM\nHarga ${rp(l.price)}\nDeveloper: ${l.developer}`,
    `🎁 Promo bank:\n${BANK_PROMOS.map((p) => `• ${p}`).join("\n")}\nPromo developer:\n${l.promos.map((p) => `• ${p}`).join("\n")}`,
  ].join("\n\n");
}
export function simText(l: Listing, st?: Pick<PortalState, "dp" | "tenor">) {
  const s = simulate(l.price, st?.dp, st?.tenor);
  return [
    `*${l.name}* pilihan yang bagus. Ini simulasi KPR-nya:`,
    `• Harga rumah: ${rp(s.price)}\n• Uang muka ${s.dpPercent}%: ${rp(s.dp)}\n• Plafon KPR: ${rp(s.loan)}\n• Tenor: ${s.tenor} tahun\n• Angsuran tahun 1–3 (fix ${String(SIM.promoRate * 100).replace(".", ",")}%): ${rp(s.promoInstallment)}\n• Setelahnya (asumsi floating 11%): ${rp(s.floatInstallment)}`,
    `Angka ini perkiraan untuk simulasi. Mau langsung ajukan KPR? Prosesnya bisa diselesaikan di sini. Balas *AJUKAN* ya, Kak.`,
  ].join("\n\n");
}
const ktpText = (app: string) =>
  `Siap, Kak. Aplikasi KPR *${app}* sudah saya buat. Langkah pertama: kirim foto KTP Kakak. KTP dipakai untuk memeriksa riwayat kredit lewat SLIK OJK (berlaku 180 hari, Kakak bisa menarik persetujuan kapan saja). Dengan mengirim foto KTP setelah pesan ini, Kakak menyetujui pemeriksaan tersebut.\n\nFotonya yang jelas dan tidak silau ya, Kak 🙏`;

/* ---------- masuk dari portal ---------- */
/** Nomor baru yang mengirim kode rumah. true bila ditangani (nomor baru dibuat sebagai prospek). Pemanggil menjamin organisasinya benar. */
export async function handlePortalEntry(store: AgentStore, msg: Inbound, now: Date, refs: { project_id: string; company_id: string } = { project_id: "portal-bri", company_id: "portal-bri" }): Promise<boolean> {
  const phone = normalizePhone(msg.from);
  const listing = msg.text ? listingFromText(msg.text) : null;
  if (!phone || !listing) return false;
  if ((await store.consentsByPhone(store.hashPhone(phone))).length) return false; // nomor yang sudah dikenal ditangani handleInbound
  const lead = await store.createProspectLead(`Prospek ····${phone.slice(-4)}`, refs);
  await store.saveConsent({ lead_id: lead, phone, phone_hash: store.hashPhone(phone), opted_in_at: now.toISOString(), opted_out_at: null, source: PORTAL_SOURCE, paused: false, paused_reason: null });
  const state: PortalState = { code: listing.code, stage: "rumah", started_at: now.toISOString(), ...simChoice(msg.text ?? "") };
  await store.saveProspect({ lead_id: lead, nickname: null, source: "portal" as never, project: listing.name, registered_by: "portal", funnel: { registered_at: now.toISOString(), consented_at: now.toISOString() }, status: "aktif", portal: state });
  await store.audit({ actor: "agen", lead_id: lead, action_id: null, kind: "opt_in", body: null, reason: PORTAL_SOURCE, result: `nasabah memulai percakapan dari portal (${listing.code})` });
  if (!(await store.insertMessage({ lead_id: lead, direction: "in", author: "customer", body: msg.text, status: "diterima", wa_id: msg.wa_id, action_id: null, at: now.toISOString() }))) return true;
  await say(store, lead, `portal-house:${lead}`, houseText(listing), now);
  await say(store, lead, `portal-sim:${lead}`, simText(listing, state), now);
  return true;
}

/* ---------- balasan teks di tahap khusus KPR ---------- */
export async function handlePortalText(store: AgentStore, c: Customer, msg: Inbound, now: Date, live: boolean): Promise<"answered" | "recorded" | null> {
  const p = (await store.prospects()).find((x) => x.lead_id === c.lead_id);
  const st = p?.portal;
  if (!p || !st || !msg.text) return null;
  const text = msg.text.trim();
  const lead = c.lead_id;
  const save = (patch: Partial<PortalState>) => store.saveProspect({ ...p, portal: { ...st, ...patch } });
  const reply = async (key: string, body: string) => { if (live) await say(store, lead, key, body, now); return "answered" as const; };

  const picked = listingFromText(text);
  if (st.stage === "rumah") {
    if (picked && picked.code !== st.code) {
      await store.saveProspect({ ...p, project: picked.name, portal: { ...st, code: picked.code } });
      if (live) { await say(store, lead, `portal-house:${lead}:${msg.wa_id}`, houseText(picked), now); await say(store, lead, `portal-sim:${lead}:${msg.wa_id}`, simText(picked, st), now); }
      return "answered";
    }
    if (APPLY.test(text) && text.length <= 40) {
      const app = appNoOf(lead, now);
      await save({ stage: "berjalan", applied_at: now.toISOString(), app_no: app });
      if (live) await say(store, lead, `ktp-notice:${lead}`, ktpText(app), now, { kind: "ktp_notice" as never });
      return "answered";
    }
    return null;
  }
  if (st.stage === "persetujuan" && st.approval?.status === "info") {
    await save({ approval: { ...st.approval, status: "menunggu", at: now.toISOString() } });
    await escalateToAdmin(store, { lead_id: lead, key: `portal-approval:${lead}:${msg.wa_id}`, reason: "Nasabah menjawab permintaan info tambahan. Putuskan kembali dari panel KPR BRI di Inbox.", trigger: "Persetujuan KPR" }, now);
    return reply(`portal-info-ok:${lead}:${msg.wa_id}`, "Terima kasih, Kak. Infonya sudah saya teruskan ke tim bank untuk diputuskan.");
  }
  if (st.stage === "sp3k" && AGREE.test(text) && text.length <= 60) {
    const slots = akadSlots(now);
    await save({ stage: "akad", accepted_at: now.toISOString(), akad: { slots } });
    const lk = listingByCode(st.code) ?? LISTINGS[0];
    return reply(`portal-akad:${lead}`, akadText(slots, lk.developer, akadFee(lk, st)));
  }
  if (st.stage === "akad" && st.akad && !st.akad.chosen) {
    const m = text.match(/^\s*([1-3])\b/);
    if (m && st.akad.slots[+m[1] - 1]) {
      const chosen = st.akad.slots[+m[1] - 1];
      await save({ stage: "selesai", akad: { ...st.akad, chosen }, done_at: now.toISOString() });
      await escalateToAdmin(store, { lead_id: lead, key: `portal-akad-admin:${lead}`, reason: `Jadwal akad dikunci nasabah: ${chosen} WIB.`, trigger: "Akad KPR" }, now);
      const done = await reply(`portal-akad-set:${lead}`, `Jadwal akad sudah terkunci: *${chosen} WIB*. Daftar dokumen yang perlu dibawa saya kirim di pesan berikutnya. Saya akan mengingatkan lagi H-3 dan H-1.\n\nSelamat, Kak, sebentar lagi rumah baru! 🏡`);
      if (live) await say(store, lead, `portal-akad-docs:${lead}`, AKAD_DOCS, now);
      return done;
    }
  }
  return null;
}

function akadSlots(now: Date) {
  const times = ["10.00", "13.00", "09.30"];
  return [7, 8, 10].map((n, i) => {
    const x = new Date(now.getTime() + n * DAY);
    const dow = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Jakarta", weekday: "short" }).format(x);
    if (dow === "Sun") x.setTime(x.getTime() + DAY);
    if (dow === "Sat") x.setTime(x.getTime() + 2 * DAY);
    return `${new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", weekday: "long", day: "numeric", month: "long" }).format(x)}, ${times[i]}`;
  });
}
const akadFee = (l: Listing, st: Pick<PortalState, "dp" | "tenor">) => SIM.adminFee + Math.round((simulate(l.price, st.dp, st.tenor).loan * SIM.insuranceRate) / 1000) * 1000;
const akadText = (slots: string[], developer: string, fee: number) =>
  `Terima kasih, Kak. Langkah terakhir: akad kredit. Dokumen Kakak hampir lengkap, tinggal 2 hal:\n• Bukti setor uang muka ke ${developer}\n• Setoran biaya akad ${rp(fee)}\n\nPilih jadwal akad di kantor cabang bersama notaris:\n${slots.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nBalas dengan nomornya ya, Kak.`;
const AKAD_DOCS = `Daftar dokumen yang perlu dibawa saat akad:\n• KTP dan KK asli\n• Buku nikah asli (bila sudah menikah)\n• NPWP\n• SP3K yang sudah ditandatangani\n• Dokumen tanah dan IMB/PBG dari developer\n• Polis asuransi\n• Bukti setor uang muka ke developer\n• Bukti setoran biaya akad`;

/* ---------- hasil SLIK untuk prospek portal ---------- */
/** Resume teks + keputusan lanjut/berhenti dari hasil SLIK nyata. Mengembalikan baris pesan resume (null bila sudah pernah). */
export async function portalSlikResult(store: AgentStore, p: Prospect, c: Customer | undefined, latest: { at: string; raw: unknown }, facts: SlikFacts, now: Date) {
  const lead = p.lead_id, st = p.portal!;
  const nama = greet(c?.name);
  const v = slikMessageVars(facts, "tim");
  const head = `${nama}, ini resume hasil pemeriksaan SLIK Kakak:\n• Status: ${v.status}\n• Riwayat kredit: ${v.riwayat}\n• Fasilitas aktif: ${v.aktif}\n• Bermasalah: ${v.bermasalah}`;
  const stop = facts.bad > 0;
  const kinds = /\(([^)]*)\)/.exec(v.bermasalah)?.[1]?.split(",").map((x) => x.trim().replace(/^\d+\s*/, "")).filter(Boolean) ?? [];
  const fasilitas = kinds.length === 1 ? `fasilitas ${kinds[0]}` : "fasilitas kredit";
  const body = stop
    ? `${head}\n\nTerima kasih sudah mengajukan, Kak. Dari hasil pengecekan riwayat kredit, saat ini ada ${fasilitas} yang tercatat menunggak, sehingga pengajuan KPR belum bisa kami lanjutkan. Yang bisa Kakak lakukan:\n• Melunasi tunggakan dan meminta surat keterangan lunas\n• Menunggu status di SLIK diperbarui menjadi lancar\n• Mengajukan kembali di portal ini, data Kakak sudah tersimpan\n\nPetugas kami juga akan menghubungi Kakak untuk membantu.`
    : `${head}\n\nRiwayat kredit Kakak lancar, jadi pengajuan bisa lanjut ✅ Saya tanya beberapa data singkat dulu ya, Kak.`;
  const row = await say(store, lead, `prospect-slik:${lead}`, body, now, { kind: "program_update" as never, data: { slik_resume: false } });
  if (!row) return null;
  await store.saveProspect({ ...p, path: "KPR BRI", agreed_at: p.agreed_at ?? now.toISOString(), funnel: { ...p.funnel, slik_at: p.funnel.slik_at ?? latest.at }, ...(stop ? { declined_at: now.toISOString(), portal: { ...st, stage: "ditolak" as const, closed: { reason: "Ada fasilitas Kol 3-5 aktif di SLIK", at: now.toISOString() } } } : {}) });
  if (stop) await escalateToAdmin(store, { lead_id: lead, key: `portal-closed:${lead}`, reason: "Pengajuan KPR ditutup otomatis: SLIK menunjukkan fasilitas macet aktif. Tindak lanjuti nasabah bila perlu.", trigger: "KPR ditutup di tahap SLIK" }, now);
  return row;
}

/* ---------- RAC, skor, dan persetujuan ---------- */
type Check = { label: string; value: string; ok: boolean };
export type PortalAssessment = { checks: Check[]; passed: boolean; score: number; components: { label: string; value: number }[]; dbr: number | null };

/** Pemeriksaan ilustrasi dari data nyata nasabah: profil, SLIK, dan kelengkapan dokumen. */
export async function assessPortal(store: AgentStore, c: Customer, p: Prospect, now: Date, docsOk: boolean): Promise<PortalAssessment> {
  const l = listingByCode(p.portal?.code) ?? LISTINGS[0];
  const today = jakartaDate(now);
  const sim = simulate(l.price, p.portal?.dp, p.portal?.tenor);
  let person: Record<string, any> = {};
  try { person = (c.state ? initialEnrichment(c.state).borrower : {}) as Record<string, any>; } catch { person = {}; }
  const salary = Number(person.salary) || 0;
  const detail = (await store.snapshot(c.lead_id, "detail").catch(() => null)) as Record<string, unknown> | null;
  const dob = sourceDob(detail, today);
  const age = dob ? ageOn(dob, today) : null;
  const tenureYears = person.employment_start ? Math.max(0, (Date.parse(today) - Date.parse(String(person.employment_start))) / (365.25 * DAY)) : null;
  const slik = (await store.slik(c.lead_id).catch(() => []))[0];
  const credits = ((slik?.raw as { credits?: unknown[] } | null)?.credits ?? []) as never[];
  const fac = facilities(credits, today).filter((f) => f.active);
  const obligations = fac.reduce((a, f) => a + (f.cicilan ?? 0), 0);
  const worst = fac.reduce((a, f) => Math.max(a, f.kolNow ?? 1), 1);
  const dbr = salary > 0 ? (sim.floatInstallment + obligations) / salary : null;
  const ltv = sim.loan / sim.price;
  const slikScore = indicativeSlikScore(credits, today).score;
  const checks: Check[] = [
    { label: "WNI, usia 21 tahun ke atas", value: age === null ? "usia belum terbaca" : `${age} th`, ok: age !== null && age >= 21 },
    { label: "Usia saat lunas maksimal 60 tahun", value: age === null ? "usia belum terbaca" : `${age + sim.tenor} th`, ok: age !== null && age + sim.tenor <= 60 },
    { label: "Masa kerja minimal 2 tahun", value: tenureYears === null ? "belum diisi" : `${tenureYears.toFixed(1).replace(".", ",")} th`, ok: tenureYears !== null && tenureYears >= 2 },
    { label: "Penghasilan bersih minimal Rp 10 juta", value: salary ? short(salary) : "belum diisi", ok: salary >= 10_000_000 },
    { label: "Kolektibilitas lancar", value: `Kol ${worst}`, ok: worst <= 2 },
    { label: "DBR stress test maksimal 40%", value: dbr === null ? "penghasilan belum diisi" : `${(dbr * 100).toFixed(1).replace(".", ",")}%`, ok: dbr !== null && dbr <= 0.4 },
    { label: "LTV rumah pertama maksimal 90%", value: `${(ltv * 100).toFixed(0)}%`, ok: ltv <= 0.9 + 1e-9 },
    { label: "Proyek developer kerja sama", value: "Terdaftar", ok: true },
    { label: "Dokumen lengkap dan valid", value: docsOk ? "lengkap" : "belum lengkap", ok: docsOk },
  ];
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const components = [
    { label: "Riwayat kredit", value: slikScore ?? 70 },
    { label: "Kapasitas bayar (DBR)", value: dbr === null ? 0 : clamp(100 - Math.max(0, dbr - 0.2) * 250) },
    { label: "Stabilitas pekerjaan", value: tenureYears === null ? 0 : clamp(50 + tenureYears * 8) },
    { label: "Agunan dan LTV", value: clamp(100 - (ltv - 0.7) * 100) },
    { label: "Kelengkapan data", value: docsOk ? 95 : 60 },
  ];
  const score = Math.round((components.reduce((a, x) => a + x.value, 0) / components.length) * 10);
  return { checks, passed: checks.every((x) => x.ok), score, components, dbr };
}

const racText = (nama: string) =>
  `Terima kasih, ${nama}, semua dokumen sudah lengkap dan terverifikasi ✅\n\nPengajuan Kakak sedang diputuskan oleh bank. Saya kabari begitu ada hasil.`;

/** Siklus: setelah profil dan dokumen lengkap, jalankan RAC dan skor lalu minta keputusan pemutus. Juga membuka kembali keputusan saat nasabah mengirim berkas info. */
export async function portalCycle(store: AgentStore, now: Date) {
  const s = await store.settings();
  if (!s.enabled) return 0;
  let n = 0;
  const [prospects, customers] = await Promise.all([store.prospects(), store.customers()]);
  for (const p of prospects.filter((x) => x.portal && x.status === "aktif")) {
    const st = p.portal!, lead = p.lead_id;
    const c = customers.find((x) => x.lead_id === lead);
    const consent = await store.consent(lead);
    if (!c || !consent?.opted_in_at || consent.opted_out_at || consent.paused) continue;
    if (st.stage === "berjalan" && st.applied_at && !st.closed) {
      const o = await loadOnboarding(store, lead, now);
      if (!(o.snapshot.slikDone && o.snapshot.profileDone && o.snapshot.docGaps === 0)) continue;
      const a = await assessPortal(store, c, p, now, true);
      const nama = greet(c.name);
      await store.saveProspect({ ...p, portal: { ...st, stage: "persetujuan", rac: { at: now.toISOString(), checks: a.checks, passed: a.passed }, score: { value: a.score, components: a.components }, approval: { status: "menunggu", at: now.toISOString() } } });
      await say(store, lead, `portal-rac:${lead}`, racText(nama), now, { kind: "program_update" as never });
      await escalateToAdmin(store, { lead_id: lead, key: `portal-approval:${lead}`, reason: `Memo kredit ${st.app_no ?? ""} menunggu keputusan (skor ${a.score}, RAC ${a.checks.filter((x) => x.ok).length}/${a.checks.length}). Buka Inbox, panel KPR BRI, lalu putuskan.`, trigger: "Persetujuan KPR" }, now);
      n++;
    }
  }
  return n;
}

export type PortalDecision = { ok: true } | { ok: false; reason: string };
/** Keputusan pemutus kredit dari admin: setuju (SP3K dikirim) atau minta info tambahan. */
export async function decidePortalApproval(store: AgentStore, leadId: string, decision: "setuju" | "info", actor: string, now: Date, note?: string): Promise<PortalDecision> {
  const p = (await store.prospects()).find((x) => x.lead_id === leadId);
  const st = p?.portal;
  if (!p || !st) return { ok: false, reason: "Bukan pengajuan dari portal." };
  if (st.stage !== "persetujuan" || st.approval?.status !== "menunggu") return { ok: false, reason: "Pengajuan ini tidak sedang menunggu keputusan." };
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  const nama = greet(c?.name);
  if (decision === "info") {
    await store.saveProspect({ ...p, portal: { ...st, approval: { status: "info", at: now.toISOString(), by: actor, note } } });
    await say(store, leadId, `portal-info:${leadId}:${now.getTime()}`, `${nama}, bank meminta satu dokumen tambahan: ${note?.trim() || "bukti dana uang muka (mutasi tabungan)"}. Silakan kirim di chat ini ya.`, now);
    await store.audit({ actor, lead_id: leadId, action_id: null, kind: "portal_approval", body: null, reason: note ?? null, result: "minta info tambahan" });
    return { ok: true };
  }
  const l = listingByCode(st.code) ?? LISTINGS[0];
  await store.saveProspect({ ...p, portal: { ...st, stage: "sp3k", approval: { status: "disetujui", at: now.toISOString(), by: actor, note }, sp3k_at: now.toISOString() } });
  await say(store, leadId, `portal-sp3k:${leadId}`, `*Selamat, ${nama}! KPR Kakak disetujui.* 🎉\n\nSP3K untuk ${l.name} dengan plafon ${rp(simulate(l.price, st.dp, st.tenor).loan)} sudah terbit dan saya lampirkan di sini. Silakan periksa lalu konfirmasi: kalau sudah sesuai, balas *SETUJU* ya, Kak.`, now, { kind: "program_update" as never, data: { portal_sp3k: true } });
  await store.audit({ actor, lead_id: leadId, action_id: null, kind: "portal_approval", body: null, reason: note ?? null, result: "disetujui, SP3K diantrekan" });
  return { ok: true };
}

/** Data ringkas untuk panel admin. */
export async function portalPanel(store: AgentStore, leadId: string) {
  const p = (await store.prospects()).find((x) => x.lead_id === leadId);
  if (!p?.portal) return null;
  const l = listingByCode(p.portal.code);
  return { ...p.portal, house: l ? { name: l.name, price: l.price, developer: l.developer } : null };
}


/** PDF SP3K untuk lampiran pesan (dipanggil pengirim). */
export async function portalSp3kAttachment(store: AgentStore, leadId: string, now: Date): Promise<{ bytes: Uint8Array; name: string } | null> {
  const p = (await store.prospects()).find((x) => x.lead_id === leadId);
  const st = p?.portal;
  if (!p || !st) return null;
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  const l = listingByCode(st.code) ?? LISTINGS[0];
  const s = simulate(l.price, st.dp, st.tenor);
  const fmt = (d: Date) => new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "long", year: "numeric" }).format(d);
  const detail = (await store.snapshot(leadId, "detail").catch(() => null)) as Record<string, any> | null;
  const ocr = ocrFieldsFor(await store.snapshot(leadId, "ocr").catch(() => null), "borrower") ?? {};
  const ktp: Record<string, any> = { ...ocr, ...(detail?.id_card_extract ?? {}) };
  const pick = (...v: unknown[]) => v.map((x) => (typeof x === "string" ? x.trim() : "")).find(Boolean) || "";
  const dobIso = sourceDob(detail, wibDate(now));
  const pob = pick(ktp.place_of_birth, ktp.tempat_lahir, ktp.birth_place);
  const ttl = [pob, dobIso ? fmt(new Date(dobIso + "T00:00:00+07:00")) : ""].filter(Boolean).join(", ");
  let person: Record<string, any> = {};
  try { person = (c?.state ? initialEnrichment(c.state).borrower : {}) as Record<string, any>; } catch { person = {}; }
  const a = c ? await assessPortal(store, c, p, now, true).catch(() => null) : null;
  const nik = pick(ktp.nik);
  const debtor: [string, string][] = ([
    ["NIK", nik ? nik.slice(0, 6) + "******" + nik.slice(-4) : ""],
    ["Tempat, tanggal lahir", ttl],
    ["Alamat sesuai KTP", ktpAddress(ktp)],
    ["Pekerjaan", pick(person.employment, ktp.occupation, ktp.pekerjaan)],
    ["Perusahaan", pick(person.employer)],
    ["Penghasilan bersih", Number(person.salary) > 0 ? rp(Number(person.salary)) : ""],
    ["No. WhatsApp", pick(detail?.phone)],
  ] as [string, string][]).filter(([, v]) => v);
  const { portalSp3kPdf } = await import("../portal-sp3k-pdf");
  const bytes = await portalSp3kPdf({
    debtor, scoreLine: a ? `Skor kredit ${a.score} / 1000  ·  RAC ${a.checks.filter((x) => x.ok).length}/${a.checks.length} terpenuhi${a.dbr === null ? "" : `  ·  DBR ${(a.dbr * 100).toFixed(1).replace(".", ",")}%`}` : undefined,
    number: `SP3K/${st.app_no ?? "KPR"}/${wibDate(now).slice(0, 4)}`, date: fmt(now), validUntil: fmt(new Date(now.getTime() + 30 * DAY)),
    name: c?.name && !/^(draf|draft|prospek\b)/i.test(c.name.trim()) ? c.name : "Debitur", product: "KPR Non Subsidi", object: `${l.name}, ${l.cluster}`, developer: l.developer,
    price: rp(s.price), loan: rp(s.loan), tenor: `${s.tenor} tahun`, rate: "4,75% fix 3 tahun, lalu floating", installment: rp(s.promoInstallment),
    provision: "Rp 0 (promo)", admin: rp(SIM.adminFee), insurance: rp(Math.round((s.loan * SIM.insuranceRate) / 1000) * 1000),
  });
  return { bytes, name: `SP3K-${st.app_no ?? "KPR"}.pdf` };
}
