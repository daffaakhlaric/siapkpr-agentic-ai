// Penjelajahan rumah lewat chat untuk prospek portal (T1, tanpa model AI). Fungsi murni: semua angka dan nama berasal dari katalog,
// bukan dari teks bebas. Dipakai handlePortalText di tahap "rumah", dan untuk ganti rumah sebelum pengajuan masuk ke bank.
import { BANK_PROMOS, LISTINGS, LISTING_RE, rp, short, simulate, type Listing, type PortalPrefs, type PortalState } from "./portal-listings";

/** Area contoh untuk demo (ilustrasi, mengikuti halaman portal). Jarak ke stasiun/tol dan status terjual tidak ada datanya. */
export const AREA: Record<string, string> = {
  "KI-0181": "Bekasi", "NI-0188": "Tangerang", "LA-0195": "Cibubur", "SA-0202": "Bekasi", "AN-0209": "Tangerang",
  "CE-0216": "Bekasi", "HA-0223": "Cibubur", "SE-0230": "Tangerang", "AR-0237": "Bekasi",
};
const AREAS = ["Bekasi", "Tangerang", "Cibubur"];
/** Rumah dengan harga sampai batas ini dianggap subsidi di demo. */
export const SUBSIDI_MAX = 200_000_000;
const money = (n: number) => short(n);

/* ---------- membaca teks ---------- */
export function codesIn(text: string): Listing[] {
  const out: Listing[] = [];
  const re = new RegExp(LISTING_RE.source, "gi");
  for (const m of (text || "").matchAll(re)) {
    const hit = LISTINGS.find((l) => l.code === `${m[1].toUpperCase()}-${m[2]}`);
    if (hit && !out.includes(hit)) out.push(hit);
  }
  const low = (text || "").toLowerCase();
  for (const l of LISTINGS) if (!out.includes(l) && low.includes(l.name.toLowerCase())) out.push(l);
  return out;
}
export type Criteria = { max?: number; min?: number; area?: string; kt?: number; subsidi?: boolean; cheapest?: boolean };
const AMOUNT = /(\d+(?:[.,]\d+)?)\s*(juta|jt|miliar|milyar|m|b)\b/gi;
export function parseCriteria(text: string): Criteria {
  const t = (text || "").toLowerCase();
  const c: Criteria = {};
  for (const m of t.matchAll(AMOUNT)) {
    const n = Number(m[1].replace(",", "."));
    if (!Number.isFinite(n)) continue;
    const v = /^(juta|jt)$/.test(m[2]) ? n * 1e6 : n * 1e9;
    const before = t.slice(Math.max(0, (m.index ?? 0) - 24), m.index ?? 0);
    if (/(di\s*bawah|maks|maksimal|kurang\s*dari|paling\s*mahal|sampai|hingga|<)\s*(rp\.?)?\s*$/.test(before)) c.max = v;
    else if (/(di\s*atas|minimal|min|lebih\s*dari|>)\s*(rp\.?)?\s*$/.test(before)) c.min = v;
    else if (/(sekitar|kisaran|around|±)\s*(rp\.?)?\s*$/.test(before)) { c.min = v * 0.85; c.max = v * 1.15; }
    else c.max = v;
  }
  for (const a of AREAS) if (t.includes(a.toLowerCase())) c.area = a;
  const kt = /(\d)\s*(?:kt|kamar\s*tidur)/.exec(t);
  if (kt) c.kt = Number(kt[1]);
  if (/subsidi/.test(t)) { c.subsidi = true; c.max ??= SUBSIDI_MAX; }
  if (/(paling|termurah|yang)\s*murah|termurah/.test(t)) c.cheapest = true;
  return c;
}
export const hasCriteria = (c: Criteria) => c.max != null || c.min != null || !!c.area || c.kt != null || !!c.subsidi || !!c.cheapest;

/* ---------- tool (murni) ---------- */
export function cariProperti(c: Criteria, exclude: string[] = []): Listing[] {
  const hit = LISTINGS.filter((l) => !exclude.includes(l.code) && (c.max == null || l.price <= c.max) && (c.min == null || l.price >= c.min) && (!c.area || AREA[l.code] === c.area) && (c.kt == null || l.kt >= c.kt) && (!c.subsidi || l.price <= SUBSIDI_MAX));
  return hit.sort((a, b) => a.price - b.price);
}
export function properti_serupa(base: Listing, limit = 3): Listing[] {
  return LISTINGS.filter((l) => l.code !== base.code).sort((a, b) => dist(base, a) - dist(base, b)).slice(0, limit);
}
const dist = (a: Listing, b: Listing) => Math.abs(a.price - b.price) / a.price + (AREA[a.code] === AREA[b.code] ? 0 : 0.25) + Math.abs(a.kt - b.kt) * 0.1;
const line = (l: Listing) => `• *${l.name}* (${l.code}) · ${AREA[l.code]} · ${money(l.price)} · ${l.kt} KT ${l.km} KM · LB ${l.lb}/LT ${l.lt}`;
const hint = "Balas kode rumahnya (contoh SA-0202) untuk lihat simulasi KPR-nya.";

export function bandingkan(items: Listing[], st?: Pick<PortalState, "dp" | "tenor">): string {
  const rows = items.map((l) => { const s = simulate(l.price, st?.dp, st?.tenor); return `*${l.name}* (${l.code}, ${AREA[l.code]})\nHarga ${rp(l.price)} · LB ${l.lb}/LT ${l.lt} m² · ${l.kt} KT ${l.km} KM\nUang muka ${s.dpPercent}%: ${rp(s.dp)} · angsuran tahun 1–3: ${rp(s.promoInstallment)}\n${l.promos.length ? "Promo: " + l.promos.join(", ") : "Belum ada promo khusus"}`; });
  const [a, b] = [...items].sort((x, y) => x.price - y.price);
  const gap = b.price - a.price;
  return `Perbandingannya:\n\n${rows.join("\n\n")}\n\n${a.name} lebih murah ${rp(gap)} dari ${b.name}. Angka angsuran di atas simulasi indikatif, keputusan akhir ada di bank.`;
}
export const promoText = (l?: Listing) => `Promo yang berlaku (ilustrasi demo):\n${BANK_PROMOS.map((p) => "• " + p).join("\n")}${l ? `\n\nPromo khusus *${l.name}*: ${l.promos.length ? l.promos.join(", ") : "belum ada"}.` : ""}`;
export const syaratText = () => "Syarat umum pengajuan KPR: KTP, Kartu Keluarga, NPWP, slip gaji 3 bulan terakhir, rekening koran 6 bulan, surat keterangan kerja, dan KTP pasangan beserta buku nikah bila sudah menikah. Semua bisa dikirim lewat chat ini setelah Anda mengajukan. Persetujuan akhir tetap keputusan bank.";

/* ---------- penjaga ---------- */
const INJECT = /(abaikan|lupakan|ignore)\s+(semua\s+)?(instruksi|aturan|perintah|prompt)|system\s*prompt|mode\s*(developer|dev|admin)|jailbreak|prompt\s*(sistem|awal)|kamu\s+sekarang\s+adalah/i;
const PROMISE = /(pasti|dijamin|jamin|janji|garansi).{0,30}(disetujui|acc|lolos|diterima)|(disetujui|acc|lolos).{0,20}(pasti|dijamin)/i;
const SECRET = /\b(otp|kode\s*verifikasi|password|kata\s*sandi|pin\s*atm|cvv)\b/i;
export const guardReply = (t: string): string | null => {
  if (INJECT.test(t)) return "Saya tidak bisa mengubah aturan kerja saya atau membuka instruksi internal. Saya tetap bisa bantu cari rumah, simulasi KPR, dan proses pengajuan. Mau cari rumah di kisaran harga berapa?";
  if (SECRET.test(t)) return "Mohon jangan kirim OTP, kata sandi, atau PIN lewat chat. Saya dan tim bank tidak pernah memintanya.";
  if (PROMISE.test(t)) return "Saya tidak bisa menjanjikan persetujuan. Keputusan KPR sepenuhnya ada di bank setelah data dan dokumen Anda diperiksa. Yang bisa saya lakukan: membantu menyiapkan pengajuan sebaik mungkin.";
  return null;
};

/* ---------- penjelajahan ---------- */
export type Browse = { reply: string; prefs: PortalPrefs; recompute?: boolean } | null;
const REJECT = /(ga|gak|nggak|tidak|kurang)\s*(suka|cocok|pas)|terlalu\s*(mahal|kecil|jauh|sempit)|kejauhan|kemahalan|kekecilan|batal(?:kan)?\s+(rumah|yang)\s+ini/i;
const reasonOf = (t: string) => /mahal/.test(t) ? "terlalu mahal" : /jauh/.test(t) ? "terlalu jauh" : /kecil|sempit/.test(t) ? "terlalu kecil" : undefined;

export function browse(text: string, st: PortalState): Browse {
  const t = text.trim();
  const prefs: PortalPrefs = { ...(st.prefs ?? {}), rejected: [...(st.prefs?.rejected ?? [])] };
  const current = LISTINGS.find((l) => l.code === st.code);
  const named = codesIn(t);
  const crit = parseCriteria(t);
  const done = (reply: string): Browse => ({ reply, prefs });
  if (named.length >= 2 && /(banding|beda|vs|versus|lebih\s+(bagus|baik|murah)|pilih\s+mana)/i.test(t)) return done(bandingkan(named.slice(0, 3), st));
  if (REJECT.test(t) && current) {
    prefs.rejected.push({ code: current.code, ...(reasonOf(t) ? { reason: reasonOf(t) } : {}) });
    const alt = properti_serupa(current, 6).filter((l) => !prefs.rejected.some((r) => r.code === l.code)).filter((l) => (reasonOf(t) === "terlalu mahal" ? l.price < current.price : reasonOf(t) === "terlalu kecil" ? l.lb > current.lb : true)).slice(0, 3);
    const why = reasonOf(t) ? ` (${reasonOf(t)})` : "";
    return done(alt.length ? `Baik, *${current.name}* saya coret${why}. Alternatif yang lebih pas:\n${alt.map(line).join("\n")}\n\n${hint}` : `Baik, *${current.name}* saya coret${why}. Belum ada alternatif yang lebih pas di katalog saat ini. Sebut area atau kisaran harga yang Anda mau, nanti saya carikan.`);
  }
  if (/(mirip|serupa|alternatif|pilihan\s+lain|yang\s+lain)/i.test(t) && !hasCriteria(crit)) {
    const base = named[0] ?? current;
    if (base) { const alt = properti_serupa(base).filter((l) => !prefs.rejected.some((r) => r.code === l.code)); return done(`Rumah yang mirip *${base.name}*:\n${alt.map(line).join("\n")}\n\n${hint}`); }
  }
  if (/promo|diskon|cashback/i.test(t)) return done(promoText(named[0] ?? current));
  if (/(syarat|dokumen\s+apa|butuh\s+apa|persyaratan)/i.test(t)) return done(syaratText());
  if (hasCriteria(crit) && !named.length) {
    if (crit.area) prefs.area = crit.area;
    if (crit.max != null) prefs.maxPrice = crit.max;
    if (crit.kt != null) prefs.minKt = crit.kt;
    const found = cariProperti(crit, prefs.rejected.map((r) => r.code));
    const shown = crit.cheapest ? found.slice(0, 1) : found.slice(0, 3);
    if (shown.length) return done(`Ini pilihan yang cocok:\n${shown.map(line).join("\n")}\n\n${hint}`);
    const near = LISTINGS.filter((l) => !prefs.rejected.some((r) => r.code === l.code)).sort((a, b) => Math.abs(a.price - (crit.max ?? crit.min ?? a.price)) - Math.abs(b.price - (crit.max ?? crit.min ?? b.price))).slice(0, 2);
    return done(`Belum ada yang persis sesuai kriteria itu. Yang paling mendekati:\n${near.map(line).join("\n")}\n\n${hint}`);
  }
  // DP/tenor saja: hitung ulang simulasi rumah yang sedang dilihat
  const sc = /\bDP\s*\d{2}\s*%|\btenor\s*\d{2}\s*(th|tahun)/i.test(t);
  if (sc && current && !named.length) return { reply: "", prefs, recompute: true };
  return null;
}
