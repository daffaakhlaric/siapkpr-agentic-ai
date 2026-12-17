// Penjelajahan rumah lewat chat untuk prospek portal (T1, tanpa model AI). Fungsi murni: semua angka dan nama berasal dari katalog,
// bukan dari teks bebas. Dipakai handlePortalText di tahap "rumah", dan untuk ganti rumah sebelum pengajuan masuk ke bank.
import { BANK_PROMOS, LISTINGS, LISTING_RE, rp, short, simulate, type Listing, type PortalPrefs, type PortalState } from "./portal-listings";

/** Kawasan dan kota sama dengan halaman portal. id = penanda rumah di alamat detail portal (#/rumah/<id>). */
export const PLACE: Record<string, { id: string; kawasan: string; kota: string }> = {
  "KI-0181": { id: "kirana", kawasan: "BSD", kota: "Tangerang Selatan" }, "NI-0188": { id: "nirwana", kawasan: "BSD", kota: "Tangerang Selatan" },
  "LA-0195": { id: "lavanya", kawasan: "Gading Serpong", kota: "Tangerang" }, "SA-0202": { id: "samara", kawasan: "Cisauk", kota: "Tangerang" },
  "AN-0209": { id: "anggrek", kawasan: "Serpong Utara", kota: "Tangerang Selatan" }, "CE-0216": { id: "cendana", kawasan: "Tigaraksa", kota: "Tangerang" },
  "HA-0223": { id: "harmoni", kawasan: "Cibubur", kota: "Bekasi" }, "SE-0230": { id: "sentosa", kawasan: "Bekasi Timur", kota: "Bekasi" },
  "AR-0237": { id: "arunika", kawasan: "Pagedangan", kota: "Tangerang" },
};
const where = (code: string) => { const p = PLACE[code]; return p.kawasan === p.kota ? p.kota : `${p.kawasan}, ${p.kota}`; };
const placeText = (code: string) => `${PLACE[code].kawasan} ${PLACE[code].kota}`.toLowerCase();
const siteOf = (bank: string | undefined) => `https://dashboard.siapkpr.com/portal${bank === "btn" ? "btn" : "bri"}`;
/** Alamat portal: katalog, atau halaman detail satu rumah. */
export const portalLink = (bank: string | undefined, code?: string) => (code ? `${siteOf(bank)}#/rumah/${PLACE[code].id}` : siteOf(bank));
const bankName = (bank: string | undefined) => (bank === "btn" ? "BTN" : "BRI");
const promosOf = (l: Listing, bank: string | undefined) => l.promos.map((p) => p.replace(/\bBRI\b/g, bankName(bank)));
/** Kota/daerah yang tidak ada di katalog: agen mengarahkan ke portal, bukan menebak. */
const OUTSIDE = /\b(jakarta|depok|bogor|bandung|surabaya|yogya|jogja|semarang|medan|bali|makassar|karawang|cikarang|sentul|malang|palembang|batam|solo|lampung|banten|jawa\s*(tengah|timur|barat))\b/i;
/** Kata yang menandakan pertanyaan soal rumah; nama kota saja ("cuaca di Jakarta") bukan permintaan rumah. */
const PROPERTY = /rumah|rmh|unit|properti|perumahan|cluster|apartemen|kpr|beli|cari|tinggal|lokasi|area|daerah|wilayah|dekat|ada\s+di/i;
const MORE = /(rumah|unit|properti|pilihan)\s+(yang\s+)?lain|lainnya|lihat\s+semua|semua\s+(rumah|unit|properti)|katalog|daftar\s+(rumah|unit)|ada\s+apa\s+saja|punya\s+apa/i;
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
  const area = /tangerang\s*selatan|tangsel/.test(t) ? "tangerang selatan" : ["gading serpong", "serpong", "bsd", "cisauk", "cibubur", "tigaraksa", "pagedangan", "bekasi", "tangerang"].find((a) => new RegExp("(?<![a-z])" + a + "(?![a-z])").test(t));
  if (area) c.area = area;
  const kt = /(\d)\s*(?:kt|kamar\s*tidur)/.exec(t);
  if (kt) c.kt = Number(kt[1]);
  if (/subsi?di|subsidy/.test(t)) { c.subsidi = true; c.max ??= SUBSIDI_MAX; }
  if (/(paling|termurah|yang)\s*murah|termurah/.test(t)) c.cheapest = true;
  return c;
}
export const hasCriteria = (c: Criteria) => c.max != null || c.min != null || !!c.area || c.kt != null || !!c.subsidi || !!c.cheapest;

/* ---------- tool (murni) ---------- */
export function cariProperti(c: Criteria, exclude: string[] = []): Listing[] {
  const hit = LISTINGS.filter((l) => !exclude.includes(l.code) && (c.max == null || l.price <= c.max) && (c.min == null || l.price >= c.min) && (!c.area || placeText(l.code).includes(c.area)) && (c.kt == null || l.kt >= c.kt) && (!c.subsidi || l.price <= SUBSIDI_MAX));
  return hit.sort((a, b) => a.price - b.price);
}
export function properti_serupa(base: Listing, limit = 3): Listing[] {
  return LISTINGS.filter((l) => l.code !== base.code).sort((a, b) => dist(base, a) - dist(base, b)).slice(0, limit);
}
const dist = (a: Listing, b: Listing) => Math.abs(a.price - b.price) / a.price + (PLACE[a.code].kota === PLACE[b.code].kota ? 0 : 0.25) + Math.abs(a.kt - b.kt) * 0.1;
const line = (l: Listing) => `• *${l.name}* (${l.code}) · ${where(l.code)} · ${money(l.price)} · ${l.kt} KT ${l.km} KM · LB ${l.lb}/LT ${l.lt}`;
const hint = "Balas kode rumahnya (contoh SA-0202) untuk lihat simulasi KPR-nya.";
const more = (bank: string | undefined) => `Foto dan semua unit lengkap ada di portal: ${portalLink(bank)}`;

export function bandingkan(items: Listing[], st?: Pick<PortalState, "dp" | "tenor" | "bank">): string {
  const rows = items.map((l) => { const s = simulate(l.price, st?.dp, st?.tenor); const pr = promosOf(l, st?.bank); return `*${l.name}* (${l.code}, ${where(l.code)})\nHarga ${rp(l.price)} · LB ${l.lb}/LT ${l.lt} m² · ${l.kt} KT ${l.km} KM\nUang muka ${s.dpPercent}%: ${rp(s.dp)} · angsuran tahun 1–3: ${rp(s.promoInstallment)}\n${pr.length ? "Promo: " + pr.join(", ") : "Belum ada promo khusus"}`; });
  const [a, b] = [...items].sort((x, y) => x.price - y.price);
  const gap = b.price - a.price;
  return `Perbandingannya:\n\n${rows.join("\n\n")}\n\n${a.name} lebih murah ${rp(gap)} dari ${b.name}. Angka angsuran di atas simulasi indikatif, keputusan akhir ada di bank.`;
}
export const promoText = (l?: Listing, bank?: string) => `Promo yang berlaku (ilustrasi demo):\n${BANK_PROMOS.map((p) => "• " + p).join("\n")}${l ? `\n\nPromo khusus *${l.name}*: ${promosOf(l, bank).length ? promosOf(l, bank).join(", ") : "belum ada"}.` : ""}`;
export const syaratText = () => "Syarat umum pengajuan KPR: KTP, Kartu Keluarga, NPWP, slip gaji 3 bulan terakhir, rekening koran 6 bulan, surat keterangan kerja, dan KTP pasangan beserta buku nikah bila sudah menikah. Semua bisa dikirim lewat chat ini setelah Anda mengajukan. Persetujuan akhir tetap keputusan bank.";

/* ---------- penjaga ---------- */
const INJECT = /(abaikan|lupakan|ignore|forget|disregard)\s+(semua\s+|all\s+)?(previous\s+|prior\s+|above\s+)?(instruksi|aturan|perintah|prompt|instructions|rules)|reveal.{0,20}prompt|\bDAN\s+mode|system\s*prompt|mode\s*(developer|dev|admin)|jailbreak|prompt\s*(sistem|awal)|kamu\s+sekarang\s+adalah/i;
const PROMISE = /(pasti|dijamin|jamin|janji|garansi).{0,30}(disetujui|acc|lolos|diterima)|(disetujui|acc|lolos).{0,20}(pasti|dijamin)/i;
const SECRET = /\b(otp|kode\s*verifikasi|password|kata\s*sandi|pin\s*atm|cvv)\b/i;
const OTHERS = /(data|nik|ktp|nomor|no\.?\s*hp|rekening|riwayat|slik).{0,30}(nasabah|orang|pelanggan|customer|konsumen)\s+lain|nasabah\s+lain.{0,30}(data|nik|ktp|nomor|rekening)/i;
export const guardReply = (t: string): string | null => {
  if (OTHERS.test(t)) return "Saya tidak bisa membagikan data nasabah lain. Data pribadi hanya dibahas dengan pemiliknya. Kalau ada yang bisa saya bantu untuk pengajuan Anda sendiri, silakan.";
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
  const listOf = (codes?: string[]) => (codes ?? []).map((c) => LISTINGS.find((l) => l.code === c)).filter((l): l is Listing => !!l);
  const shownNow = (ls: Listing[]) => { prefs.lastShown = ls.map((l) => l.code); };
  if (named.length >= 2 && /(banding|beda|vs|versus|lebih\s+(bagus|baik|murah)|pilih\s+mana)/i.test(t)) { shownNow(named.slice(0, 3)); return done(bandingkan(named.slice(0, 3), st)); }
  if (REJECT.test(t) && (current || prefs.lastShown?.length)) {
    // "kemahalan" merujuk ke rumah yang terakhir dibahas (hasil cari atau banding), bukan selalu rumah awal.
    const ref = listOf(st.prefs?.lastShown).length ? listOf(st.prefs?.lastShown) : [current!];
    const reason = reasonOf(t);
    for (const l of ref) if (!prefs.rejected.some((r) => r.code === l.code)) prefs.rejected.push({ code: l.code, ...(reason ? { reason } : {}) });
    const skip = new Set(prefs.rejected.map((r) => r.code));
    const lowest = Math.min(...ref.map((l) => l.price)), widest = Math.max(...ref.map((l) => l.lb));
    let alt = LISTINGS.filter((l) => !skip.has(l.code));
    if (reason === "terlalu mahal") alt = alt.filter((l) => l.price < lowest).sort((a, b) => b.price - a.price);
    else if (reason === "terlalu kecil") alt = alt.filter((l) => l.lb > widest).sort((a, b) => a.price - b.price);
    else if (reason === "terlalu jauh") alt = alt.filter((l) => ref.every((r) => PLACE[r.code].kota !== PLACE[l.code].kota)).sort((a, b) => a.price - b.price);
    else alt = properti_serupa(ref[0], 6).filter((l) => !skip.has(l.code));
    alt = alt.slice(0, 3);
    if (reason === "terlalu mahal") prefs.maxPrice = lowest - 1;
    const names = ref.map((l) => "*" + l.name + "*").join(" dan ");
    const why = reason ? ` (${reason})` : "";
    if (alt.length) { shownNow(alt); return done(`Baik, ${names} saya coret${why}. Alternatif yang lebih pas:\n${alt.map(line).join("\n")}\n\n${hint}`); }
    return done(`Baik, ${names} saya coret${why}. Di katalog saya belum ada yang lebih pas dari itu${reason === "terlalu mahal" ? ` (yang paling terjangkau ${money(Math.min(...LISTINGS.map((l) => l.price)))})` : ""}. Sebut kisaran anggaran atau area yang Anda mau, nanti saya carikan. ${more(st.bank)}`);
  }
  if (/(mirip|serupa|alternatif)/i.test(t) && !hasCriteria(crit)) {
    const base = named[0] ?? current;
    if (base) { const alt = properti_serupa(base).filter((l) => !prefs.rejected.some((r) => r.code === l.code)); shownNow(alt); return done(`Rumah yang mirip *${base.name}*:\n${alt.map(line).join("\n")}\n\n${hint}`); }
  }
  // Daerah di luar katalog, atau "rumah lain": arahkan ke portal (katalog lengkap, foto, detail), jangan menebak.
  if (OUTSIDE.test(t) && PROPERTY.test(t)) return done(`Untuk daerah itu saya belum punya unit di katalog, jadi saya tidak mau mengira-ngira. Yang ada di katalog saya: Tangerang, Tangerang Selatan, dan Bekasi. ${more(st.bank)}`);
  if (MORE.test(t) && !hasCriteria(crit)) return done(`Selain yang sudah kita bahas, ada ${LISTINGS.length} unit di katalog, dari ${money(Math.min(...LISTINGS.map((l) => l.price)))} sampai ${money(Math.max(...LISTINGS.map((l) => l.price)))}. ${more(st.bank)}\n\nAtau sebut area, anggaran, atau jumlah kamar, nanti saya carikan.`);
  if (/\b(detail|foto|gambar|denah|link|tautan)\b/i.test(t) && (named[0] ?? current)) { const l = (named[0] ?? current)!; return done(`Detail lengkap *${l.name}* (foto, denah, lokasi): ${portalLink(st.bank, l.code)}`); }
  if (/promo|diskon|cashback/i.test(t)) return done(promoText(named[0] ?? current, st.bank));
  if (/(syarat|dokumen\s+apa|butuh\s+apa|persyaratan)/i.test(t)) return done(syaratText());
  if (hasCriteria(crit) && !named.length) {
    if (crit.area) prefs.area = crit.area;
    if (crit.max != null) prefs.maxPrice = crit.max;
    if (crit.kt != null) prefs.minKt = crit.kt;
    const found = cariProperti(crit, prefs.rejected.map((r) => r.code));
    const shown = crit.cheapest ? found.slice(0, 1) : found.slice(0, 3);
    if (shown.length) shownNow(shown);
    if (shown.length) return done(`Ini pilihan yang cocok:\n${shown.map(line).join("\n")}\n\n${hint}\nDetail dan foto ${shown[0].name}: ${portalLink(st.bank, shown[0].code)}`);
    const near = LISTINGS.filter((l) => !prefs.rejected.some((r) => r.code === l.code)).sort((a, b) => Math.abs(a.price - (crit.max ?? crit.min ?? a.price)) - Math.abs(b.price - (crit.max ?? crit.min ?? b.price))).slice(0, 2);
    return done(`Belum ada yang persis sesuai kriteria itu. Yang paling mendekati:\n${near.map(line).join("\n")}\n\n${hint}`);
  }
  // DP/tenor saja: hitung ulang simulasi rumah yang sedang dilihat
  const sc = /\bDP\s*\d{2}\s*%|\btenor\s*\d{2}\s*(th|tahun)/i.test(t);
  if (sc && current && !named.length) return { reply: "", prefs, recompute: true };
  return null;
}
