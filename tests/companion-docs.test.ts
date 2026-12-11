// Penagihan dokumen kurang di tahap onboarding dan tahap berjalan (Fase 1: tagih_dokumen digabung ke siklus).
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { triggerKey } from "../lib/v4/agent/playbook-engine";
import { builtinPlaybooks } from "../lib/v4/agent/playbooks";
import type { Customer } from "../lib/v4/agent/types";

const docs = builtinPlaybooks.find((p) => p.code === "tagih_dokumen")!;
const at = (s: string) => new Date(s + "+07:00");
const ctx = (today: string) => ({ today, now: at(today + "T10:00:00"), risk: new Set<string>() });

function customer(programs: any[], created = "2026-12-01T09:00:00+07:00"): Customer {
  const s: any = emptyState();
  s.programs = programs;
  return { lead_id: "lead-1", name: "Contoh Nasabah", state: s, bi_consent_expires: null, created_at: created };
}
const running = (activated = "2026-12-01T08:00:00+07:00") => ({ id: "p1", kind: "saving", status: "active", activated_at: activated, created_at: "2026-11-20T00:00:00Z", terms: { target: 10_000_000, calculation: { fee: 0, initial: 0 } }, schedule: [] });
const draft = { id: "p2", kind: "saving", status: "draft", created_at: "2026-12-01T00:00:00Z", terms: { target: 10_000_000, calculation: { fee: 0, initial: 0 } }, schedule: [] };

test("onboarding tanpa program: perilaku lama utuh (2 sampai 30 hari, satu kejadian)", () => {
  assert.equal(triggerKey(docs, customer([]), ctx("2026-12-02")), null, "baru 1 hari");
  assert.equal(triggerKey(docs, customer([]), ctx("2026-12-03")), "docs:tagih_dokumen:lead-1");
  assert.equal(triggerKey(docs, customer([]), ctx("2027-01-05")), null, "lebih dari 30 hari: pengajuan lama tidak ditagih serentak");
});

test("onboarding dengan program draf: dokumen tetap ditagih", () => {
  assert.equal(triggerKey(docs, customer([draft]), ctx("2026-12-03")), "docs:tagih_dokumen:lead-1");
});

test("tahap berjalan: dokumen yang kurang ditagih dua hari setelah program aktif, satu kejadian per bulan", () => {
  const c = customer([running("2026-12-01T08:00:00+07:00")], "2026-06-01T09:00:00+07:00");
  assert.equal(triggerKey(docs, c, ctx("2026-12-02")), null, "baru sehari sejak aktif");
  assert.equal(triggerKey(docs, c, ctx("2026-12-03")), "docs:tagih_dokumen:lead-1:2026-12");
  assert.equal(triggerKey(docs, c, ctx("2026-12-20")), "docs:tagih_dokumen:lead-1:2026-12", "kunci sama sepanjang bulan: tidak ditagih ganda");
  assert.equal(triggerKey(docs, c, ctx("2027-01-10")), "docs:tagih_dokumen:lead-1:2027-01", "bulan berikutnya kejadian baru");
});

test("tahap berjalan tanpa dokumen yang kurang, dan program selesai, tidak ditagih", () => {
  const done = customer([{ ...running(), status: "completed" }]);
  assert.equal(triggerKey(docs, done, ctx("2026-12-10")), null);
});
