// Alat baca untuk Jennie (Fase 3): semua angka dan tanggal dari data program; tidak ada nama kreditur, Kol, atau nominal utang.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition, type State } from "../lib/v4/engine";
import { planSto } from "../lib/v4/sto-plan";
import { runTool, toolDefs, scrub, READ_TOOLS } from "../lib/v4/companion/conversation-tools";
import type { Customer } from "../lib/v4/agent/types";

let n = 0;
const run = (s: State, a: string, d: any) => transition(s, { action: a, data: d }, "x", "organization_admin", `2026-12-10T0${(n++ % 9) + 1}:00:00Z`, "t" + n);
const debts = [
  { owner: "borrower" as const, id: "f1", lender: "Kredivo", kol: 5, outstanding: 509_500 },
  { owner: "borrower" as const, id: "f2", lender: "Bank Neo Commerce", kol: 5, outstanding: 496_736 },
];
function sto(): State {
  let s = emptyState();
  for (const d of debts) s = run(s, "obligation-save", { ...d, monthly: null, active: true, source: "SLIK", evidence: "" });
  const rows = planSto({ period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts }).rows;
  s = run(s, "sto-save", { period: 3, deposit_day: 5, start: "2027-01-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Dev", rows });
  s.declarations = [{ id: "sp", type: "sto", program: s.programs[0].id, status: "verified", fields: {}, history: [], created_at: "", template: {} } as any];
  return run(s, "activate", { program: s.programs[0].id });
}
function saving(): any {
  const s: any = emptyState();
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z", terms: { price: 500_000_000, target: 20_000_000, calculation: { fee: 0, initial: 0 } }, schedule: [["2026-12-18", 1], ["2027-01-18", 2]].map(([due, month]) => ({ month, due, saving: 10_000_000, fee: 0, debt: 0, total: 10_000_000 })) }];
  return s;
}
const c = (state: State | null): Customer => ({ lead_id: "l1", name: "Budi Santoso", state, bi_consent_expires: null });
const ctx = (state: State | null, today = "2026-12-15", extra: Record<string, unknown> = {}) => ({ customer: c(state), today, ...extra });
const call = async (name: string, input: Record<string, unknown>, state: State | null, today?: string, extra?: Record<string, unknown>) => (await runTool(name, input, ctx(state, today, extra))).output as any;

test("setiap alat punya definisi dan hanya alat baca ditambah tiga alat catatan", () => {
  assert.deepEqual(toolDefs.map((t) => t.name).sort(), ["cari_pengetahuan", "catat_janji_bayar", "dokumen_kurang", "jadwal_berikutnya", "jawab", "minta_admin", "progres_tabungan", "status_pembayaran", "status_program", "status_slik_ringkas", "status_surat", "tugas_milestone"].sort());
  for (const t of toolDefs) assert.equal((t.input_schema as any).type, "object", t.name);
  assert.ok(READ_TOOLS.has("jadwal_berikutnya") && !READ_TOOLS.has("minta_admin") && !READ_TOOLS.has("jawab"));
});

test("jadwal_berikutnya: tanggal dan nominal dari jadwal program", async () => {
  const o = await call("jadwal_berikutnya", {}, saving());
  assert.equal(o.tanggal, "18 Des 2026");
  assert.match(o.nominal, /10\.000\.000/);
  assert.equal(o.setoran_ke, 1);
});

test("jadwal_berikutnya tanpa program aktif: dijelaskan, bukan dikarang", async () => {
  const o = await call("jadwal_berikutnya", {}, emptyState());
  assert.ok(o.tidak_ada);
  assert.ok(!("tanggal" in o));
});

test("progres_tabungan", async () => {
  const o = await call("progres_tabungan", {}, saving());
  assert.match(o.target, /20\.000\.000/);
  assert.equal(o.persen, "0%");
  assert.match(o.sisa, /20\.000\.000/);
});

test("status_program: jenis, status, dan posisi bulan", async () => {
  const o = await call("status_program", {}, sto(), "2027-01-02");
  assert.equal(o.status, "aktif");
  assert.equal(o.jenis, "Save to Own");
  assert.equal(o.total_bulan, 3);
});

test("tugas_milestone: tugas bulan berjalan tanpa nama kreditur", async () => {
  const o = await call("tugas_milestone", {}, sto(), "2026-12-31");
  const text = JSON.stringify(o);
  assert.match(text, /Membuka rekening NOBU/);
  assert.ok(!/Kredivo|Neo Commerce/i.test(text), text);
  assert.ok(o.tugas.length > 0);
});

test("dokumen_kurang", async () => {
  const o = await call("dokumen_kurang", {}, emptyState());
  assert.match(o.kurang, /rekening koran/i);
});

test("status_surat: surat yang menunggu tanda tangan", async () => {
  const s = saving();
  s.declarations = [{ id: "d1", type: "saving", program: "p1", status: "awaiting_signature", fields: {}, history: [], created_at: "", template: { title: "Pernyataan Program Save to Own" } }];
  const o = await call("status_surat", {}, s);
  assert.deepEqual(o.menunggu_tanda_tangan, ["Pernyataan Program Save to Own"]);
  assert.deepEqual((await call("status_surat", {}, saving())).menunggu_tanda_tangan, []);
});

test("status_pembayaran: pembayaran terverifikasi terakhir dan yang menunggu", async () => {
  const s = saving();
  s.payments = [
    { id: "a", program: "p1", month: 1, status: "verified", date: "2026-12-05", amount: 10_000_000, allocation: { saving: 10_000_000, fee: 0, debt: 0, unapplied: 0 } },
    { id: "b", program: "p1", month: 2, status: "pending", date: "2026-12-09", amount: 1_000_000 },
  ];
  const o = await call("status_pembayaran", {}, s);
  assert.match(o.terakhir_terverifikasi, /5 Des 2026/);
  assert.equal(o.menunggu_verifikasi, 1);
});

test("status_slik_ringkas: hanya hitungan, tanpa kreditur, Kol, atau nominal", async () => {
  const o = await call("status_slik_ringkas", {}, sto());
  const text = JSON.stringify(o);
  assert.equal(o.pinjaman_dalam_program, 2);
  assert.ok(!/Kredivo|Neo|kol|509|496/i.test(text), text);
});

test("scrub membuang nama kreditur dan Kol dari teks apa pun", () => {
  const out = scrub("Melunasi Kredivo (KOL 5) dan Bank Neo Commerce, kolektabilitas 3", c(sto()));
  assert.ok(!/Kredivo|Neo Commerce|KOL 5|kolektabilitas 3/i.test(out), out);
});

test("cari_pengetahuan: tanpa basis pengetahuan hasilnya kosong dan menyuruh menyerahkan ke admin", async () => {
  const o = await call("cari_pengetahuan", { pertanyaan: "apa syarat KPR subsidi?" }, saving());
  assert.deepEqual(o.hasil, []);
  assert.match(o.catatan, /admin/i);
  const withKb = await call("cari_pengetahuan", { pertanyaan: "jam kerja" }, saving(), "2026-12-15", { knowledge: async () => [{ id: "kb-1", text: "Tim melayani Senin sampai Jumat." }] });
  assert.deepEqual(withKb.hasil, [{ id: "kb-1", text: "Tim melayani Senin sampai Jumat." }]);
});

test("catat_janji_bayar: hanya tanggal yang masuk akal, dan hanya mencatat", async () => {
  const ok = await runTool("catat_janji_bayar", { tanggal: "2026-12-18" }, ctx(saving()));
  assert.equal((ok.output as any).dicatat, true);
  assert.deepEqual(ok.effect, { type: "promise", date: "2026-12-18" });
  for (const bad of ["2026-12-01", "2027-06-01", "besok", ""]) {
    const r = await runTool("catat_janji_bayar", { tanggal: bad }, ctx(saving()));
    assert.ok((r.output as any).error, bad);
    assert.equal(r.effect, undefined, bad);
  }
});

test("minta_admin: alasan singkat dicatat sebagai tugas admin", async () => {
  const r = await runTool("minta_admin", { alasan: "Nasabah menanyakan syarat KPR subsidi " + "x".repeat(400) }, ctx(saving()));
  assert.equal(r.effect?.type, "admin");
  assert.ok((r.effect as any).reason.length <= 200);
});

test("alat tidak dikenal atau masukan rusak mengembalikan galat, bukan melempar", async () => {
  assert.ok(((await runTool("hapus_semua", {}, ctx(saving()))).output as any).error);
  assert.ok(((await runTool("catat_janji_bayar", null as any, ctx(saving()))).output as any).error);
});
