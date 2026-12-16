// Router dokumen (Fase 2): jenis, pemilik, dan periode sebuah berkas dari ISI-nya, bukan dari keterangan pengirim.
// Bagian ini murni (tanpa I/O): membaca struktur bukti yang sudah dikumpulkan document-evidence.ts.
// Keputusan (simpan, tanya, antrean, tolak) memakai ambang yang diatur admin. Rancangan: docs/PROMPT-AGEN-PENDAMPING-NASABAH.md Fase 2.
import type { Customer } from "../agent/types";
import type { ExtractResult } from "../document-extract";
import type { StatementMeta } from "../statement-meta";

export type DocKind = "statement" | "salary" | "employment" | "ktp" | "kk" | "nib" | "npwp" | "buku_nikah" | "other";
export type Owner = "borrower" | "co_borrower";
export type ProblemCode = "duplikat" | "pdf_sandi" | "rekening_koran_foto" | "bukan_milik_nasabah" | "halaman_terpotong" | "periode_di_luar_permintaan";
export type Decision = "simpan" | "tanya" | "antrean" | "tolak";

export const kindLabels: Record<DocKind, string> = {
  statement: "Rekening koran",
  salary: "Slip gaji",
  employment: "Surat keterangan kerja",
  ktp: "KTP",
  kk: "Kartu Keluarga",
  nib: "NIB usaha",
  npwp: "NPWP",
  buku_nikah: "Buku nikah",
  other: "Dokumen pendukung",
};
export const MONTH_NAMES = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
export const monthLabel = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** Bukti yang dikumpulkan dari berkas (document-evidence.ts). */
export type Evidence = {
  hash: string;
  mime: string;
  name: string;
  isPdf: boolean;
  /** PDF berkata sandi */
  encrypted: boolean;
  /** PDF pindaian atau foto */
  scanned: boolean;
  /** teks berasal dari OCR (boleh salah baca) */
  ocr: boolean;
  text: string;
  pages: { text: string }[];
  statement?: { transactions: number; periods: { month: string; count: number; reconciled: boolean | null; balance_errors: number }[]; meta: StatementMeta };
  extract?: { salary?: ExtractResult; employment?: ExtractResult };
};

export type RouteContext = {
  caption: string;
  customer: Customer;
  today: string;
  /** sha256 berkas yang sudah ada di nasabah ini */
  existingHashes: ReadonlySet<string>;
  /** dokumen yang masih diminta (documentGaps), mis. "Rekening koran 2026-06" */
  wanted?: string[];
  /** dugaan jenis dari model (teks disamarkan); hanya dipakai bila isi tidak memberi jawaban */
  hint?: { kind: DocKind };
};

export type Candidate = { key: string; label: string; periods: string[] };
export type RouteResult = {
  kind: DocKind | null;
  owner: Owner | null;
  periods: string[];
  /** 0 sampai 1 */
  confidence: number;
  /** alasan yang dibaca admin */
  evidence: string[];
  flags: string[];
  problem?: { code: ProblemCode; text: string };
  meta: { bank?: string; holder?: string; account_last4?: string; employee?: string; employer?: string };
  /** pilihan untuk satu pertanyaan ke nasabah (periode yang masih diminta) */
  candidates: Candidate[];
  source: "isi" | "keterangan" | "model" | "tidak_ada";
};

/* ---------- keterangan pengirim (sinyal tambahan saja) ---------- */
const CAPTION_KINDS: [DocKind, RegExp][] = [
  ["statement", /rekening|rek\.? ?koran|mutasi|bank ?statement|e-?statement/i],
  ["employment", /keterangan kerja|sk kerja|surat kerja|paklaring/i],
  ["salary", /slip|gaji|payslip/i],
  ["ktp", /\bktp\b|e-?ktp/i],
  ["kk", /\bkk\b|kartu keluarga/i],
  ["nib", /\bnib\b|izin usaha/i],
  ["npwp", /\bnpwp\b/i],
  ["buku_nikah", /buku nikah|akta nikah|surat nikah/i],
];
export const captionKind = (caption: string): DocKind | null => CAPTION_KINDS.find(([, re]) => re.test(caption))?.[0] ?? null;

const MONTH_TOKENS: [string, number][] = [
  ["januari", 1], ["jan", 1], ["februari", 2], ["feb", 2], ["maret", 3], ["mar", 3], ["april", 4], ["apr", 4], ["mei", 5], ["juni", 6], ["jun", 6], ["juli", 7], ["jul", 7],
  ["agustus", 8], ["agu", 8], ["agt", 8], ["ags", 8], ["september", 9], ["sept", 9], ["sep", 9], ["oktober", 10], ["okt", 10], ["november", 11], ["nov", 11], ["desember", 12], ["des", 12],
];
const pad = (n: number) => String(n).padStart(2, "0");

/** Bulan yang disebut keterangan ("juli", "juni-agustus"), sebagai YYYY-MM. Tanpa tahun: yang terakhir tidak melewati bulan ini. */
/** Nama berkas tanpa ekstensi, pemisah (_ - .) menjadi spasi supaya "_SEP_2026" terbaca sebagai bulan. */
export const fileNameText = (name: string | undefined) => String(name ?? "").replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[_\-.]+/g, " ");

export function captionMonths(caption: string, today: string): string[] {
  const t = caption.toLowerCase();
  const found: { m: number; year?: number; start: number; end: number }[] = [];
  const re = /\b(januari|jan|februari|feb|maret|mar|april|apr|mei|juni|jun|juli|jul|agustus|agu|agt|ags|september|sept|sep|oktober|okt|november|nov|desember|des)\b(?:\s+(20\d{2}))?/g;
  for (let m = re.exec(t); m; m = re.exec(t)) found.push({ m: MONTH_TOKENS.find(([k]) => k === m![1])![1], year: m[2] ? Number(m[2]) : undefined, start: m.index, end: m.index + m[0].length });
  if (!found.length) return [];
  const [ty, tm] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const yearOf = (f: { m: number; year?: number }) => f.year ?? (f.m <= tm ? ty : ty - 1);
  const ym = (f: { m: number; year?: number }) => `${yearOf(f)}-${pad(f.m)}`;
  if (found.length === 2 && /^\s*(?:-|–|sampai|s\/d|sd|hingga)\s*$/.test(t.slice(found[0].end, found[1].start))) {
    const out: string[] = [];
    let y = yearOf(found[0]), m = found[0].m;
    const last = ym(found[1]);
    for (let i = 0; i < 12; i++) {
      const cur = `${y}-${pad(m)}`;
      out.push(cur);
      if (cur === last) return out;
      if (++m > 12) { m = 1; y++; }
    }
    return [ym(found[0]), last];
  }
  return [...new Set(found.map(ym))].sort();
}

/* ---------- nama ---------- */
const nameTokens = (s: string) => s.toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/).filter((t) => t.length >= 2);
function near(a: string, b: string) {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length > b.length) i++;
    else if (a.length < b.length) j++;
    else { i++; j++; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}
/** Nama cocok bila semua kata nama yang lebih pendek ada di yang lebih panjang (urutan bebas, salah ketik satu huruf dimaafkan). */
export function nameMatches(a: string, b: string): boolean {
  const x = nameTokens(a), y = nameTokens(b);
  if (!x.length || !y.length) return false;
  const [small, large] = x.length <= y.length ? [x, y] : [y, x];
  return small.every((t) => large.some((u) => near(t, u)));
}

/** Teks yang boleh dikirim ke model: tanpa nama, NIK, nomor rekening, nomor HP, dan email. */
export function maskForModel(text: string, names: string[]): string {
  let out = text.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[EMAIL]");
  for (const n of names) for (const tok of nameTokens(n).filter((t) => t.length >= 3)) out = out.replace(new RegExp(`\\b${tok}\\b`, "gi"), "[NAMA]");
  return out
    .replace(/\b\d{16}\b/g, "[NIK]")
    .replace(/(?<![\d])(?:\+?62|0)8\d{7,12}(?![\d])/g, "[HP]")
    .replace(/\d(?:[ .-]?\d){5,}/g, "[ANGKA]");
}

/* ---------- isi berkas ---------- */
const STATEMENT_WORDS = /rekening koran|mutasi rekening|account statement|saldo awal|saldo akhir|riwayat transaksi|e-?statement/i;
const SALARY_WORDS = /slip gaji|payslip|gaji pokok|gaji bersih|take home pay|tunjangan/i;
const EMPLOYMENT_WORDS = /surat keterangan (?:kerja|bekerja)|keterangan kerja|menerangkan bahwa/i;
const KK_WORDS = /kartu keluarga|kepala keluarga/i;
const NIB_WORDS = /nomor induk berusaha|\bnib\b/i;
// NPWP sering hanya tertulis sebagai satu baris di slip gaji; kartu NPWP perlu kata khasnya dan tidak boleh tampak seperti slip atau rekening koran.
const NPWP_CARD = /nomor pokok wajib pajak|kartu npwp|direktorat jenderal pajak/i;
const NPWP_NUMBER = /\b\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3}\b/;
const NIKAH_WORDS = /buku nikah|kutipan akta nikah|akta perkawinan|kantor urusan agama|buku kutipan akta/i;

/** Jenis tiap halaman PDF dari isinya saja (kata kunci); null bila halaman tidak memberi petunjuk. Dipakai memecah PDF campuran. */
export function pageKinds(ev: Evidence): (DocKind | null)[] {
  return ev.pages.map((p) => contentKind({ ...ev, text: p.text, statement: undefined, extract: undefined })?.kind ?? null);
}

function contentKind(ev: Evidence): { kind: DocKind; score: number; why: string } | null {
  const text = ev.text;
  const cands: { kind: DocKind; score: number; why: string }[] = [];
  if (ev.statement && ev.statement.transactions >= 3) cands.push({ kind: "statement", score: 0.95, why: `tabel transaksi terbaca (${ev.statement.transactions} baris)` });
  else if (STATEMENT_WORDS.test(text)) cands.push({ kind: "statement", score: 0.6, why: "kata kunci rekening koran, tabel transaksi belum terbaca" });
  const strong = (x: ExtractResult | undefined, words: RegExp, name: string, kind: DocKind) => {
    const hit = words.test(text);
    if (x && x.status !== "needs_ocr" && Object.keys(x.fields).length && hit) cands.push({ kind, score: x.status === "ok" ? 0.9 : 0.75, why: `${name}: ${Object.keys(x.fields).length} isian terbaca` });
    else if (hit) cands.push({ kind, score: 0.55, why: `kata kunci ${name}` });
  };
  strong(ev.extract?.salary, SALARY_WORDS, "slip gaji", "salary");
  strong(ev.extract?.employment, EMPLOYMENT_WORDS, "surat keterangan kerja", "employment");
  // NIK saja tidak cukup (slip gaji dan surat lain sering mencantumkannya): perlu kata khas KTP.
  if (/kartu tanda penduduk|e-?ktp/i.test(text)) cands.push({ kind: "ktp", score: 0.9, why: "kata kunci Kartu Tanda Penduduk" });
  else if (/provinsi/i.test(text) && /tempat\s*(?:\/|,)?\s*(?:tgl|tanggal)\s*lahir/i.test(text) && /\b\d{16}\b/.test(text)) cands.push({ kind: "ktp", score: 0.85, why: "format KTP: provinsi, NIK, tempat dan tanggal lahir" });
  if (KK_WORDS.test(text)) cands.push({ kind: "kk", score: 0.9, why: "kata kunci Kartu Keluarga" });
  if (NIB_WORDS.test(text)) cands.push({ kind: "nib", score: 0.85, why: "kata kunci NIB" });
  if (NPWP_CARD.test(text) && !SALARY_WORDS.test(text) && !STATEMENT_WORDS.test(text)) cands.push({ kind: "npwp", score: NPWP_NUMBER.test(text) ? 0.92 : 0.8, why: NPWP_NUMBER.test(text) ? "kartu NPWP: kata kunci dan nomor berformat NPWP" : "kata kunci kartu NPWP" });
  if (NIKAH_WORDS.test(text)) cands.push({ kind: "buku_nikah", score: 0.9, why: "kata kunci buku atau akta nikah" });
  return cands.sort((a, b) => b.score - a.score)[0] ?? null;
}

const monthsOf = (v: unknown) => [...String(v ?? "").matchAll(/(20\d{2}-(?:0[1-9]|1[0-2]))/g)].map((m) => m[1]);
function salaryMonths(x: ExtractResult | undefined): string[] {
  if (!x) return [];
  const f = x.fields;
  return [...new Set([...monthsOf(f.net_series), ...monthsOf(f.payment_date), ...monthsOf(f.period_month)])].sort();
}

/** Bulan yang masih diminta untuk satu jenis dokumen, dari documentGaps ("Rekening koran 2026-06"). */
export function wantedMonths(wanted: string[] | undefined, kind: DocKind): string[] {
  const label = kind === "statement" ? /rekening koran/i : kind === "salary" ? /slip gaji/i : null;
  if (!label) return [];
  return (wanted ?? []).filter((g) => label.test(g)).flatMap((g) => monthsOf(g)).sort();
}

const PROBLEM_TEXT: Record<ProblemCode, string> = {
  duplikat: "Berkas yang sama sudah pernah diterima.",
  pdf_sandi: "PDF dikunci sandi dan tidak bisa dibuka.",
  rekening_koran_foto: "Rekening koran dikirim sebagai foto atau tangkapan layar; harus PDF dari bank.",
  bukan_milik_nasabah: "Nama di berkas tidak cocok dengan pemohon maupun pasangan.",
  halaman_terpotong: "Saldo tidak rekonsiliasi antar halaman; kemungkinan halaman terpotong.",
  periode_di_luar_permintaan: "Periode di berkas bukan yang diminta.",
};

export function classifyDocument(ev: Evidence, ctx: RouteContext): RouteResult {
  const evidence: string[] = [];
  const flags: string[] = [];
  const caption = ctx.caption ?? "";
  const ck = captionKind(caption);
  const content = contentKind(ev);

  let kind: DocKind | null = null;
  let confidence = 0;
  let source: RouteResult["source"] = "tidak_ada";
  if (content) {
    kind = content.kind;
    confidence = content.score;
    source = "isi";
    evidence.push(`Isi berkas: ${content.why}`);
    if (ck === kind) {
      confidence = Math.min(0.99, confidence + 0.03);
      evidence.push("Keterangan pengirim sesuai dengan isi");
    } else if (ck) {
      flags.push("keterangan_bertentangan");
      evidence.push(`Keterangan menyebut ${kindLabels[ck].toLowerCase()}, tetapi isi berkas ${kindLabels[kind].toLowerCase()}; isi yang dipakai`);
    }
  } else if (ck) {
    kind = ck;
    confidence = 0.5;
    source = "keterangan";
    evidence.push(`Isi berkas tidak bisa dibaca; jenis dari keterangan pengirim (${kindLabels[ck].toLowerCase()})`);
  } else if (ctx.hint) {
    kind = ctx.hint.kind;
    confidence = 0.65;
    source = "model";
    evidence.push(`Dugaan model dari teks yang disamarkan: ${kindLabels[kind].toLowerCase()}`);
  } else {
    evidence.push(ev.scanned || ev.text.trim().length < 40 ? "Isi berkas tidak bisa dibaca dan tidak ada petunjuk jenis" : "Isi berkas tidak cocok dengan jenis dokumen yang dikenal");
  }

  /* periode */
  let periods: string[] = [];
  const wanted = kind ? wantedMonths(ctx.wanted, kind) : [];
  // Bulan dari keterangan pengirim; bila tidak ada, dari nama berkas ("2520908431_SEP_2026.pdf" -> September 2026).
  const fromCaption = captionMonths(caption, ctx.today);
  const fromName = fromCaption.length ? [] : captionMonths(fileNameText(ev.name), ctx.today);
  const capMonths = fromCaption.length ? fromCaption : fromName;
  const hintFrom = fromCaption.length ? "keterangan pengirim" : "nama berkas";
  if (kind === "statement") {
    periods = (ev.statement?.periods ?? []).filter((p) => p.count > 0).map((p) => p.month).sort();
  } else if (kind === "salary") {
    periods = salaryMonths(ev.extract?.salary);
  }
  if (kind === "statement" || kind === "salary") {
    if (periods.length) {
      evidence.push(`Periode dari isi: ${periods.map(monthLabel).join(", ")}`);
      if (capMonths.length && capMonths.some((m) => !periods.includes(m))) {
        flags.push("keterangan_bertentangan");
        evidence.push(`${hintFrom[0].toUpperCase() + hintFrom.slice(1)} menyebut ${capMonths.map(monthLabel).join(", ")}, tetapi isi berkas ${periods.map(monthLabel).join(", ")}; isi yang dipakai`);
      }
    } else if (capMonths.length) {
      periods = capMonths;
      confidence = Math.min(confidence, 0.7);
      flags.push("periode_dari_keterangan");
      evidence.push(`Periode hanya dari ${hintFrom} (${capMonths.map(monthLabel).join(", ")}); keyakinan dibatasi`);
    } else {
      evidence.push("Periode tidak terbaca");
    }
  }

  /* pemilik */
  const stateAny = ctx.customer.state as any;
  const spouse: string = stateAny?.enrichment?.data?.co_borrower?.name ?? "";
  const joint = stateAny?.enrichment?.data?.application === "joint" || !!spouse;
  const meta: RouteResult["meta"] = { ...(ev.statement?.meta ?? {}) };
  const sal = ev.extract?.salary?.fields, emp = ev.extract?.employment?.fields;
  if (kind === "salary" && sal?.employee) meta.employee = String(sal.employee);
  if (kind === "employment" && emp?.employee) meta.employee = String(emp.employee);
  if (kind === "salary" && sal?.employer) meta.employer = String(sal.employer);
  if (kind === "employment" && emp?.employer) meta.employer = String(emp.employer);
  const person = kind === "statement" ? meta.holder : meta.employee;
  let owner: Owner | null = "borrower";
  let problem: RouteResult["problem"];
  if (kind === "statement" || kind === "salary" || kind === "employment") {
    if (person) {
      if (nameMatches(person, ctx.customer.name)) evidence.push("Nama di berkas cocok dengan pemohon");
      else if (spouse && nameMatches(person, spouse)) {
        owner = "co_borrower";
        evidence.push("Nama di berkas cocok dengan pasangan");
      } else {
        owner = null;
        problem = { code: "bukan_milik_nasabah", text: PROBLEM_TEXT.bukan_milik_nasabah };
        evidence.push("Nama di berkas tidak cocok dengan pemohon maupun pasangan");
      }
    } else if (joint) {
      confidence = Math.max(0, confidence - 0.2);
      evidence.push("Pemilik tidak terbaca pada pengajuan bersama; belum jelas milik pemohon atau pasangan");
    } else {
      evidence.push("Pemilik tidak terbaca; dianggap milik pemohon");
    }
    const last4 = meta.account_last4;
    if (kind === "statement" && last4) {
      const earlier = ((stateAny?.financial_documents ?? []) as any[]).filter((d) => d.kind === "statement" && d.status !== "superseded" && d.metadata?.account_last4);
      if (earlier.some((d) => d.metadata.account_last4 === last4)) evidence.push("4 digit akhir rekening sama dengan dokumen sebelumnya");
      else if (earlier.length) evidence.push("4 digit akhir rekening berbeda dari dokumen sebelumnya (kemungkinan rekening lain)");
    }
  }

  /* masalah umum, urut prioritas */
  const stmt = ev.statement;
  if (ev.encrypted) problem = { code: "pdf_sandi", text: PROBLEM_TEXT.pdf_sandi };
  else if (ctx.existingHashes.has(ev.hash)) problem = { code: "duplikat", text: PROBLEM_TEXT.duplikat };
  else if (kind === "statement" && !ev.isPdf) problem = { code: "rekening_koran_foto", text: PROBLEM_TEXT.rekening_koran_foto };
  else if (!problem && kind === "statement" && stmt?.periods.some((p) => p.count > 0 && (p.reconciled === false || p.balance_errors > 0))) problem = { code: "halaman_terpotong", text: PROBLEM_TEXT.halaman_terpotong };
  else if (!problem && wanted.length && periods.length && periods.every((p) => !wanted.includes(p))) problem = { code: "periode_di_luar_permintaan", text: PROBLEM_TEXT.periode_di_luar_permintaan };
  if (problem) evidence.push(`Masalah: ${problem.text}`);

  /* pilihan pertanyaan: periode yang masih diminta, hanya bila periode dari isi belum ada */
  const needPeriod = (kind === "statement" || kind === "salary") && (!periods.length || flags.includes("periode_dari_keterangan"));
  let candidates: Candidate[] = [];
  if (needPeriod && wanted.length && wanted.length <= 6 && kind) {
    const ordered = flags.includes("periode_dari_keterangan") ? [...wanted].sort((a, b) => Number(periods.includes(b)) - Number(periods.includes(a))) : wanted;
    candidates = ordered.map((m, i) => ({ key: String(i + 1), label: monthLabel(m), periods: [m] }));
  }

  return {
    kind,
    owner: problem?.code === "bukan_milik_nasabah" ? null : owner,
    periods,
    confidence: Math.round(confidence * 100) / 100,
    evidence,
    flags: [...new Set(flags)],
    problem,
    meta,
    candidates,
    source,
  };
}

/** simpan: otomatis; tanya: satu pertanyaan pilihan ke nasabah; antrean: admin memilih; tolak: dijawab otomatis, tidak dipetakan. */
export function decideRoute(r: RouteResult, th: { auto: number; ask: number }): Decision {
  if (r.problem) return r.problem.code === "bukan_milik_nasabah" ? "antrean" : "tolak";
  if (!r.kind || r.kind === "other") return "antrean";
  if (r.confidence >= th.auto) return "simpan";
  if (r.confidence >= th.ask && r.candidates.length) return "tanya";
  return "antrean";
}
