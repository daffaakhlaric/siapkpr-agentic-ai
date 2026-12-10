// Membaca bukti transfer dan lima pemeriksaan sebelum setoran boleh dianggap lunas.
import { createHash } from "node:crypto";
import { primaryKind, programView } from "../program-summary";
import type { Customer, Proof, ProofChecks } from "./types";

const monthKeys = ["jan", "feb", "mar", "apr", "mei", "jun", "jul", "agu", "sep", "okt", "nov", "des"];
const iso = (y: number, m: number, d: number) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);

export function parseProof(text: string) {
  const amounts = [...text.matchAll(/(?:rp|idr)\.?\s*([\d.,]+)/gi)].map((m) => Number(m[1].replace(/[.,]\d{2}$/, "").replace(/[.,]/g, ""))).filter((n) => Number.isFinite(n) && n > 0);
  let date: string | null = null;
  const words = text.match(/\b(\d{1,2})\s+([a-z]{3,9})\.?\s+(20\d{2})\b/i);
  if (words) {
    const m = monthKeys.indexOf(words[2].toLowerCase().slice(0, 3).replace("may", "mei").replace("aug", "agu").replace("oct", "okt").replace("dec", "des"));
    if (m >= 0) date = iso(Number(words[3]), m + 1, Number(words[1]));
  }
  const slash = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2})\b/);
  if (!date && slash) date = iso(Number(slash[3]), Number(slash[2]), Number(slash[1]));
  // Rekening tujuan; bank sering menyamarkan digit depan, jadi hanya digit setelah samaran yang dipakai.
  const target = text.match(/(?:rekening tujuan|rek\.? tujuan|ke rekening|ke rek\.?|tujuan)[ \t:]*\n?[ \t]*([\d*xX•][\d*xX• -]{3,})/i)?.[1];
  const account = target?.split(/[*xX•]+/).at(-1)?.replace(/\D/g, "") || null;
  const sender = text.match(/(?:^|\n)[ \t]*(?:dari|nama pengirim|pengirim)[ \t]*:?[ \t]+([A-Za-z][A-Za-z .']{2,40})/i)?.[1]?.trim() ?? null;
  const reference = text.match(/(?:no\.?[ \t]*ref(?:erensi)?|referensi|ref\.)[ \t]*:?[ \t]*([A-Z0-9]{5,})/i)?.[1] ?? null;
  return { amount: amounts.length ? Math.max(...amounts) : null, date, account, sender, reference };
}

/** Pemeriksaan suntingan sebatas jejak aplikasi edit di metadata. WhatsApp sering membuang metadata, jadi ini lemah. */
export const editSigns = (bytes: Uint8Array) => /Photoshop|GIMP|Canva|PicsArt|Snapseed|Lightroom|Pixelmator/i.test(Buffer.from(bytes.subarray(0, 262_144)).toString("latin1"));

export type ProofReading = { amount: number | null; date: string | null; account: string | null; sender: string | null; reference: string | null; /** keyakinan OCR 0-100 */ confidence: number | null; path: string | null };
export const emptyReading: ProofReading = { amount: null, date: null, account: null, sender: null, reference: null, confidence: null, path: null };
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);

/** Baris jadwal program aktif yang belum lunas. */
export function openRows(c: Customer, today: string) {
  const kind = primaryKind(c.state);
  const view = kind ? programView(c.state, kind, today) : null;
  if (!view || view.program.status !== "active") return { view: null, rows: [] };
  return { view, rows: view.rows.filter((r) => r.status !== "paid" && r.status !== "pending") };
}

export function checkProof(input: ProofReading & { hash: string; edited: boolean }, c: Customer, today: string, rules: { proofThreshold: number }, used: Pick<Proof, "image_hash" | "combo_hash">[]) {
  const { view, rows } = openRows(c, today);
  const row = rows.find((r) => input.amount !== null && r.total - r.paid === input.amount) ?? null;
  const account = (input.account || "").replace(/\D/g, "");
  const accounts = c.accounts ?? [];
  const combo = input.amount && input.date && account ? createHash("sha256").update(`${input.amount}|${input.date}|${account}`).digest("hex") : null;
  const checks: ProofChecks = {
    amount: !!row,
    account: account.length >= 4 && accounts.some((a) => (account.length >= 8 ? a === account : a.endsWith(account))),
    date: !!input.date && days(input.date, today) <= 0 && days(today, input.date) <= 45,
    unused: !used.some((p) => p.image_hash === input.hash || (!!combo && p.combo_hash === combo)),
    unedited: !input.edited,
  };
  const reasons = [
    !checks.amount && "Nominal tidak cocok dengan setoran atau pelunasan",
    !checks.account && (accounts.length ? "Rekening tujuan tidak sesuai rekening program" : "Rekening program proyek nasabah belum diatur"),
    !checks.date && "Tanggal tidak terbaca atau tidak masuk akal",
    !checks.unused && "Bukti ganda, pernah dipakai",
    !checks.unedited && "Indikasi suntingan gambar",
    (input.confidence ?? 0) < rules.proofThreshold && `Keyakinan rendah (${Math.round(input.confidence ?? 0)}%)`,
    !input.path && "Foto gagal disimpan",
  ].filter(Boolean) as string[];
  const target = row ?? rows[0] ?? null;
  return {
    checks,
    reasons,
    pass: reasons.length === 0,
    combo,
    program_id: view?.program.id ?? null,
    month: target?.month ?? null,
    late_days: row && input.date ? Math.max(0, days(input.date, row.due)) : 0,
  };
}
