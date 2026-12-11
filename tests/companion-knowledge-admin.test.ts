// Pengelolaan basis pengetahuan oleh admin (Fase 3B): impor, ubah butir, sinkron situs, setujui, dan dipakai agen.
import test from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../lib/v4/agent/store";
import {
  approveKnowledge, discardKnowledge, importKnowledge, knowledgeFor, knowledgeView, removeKnowledgeItem, saveKnowledgeItem, syncKnowledgeFromSite, SITE_URLS,
} from "../lib/v4/companion/knowledge-admin";

const NOW = new Date("2026-12-11T03:00:00Z");
const md = "## K-001 — Jam layanan\nTim melayani Senin sampai Jumat.\n## K-002 — Apa itu Save to Own\nProgram menabung DP rumah.\ntags: dp, tabungan";

test("impor membuat draf; draf kedua ditolak selama draf pertama belum diselesaikan", async () => {
  const store = new MemoryStore();
  const v = await importKnowledge(store, md, "admin-1", NOW);
  assert.equal(v.version, 1);
  assert.equal(v.status, "draf");
  assert.equal(v.items.length, 2);
  await assert.rejects(importKnowledge(store, md, "admin-1", NOW), /sudah ada draf/i);
  await assert.rejects(importKnowledge(new MemoryStore(), "tidak ada heading", "admin-1", NOW), /tidak ada butir/i);
});

test("draf tidak dipakai agen; setelah disetujui baru dipakai", async () => {
  const store = new MemoryStore();
  await importKnowledge(store, md, "admin-1", NOW);
  assert.deepEqual(await knowledgeFor(store)("jam layanan"), [], "draf belum dipakai");
  await approveKnowledge(store, 1, "admin-1", NOW);
  const hits = await knowledgeFor(store)("jam layanan kapan?");
  assert.equal(hits[0].id, "K-001");
  assert.match(hits[0].text, /Senin sampai Jumat/);
  assert.match(hits[0].text, /Jam layanan/, "judul ikut agar model tahu konteks");
});

test("mengubah butir saat tidak ada draf: draf dibuat dari versi disetujui ditambah perubahan", async () => {
  const store = new MemoryStore();
  await importKnowledge(store, md, "admin-1", NOW);
  await approveKnowledge(store, 1, "admin-1", NOW);
  const draft = await saveKnowledgeItem(store, { id: "K-003", title: "Biaya program", text: "Biaya program mengikuti ketentuan yang berlaku.", source: "manual" }, "admin-1", NOW);
  assert.equal(draft.status, "draf");
  assert.deepEqual(draft.items.map((i) => i.id), ["K-001", "K-002", "K-003"]);
  assert.deepEqual(await knowledgeFor(store)("biaya program"), [], "butir baru belum dipakai sebelum disetujui");
  const removed = await removeKnowledgeItem(store, "K-002", "admin-1", NOW);
  assert.deepEqual(removed.items.map((i) => i.id), ["K-001", "K-003"]);
});

test("menyetujui: versi lama diganti terlebih dahulu sebelum versi baru disimpan (satu versi aktif)", async () => {
  const store = new MemoryStore();
  await importKnowledge(store, md, "admin-1", NOW);
  await approveKnowledge(store, 1, "admin-1", NOW);
  await saveKnowledgeItem(store, { id: "K-003", title: "Baru", text: "isi baru yang lengkap", source: "manual" }, "admin-1", NOW);
  const order: string[] = [];
  const save = store.saveKnowledgeVersion.bind(store);
  store.saveKnowledgeVersion = async (v) => { order.push(`${v.version}:${v.status}`); return save(v); };
  await approveKnowledge(store, 2, "admin-1", NOW);
  assert.deepEqual(order, ["1:diganti", "2:disetujui"]);
});

test("butir berkonflik menahan persetujuan; menyelesaikannya (hapus tanda) mengizinkan", async () => {
  const store = new MemoryStore();
  await importKnowledge(store, "## K-9 — Bank mitra\n⚠ konflik: BSN atau NOBU?\nBank mitra program perlu dikonfirmasi.", "admin-1", NOW);
  await assert.rejects(approveKnowledge(store, 1, "admin-1", NOW), /konflik/i);
  await saveKnowledgeItem(store, { id: "K-9", title: "Bank mitra", text: "Bank mitra program adalah NOBU.", source: "manual", conflict: null }, "admin-1", NOW);
  await approveKnowledge(store, 1, "admin-1", NOW);
  assert.equal((await knowledgeFor(store)("bank mitra program"))[0].id, "K-9");
});

test("membuang draf", async () => {
  const store = new MemoryStore();
  await importKnowledge(store, md, "admin-1", NOW);
  await discardKnowledge(store, 1);
  assert.deepEqual(await store.knowledgeVersions(), []);
  const again = await importKnowledge(store, md, "admin-1", NOW);
  await approveKnowledge(store, again.version, "admin-1", NOW);
  await assert.rejects(discardKnowledge(store, again.version), /draf/i);
});

const page = (title: string, body: string) => `<html><body><h1>${title}</h1><p>${body}</p></body></html>`;
const stubFetch = (pages: Record<string, string | number>) => {
  const seen: string[] = [];
  const fetcher = (async (url: string) => {
    seen.push(url);
    const v = pages[url];
    return typeof v === "number" ? new Response("", { status: v }) : new Response(String(v), { status: 200, headers: { "content-type": "text/html" } });
  }) as unknown as typeof fetch;
  return { fetcher, seen };
};

test("sinkron situs: butir situs menjadi draf, butir manual dari versi disetujui dipertahankan", async () => {
  const store = new MemoryStore();
  await importKnowledge(store, "## M-1 — Catatan internal\nSyarat dokumen mengikuti program.", "admin-1", NOW);
  await approveKnowledge(store, 1, "admin-1", NOW);
  const { fetcher, seen } = stubFetch({ [SITE_URLS[0]]: page("Menabung untuk Miliki", "Program menabung DP bersama bank mitra."), [SITE_URLS[1]]: page("Tentang SiapKPR", "Platform pendamping menuju KPR.") });
  const draft = await syncKnowledgeFromSite(store, fetcher, "sistem", NOW);
  assert.deepEqual(seen, [...SITE_URLS]);
  assert.equal(draft.status, "draf");
  assert.ok(draft.items.some((i) => i.id === "M-1"), "butir manual dipertahankan");
  assert.ok(draft.items.some((i) => i.source === "situs" && /Menabung untuk Miliki/.test(i.title)));
  assert.deepEqual(await knowledgeFor(store)("program menabung dp bank mitra"), [], "isi situs belum dipakai sebelum disetujui");
});

test("sinkron situs: satu halaman gagal tetap menghasilkan draf; semua gagal berarti galat", async () => {
  const some = stubFetch({ [SITE_URLS[0]]: page("Menabung", "Program menabung DP."), [SITE_URLS[1]]: 500 });
  const draft = await syncKnowledgeFromSite(new MemoryStore(), some.fetcher, "sistem", NOW);
  assert.equal(draft.items.length, 1);
  const none = stubFetch({ [SITE_URLS[0]]: 404, [SITE_URLS[1]]: 500 });
  await assert.rejects(syncKnowledgeFromSite(new MemoryStore(), none.fetcher, "sistem", NOW), /gagal/i);
});

test("sinkron situs: hanya alamat siapkpr.com yang diambil", async () => {
  assert.ok(SITE_URLS.every((u) => /^https:\/\/(www\.)?siapkpr\.com\//.test(u)));
});

test("tampilan admin: draf, versi disetujui, dan perbedaannya", async () => {
  const store = new MemoryStore();
  await importKnowledge(store, md, "admin-1", NOW);
  await approveKnowledge(store, 1, "admin-1", NOW);
  await saveKnowledgeItem(store, { id: "K-001", title: "Jam layanan", text: "Tim melayani Senin sampai Sabtu.", source: "manual" }, "admin-1", NOW);
  const v = await knowledgeView(store);
  assert.equal(v.approved?.version, 1);
  assert.equal(v.draft?.version, 2);
  assert.deepEqual(v.diff?.changed.map((i) => i.id), ["K-001"]);
  assert.equal(v.conflicts, 0);
});
