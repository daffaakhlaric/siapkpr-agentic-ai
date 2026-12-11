// Basis pengetahuan Jennie (Fase 3B). Butir fakta ber-id tentang SiapKPR yang boleh dijawab agen.
// Aturan keras: agen HANYA memakai versi yang disetujui admin. Isi situs, impor, dan sinkron selalu menjadi draf dulu, dan butir yang
// masih bertanda konflik tidak pernah dipakai atau disetujui. Murni: tidak membaca atau menulis apa pun; penyimpanan ada di store.

export type KnowledgeItem = {
  id: string;
  title: string;
  text: string;
  tags?: string[];
  /** butir bertentangan dengan sumber lain (mis. situs vs dashboard); harus diselesaikan admin sebelum disetujui */
  conflict?: string | null;
  source: "situs" | "manual" | "impor";
};
export type KnowledgeStatus = "draf" | "disetujui" | "diganti";
export type KnowledgeVersion = {
  version: number;
  status: KnowledgeStatus;
  items: KnowledgeItem[];
  source: string;
  created_by: string;
  created_at: string;
  approved_by?: string;
  approved_at?: string;
};

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "butir";
const uniqueId = (id: string, taken: Set<string>) => {
  let out = id;
  for (let n = 2; taken.has(out); n++) out = `${id}-${n}`;
  taken.add(out);
  return out;
};

/* ---------- impor markdown ---------- */
const HEADING = /^#{2,3}\s+(.*\S)\s*$/;
const WITH_ID = /^([A-Za-z]{1,4}-\d{1,4})\s*(?:—|–|-|:)?\s*(.+)$/;

/**
 * Format: setiap butir diawali heading level 2 atau 3. "## K-001 — Judul" memberi id K-001; tanpa id, id dari judul.
 * Baris "⚠ konflik: …" menandai konflik, baris "tags: a, b" memberi tag, sisanya isi. Heading level 1 dan teks sebelum butir pertama diabaikan.
 */
export function parseKnowledgeMarkdown(md: string, source: KnowledgeItem["source"] = "impor"): KnowledgeItem[] {
  const items: KnowledgeItem[] = [];
  const taken = new Set<string>();
  let cur: { id: string; title: string; text: string[]; tags?: string[]; conflict?: string } | null = null;
  const flush = () => {
    if (cur && cur.text.length) items.push({ id: uniqueId(cur.id, taken), title: cur.title, text: cur.text.join(" "), ...(cur.tags ? { tags: cur.tags } : {}), ...(cur.conflict ? { conflict: cur.conflict } : {}), source });
    cur = null;
  };
  for (const raw of md.split(/\r?\n/)) {
    const h = HEADING.exec(raw);
    if (h) {
      flush();
      const m = WITH_ID.exec(h[1]);
      cur = m ? { id: m[1], title: m[2].trim(), text: [] } : { id: slug(h[1]), title: h[1].trim(), text: [] };
      continue;
    }
    if (/^#\s/.test(raw)) {
      flush();
      continue;
    }
    if (!cur) continue;
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("⚠")) cur.conflict = line.replace(/^⚠\s*(?:konflik\s*:?\s*)?/i, "").trim() || "Butir ini ditandai konflik.";
    else if (/^tags?\s*:/i.test(line)) cur.tags = line.replace(/^tags?\s*:/i, "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    else cur.text.push(line);
  }
  flush();
  return items;
}

/* ---------- pencarian ---------- */
const STOPWORDS = new Set("di ke ya itu ini apa yang dan atau dari untuk dengan pada saya kak kakak mau bisa ada tidak nggak gak sudah belum kapan berapa bagaimana gimana apakah adalah saja aja dong nih sih lah jadi kalau kalo bila jika boleh tolong minta tanya mohon".split(" "));
const tokens = (s: string) => [...new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !STOPWORDS.has(t)))];
const MIN_SCORE = 3;

/** Butir yang paling sesuai dengan pertanyaan. Judul paling berbobot, lalu tag, lalu isi. Butir berkonflik tidak pernah muncul. */
export function searchKnowledge(items: KnowledgeItem[], question: string, limit = 3): KnowledgeItem[] {
  const q = tokens(question);
  if (!q.length) return [];
  return items
    .filter((i) => !i.conflict)
    .map((i) => {
      const title = new Set(tokens(i.title)), tags = new Set((i.tags ?? []).flatMap(tokens)), text = new Set(tokens(i.text));
      return { i, score: q.reduce((a, t) => a + (title.has(t) ? 3 : tags.has(t) ? 2 : text.has(t) ? 1 : 0), 0) };
    })
    .filter((x) => x.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.i);
}

/* ---------- versi ---------- */
export const activeVersion = (versions: KnowledgeVersion[]) => [...versions].filter((v) => v.status === "disetujui").sort((a, b) => b.version - a.version)[0] ?? null;
/** Butir yang boleh dipakai agen: hanya dari versi disetujui terbaru. */
export const activeItems = (versions: KnowledgeVersion[]): KnowledgeItem[] => activeVersion(versions)?.items ?? [];

export function newDraft(versions: KnowledgeVersion[], items: KnowledgeItem[], meta: { source: string; by: string; at: string }): KnowledgeVersion {
  return { version: Math.max(0, ...versions.map((v) => v.version)) + 1, status: "draf", items: structuredClone(items), source: meta.source, created_by: meta.by, created_at: meta.at };
}

export function approveVersion(versions: KnowledgeVersion[], version: number, by: string, at: string): KnowledgeVersion[] {
  const v = versions.find((x) => x.version === version);
  if (!v) throw new Error("Versi tidak ditemukan.");
  if (v.status !== "draf") throw new Error("Versi ini bukan draf.");
  if (!v.items.length) throw new Error("Draf kosong: tambahkan butir dulu.");
  const conflicts = v.items.filter((i) => i.conflict);
  if (conflicts.length) throw new Error(`${conflicts.length} butir masih bertanda konflik (${conflicts.map((i) => i.id).join(", ")}). Selesaikan dulu sebelum menyetujui.`);
  return versions.map((x) => (x.version === version ? { ...x, status: "disetujui" as const, approved_by: by, approved_at: at } : x.status === "disetujui" ? { ...x, status: "diganti" as const } : x));
}

export function discardVersion(versions: KnowledgeVersion[], version: number): KnowledgeVersion[] {
  const v = versions.find((x) => x.version === version);
  if (!v) throw new Error("Versi tidak ditemukan.");
  if (v.status !== "draf") throw new Error("Hanya draf yang bisa dibuang.");
  return versions.filter((x) => x.version !== version);
}

const mustBeDraft = (v: KnowledgeVersion) => {
  if (v.status !== "draf") throw new Error("Hanya draf yang bisa diubah.");
};
export function upsertItem(v: KnowledgeVersion, item: KnowledgeItem): KnowledgeVersion {
  mustBeDraft(v);
  const exists = v.items.some((i) => i.id === item.id);
  return { ...v, items: exists ? v.items.map((i) => (i.id === item.id ? item : i)) : [...v.items, item] };
}
export function removeItem(v: KnowledgeVersion, id: string): KnowledgeVersion {
  mustBeDraft(v);
  return { ...v, items: v.items.filter((i) => i.id !== id) };
}

export function diffItems(prev: KnowledgeItem[], next: KnowledgeItem[]) {
  const before = new Map(prev.map((i) => [i.id, i]));
  const after = new Map(next.map((i) => [i.id, i]));
  return {
    added: next.filter((i) => !before.has(i.id)),
    removed: prev.filter((i) => !after.has(i.id)),
    changed: next.filter((i) => before.has(i.id) && (before.get(i.id)!.text !== i.text || before.get(i.id)!.title !== i.title)),
  };
}

/* ---------- sinkron dari situs ---------- */
const ENTITIES: Record<string, string> = { "&amp;": "&", "&nbsp;": " ", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">" };
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&(?:amp|nbsp|quot|#39|lt|gt);/g, (m) => ENTITIES[m]).replace(/\s+/g, " ").trim();
const MAX_ITEMS = 60;
const MAX_TEXT = 1200;

/** Satu halaman situs menjadi butir per heading. Skrip, gaya, dan navigasi dibuang. Hasilnya hanya bahan draf, tidak pernah langsung dipakai. */
export function htmlToItems(html: string, source: KnowledgeItem["source"] = "situs"): KnowledgeItem[] {
  const clean = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|nav|footer|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  const parts = clean.split(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i);
  const items: KnowledgeItem[] = [];
  const taken = new Set<string>();
  for (let i = 1; i < parts.length && items.length < MAX_ITEMS; i += 2) {
    const title = plain(parts[i]);
    const text = plain(parts[i + 1] ?? "").slice(0, MAX_TEXT);
    if (title && text) items.push({ id: uniqueId(`web-${slug(title)}`, taken), title, text, source });
  }
  return items;
}
