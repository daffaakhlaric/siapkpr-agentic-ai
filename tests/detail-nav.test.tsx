import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { DetailNav } from "../components/bank/detail-nav";
import { bankTabs, internalTabs } from "../components/bank/bank-detail";
import { detailGroups, groupBadges, groupTabs, nextIndex, resolveTab } from "../lib/v4/detail-nav";
import { emptyState } from "../lib/v4/engine";
import { bankTab } from "../lib/v2/portal";
import { leadLocation } from "../lib/v4/navigation";

const program = (kind: "debt" | "saving", status: string) => ({ id: kind, kind, status, created_at: "2026-12-01", terms: { calculation: {} }, schedule: [], version: "1" });
const state = (over: Record<string, unknown> = {}) => ({ ...(emptyState() as any), ...over });
const html = (tab: string, s = state()) => renderToString(<DetailNav leadId="l" tab={tab} state={s} onTab={() => {}} />).replace(/<!-- -->/g, "");
const selected = (out: string) => [...out.matchAll(/aria-selected="true"[^>]*>([^<]+)/g)].map((m) => m[1]);

test("setiap tab lama masuk ke tepat satu grup dan sub-tab", () => {
  const ids = detailGroups.flatMap((g) => g.tabs.map((t) => t.id));
  assert.equal(new Set(ids).size, ids.length);
  for (const [key] of [...bankTabs, ...internalTabs]) {
    const r = resolveTab(key);
    assert.equal(r.tab, key === "milestone" ? "cicilan" : key, key);
    assert.ok(r.group.tabs.some((t) => t.id === r.tab), key);
  }
});

test("alamat lama membuka grup dan sub-tab yang benar", () => {
  const open = (query: string) => {
    const r = resolveTab(bankTab("organization_admin", leadLocation(new URLSearchParams(query))));
    return `${r.group.id}/${r.tab}`;
  };
  const expected: Record<string, string> = {
    "tab=milestone": "program/cicilan", "tab=milestones": "program/cicilan", "tab=saving": "program/menabung", "tab=debt": "program/cicilan", "tab=payments": "program/pembayaran",
    "tab=program": "penilaian/simulasi", "tab=documents": "data/documents", "tab=bi": "data/bi", "tab=v4&section=history": "aktivitas/activity", "tab=tidak-ada": "ringkasan/overview",
  };
  for (const [query, to] of Object.entries(expected)) assert.equal(open(query), to, query);
});

test("tiap grup menampilkan pil miliknya; Ringkasan tanpa pil", () => {
  for (const group of detailGroups) {
    for (const tab of group.tabs) {
      const out = html(tab.id);
      assert.deepEqual(selected(out), group.tabs.length > 1 ? [group.label, tab.label] : [group.label], tab.id);
      assert.equal((out.match(/role="tablist"/g) || []).length, group.tabs.length > 1 ? 2 : 1, tab.id);
      // Roving tabindex: satu tab saja yang masuk urutan fokus di tiap baris.
      assert.equal((out.match(/tabindex="0"/gi) || []).length, group.tabs.length > 1 ? 2 : 1, tab.id);
    }
  }
});

test("program aktif didahulukan, program lain redup sebagai alternatif", () => {
  const s = state({ programs: [program("saving", "active")] });
  // Tab program lama (Pelunasan utang) hanya tampil bila nasabah punya program itu; Save to Own terpadu selalu ada.
  assert.deepEqual(groupTabs(resolveTab("cicilan").group, s).map((t) => [t.id, t.note, t.dim]), [["menabung", "program aktif", false], ["sto", "alternatif", true], ["pembayaran", null, false]]);
  assert.match(html("menabung", s), /program aktif/);
  const none = html("cicilan");
  assert.ok(!/program aktif|alternatif/.test(none));
  assert.match(none, /belum menjalankan program/);
  assert.ok(!/belum menjalankan program/.test(html("menabung", s)));
  assert.ok(!/program aktif/.test(html("cicilan", state({ programs: [program("debt", "draft")] }))), "draf bukan program aktif");
});

test("badge hanya muncul bila ada yang perlu dicek, dengan teks alternatif", () => {
  assert.deepEqual(groupBadges(state(), "2026-12-09"), {});
  assert.ok(!html("overview").includes("bk-dnav-badge"));
  const doc = (id: string, status: string) => ({ id, kind: "salary", owner: "borrower", month: "2026-11", status, name: id, path: id, metadata: {}, created_at: "2026-12-01" });
  const s = state({ financial_documents: [doc("a", "uploaded"), doc("b", "verified"), doc("c", "superseded")] });
  assert.equal(groupBadges(s, "2026-12-09").data?.n, 1);
  assert.match(html("overview", s), /1 dokumen perlu dicek/);
});

test("panah kiri dan kanan berputar; tombol lain diabaikan", () => {
  assert.equal(nextIndex("ArrowRight", 4, 5), 0);
  assert.equal(nextIndex("ArrowLeft", 0, 5), 4);
  assert.equal(nextIndex("End", 1, 5), 4);
  assert.equal(nextIndex("Enter", 1, 5), null);
});
