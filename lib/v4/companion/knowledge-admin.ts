// Pengelolaan basis pengetahuan oleh admin (Fase 3B): impor, ubah butir, sinkron situs, setujui, buang.
// Semua perubahan menjadi DRAF; agen hanya memakai versi yang disetujui (knowledgeFor). Satu draf terbuka dan satu versi aktif per organisasi.
import type { AgentStore } from "../agent/store";
import type { KnowledgeHit } from "./conversation-tools";
import {
  activeItems, activeVersion, approveVersion, diffItems, discardVersion, htmlToItems, newDraft, parseKnowledgeMarkdown, removeItem, searchKnowledge, upsertItem,
  type KnowledgeItem, type KnowledgeVersion,
} from "./knowledge";

/** Hanya situs SiapKPR sendiri yang boleh diambil. */
export const SITE_URLS = ["https://siapkpr.com/", "https://siapkpr.com/about.html"] as const;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_HTML = 500_000;

const openDraft = (versions: KnowledgeVersion[]) => versions.find((v) => v.status === "draf") ?? null;

/** Simpan hanya yang berubah. Versi lama diganti lebih dulu supaya tidak pernah ada dua versi aktif (indeks unik di database). */
async function persist(store: AgentStore, before: KnowledgeVersion[], after: KnowledgeVersion[]) {
  const was = new Map(before.map((v) => [v.version, JSON.stringify(v)]));
  const changed = after.filter((v) => was.get(v.version) !== JSON.stringify(v));
  for (const v of changed.filter((x) => x.status !== "disetujui")) await store.saveKnowledgeVersion(v);
  for (const v of changed.filter((x) => x.status === "disetujui")) await store.saveKnowledgeVersion(v);
  const keep = new Set(after.map((v) => v.version));
  for (const v of before) if (!keep.has(v.version)) await store.deleteKnowledgeVersion(v.version);
}

const iso = (now: Date) => now.toISOString();

/** Draf terbuka, atau draf baru yang berisi butir versi disetujui (supaya perubahan kecil tidak menghapus yang lain). */
async function ensureDraft(store: AgentStore, versions: KnowledgeVersion[], source: string, by: string, now: Date) {
  return openDraft(versions) ?? newDraft(versions, activeItems(versions), { source, by, at: iso(now) });
}

export async function importKnowledge(store: AgentStore, markdown: string, by: string, now: Date): Promise<KnowledgeVersion> {
  const versions = await store.knowledgeVersions();
  if (openDraft(versions)) throw new Error("Sudah ada draf yang belum diselesaikan. Setujui atau buang dulu.");
  const items = parseKnowledgeMarkdown(markdown, "impor");
  if (!items.length) throw new Error("Tidak ada butir terbaca. Tiap butir diawali heading level 2 atau 3 (## K-001 — Judul).");
  const draft = newDraft(versions, items, { source: "impor", by, at: iso(now) });
  await persist(store, versions, [...versions, draft]);
  return draft;
}

export async function saveKnowledgeItem(store: AgentStore, item: KnowledgeItem, by: string, now: Date): Promise<KnowledgeVersion> {
  const clean: KnowledgeItem = { ...item, title: item.title.trim().slice(0, 200), text: item.text.trim().slice(0, 1500) };
  if (!clean.id.trim() || !clean.title || !clean.text) throw new Error("Isi id, judul, dan isi butir.");
  const versions = await store.knowledgeVersions();
  const draft = upsertItem(await ensureDraft(store, versions, "manual", by, now), clean);
  await persist(store, versions, [...versions.filter((v) => v.version !== draft.version), draft]);
  return draft;
}

export async function removeKnowledgeItem(store: AgentStore, id: string, by: string, now: Date): Promise<KnowledgeVersion> {
  const versions = await store.knowledgeVersions();
  const draft = removeItem(await ensureDraft(store, versions, "manual", by, now), id);
  await persist(store, versions, [...versions.filter((v) => v.version !== draft.version), draft]);
  return draft;
}

export async function approveKnowledge(store: AgentStore, version: number, by: string, now: Date) {
  const versions = await store.knowledgeVersions();
  await persist(store, versions, approveVersion(versions, version, by, iso(now)));
}

export async function discardKnowledge(store: AgentStore, version: number) {
  const versions = await store.knowledgeVersions();
  await persist(store, versions, discardVersion(versions, version));
}

/** Ambil situs SiapKPR menjadi draf baru. Butir manual dan impor dari versi disetujui dipertahankan; butir situs diganti. Tidak pernah langsung dipakai agen. */
export async function syncKnowledgeFromSite(store: AgentStore, fetcher: typeof fetch, by: string, now: Date): Promise<KnowledgeVersion> {
  const versions = await store.knowledgeVersions();
  if (openDraft(versions)) throw new Error("Sudah ada draf yang belum diselesaikan. Setujui atau buang dulu.");
  const fromSite: KnowledgeItem[] = [];
  const failed: string[] = [];
  for (const url of SITE_URLS) {
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { Accept: "text/html" } });
      if (!res.ok) throw new Error(String(res.status));
      fromSite.push(...htmlToItems((await res.text()).slice(0, MAX_HTML), "situs"));
    } catch {
      failed.push(url);
    }
  }
  if (!fromSite.length) throw new Error(`Pengambilan situs gagal (${failed.join(", ")}). Tidak ada draf dibuat.`);
  const taken = new Set(activeItems(versions).filter((i) => i.source !== "situs").map((i) => i.id));
  const web = fromSite.map((i) => (taken.has(i.id) ? { ...i, id: `${i.id}-situs` } : i));
  const keep = activeItems(versions).filter((i) => i.source !== "situs");
  const draft = newDraft(versions, [...keep, ...web], { source: "situs", by, at: iso(now) });
  await persist(store, versions, [...versions, draft]);
  return draft;
}

/** Tampilan untuk admin: draf, versi disetujui, perbedaannya, dan jumlah konflik di draf. */
export async function knowledgeView(store: AgentStore) {
  const versions = await store.knowledgeVersions();
  const draft = openDraft(versions);
  const approved = activeVersion(versions);
  return {
    draft,
    approved,
    diff: draft ? diffItems(approved?.items ?? [], draft.items) : null,
    conflicts: draft ? draft.items.filter((i) => i.conflict).length : 0,
    history: versions.map(({ items, ...rest }) => ({ ...rest, count: items.length })),
  };
}

/** Pencarian untuk alat cari_pengetahuan: hanya dari versi disetujui. */
export const knowledgeFor = (store: AgentStore) => async (question: string): Promise<KnowledgeHit[]> =>
  searchKnowledge(activeItems(await store.knowledgeVersions()), question).map((i) => ({ id: i.id, text: `${i.title}: ${i.text}` }));
