// Alur percakapan dari awal sampai program selesai, lewat simulator. Semua data contoh, tidak ada pesan nyata.
import test from "node:test";
import assert from "node:assert/strict";
import { Simulator } from "../lib/v4/agent/simulator";
import { classify } from "../lib/v4/agent/inbound";
import { maskNumbers } from "../lib/v4/agent/journey";
import { agentTransactions } from "../lib/v4/agent/store";

const outbound = (s: Simulator) => s.wa.sent.map((m) => m.text);
const last = (s: Simulator) => s.wa.sent.at(-1)!.text;
const declaration = (s: Simulator) => s.store.customerRows[0].state!.declarations![0];

async function untilSigned(s: Simulator) {
  await s.run({ type: "admin_request_signature" });
  await s.run({ type: "next_day", days: 1 });
}

test("Save to Own: dari sambutan, tanda tangan surat, sampai target tercapai", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  const agentCalls: string[] = [];
  const transact = s.store.transact.bind(s.store);
  s.store.transact = (lead, actor, action, data) => {
    if (actor.id === s.store.agentActor!.id) agentCalls.push(action);
    return transact(lead, actor, action, data);
  };

  assert.match(outbound(s)[0], /program Save to Own Anda sudah aktif/i);

  // Tanpa antrean persetujuan (keputusan 10 Des 2026): surat langsung diantrekan untuk dikirim.
  await s.run({ type: "admin_request_signature" });
  assert.equal(s.view().approvals.length, 0, "tidak ada antrean persetujuan");
  await s.run({ type: "next_day", days: 1 });
  const doc = s.wa.sent.find((m) => m.document)!;
  assert.match(doc.text, /tanda tangan/i);
  assert.equal(Buffer.from(doc.bytes!.subarray(0, 4)).toString(), "%PDF");

  // beberapa hari tanpa balasan: diingatkan (menyusul setelah pengingat bayar di hari yang sama)
  await s.run({ type: "next_day", days: 3 });
  assert.ok(outbound(s).some((t) => /belum kami terima/.test(t) && /Pernyataan/.test(t)), outbound(s).join("\n"));

  await s.run({ type: "say", text: "kirim ulang suratnya dong" });
  assert.ok(s.store.actionRows.some((a) => a.kind === "signature_request" && /:resend:/.test(a.dedupe_key) && a.status !== "diusulkan"), "kirim ulang langsung diantrekan");

  await s.run({ type: "send_signed", format: "pdf" });
  assert.equal(declaration(s).status, "signed");
  assert.match(last(s), /sudah kami terima/);

  await s.run({ type: "admin_verify_signature" });
  await s.run({ type: "next_day", days: 1 });
  assert.ok(outbound(s).some((t) => /sudah diverifikasi/.test(t)));

  for (let i = 0; i < 6 && !s.view().complete; i++) {
    await s.run({ type: "next_due" });
    await s.run({ type: "send_proof", correct: true, caption: "bukti transfer" });
  }
  assert.ok(s.view().complete, JSON.stringify(s.view().progress));
  await s.run({ type: "next_day", days: 1 });
  await s.run({ type: "next_day", days: 1 });
  assert.ok(outbound(s).some((t) => /target tabungan DP Anda sudah tercapai/i.test(t)), outbound(s).join("\n"));
  assert.ok(!outbound(s).some((t) => /disetujui bank|pasti disetujui|skor|\bkol\b/i.test(t)));
  assert.ok(agentCalls.length > 0);
  assert.deepEqual(agentCalls.filter((a) => !agentTransactions.includes(a)), []);
});

test("agen tidak boleh memverifikasi surat atau mengaktifkan program", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  await assert.rejects(s.store.transact("sim-lead", s.store.agentActor!, "declaration-verify", { id: "x" }), /tidak diizinkan/);
});

test("pelunasan utang: lunas tercatat tetapi menunggu konfirmasi kreditur, tanpa data SLIK", async () => {
  const s = await Simulator.create("debt", "2026-12-01");
  await s.run({ type: "admin_request_signature" });
  for (let i = 0; i < 5; i++) {
    await s.run({ type: "next_due" });
    await s.run({ type: "send_proof", correct: true, caption: "bukti transfer" });
  }
  await s.run({ type: "next_day", days: 2 });
  assert.ok(outbound(s).some((t) => /konfirmasi resmi (dari )?kreditur/i.test(t)), outbound(s).join("\n"));
  assert.ok(!outbound(s).some((t) => /Kreditur Contoh|\bKOL\b/i.test(t)));
  await s.run({ type: "admin_close_facility" });
  await s.run({ type: "next_day", days: 2 });
  assert.ok(outbound(s).some((t) => /program pelunasan Anda sudah selesai/i.test(t)), outbound(s).join("\n"));
});

test("telat bayar diingatkan terus: H+1, H+3, lalu mingguan", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  const sentOn: string[] = [];
  for (let i = 0; i < 22; i++) {
    const before = s.wa.sent.length;
    await s.run({ type: "next_day", days: 1 });
    if (s.wa.sent.slice(before).some((m) => /belum (kami terima|masuk|tercatat)/.test(m.text))) sentOn.push(s.view().date);
  }
  assert.deepEqual(sentOn, ["2026-12-05", "2026-12-07", "2026-12-11", "2026-12-18"]);
});

test("foto tanpa keterangan saat surat menunggu tanda tangan: ditanyakan, tidak dianggap apa pun", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  await untilSigned(s);
  await s.run({ type: "send_signed", format: "photo" });
  assert.equal(declaration(s).status, "awaiting_signature");
  assert.equal(s.view().proofs.length, 0);
  assert.match(last(s), /SURAT.*BUKTI|BUKTI.*SURAT/);
  await s.run({ type: "send_signed", format: "photo", caption: "surat sudah ttd" });
  assert.equal(declaration(s).status, "signed");
});

test("surat ditolak admin: diminta tanda tangan ulang tanpa mengutip catatan admin", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  await untilSigned(s);
  await s.run({ type: "send_signed", format: "pdf" });
  await s.run({ type: "admin_reject_signature" });
  const again = s.store.actionRows.filter((a) => a.kind === "signature_request").at(-1)!;
  assert.ok(again && again.status !== "diusulkan", "permintaan tanda tangan ulang langsung diantrekan");
  assert.match(again.body!, /ulang/);
  assert.ok(!/simulasi: tanda tangan/i.test(again.body!));
});

test("obrolan: salam, janji bayar, sudah transfer, progres; tak dikenal ditanya sekali lalu dijawab belum ada info (agen tetap jalan)", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  const say = async (text: string) => (await s.run({ type: "say", text }), last(s));
  assert.match(await say("halo kak"), /ada yang bisa kami bantu/i);
  assert.match(await say("besok saya transfer ya"), /kami tunggu/i);
  assert.match(await say("sudah saya transfer tadi"), /foto bukti/i);
  assert.match(await say("sudah terkumpul berapa?"), /Rp 0/);
  assert.match(await say("warna cat rumahnya apa ya"), /bisa dijelaskan|maksudnya/i);
  assert.equal(s.view().paused, false);
  assert.match(await say("zzz qqq"), /belum punya informasinya/);
  assert.equal(s.view().paused, false);
  assert.ok(s.view().escalations.length >= 1, "admin tetap diberi tahu");
});

test("maksud pesan baru dikenali; keringanan dan keluhan tetap didahulukan", () => {
  assert.equal(classify("halo"), "greeting");
  assert.equal(classify("besok saya bayar"), "promise");
  assert.equal(classify("udah tf barusan"), "paid_claim");
  assert.equal(classify("mana surat yang harus saya ttd?"), "ask_document");
  assert.equal(classify("besok aja ya, boleh diundur?"), "relief");
  assert.equal(classify("saya kena PHK"), "relief");
  assert.equal(classify("STOP"), "stop");
});

test("angka panjang disamarkan di salinan surat", () => {
  assert.equal(maskNumbers("NIK 3175020101900001 ok"), "NIK •••• 0001 ok");
  assert.equal(maskNumbers("Rp 15.000.000"), "Rp 15.000.000");
});

test("agen mati: foto tanpa keterangan saat surat ditunggu tidak dibaca sebagai bukti bayar", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  await untilSigned(s);
  s.store.settingsValue = { ...s.store.settingsValue, enabled: false };
  await s.run({ type: "send_signed", format: "photo" });
  assert.equal(s.view().proofs.length, 0);
  assert.equal(s.view().escalations.length, 1);
  assert.equal(s.store.files.length, 1);
});

test("berkas gagal disimpan: admin dikabari dan nasabah diminta kirim ulang", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  await untilSigned(s);
  s.store.saveFile = async () => { throw new Error("penyimpanan mati"); };
  await s.run({ type: "send_signed", format: "pdf" });
  assert.equal(declaration(s).status, "awaiting_signature");
  assert.ok(s.view().escalations.some((e) => /gagal disimpan/.test(e.reason!)));
  assert.match(last(s), /kirim ulang/);
});

test("berkas yang tidak dikenali tetap disimpan dan masuk antrean Dokumen masuk untuk admin", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  await s.run({ type: "send_signed", format: "pdf" });
  assert.equal(s.store.files.length, 1);
  // Sebelum router dokumen (Fase 2) ini eskalasi umum; sekarang antrean khusus berkas dengan dugaan dan buktinya.
  assert.ok(s.store.actionRows.some((a) => a.kind === ("doc_route" as any) && a.status === "ditahan" && ["antrean", "menunggu_jenis"].includes(String(a.data.state))));
});

test("program yang sudah lewat jatuh tempo pertamanya tidak disambut lagi", async () => {
  const s = await Simulator.create("saving", "2026-12-01");
  const state = s.store.customerRows[0].state!;
  s.store.actionRows.length = 0;
  (state.programs[0] as any).schedule.forEach((r: any, i: number) => (r.due = `2026-0${i + 1}-05`));
  await s.run({ type: "next_day", days: 1 });
  assert.ok(!s.store.actionRows.some((a) => a.dedupe_key.startsWith("welcome:")));
});
