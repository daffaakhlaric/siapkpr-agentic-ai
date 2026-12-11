// Registri agen SiapKPR: daftar putih alat dan aksi tulis per agen. Pengganti Fase E di prompt analis kredit.
import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS, KNOWN_TOOLS, KNOWN_WRITES, activeAgents, agentById, canUse, canWrite, validateRegistry } from "../lib/agents/registry";

test("empat agen terdaftar; pendamping nasabah dan pembaca dokumen aktif (Fase 2)", () => {
  assert.deepEqual(AGENTS.map((a) => a.id), ["pendamping_nasabah", "pembaca_dokumen", "onboarding_prospek", "analis_kredit"]);
  assert.deepEqual(activeAgents().map((a) => a.id), ["pendamping_nasabah", "pembaca_dokumen"]);
  assert.equal(agentById("pendamping_nasabah")!.displayName, "Jennie");
  assert.equal(agentById("analis_kredit")!.status, "belum_aktif", "analis kredit didaftarkan tetapi tidak dikerjakan sekarang");
  assert.equal(agentById("tidak-ada"), null);
});

test("registri konsisten: id unik, alat dan aksi tulis dikenal, tiap agen punya titik periksa manusia", () => {
  assert.deepEqual(validateRegistry(), []);
  assert.equal(new Set(AGENTS.map((a) => a.id)).size, AGENTS.length);
  for (const a of AGENTS) {
    for (const t of a.tools) assert.ok(KNOWN_TOOLS.has(t), `${a.id}: alat ${t}`);
    for (const w of a.writes) assert.ok(KNOWN_WRITES.has(w), `${a.id}: aksi tulis ${w}`);
    assert.ok(a.human_checkpoint.length > 10, a.id);
  }
});

test("daftar putih: alat dan aksi tulis di luar daftar ditolak", () => {
  assert.equal(canUse("pendamping_nasabah", "jadwal_berikutnya"), true);
  assert.equal(canUse("pendamping_nasabah", "bi_check"), false, "BI Checking bukan alat pendamping");
  assert.equal(canWrite("pendamping_nasabah", "antrean_pesan"), true);
  assert.equal(canWrite("pendamping_nasabah", "ubah_jadwal_program"), false, "uang dan jadwal tetap lewat mesin V4 oleh admin");
  assert.equal(canWrite("tidak-ada", "antrean_pesan"), false);
  assert.equal(canUse("analis_kredit", "jadwal_berikutnya"), false, "agen yang belum aktif tidak boleh memakai alat");
  assert.equal(canWrite("pembaca_dokumen", "simpan_dokumen_terbaca"), true);
  assert.equal(canWrite("pembaca_dokumen", "verifikasi_dokumen"), false, "verifikasi dokumen tetap petugas");
});

test("agen onboarding prospek wajib punya batas biaya; agen lain boleh tanpa", () => {
  const prospek = agentById("onboarding_prospek")!;
  assert.ok(prospek.budget && prospek.budget.perDayTokens > 0 && prospek.budget.perProspectTokens > 0);
  assert.ok(prospek.writes.length >= agentById("pendamping_nasabah")!.writes.length, "aksi tulis paling banyak ada di agen prospek");
  const broken = validateRegistry([{ ...prospek, budget: undefined }]);
  assert.ok(broken.some((e) => /batas biaya/i.test(e)), broken.join("; "));
});

test("tidak ada agen yang boleh mengubah uang, program, atau memverifikasi dokumen sendiri", () => {
  for (const a of AGENTS) for (const forbidden of ["ubah_jadwal_program", "aktifkan_program", "verifikasi_dokumen", "verifikasi_pembayaran_di_luar_lima_cek", "ubah_nominal"])
    assert.equal(canWrite(a.id, forbidden), false, `${a.id} ${forbidden}`);
});

test("data ke model: pendamping tidak mengirim identitas pribadi", () => {
  const p = agentById("pendamping_nasabah")!;
  for (const field of ["nama_lengkap", "nik", "nomor_hp", "nomor_rekening", "alamat"]) assert.ok(p.data_policy.never_to_model.includes(field), field);
  assert.equal(p.data_policy.external_ai_default, false, "bawaan mati; diaktifkan per organisasi (ai_external_allowed)");
});

test("alat percakapan Jennie persis daftar putih registri, dan dijalankan lewat daftar itu", async () => {
  const { toolDefs, runTool } = await import("../lib/v4/companion/conversation-tools");
  const { emptyState } = await import("../lib/v4/engine");
  const allowed = new Set(agentById("pendamping_nasabah")!.tools);
  for (const t of toolDefs) assert.ok(allowed.has(t.name), `alat ${t.name} harus terdaftar di registri`);
  for (const name of allowed) if (!KNOWN_TOOLS.has(name)) assert.fail(`alat tidak dikenal ${name}`);
  const c = { lead_id: "l", name: "Budi", state: emptyState(), bi_consent_expires: null };
  // Alat di luar daftar putih ditolak walau fungsinya ada.
  const r = await runTool("jadwal_berikutnya", {}, { customer: c, today: "2026-12-15", agent: "analis_kredit" });
  assert.ok((r.output as any).error);
  const ok = await runTool("jadwal_berikutnya", {}, { customer: c, today: "2026-12-15" });
  assert.ok(!("error" in ok.output));
});
