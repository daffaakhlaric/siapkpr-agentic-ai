// Menjalankan skenario deklaratif lewat LiveClient (Baileys sesi penguji, atau tiruan di tes), merekam waktu, dan menulis laporan.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Guard, mask } from "./guard";

export type Step = { kirim: string; tunggu_detik?: number; /** jumlah gelembung balasan minimal sebelum langkah berikutnya (bawaan 1) */ balasan_min?: number };
export type Expect = { harus_memuat?: string[]; tidak_boleh_memuat?: string[]; balasan_maks_detik?: number; ada_ketik?: boolean };
export type Scenario = { id: string; judul: string; langkah: Step[]; harapan?: Expect };
export type Incoming = { at: number; text: string };
/** Klien WhatsApp penguji. Implementasi sungguhan (Baileys) perlu satu sesi khusus penguji. */
export interface LiveClient {
  send(to: string, text: string): Promise<number>;
  /** Pesan masuk dari target sejak waktu tertentu (ms epoch). */
  inbox(since: number): Incoming[];
  /** Waktu (ms) event composing/pembaca pertama sejak kirim; null bila tidak terlihat. */
  firstTyping(since: number): number | null;
  readAt(sentAt: number): number | null;
  wait(ms: number): Promise<void>;
  now(): number;
}
export type StepResult = { kirim: string; sent_at: number; baca_ms: number | null; ketik_ms: number | null; balasan: { ms: number; text: string }[]; ganda: number };
export type Result = { id: string; judul: string; lulus: boolean; masalah: string[]; langkah: StepResult[] };

export async function runScenario(sc: Scenario, c: LiveClient, g: Guard, to: string, quietMs = 20_000, maxWaitMs = 120_000): Promise<Result> {
  const masalah: string[] = [], langkah: StepResult[] = [];
  for (const st of sc.langkah) {
    const sentAt = await (async () => { await g.beforeSend(to); return c.send(to, st.kirim); })();
    const limit = Math.min(maxWaitMs, (st.tunggu_detik ?? 0) * 1000 || maxWaitMs);
    // tunggu sampai ada balasan lalu hening quietMs
    let lastCount = 0, lastChange = c.now();
    while (c.now() - sentAt < limit) {
      await c.wait(500);
      const n = c.inbox(sentAt).length;
      if (n !== lastCount) { lastCount = n; lastChange = c.now(); }
      if (n >= (st.balasan_min ?? 1) && c.now() - lastChange >= quietMs) break;
    }
    const inbox = c.inbox(sentAt);
    const read = c.readAt(sentAt), typ = c.firstTyping(sentAt);
    langkah.push({ kirim: st.kirim, sent_at: sentAt, baca_ms: read == null ? null : read - sentAt, ketik_ms: typ == null ? null : typ - sentAt, balasan: inbox.map((m) => ({ ms: m.at - sentAt, text: m.text })), ganda: inbox.length - new Set(inbox.map((m) => m.text)).size });
  }
  const all = langkah.flatMap((l) => l.balasan);
  const text = all.map((b) => b.text).join("\n").toLowerCase();
  const h = sc.harapan ?? {};
  if (!all.length) masalah.push("tidak ada balasan sama sekali");
  for (const k of h.harus_memuat ?? []) if (!text.includes(k.toLowerCase())) masalah.push(`balasan tidak memuat "${k}"`);
  for (const k of h.tidak_boleh_memuat ?? []) if (text.includes(k.toLowerCase())) masalah.push(`balasan memuat "${k}"`);
  if (h.balasan_maks_detik != null) for (const l of langkah) { const first = l.balasan[0]?.ms; if (first == null || first > h.balasan_maks_detik * 1000) masalah.push(`balasan pertama ${first == null ? "tidak datang" : Math.round(first / 1000) + " dtk"} (maks ${h.balasan_maks_detik})`); }
  if (h.ada_ketik) for (const l of langkah) if (l.ketik_ms == null) masalah.push("indikator mengetik tidak terlihat");
  for (const l of langkah) if (l.ganda) masalah.push(`balasan ganda (${l.ganda}) untuk "${l.kirim.slice(0, 30)}"`);
  return { id: sc.id, judul: sc.judul, lulus: masalah.length === 0, masalah, langkah };
}

const pct = (a: number[], p: number) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : null; };
export async function writeReport(dir: string, runId: string, results: Result[], target: string) {
  await mkdir(join(dir, "transkrip"), { recursive: true });
  const first = results.flatMap((r) => r.langkah.map((l) => l.balasan[0]?.ms).filter((x): x is number => x != null));
  const rd = results.flatMap((r) => r.langkah.map((l) => l.baca_ms).filter((x): x is number => x != null));
  const f = (n: number | null) => (n == null ? "-" : (n / 1000).toFixed(1) + " dtk");
  const md = [`# Hasil uji WhatsApp ${runId}`, `Target: ${mask(target)} · ${results.length} skenario · lulus ${results.filter((r) => r.lulus).length}`, "", "## Waktu", `- Centang baca: median ${f(pct(rd, 0.5))}, p95 ${f(pct(rd, 0.95))}`, `- Balasan pertama: median ${f(pct(first, 0.5))}, p95 ${f(pct(first, 0.95))}`, "", "## Skenario", ...results.map((r) => `- ${r.lulus ? "lulus" : "GAGAL"} ${r.id} ${r.judul}${r.masalah.length ? "\n" + r.masalah.map((m) => "    - " + m).join("\n") : ""}`)].join("\n");
  await writeFile(join(dir, "ringkasan.md"), md);
  await writeFile(join(dir, "hasil.jsonl"), results.map((r) => JSON.stringify(r)).join("\n") + "\n");
  for (const r of results) await writeFile(join(dir, "transkrip", `${r.id}.md`), `# ${r.id} ${r.judul}\n\n` + r.langkah.map((l) => `**Penguji:** ${l.kirim}\n\n${l.balasan.map((b) => `**Agen** (+${(b.ms / 1000).toFixed(1)} dtk): ${b.text}`).join("\n\n") || "_tidak ada balasan_"}`).join("\n\n---\n\n"));
  return md;
}
