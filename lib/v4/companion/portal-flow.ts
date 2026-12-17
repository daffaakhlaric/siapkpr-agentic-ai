// Alur KPR dari portal rumah (demo Bank BRI). Nasabah mengirim pesan dari portal dengan kode rumah; Jennie memandu 14 langkah:
// portal, kebutuhan, rumah, promo, pilih, ajukan, KTP, SLIK dan DBR, dokumen, RAC, skor, persetujuan, SP3K, akad.
// Langkah KTP, SLIK, pertanyaan profil (RAC), dan dokumen memakai mesin yang sudah ada; di sini hanya bagian depan dan belakangnya.
// Kol dibaca dari hasil SLIK nyata (tidak ada sakelar). RAC, skor, dan SP3K ilustrasi untuk demo; aturan uang/skor/RAC V4 tidak disentuh.
import { ageOn } from "../simple-rac";
import { enrichmentSchema, initialEnrichment } from "../enrichment";
import { jakartaDate, sourceDob } from "../birth-date";
import { BANKS, bankFromText, bankOf, type PortalBank } from "../portal-bank";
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
import { browse, codesIn, guardReply } from "./portal-agent";
import { BANK_PROMOS, DBR_MAX, DBR_STRESS_MAX, LISTINGS, PORTAL_DOC_SLOTS, SIM, listingByCode, listingFromText, rp, short, simChoice, simSnapshot, simulate, type Listing, type PortalState, type SimSnapshot } from "./portal-listings";
import { portalWho } from "./portal-who";
import { parseRupiah } from "./profile-chat";
import { fillWizard } from "./wizard-fill";
import { mapDocument } from "./document-intake";
import { readEvidence } from "./document-evidence";
import { classifyDocument, type DocKind, type Owner } from "./document-router";
import type { Prospect } from "./prospect";
import { slikFacts, slikMessageVars, type SlikFacts } from "./recommend";
import { loadOnboarding } from "./onboarding";

export const PORTAL_SOURCE = BANKS.bri.source;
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
export function houseText(l: Listing, bank: PortalBank = "bri") {
  return [
    `Halo 👋 Saya Jennie, asisten KPR ${BANKS[bank].name}. Terima kasih sudah tertarik dengan *${l.name}*.`,
    `🏠 ${l.name}, ${l.cluster}\nLB ${l.lb} m² / LT ${l.lt} m² · ${l.kt} KT ${l.km} KM\nHarga ${rp(l.price)}\nDeveloper: ${l.developer}`,
  ].join("\n\n");
}
export function simText(l: Listing, st?: Pick<PortalState, "dp" | "tenor">) {
  const s = simulate(l.price, st?.dp, st?.tenor);
  return [
    `*${l.name}* pilihan yang bagus. Ini simulasi KPR-nya:`,
    `• Harga rumah: ${rp(s.price)}\n• Uang muka ${s.dpPercent}%: ${rp(s.dp)}\n• Plafon KPR: ${rp(s.loan)}\n• Tenor: ${s.tenor} tahun\n• Angsuran tahun 1–3 (fix ${String(SIM.promoRate * 100).replace(".", ",")}%): ${rp(s.promoInstallment)}\n• Angsuran setelahnya (asumsi floating 11%): ${rp(s.floatInstallment)}`,
    `Mau langsung ajukan KPR? Prosesnya bisa diselesaikan di sini. Balas *AJUKAN* untuk melanjutkan.`,
  ].join("\n\n");
}
const ktpText = (app: string) =>
  `Siap, aplikasi KPR *${app}* sudah saya buat. Langkah pertama: kirim foto KTP Anda. KTP dipakai untuk memeriksa riwayat kredit lewat SLIK OJK (berlaku 180 hari, Anda bisa menarik persetujuan kapan saja). Dengan mengirim foto KTP setelah pesan ini, Anda menyetujui pemeriksaan tersebut.`;

/* ---------- masuk dari portal ---------- */
/** Nomor baru yang mengirim kode rumah. true bila ditangani (nomor baru dibuat sebagai prospek). Pemanggil menjamin organisasinya benar. */
export async function handlePortalEntry(store: AgentStore, msg: Inbound, now: Date, refs: { project_id: string; company_id: string } = { project_id: "portal-bri", company_id: "portal-bri" }): Promise<boolean> {
  const phone = normalizePhone(msg.from);
  const listing = msg.text ? listingFromText(msg.text) : null;
  if (!phone || !listing) return false;
  const bank = bankFromText(msg.text);
  if ((await store.consentsByPhone(store.hashPhone(phone))).length) return false; // nomor yang sudah dikenal ditangani handleInbound
  const lead = await store.createProspectLead(`Prospek ····${phone.slice(-4)}`, refs);
  await store.saveConsent({ lead_id: lead, phone, phone_hash: store.hashPhone(phone), opted_in_at: now.toISOString(), opted_out_at: null, source: BANKS[bank].source, paused: false, paused_reason: null });
  const state: PortalState = { code: listing.code, ...(bank === "btn" ? { bank } : {}), stage: "rumah", started_at: now.toISOString(), ...simChoice(msg.text ?? "") };
  state.sim = simSnapshot(listing, state, now);
  await store.saveProspect({ lead_id: lead, nickname: null, source: "portal" as never, project: listing.name, registered_by: "portal", funnel: { registered_at: now.toISOString(), consented_at: now.toISOString() }, status: "aktif", portal: state });
  await store.audit({ actor: "agen", lead_id: lead, action_id: null, kind: "opt_in", body: null, reason: BANKS[bank].source, result: `nasabah memulai percakapan dari portal (${listing.code})` });
  if (!(await store.insertMessage({ lead_id: lead, direction: "in", author: "customer", body: msg.text, status: "diterima", wa_id: msg.wa_id, action_id: null, at: now.toISOString() }))) return true;
  await say(store, lead, `portal-house:${lead}`, houseText(listing, bank), now);
  await say(store, lead, `portal-sim:${lead}`, simText(listing, state), new Date(now.getTime() + 1));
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
  const asksAbout = codesIn(text).length >= 2 || /promo|diskon|cashback|syarat|mirip|serupa|banding/i.test(text);
  const guard = guardReply(text);
  if (guard) return reply(`portal-guard:${lead}:${msg.wa_id}`, guard);
  // Ganti rumah setelah AJUKAN dan sebelum pengajuan masuk ke bank: dengan konfirmasi satu kali, dokumen yang sudah ada tetap.
  if (st.stage === "berjalan" || st.stage === "penghasilan" || st.stage === "dokumen") {
    const pend = st.prefs?.pendingSwitch ? listingByCode(st.prefs.pendingSwitch) : null;
    const prefs = { rejected: [], ...(st.prefs ?? {}) };
    if (pend && AGREE.test(text) && text.length <= 30) {
      const sim = simSnapshot(pend, st, now);
      await store.saveProspect({ ...p, project: pend.name, portal: { ...st, code: pend.code, sim, prefs: { ...prefs, pendingSwitch: undefined } } });
      await saveProperty(store, c, pend, sim, now);
      await store.audit({ actor: "agen", lead_id: lead, action_id: null, kind: "wizard_fill", body: null, reason: "ganti_properti", result: `Rumah pengajuan diganti dari ${st.code} ke ${pend.code}` });
      return reply(`portal-switch-ok:${lead}:${msg.wa_id}`, `Sudah saya ganti ke *${pend.name}* (${pend.code}), harga ${rp(pend.price)}. Plafon KPR dan angsurannya sudah dihitung ulang, dokumen yang sudah Anda kirim tetap tersimpan. Kita lanjut dari langkah tadi ya.`);
    }
    if (picked && picked.code !== st.code && /(ganti|pindah|ubah|beralih|jadi|saja|aja)/i.test(text)) {
      await save({ prefs: { ...prefs, pendingSwitch: picked.code } });
      const s = simulate(picked.price, st.dp, st.tenor);
      return reply(`portal-switch-ask:${lead}:${msg.wa_id}`, `Ganti pengajuan dari ${listingByCode(st.code)?.name ?? st.code} ke *${picked.name}* (${picked.code})?\nHarga ${rp(picked.price)}, uang muka ${s.dpPercent}% ${rp(s.dp)}, angsuran tahun 1–3 ${rp(s.promoInstallment)}. Dokumen yang sudah dikirim tetap dipakai. Balas *YA* untuk mengganti.`);
    }
  } else if (picked && picked.code !== st.code && /(ganti|pindah|ubah)/i.test(text) && ["persetujuan", "sp3k", "akad"].includes(st.stage)) {
    await escalateToAdmin(store, { lead_id: lead, key: `portal-switch-admin:${lead}:${msg.wa_id}`, reason: `Nasabah ingin mengganti rumah ke ${picked.code} setelah pengajuan diproses bank.`, trigger: "Ganti rumah" }, now);
    return reply(`portal-switch-late:${lead}:${msg.wa_id}`, "Pengajuan Anda sudah diproses bank, jadi pergantian rumah perlu dibantu petugas. Sudah saya teruskan ke tim, mereka akan menghubungi Anda.");
  }
  if (st.stage === "rumah") {
    if (picked && picked.code !== st.code && !asksAbout) {
      await store.saveProspect({ ...p, project: picked.name, portal: { ...st, code: picked.code, sim: simSnapshot(picked, st, now) } });
      if (live) { await say(store, lead, `portal-house:${lead}:${msg.wa_id}`, houseText(picked, st.bank ?? "bri"), now); await say(store, lead, `portal-sim:${lead}:${msg.wa_id}`, simText(picked, st), new Date(now.getTime() + 1)); }
      return "answered";
    }
    if (APPLY.test(text) && text.length <= 40 && !browse(text, st)) {
      const app = appNoOf(lead, now);
      const sim = simSnapshot(listingByCode(st.code) ?? LISTINGS[0], st, now);
      await save({ stage: "berjalan", applied_at: now.toISOString(), app_no: app, sim });
      await saveProperty(store, c, listingByCode(st.code) ?? LISTINGS[0], sim, now);
      if (live) await say(store, lead, `ktp-notice:${lead}`, ktpText(app), now, { kind: "ktp_notice" as never });
      return "answered";
    }
    const b = browse(text, st);
    if (b) {
      if (b.recompute) {
        const cur = listingByCode(st.code) ?? LISTINGS[0];
        const ch = simChoice(text), next = { ...st, ...(ch.dp ? { dp: ch.dp } : {}), ...(ch.tenor ? { tenor: ch.tenor } : {}) };
        await store.saveProspect({ ...p, portal: { ...next, sim: simSnapshot(cur, next, now), prefs: b.prefs } });
        if (live) await say(store, lead, `portal-sim:${lead}:${msg.wa_id}`, simText(cur, next), now);
        return "answered";
      }
      await store.saveProspect({ ...p, portal: { ...st, prefs: b.prefs } });
      return reply(`portal-browse:${lead}:${msg.wa_id}`, b.reply);
    }
    return null;
  }
  if (st.stage === "penghasilan") {
    const amount = parseRupiah(text);
    if (!amount) return reply(`portal-income-ask:${lead}:${msg.wa_id}`, "Maaf, angkanya belum terbaca. Berapa penghasilan bersih per bulan? Contoh: 15 juta.");
    await saveIncome(store, c, amount, text, now);
    await save({ stage: "dokumen", income: amount, docs: {} });
    return reply(`portal-docs:${lead}`, docsText());
  }
  if (st.stage === "dokumen") return portalDocText(store, p, c, msg, text, now, live);
  if (st.stage === "persetujuan" && st.approval?.status === "info") {
    await save({ approval: { ...st.approval, status: "menunggu", at: now.toISOString() } });
    await escalateToAdmin(store, { lead_id: lead, key: `portal-approval:${lead}:${msg.wa_id}`, reason: "Nasabah menjawab permintaan info tambahan. Putuskan kembali dari panel KPR BRI di Inbox.", trigger: "Persetujuan KPR" }, now);
    return reply(`portal-info-ok:${lead}:${msg.wa_id}`, "Terima kasih. Infonya sudah saya teruskan ke tim bank untuk diputuskan.");
  }
  if (st.stage === "sp3k" && AGREE.test(text) && text.length <= 60) {
    const slots = akadSlots(now);
    await save({ stage: "akad", accepted_at: now.toISOString(), akad: { slots } });
    const lk = listingByCode(st.code) ?? LISTINGS[0];
    return reply(`portal-akad:${lead}`, akadText(slots, lk.developer, akadFee(lk, st), (await portalWho(store, lead, c.name)).sapa));
  }
  if (st.stage === "akad" && st.akad && !st.akad.chosen) {
    const m = text.match(/^\s*([1-3])\b/);
    if (m && st.akad.slots[+m[1] - 1]) {
      const chosen = st.akad.slots[+m[1] - 1];
      await save({ stage: "selesai", akad: { ...st.akad, chosen }, done_at: now.toISOString() });
      await escalateToAdmin(store, { lead_id: lead, key: `portal-akad-admin:${lead}`, reason: `Jadwal akad dikunci nasabah: ${chosen} WIB.`, trigger: "Akad KPR" }, now);
      const done = await reply(`portal-akad-set:${lead}`, `Jadwal akad terkunci: *${chosen} WIB*. Daftar dokumen yang perlu dibawa menyusul di bawah, dan saya ingatkan lagi H-3 dan H-1. Selamat, sebentar lagi rumah baru!`);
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
const akadText = (slots: string[], developer: string, fee: number, sapa: string) =>
  `Langkah terakhir: akad kredit. ${sapa[0].toUpperCase() + sapa.slice(1)} tinggal menyiapkan bukti setor uang muka ke ${developer} dan setoran biaya akad ${rp(fee)}.\n\nPilih jadwal akad di kantor cabang bersama notaris, balas dengan angka 1, 2, atau 3:\n${slots.map((s, i) => `${i + 1}. ${s}`).join("\n")}`;
const AKAD_DOCS = `Daftar dokumen yang perlu dibawa saat akad:\n• KTP dan KK asli\n• Buku nikah asli (bila sudah menikah)\n• NPWP\n• SP3K yang sudah ditandatangani\n• Dokumen tanah dan IMB/PBG dari developer\n• Polis asuransi\n• Bukti setor uang muka ke developer\n• Bukti setoran biaya akad`;

/* ---------- hasil SLIK untuk prospek portal ---------- */
/** Pertanyaan penghasilan, dikirim setelah hasil SLIK (dan PDF-nya) agar urutannya hasil dulu baru pertanyaan. */
export async function portalAskIncome(store: AgentStore, leadId: string, now: Date) {
  const p = (await store.prospects()).find((x) => x.lead_id === leadId);
  if (p?.portal?.stage !== "penghasilan") return null;
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  const who = await portalWho(store, leadId, c?.name);
  return say(store, leadId, `portal-income-q:${leadId}`, `Satu pertanyaan singkat, ${who.sebut}: berapa penghasilan bersih per bulan?`, now);
}

/** Resume teks + keputusan lanjut/berhenti dari hasil SLIK nyata. Mengembalikan baris pesan resume (null bila sudah pernah). */
export async function portalSlikResult(store: AgentStore, p: Prospect, c: Customer | undefined, latest: { at: string; raw: unknown }, facts: SlikFacts, now: Date) {
  const lead = p.lead_id, st = p.portal!;
  const who = await portalWho(store, lead, c?.name);
  const v = slikMessageVars(facts, "tim");
  const stop = facts.bad > 0;
  const kinds = /\(([^)]*)\)/.exec(v.bermasalah)?.[1]?.split(",").map((x) => x.trim().replace(/^\d+\s*/, "")).filter(Boolean) ?? [];
  const fasilitas = kinds.length === 1 ? `fasilitas ${kinds[0]}` : "fasilitas kredit";
  const body = stop
    ? `Terima kasih sudah mengajukan, ${who.sebut}. Dari hasil pengecekan riwayat kredit, saat ini ada ${fasilitas} yang tercatat menunggak, sehingga pengajuan KPR belum bisa kami lanjutkan.\n\nYang bisa ${who.sapa} lakukan:\n• Melunasi tunggakan dan meminta surat keterangan lunas\n• Menunggu status di SLIK diperbarui menjadi lancar\n• Mengajukan kembali di portal ini, data ${who.sapa} sudah tersimpan\n\nPetugas kami juga akan menghubungi ${who.sapa} untuk membantu.`
    : `Riwayat kredit ${who.sapa} lancar.`;
  const row = await say(store, lead, `prospect-slik:${lead}`, body, now, { kind: "program_update" as never, data: { slik_resume: false } });
  if (!row) return null;
  await store.saveProspect({ ...p, path: bankOf(st).path, agreed_at: p.agreed_at ?? now.toISOString(), funnel: { ...p.funnel, slik_at: p.funnel.slik_at ?? latest.at }, portal: stop ? { ...st, stage: "ditolak" as const, closed: { reason: "Ada fasilitas Kol 3-5 aktif di SLIK", at: now.toISOString() } } : { ...st, stage: "penghasilan" as const }, ...(stop ? { declined_at: now.toISOString() } : {}) });
  if (stop) await escalateToAdmin(store, { lead_id: lead, key: `portal-closed:${lead}`, reason: "Pengajuan KPR ditutup otomatis: SLIK menunjukkan fasilitas macet aktif. Tindak lanjuti nasabah bila perlu.", trigger: "KPR ditutup di tahap SLIK" }, now);
  return row;
}

/* ---------- penghasilan dan dokumen (masuk ke profil dan tab Dokumen di sistem) ---------- */
const docsText = () => `Kabar baik, pengajuan bisa lanjut. Mohon lengkapi dokumen berikut:\n${PORTAL_DOC_SLOTS.map((d, i) => `${i + 1}. ${d.label}`).join("\n")}\n\nKirim fotonya di chat ini, boleh sekaligus (rekening koran dan slip gaji boleh per bulan). Untuk kontak HRD, cukup ketik nama, email, dan teleponnya.`;
const missingSlots = (st: PortalState) => PORTAL_DOC_SLOTS.filter((d) => !st.docs?.[d.id]);
const leftText = (st: PortalState) => missingSlots(st).map((d) => `• ${d.label}`).join("\n");

/** Hasil simulasi KPR disimpan ke profil properti nasabah lewat jalur wizard (tab Simulasi, Profil keuangan, dan perhitungan RPC ikut terisi). Gagal tidak menghentikan alur. */
async function saveProperty(store: AgentStore, c: Customer, l: Listing, sim: SimSnapshot, now: Date) {
  const actor = store.agentActor;
  if (!actor) return false;
  try {
    const fresh = (await store.customers()).find((x) => x.lead_id === c.lead_id) ?? c;
    const base = fresh.state ? initialEnrichment(fresh.state) : enrichmentSchema.parse({});
    const data = { ...base, property: { ...base.property, project: l.name, name: `${l.name}, ${l.cluster}`, price: sim.price, kpr: sim.loan, tenor_years: sim.tenor, installment: sim.promo_installment, rate_pct: Math.round(sim.promo_rate * 10000) / 100 } };
    await store.transact(c.lead_id, actor, "enrichment-save", { data });
    await store.audit({ actor: actor.id, lead_id: c.lead_id, action_id: null, kind: "wizard_fill", body: null, reason: "property", result: `Simulasi KPR portal disimpan: ${l.name}, plafon ${rp(sim.loan)}, ${sim.tenor} tahun` });
    void now;
    return true;
  } catch { return false; }
}

/** Penghasilan dari jawaban nasabah disimpan ke profil (enrichment) lewat jalur yang sama dengan wizard. Gagal tidak menghentikan alur: nilainya tetap ada di status portal. */
async function saveIncome(store: AgentStore, c: Customer, amount: number, quote: string, now: Date) {
  const actor = store.agentActor;
  const fresh = (await store.customers()).find((x) => x.lead_id === c.lead_id) ?? c;
  if (!actor) return false;
  try {
    const res = fillWizard(fresh.state ? initialEnrichment(fresh.state) : enrichmentSchema.parse({}), { salary: amount }, quote, { today: jakartaDate(now), now: now.toISOString() });
    if (!res.tersimpan.includes("salary")) return false;
    await store.transact(c.lead_id, actor, "enrichment-save", { data: res.data });
    await store.audit({ actor: actor.id, lead_id: c.lead_id, action_id: null, kind: "wizard_fill", body: quote.slice(0, 300), reason: "salary", result: "Penghasilan disimpan dari jawaban portal KPR" });
    return true;
  } catch { return false; }
}

const SLOT_BY_KIND: Partial<Record<DocKind, string>> = { kk: "kk", ktp: "pasangan", salary: "slip", statement: "rekening", employment: "skk" };
const SAVE_AS: Record<string, { kind: DocKind; owner: Owner }> = {
  kk: { kind: "kk", owner: "borrower" }, pasangan: { kind: "ktp", owner: "co_borrower" }, npwp: { kind: "other", owner: "borrower" },
  slip: { kind: "salary", owner: "borrower" }, rekening: { kind: "statement", owner: "borrower" }, skk: { kind: "employment", owner: "borrower" },
};
/** Menebak slot dokumen dari kata-kata nasabah (keterangan foto atau balasan teks). */
const slotFromWords = (t: string): string | null => {
  if (/\bnpwp\b/i.test(t)) return "npwp";
  if (/buku nikah|akta nikah|surat nikah/i.test(t)) return "pasangan";
  if (/\bktp\b.*\b(pasangan|suami|istri|isteri)\b|\b(pasangan|suami|istri|isteri)\b.*\bktp\b/i.test(t)) return "pasangan";
  if (/kartu keluarga|\bkk\b/i.test(t)) return "kk";
  if (/\bslip\b|gaji/i.test(t)) return "slip";
  if (/rekening|mutasi/i.test(t)) return "rekening";
  if (/keterangan kerja|\bskk\b/i.test(t)) return "skk";
  return null;
};
const whichText = () => `Berkas ini dokumen yang mana? Balas dengan nomornya:\n${PORTAL_DOC_SLOTS.map((d, i) => `${i + 1}. ${d.label}`).join("\n")}`;
const HRD_RE = /[\w.+-]+@[\w-]+\.[\w.]+|(?:\+62|62|0)\s*8[\d\s-]{7,}|\b0\d{1,3}[\s-]?\d{6,}/;

/** Waktu tenang sebelum membalas: nasabah yang mengirim banyak berkas sekaligus dibalas sekali saja setelah berhenti. */
const DOC_QUIET_MS = 45_000;
/** Tandai ada berkas/teks dokumen baru; balasan ditunda sampai nasabah berhenti mengirim (lihat portalCycle). */
async function touchDocs(store: AgentStore, p: Prospect, st: PortalState, now: Date) {
  await store.saveProspect({ ...p, portal: { ...st, docs_touch_at: now.toISOString() } });
  return "answered" as const;
}
const docsSummary = (st: PortalState) => {
  const got = PORTAL_DOC_SLOTS.filter((d) => st.docs?.[d.id] === "ada").map((d) => `• ${d.label}${(st.docs_count?.[d.id] ?? 0) > 1 ? ` (${st.docs_count![d.id]} file)` : ""}`);
  const left = missingSlots(st);
  const unknown = st.pending_file ? 1 + (st.queue?.length ?? 0) : 0;
  return [
    got.length ? `Berkas yang sudah saya terima:\n${got.join("\n")}` : "",
    left.length ? `Masih kurang:\n${leftText(st)}` : "",
    unknown ? `Ada ${unknown} berkas yang belum bisa saya kenali. ${unknown > 1 ? "Berkas pertama dokumen" : "Berkas ini dokumen"} yang mana? Balas dengan nomornya:\n${PORTAL_DOC_SLOTS.map((d, i) => `${i + 1}. ${d.label}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
};
/** Setelah tenang: lengkap berarti lanjut ke pemeriksaan; kurang atau ada berkas tak dikenal berarti satu balasan ringkas. */
async function flushDocs(store: AgentStore, p: Prospect, now: Date): Promise<Prospect> {
  const st = p.portal!, lead = p.lead_id;
  const touch = st.docs_touch_at ?? now.toISOString();
  const next: Prospect = { ...p, portal: { ...st, docs_touch_at: undefined, ...(!missingSlots(st).length && !st.pending_file ? { docs_done_at: now.toISOString() } : {}) } };
  await store.saveProspect(next);
  if (!next.portal!.docs_done_at) await say(store, lead, `portal-docs-ack:${lead}:${touch}`, docsSummary(st), now);
  return next;
}

/** Teks di tahap dokumen: nomor untuk berkas yang menunggu, kontak HRD, atau pasangan tidak ada. Selain itu hanya pengingat sisa dokumen (tidak jatuh ke alur SiapKPR). */
async function portalDocText(store: AgentStore, p: Prospect, c: Customer, msg: Inbound, text: string, now: Date, live: boolean) {
  const lead = c.lead_id;
  let st = p.portal!;
  const put = async (patch: Partial<PortalState>) => { st = { ...st, ...patch }; await store.saveProspect({ ...p, portal: st }); };
  const num = /^\s*([1-7])\s*[.)]?\s*$/.exec(text);
  const words = st.pending_file ? slotFromWords(text) : null;
  if (st.pending_file && (num || words)) {
    const slotId = num ? PORTAL_DOC_SLOTS[+num[1] - 1].id : words!;
    const [next, ...rest] = st.queue ?? [];
    const st1: PortalState = { ...st, pending_file: next, queue: rest };
    const saved = await storeSlot(store, p, c, st1, slotId, st.pending_file, msg, now, live);
    if (next) { if (live) await say(store, lead, `portal-doc-which:${lead}:${next.path}`, whichText(), now); return "answered" as const; }
    await flushDocs(store, saved, now); // jawaban terakhir: langsung dibalas ringkasan atau lanjut
    return "answered" as const;
  }
  const email = HRD_RE.test(text) && !/^\s*[1-7]\s*$/.test(text);
  if (email && !st.docs?.hrd) {
    await store.audit({ actor: "agen", lead_id: lead, action_id: null, kind: "portal_hrd", body: text.slice(0, 300), reason: null, result: "Kontak HRD diterima dari nasabah portal" });
    await put({ hrd: text.slice(0, 300), docs: { ...st.docs, hrd: "ada" } });
    return touchDocs(store, p, st, now);
  }
  if (/\b(belum menikah|lajang|single|tidak ada pasangan|belum nikah)\b/i.test(text) && !st.docs?.pasangan) {
    await put({ docs: { ...st.docs, pasangan: "lewati" } });
    return touchDocs(store, p, st, now);
  }
  return touchDocs(store, p, st, now); // teks lain: tidak dibalas satu per satu, ringkasan menyusul
}

async function storeSlot(store: AgentStore, p: Prospect, c: Customer, st0: PortalState, slotId: string, file: { path: string; name: string; bytes?: Uint8Array; mime?: string }, msg: Inbound, now: Date, live: boolean) {
  const lead = c.lead_id;
  const label = PORTAL_DOC_SLOTS.find((d) => d.id === slotId)!.label;
  void msg; void live;
  const as = SAVE_AS[slotId];
  let bytes = file.bytes, mime = file.mime;
  if (!bytes) {
    bytes = (await store.readFile(file.path).catch(() => null)) ?? undefined;
    mime = /\.pdf$/i.test(file.name) ? "application/pdf" : "image/jpeg";
  }
  if (as && bytes && mime) {
    const docId = await mapDocument(store, { leadId: lead, path: file.path, bytes, mime, name: file.name, kind: as.kind, owner: as.owner, periods: [], meta: {}, note: `Dikumpulkan lewat alur portal KPR BRI: ${label}.` }, now);
    if (!docId) await escalateToAdmin(store, { lead_id: lead, key: `portal-doc-fail:${lead}:${slotId}`, reason: `Berkas ${label} dari nasabah portal tersimpan tetapi gagal dipetakan ke tab Dokumen. Petakan manual.`, trigger: "Dokumen portal" }, now);
  }
  const st = { ...st0, docs: { ...st0.docs, [slotId]: "ada" as const }, docs_count: { ...st0.docs_count, [slotId]: (st0.docs_count?.[slotId] ?? 0) + 1 }, docs_touch_at: now.toISOString() };
  const saved = { ...p, portal: st };
  await store.saveProspect(saved);
  return saved;
}

/** Berkas (foto atau dokumen) di tahap dokumen: dikenali dari isi, keterangan, atau nomor; yang tidak jelas ditanyakan nomornya. */
export async function handlePortalFile(store: AgentStore, c: Customer, msg: Inbound, now: Date, live: boolean): Promise<"answered" | null> {
  const p = (await store.prospects()).find((x) => x.lead_id === c.lead_id);
  const st = p?.portal;
  const file = msg.document ?? msg.image;
  if (!p || !st || st.stage !== "dokumen" || !file) return null;
  const lead = c.lead_id;
  const name = (msg.document?.name ?? "") || "foto-whatsapp";
  // Penyimpanan bisa gagal sesaat (jaringan ke penyimpanan): diulang tiga kali sebelum menyerah, dan nasabah diberi tahu supaya mengirim ulang (bukan diam).
  let saved: { path: string } | null = null;
  for (let attempt = 1; attempt <= 3 && !saved; attempt++) {
    saved = await store.saveFile(lead, file.bytes, file.mime, name, "whatsapp-masuk").catch((e) => { console.error(`Berkas portal gagal disimpan (percobaan ${attempt}/3): ${e instanceof Error ? e.message : "galat"}`); return null; });
    if (!saved && attempt < 3) await new Promise((r) => setTimeout(r, attempt * 700));
  }
  if (!saved) {
    await escalateToAdmin(store, { lead_id: lead, key: `portal-doc-save:${msg.wa_id}`, reason: "Berkas dokumen portal gagal disimpan setelah tiga percobaan. Nasabah sudah diminta mengirim ulang.", trigger: "Dokumen portal" }, now);
    if (live) await queueMessage(store, { lead_id: lead, kind: "answer_question", trigger: "Portal KPR", dedupe_key: `portal-doc-save-reply:${msg.wa_id}`, status: "disetujui", autonomy: "otomatis", reason: null, body: "Maaf, satu berkas tadi belum berhasil saya simpan. Mohon kirim ulang file itu ya, yang lain sudah aman.", data: { prospect: true, portal: true }, recipient: "customer", reply: true, not_after: wibDate(new Date(now.getTime() + DAY)) }, now);
    return "answered";
  }
  const caption = (msg.text ?? "").trim();
  let slot: string | null = null;
  const cap = /^\s*([1-7])\b/.exec(caption);
  if (cap) slot = PORTAL_DOC_SLOTS[+cap[1] - 1].id;
  if (!slot) slot = slotFromWords(`${caption} ${name.replace(/\.[a-z0-9]+$/i, "").replace(/[_\-.]+/g, " ")}`);
  if (!slot) {
    const ev = await readEvidence(file.bytes, file.mime, name).catch(() => null);
    if (ev) {
      const hay = `${caption} ${ev.text}`;
      if (/\bnpwp\b|nomor pokok wajib pajak/i.test(hay)) slot = "npwp";
      else if (/buku nikah|akta nikah|kutipan akta nikah/i.test(hay)) slot = "pasangan";
      else {
        const r = classifyDocument(ev, { caption, customer: c, today: wibDate(now), existingHashes: new Set(), wanted: [] });
        slot = r.kind ? SLOT_BY_KIND[r.kind] ?? null : null;
        if (slot === "pasangan" && r.owner !== "co_borrower") slot = null; // KTP milik nasabah sendiri sudah diterima di langkah pertama
      }
    }
  }
  if (!slot) {
    // Satu pertanyaan sekali: berkas lain yang belum dikenali antre diam-diam, ditanyakan setelah jawaban.
    const q = st.pending_file ? { ...st, queue: [...(st.queue ?? []), { path: saved.path, name }] } : { ...st, pending_file: { path: saved.path, name } };
    return touchDocs(store, p, q, now); // ditanyakan sekali di ringkasan setelah nasabah berhenti mengirim
  }
  await storeSlot(store, p, c, st, slot, { path: saved.path, name, bytes: file.bytes, mime: file.mime }, msg, now, live);
  return "answered";
}

/* ---------- RAC, skor, dan persetujuan ---------- */
type Check = { label: string; value: string; ok: boolean };
export type Obligation = { type: string; kol: number | null; cicilan: number; baki: number | null };
export type PortalAssessment = { checks: Check[]; passed: boolean; score: number; components: { label: string; value: number }[]; dbr: number | null; dbrStress: number | null; obligations: Obligation[]; obligationsTotal: number; income: number; installment: number; sim: SimSnapshot; ltv: number; kol: number };

/** Pemeriksaan ilustrasi dari data nyata nasabah: profil, SLIK, dan kelengkapan dokumen. */
export async function assessPortal(store: AgentStore, c: Customer, p: Prospect, now: Date, docsOk: boolean): Promise<PortalAssessment> {
  const l = listingByCode(p.portal?.code) ?? LISTINGS[0];
  const today = jakartaDate(now);
  const snap = p.portal?.sim ?? simSnapshot(l, p.portal, now);
  const sim = { price: snap.price, loan: snap.loan, tenor: snap.tenor, promoInstallment: snap.promo_installment, floatInstallment: snap.float_installment };
  let person: Record<string, any> = {};
  try { person = (c.state ? initialEnrichment(c.state).borrower : {}) as Record<string, any>; } catch { person = {}; }
  const salary = Number(person.salary) || p.portal?.income || 0;
  const detail = (await store.snapshot(c.lead_id, "detail").catch(() => null)) as Record<string, unknown> | null;
  const dob = sourceDob(detail, today);
  const age = dob ? ageOn(dob, today) : null;
  const tenureYears = person.employment_start ? Math.max(0, (Date.parse(today) - Date.parse(String(person.employment_start))) / (365.25 * DAY)) : null;
  const slik = (await store.slik(c.lead_id).catch(() => []))[0];
  const credits = ((slik?.raw as { credits?: unknown[] } | null)?.credits ?? []) as never[];
  const fac = facilities(credits, today).filter((f) => f.active);
  const list: Obligation[] = fac.filter((f) => (f.cicilan ?? 0) > 0).map((f) => ({ type: f.type, kol: f.kolNow, cicilan: Math.round(f.cicilan ?? 0), baki: f.baki }));
  const obligations = list.reduce((a, f) => a + f.cicilan, 0);
  const worst = fac.reduce((a, f) => Math.max(a, f.kolNow ?? 1), 1);
  // Rumus DBR: total cicilan utang per bulan ÷ penghasilan bersih per bulan × 100%. Total = cicilan KPR dari simulasi chat + cicilan fasilitas berjalan di SLIK.
  const dbr = salary > 0 ? (sim.promoInstallment + obligations) / salary : null;
  const dbrStress = salary > 0 ? (sim.floatInstallment + obligations) / salary : null;
  const ltv = sim.loan / sim.price;
  const slikScore = indicativeSlikScore(credits, today).score;
  const checks: Check[] = [
    { label: "WNI, usia 21 tahun ke atas", value: age === null ? "usia belum terbaca" : `${age} th`, ok: age !== null && age >= 21 },
    { label: "Usia saat lunas maksimal 60 tahun", value: age === null ? "usia belum terbaca" : `${age + sim.tenor} th`, ok: age !== null && age + sim.tenor <= 60 },
    { label: "Masa kerja minimal 2 tahun", value: tenureYears === null ? "belum diisi" : `${tenureYears.toFixed(1).replace(".", ",")} th`, ok: tenureYears !== null && tenureYears >= 2 },
    { label: "Penghasilan bersih minimal Rp 10 juta", value: salary ? short(salary) : "belum diisi", ok: salary >= 10_000_000 },
    { label: "Kolektibilitas lancar", value: `Kol ${worst}`, ok: worst <= 2 },
    { label: `DBR maksimal ${DBR_MAX * 100}% (bunga promo)`, value: dbr === null ? "penghasilan belum diisi" : `${(dbr * 100).toFixed(1).replace(".", ",")}%`, ok: dbr !== null && dbr <= DBR_MAX + 1e-9 },
    { label: `DBR stress test maksimal ${DBR_STRESS_MAX * 100}% (bunga 11%)`, value: dbrStress === null ? "penghasilan belum diisi" : `${(dbrStress * 100).toFixed(1).replace(".", ",")}%`, ok: dbrStress !== null && dbrStress <= DBR_STRESS_MAX + 1e-9 },
    { label: "LTV rumah pertama maksimal 90%", value: `${(ltv * 100).toFixed(0)}%`, ok: ltv <= 0.9 + 1e-9 },
    { label: "Proyek developer kerja sama", value: "Terdaftar", ok: true },
    { label: "Dokumen lengkap dan valid", value: docsOk ? "lengkap" : "belum lengkap", ok: docsOk },
  ];
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
  const components = [
    { label: "Riwayat kredit", value: slikScore ?? 70 },
    { label: "Kapasitas bayar (DBR)", value: dbrStress === null ? 0 : clamp(100 - Math.max(0, dbrStress - 0.2) * 250) },
    { label: "Stabilitas pekerjaan", value: tenureYears === null ? 0 : clamp(50 + tenureYears * 8) },
    { label: "Agunan dan LTV", value: clamp(100 - (ltv - 0.7) * 100) },
    { label: "Kelengkapan data", value: docsOk ? 95 : 60 },
  ];
  const score = Math.round((components.reduce((a, x) => a + x.value, 0) / components.length) * 10);
  return { checks, passed: checks.every((x) => x.ok), score, components, dbr, dbrStress, obligations: list, obligationsTotal: obligations, income: salary, installment: sim.promoInstallment, sim: snap, ltv, kol: worst };
}

const racText = (sapa: string) => `Semua dokumen ${sapa} sudah lengkap dan terverifikasi. Pengajuan sedang diputuskan oleh bank, saya kabari begitu ada hasil.`;

/** Siklus: setelah profil dan dokumen lengkap, jalankan RAC dan skor lalu minta keputusan pemutus. Juga membuka kembali keputusan saat nasabah mengirim berkas info. */
export async function portalCycle(store: AgentStore, now: Date) {
  const s = await store.settings();
  if (!s.enabled) return 0;
  let n = 0;
  const [prospects, customers] = await Promise.all([store.prospects(), store.customers()]);
  for (const p0 of prospects.filter((x) => x.portal && x.status === "aktif")) {
    let p = p0;
    const lead = p.lead_id;
    const c = customers.find((x) => x.lead_id === lead);
    const consent = await store.consent(lead);
    if (!c || !consent?.opted_in_at || consent.opted_out_at || consent.paused) continue;
    if (p.portal!.stage === "dokumen" && p.portal!.docs_touch_at && !p.portal!.closed && now.getTime() - Date.parse(p.portal!.docs_touch_at) >= DOC_QUIET_MS) p = await flushDocs(store, p, now);
    const st = p.portal!;
    if (st.stage === "dokumen" && st.docs_done_at && !st.closed) {
      const a = await assessPortal(store, c, p, now, true);
      const who = await portalWho(store, lead, c.name);
      await store.saveProspect({ ...p, portal: { ...st, stage: "persetujuan", rac: { at: now.toISOString(), checks: a.checks, passed: a.passed }, score: { value: a.score, components: a.components }, approval: { status: "menunggu", at: now.toISOString() } } });
      await say(store, lead, `portal-rac:${lead}`, racText(who.sapa), now, { kind: "program_update" as never });
      await escalateToAdmin(store, { lead_id: lead, key: `portal-approval:${lead}`, reason: `Memo kredit ${st.app_no ?? ""} menunggu keputusan (skor ${a.score}, RAC ${a.checks.filter((x) => x.ok).length}/${a.checks.length}). Buka Inbox, panel KPR BRI, lalu putuskan.`, trigger: "Persetujuan KPR" }, now);
      n++;
    }
  }
  return n;
}

export type PortalDecision = { ok: true } | { ok: false; reason: string };
/** Keputusan pemutus kredit dari admin: setuju (SP3K dikirim) atau minta info tambahan. */
export async function decidePortalApproval(store: AgentStore, leadId: string, decision: "setuju" | "info" | "syarat" | "tolak", actor: string, now: Date, note?: string): Promise<PortalDecision> {
  const p = (await store.prospects()).find((x) => x.lead_id === leadId);
  const st = p?.portal;
  if (!p || !st) return { ok: false, reason: "Bukan pengajuan dari portal." };
  // Setuju boleh langsung dari tahap dokumen (admin bank memutuskan lebih awal); info hanya saat memo menunggu.
  const waiting = st.stage === "persetujuan" && st.approval?.status === "menunggu";
  const early = decision !== "info" && st.stage === "dokumen";
  if ((decision === "syarat" || decision === "tolak") && !note?.trim()) return { ok: false, reason: decision === "syarat" ? "Tulis syarat yang harus dipenuhi nasabah." : "Tulis alasan penolakan." };
  if (!waiting && !early) return { ok: false, reason: "Pengajuan ini belum di tahap dokumen atau persetujuan, atau sudah diputuskan." };
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  const who = await portalWho(store, leadId, c?.name);
  if (decision === "info") {
    await store.saveProspect({ ...p, portal: { ...st, approval: { status: "info", at: now.toISOString(), by: actor, note } } });
    await say(store, leadId, `portal-info:${leadId}:${now.getTime()}`, `${who.sebut}, bank meminta satu dokumen tambahan: ${note?.trim() || "bukti dana uang muka (mutasi tabungan)"}. Silakan kirim di chat ini ya.`, now);
    await store.audit({ actor, lead_id: leadId, action_id: null, kind: "portal_approval", body: null, reason: note ?? null, result: "minta info tambahan" });
    return { ok: true };
  }
  if (decision === "tolak") {
    await store.saveProspect({ ...p, portal: { ...st, approval: { status: "ditolak", at: now.toISOString(), by: actor, note }, closed: { reason: note!.trim(), at: now.toISOString() } } });
    await say(store, leadId, `portal-tolak:${leadId}`, `${who.sebut}, terima kasih sudah mengajukan KPR. Setelah ditelaah, pengajuan ini belum dapat kami setujui saat ini. Jika ingin, saya bisa bantu menyiapkan berkas agar bisa mengajukan lagi saat sudah siap.`, now);
    await store.audit({ actor, lead_id: leadId, action_id: null, kind: "portal_approval", body: null, reason: note ?? null, result: "ditolak" });
    return { ok: true };
  }
  const l = listingByCode(st.code) ?? LISTINGS[0];
  await store.saveProspect({ ...p, portal: { ...st, stage: "sp3k", approval: { status: "disetujui", at: now.toISOString(), by: actor, note }, sp3k_at: now.toISOString() } });
  await say(store, leadId, `portal-sp3k:${leadId}`, `*Selamat, ${who.sebut}! KPR Anda disetujui.*\n\nSP3K untuk ${l.name} dengan plafon ${rp(simulate(l.price, st.dp, st.tenor).loan)} sudah terbit. Silakan periksa lalu konfirmasi. Balas *SETUJU* jika sudah sesuai.${decision === "syarat" ? `\n\nPersetujuan ini dengan syarat: ${note!.trim()}` : ""}`, now, { kind: "program_update" as never, data: { portal_sp3k: true } });
  await store.audit({ actor, lead_id: leadId, action_id: null, kind: "portal_approval", body: null, reason: note ?? null, result: decision === "syarat" ? "disetujui dengan syarat, SP3K diantrekan" : "disetujui, SP3K diantrekan" });
  return { ok: true };
}

/** Analis meneruskan satu pertanyaan ke nasabah lewat Jennie (WhatsApp). Hanya untuk nasabah portal yang masih aktif dan sudah memberi izin. */
export async function askPortalCustomer(store: AgentStore, leadId: string, text: string, actor: string, now: Date): Promise<PortalDecision> {
  const p = (await store.prospects()).find((x) => x.lead_id === leadId);
  if (!p?.portal) return { ok: false, reason: "Bukan pengajuan dari portal." };
  const consent = await store.consent(leadId);
  if (!consent?.opted_in_at || consent.opted_out_at || consent.paused) return { ok: false, reason: "Nasabah belum memberi izin atau percakapan dijeda." };
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  const who = await portalWho(store, leadId, c?.name);
  const q = text.trim();
  if (!q) return { ok: false, reason: "Pertanyaan kosong." };
  await say(store, leadId, `portal-ask:${leadId}:${now.getTime()}`, `${who.sebut}, dari tim analis bank ada satu hal yang ingin dipastikan: ${q}\n\nSilakan balas di chat ini ya.`, now);
  await store.audit({ actor, lead_id: leadId, action_id: null, kind: "portal_approval", body: q, reason: null, result: "pertanyaan analis dikirim ke nasabah" });
  return { ok: true };
}

/** Ringkasan pengajuan portal untuk tab Ringkasan nasabah BRI. Semua angka dari data nyata: simulasi di chat, penghasilan jawaban nasabah, cicilan SLIK. Tahap yang belum sampai menghasilkan null (tidak ditulis 0). */
export async function portalSummary(store: AgentStore, leadId: string, now: Date) {
  const p = (await store.prospects()).find((x) => x.lead_id === leadId);
  const st = p?.portal;
  if (!p || !st) return null;
  const c = (await store.customers()).find((x) => x.lead_id === leadId);
  const l = listingByCode(st.code) ?? LISTINGS[0];
  const slikRows = await store.slik(leadId).catch(() => []);
  const docsDone = !!st.docs_done_at || !missingSlots(st).length;
  const a = c ? await assessPortal(store, c, p, now, docsDone).catch(() => null) : null;
  const sim = st.sim ?? simSnapshot(l, st, now);
  return {
    app_no: st.app_no ?? null, stage: st.stage, product: "KPR Non Subsidi",
    house: { name: l.name, cluster: l.cluster, price: l.price, developer: l.developer },
    sim,
    income: a?.income || st.income || null,
    income_source: st.income ? "Jawaban nasabah di WhatsApp" : null,
    has_slik: slikRows.length > 0,
    kol: slikRows.length ? a?.kol ?? null : null,
    obligations: a?.obligations ?? [], obligations_total: a?.obligationsTotal ?? 0,
    dbr: a?.income ? a.dbr : null, dbr_stress: a?.income ? a.dbrStress : null, dbr_max: DBR_MAX, dbr_stress_max: DBR_STRESS_MAX,
    ltv: a?.ltv ?? sim.loan / sim.price,
    rac: a && st.docs_done_at ? { checks: a.checks, passed: a.passed } : st.rac ? { checks: st.rac.checks, passed: st.rac.passed } : null,
    score: st.score?.value ?? null,
    docs: PORTAL_DOC_SLOTS.map((d) => ({ id: d.id, label: d.label, status: st.docs?.[d.id] ?? null, count: st.docs_count?.[d.id] ?? 0 })),
    approval: st.approval ?? null,
    times: { started_at: st.started_at, applied_at: st.applied_at ?? null, docs_done_at: st.docs_done_at ?? null, sp3k_at: st.sp3k_at ?? null },
  };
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
    ["Penghasilan bersih", Number(person.salary) > 0 ? rp(Number(person.salary)) : st.income ? rp(st.income) : ""],
    ["No. WhatsApp", pick(detail?.phone)],
  ] as [string, string][]).filter(([, v]) => v);
  const notary = Math.round((s.loan * 0.0125) / 100000) * 100000;
  const { portalSp3kPdf } = await import("../portal-sp3k-pdf");
  const bytes = await portalSp3kPdf({
    bank: st.bank,
    debtor, scoreLine: a ? `Skor kredit ${a.score} / 1000  ·  RAC ${a.checks.filter((x) => x.ok).length}/${a.checks.length} terpenuhi${a.dbr === null || a.dbrStress === null ? "" : `  ·  DBR ${(a.dbr * 100).toFixed(1).replace(".", ",")}% (stress ${(a.dbrStress * 100).toFixed(1).replace(".", ",")}%)`}` : undefined,
    number: `SP3K/${st.app_no ?? "KPR"}/${wibDate(now).slice(0, 4)}`, date: fmt(now), validUntil: fmt(new Date(now.getTime() + 30 * DAY)),
    name: c?.name && !/^(draf|draft|prospek\b)/i.test(c.name.trim()) ? c.name : "Debitur", product: "KPR Non Subsidi", object: `${l.name}, ${l.cluster}`, developer: l.developer,
    price: rp(s.price), loan: rp(s.loan), tenor: `${s.tenor} tahun`, rate: "4,75% fix 3 tahun, lalu floating", installment: rp(s.promoInstallment),
    provision: "Rp 0 (promo)", admin: rp(SIM.adminFee), insurance: rp(Math.round((s.loan * SIM.insuranceRate) / 1000) * 1000),
    appNo: st.app_no ?? undefined, appDate: st.started_at ? fmt(new Date(st.started_at)) : undefined,
    dp: rp(s.dp), dpPct: `${Math.round(s.dpPercent)}%`, ltv: `${Math.round(100 - s.dpPercent)}%`, unitSpec: `LB ${l.lb} m2 · LT ${l.lt} m2`, floatInstallment: rp(s.floatInstallment),
    fees: [["Biaya provisi", "Rp 0", "promo portal"], ["Biaya administrasi", rp(SIM.adminFee)], ["Premi asuransi jiwa (perkiraan)", rp(Math.round((s.loan * 0.003) / 1000) * 1000), "0,30% x plafon"], ["Premi asuransi kebakaran (perkiraan)", rp(Math.round((s.loan * 0.0015) / 1000) * 1000), "0,15% x plafon"], ["Notaris, APHT & balik nama (perkiraan)", rp(notary), "1,25% x plafon"], ["Bea meterai", rp(30000), "3 lembar"]],
    feesTotal: rp(SIM.adminFee + Math.round((s.loan * 0.003) / 1000) * 1000 + Math.round((s.loan * 0.0015) / 1000) * 1000 + notary + 30000),
  });
  return { bytes, name: `SP3K-${st.app_no ?? "KPR"}.pdf` };
}
