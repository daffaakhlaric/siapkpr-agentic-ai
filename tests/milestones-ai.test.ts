// Tugas milestone tambahan dari model: validasi ketat, tanpa identitas ke model, dan masuk ke draf program sebagai tugas "custom".
import test from "node:test";
import assert from "node:assert/strict";
import { aiMilestones, milestoneInput, validTask } from "../lib/v4/companion/milestones-ai";
import { planSto } from "../lib/v4/sto-plan";

const fetcher = (text: string, sent: string[] = []) => (async (_u: string, init: RequestInit) => { sent.push(String(init.body)); return new Response(JSON.stringify({ content: [{ type: "text", text }], stop_reason: "end_turn" }), { status: 200 }); }) as unknown as typeof fetch;
const env = { AI_API_KEY: "kunci-uji", AI_MODEL: "claude-sonnet-5-5" };
const input = () => {
  const p = planSto({ period: 3, deposit_day: 5, start: "2027-01-05", target: 9_000_000, initial: 0, fee_basis_amount: 0, budget: 20_000_000, bank: "BTN", debts: [{ owner: "borrower", id: "c1", lender: "PT Rahasia Pinjam", kol: 5, outstanding: 1_000_000 }] });
  return milestoneInput(p.rows, 3, "subsidy", false, [{ id: "c1", kol: 5 }], ["Slip gaji"]);
};

test("hanya tugas yang aman diterima: pendek, tanpa tautan, janji, nominal besar, atau kata 'Anda'", () => {
  assert.equal(validTask("Siapkan slip gaji tiga bulan terakhir."), "Siapkan slip gaji tiga bulan terakhir");
  for (const bad of ["pendek", "Kunjungi https://x.com untuk bayar", "KPR pasti disetujui bank bulan ini", "Transfer 5000000 ke rekening ini segera", "Apakah Anda sudah siap menabung", "x".repeat(130), 12 as never]) assert.equal(validTask(bad), null, String(bad));
});

test("ringkasan ke model tanpa nama pemberi pinjaman, nominal, atau identitas", () => {
  const i = input();
  const text = JSON.stringify(i);
  assert.ok(!/Rahasia|BTN|9000000|1000000/.test(text), text);
  assert.deepEqual(i.months.map((m) => m.debtsToSettle), [1, 0, 0], "utang kecil dilunasi di bulan pertama");
  assert.equal(i.months[0].worstKol, 5);
});

test("usulan model: bulan tidak dikenal, tugas tidak valid, dan lebih dari 2 per bulan dibuang", async () => {
  const sent: string[] = [];
  const raw = JSON.stringify([
    { month: 1, tasks: ["Kumpulkan slip gaji tiga bulan terakhir", "Cek tagihan rutin sebelum tanggal setor", "Tugas ketiga yang harus dibuang karena melebihi batas"] },
    { month: 3, tasks: ["Siapkan bukti lunas pinjaman", "Lihat https://penipu.com sekarang juga"] },
    { month: 9, tasks: ["Bulan yang tidak ada dalam program ini"] },
    { month: 2, tasks: "bukan array" },
  ]);
  const got = await aiMilestones(input(), env, fetcher("Berikut:\n" + raw, sent));
  assert.deepEqual([...got.keys()].sort(), [1, 3]);
  assert.equal(got.get(1)!.length, 2);
  assert.deepEqual(got.get(3), ["Siapkan bukti lunas pinjaman"]);
  assert.ok(!/Rahasia/.test(sent[0]));
  assert.equal((await aiMilestones(input(), {}, fetcher(raw))).size, 0, "tanpa kunci tidak ada panggilan");
  assert.equal((await aiMilestones(input(), env, fetcher("bukan json"))).size, 0);
});
