// Playbook di halaman Agen pendamping: pembungkus disembunyikan, onboarding dan penagihan dokumen digabung.
import test from "node:test";
import assert from "node:assert/strict";
import { automationView, HIDDEN_WRAPPERS, visibleBooks } from "../lib/v4/agent/automation-view";
import { builtinPlaybooks, resolvePlaybooks, type PlaybookRow } from "../lib/v4/agent/playbooks";
import { defaultSettings } from "../lib/v4/agent/policy";

const now = new Date("2026-12-10T05:00:00Z");
const view = (books = builtinPlaybooks, runs: any[] = []) => automationView({ books, actions: [], runs, proofs: [], settings: defaultSettings, now, hoursSaved: 0 });
const codes = (v: ReturnType<typeof view>) => v.books.map((b) => b.code);

test("tiga pembungkus tidak tampil, playbook lain tetap", () => {
  assert.deepEqual([...HIDDEN_WRAPPERS].sort(), ["pengingat_setoran", "resume_bulanan", "validasi_bukti"]);
  const out = codes(view());
  for (const code of HIDDEN_WRAPPERS) assert.ok(!out.includes(code), code);
  assert.deepEqual(out.sort(), ["onboarding", "paket_bank", "pemulihan"]);
});

test("tagih_dokumen melebur ke onboarding dan kedua kode tetap tercatat sebagai anggota", () => {
  const merged = view().books.find((b) => b.code === "onboarding")!;
  assert.equal(merged.name, "Onboarding dan penagihan dokumen");
  assert.deepEqual(merged.members, ["onboarding", "tagih_dokumen"]);
  assert.match(merged.triggerText, /pengajuan baru masuk/);
  assert.match(merged.triggerText, /dokumen belum lengkap setelah 2 hari/);
  assert.ok(!view().books.some((b) => b.code === "tagih_dokumen"));
});

test("hitungan run memakai semua anggota gabungan", () => {
  const run = (playbook: string, status: string) => ({ playbook, status, created_at: "2026-12-05T00:00:00Z" });
  const v = view(builtinPlaybooks, [run("onboarding", "selesai"), run("tagih_dokumen", "berjalan"), run("tagih_dokumen", "selesai")]);
  assert.equal(v.books.find((b) => b.code === "onboarding")!.runs, 3);
});

test("gabungan aktif bila salah satu anggota aktif; mati hanya bila keduanya mati", () => {
  const set = (patch: Record<string, Partial<(typeof builtinPlaybooks)[number]>>) => builtinPlaybooks.map((b) => ({ ...b, ...(patch[b.code] ?? {}) }));
  const one = view(set({ tagih_dokumen: { active: false } })).books.find((b) => b.code === "onboarding")!;
  assert.equal(one.active, true);
  const both = view(set({ tagih_dokumen: { active: false }, onboarding: { autonomy: "mati" } })).books.find((b) => b.code === "onboarding")!;
  assert.equal(both.active, false);
  assert.equal(both.autonomy, "mati");
});

test("kartu hitungan mengikuti playbook yang tampil", () => {
  const v = view();
  assert.equal(v.cards.active, 3);
  assert.equal(v.cards.inactive, 0);
});

test("pengaturan admin tersimpan tetap berlaku ke kode aslinya setelah digabung", () => {
  // Admin pernah mengubah tagih_dokumen (mis. dimatikan) dan onboarding: tidak ada yang hilang.
  const rows: PlaybookRow[] = builtinPlaybooks.filter((b) => ["tagih_dokumen", "onboarding"].includes(b.code)).map((b) => ({ code: b.code, name: b.name, trigger: b.trigger, stop_on: b.stopOn, steps: b.steps, autonomy: b.autonomy, active: b.code !== "tagih_dokumen", version: 2, rules: ["jeda_setelah_admin"] }));
  const resolved = resolvePlaybooks(rows);
  assert.equal(resolved.find((b) => b.code === "tagih_dokumen")!.active, false, "status mati tagih_dokumen terbawa");
  assert.deepEqual(resolved.find((b) => b.code === "onboarding")!.rules, ["jeda_setelah_admin"]);
  const merged = view(resolved).books.find((b) => b.code === "onboarding")!;
  assert.deepEqual(merged.rules, ["jeda_setelah_admin"], "aturan onboarding terlihat di gabungan");
});

test("visibleBooks tidak mengubah playbook buatan admin", () => {
  const custom = { ...builtinPlaybooks.find((b) => b.code === "pemulihan")!, code: "buatan_admin", name: "Aturan saya", builtin: false };
  const out = visibleBooks([...builtinPlaybooks.map((b) => ({ ...b, triggerText: "x", runs: 0, result: "" })), { ...custom, triggerText: "x", runs: 0, result: "" }]);
  assert.ok(out.some((b) => b.code === "buatan_admin" && b.name === "Aturan saya" && b.members.length === 1));
});
