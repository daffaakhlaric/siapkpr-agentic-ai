import test from "node:test";
import assert from "node:assert/strict";
import { checkMessage, defaultTemplates, render } from "../lib/v4/agent/text";
import { capabilities, defaultPolicies, defaultSettings, isQuiet, canSendNow, resolvePolicies } from "../lib/v4/agent/policy";
import { classify, normalizePhone } from "../lib/v4/agent/inbound";
import { classifyText } from "../lib/ai";
import { listDueActions } from "../lib/v4/agent/tools";

const vars = { nama: "Contoh", ke: "3", nominal: "Rp 8.333.333", tanggal: "18 Des 2026", total: "Rp 16.666.666", persen: "33%" };

test("kalimat 'Balas STOP' hanya ada di pesan pembuka; balasan dan pesan lanjutan tanpa itu", () => {
  const openings = /^(prospect_opening|prospect_followup_|opening_existing|opening_followup_|reply_prospect_ask_yes|reply_ask_dob|reply_dob_retry)/;
  for (const [code, body] of Object.entries(defaultTemplates))
    if (!openings.test(code)) assert.ok(!/Balas STOP/.test(body), code);
});

test("render mengisi variabel dan menolak variabel yang tidak tersedia", () => {
  const m = render(defaultTemplates.saving_h1, vars);
  assert.equal(m.ok, true);
  assert.match(m.body!, /Rp 8\.333\.333/);
  assert.equal(render(defaultTemplates.saving_h1, { nama: "x" }).ok, false);
});

test("pemeriksa angka: angka di luar hasil tool menahan pesan", () => {
  const body = render(defaultTemplates.saving_h1, vars).body!;
  assert.equal(checkMessage(body, defaultTemplates.saving_h1, vars), null);
  assert.match(checkMessage(body + " Sisa Rp 5.000.000.", defaultTemplates.saving_h1, vars)!, /angka/i);
  assert.match(checkMessage(body.replace("8.333.333", "8.333.334"), defaultTemplates.saving_h1, vars)!, /angka/i);
});

test("NIK atau nomor rekening lengkap selalu ditahan, walau berasal dari variabel", () => {
  const v = { ...vars, nama: "3175020101900001" };
  assert.match(checkMessage(render(defaultTemplates.saving_h1, v).body!, defaultTemplates.saving_h1, v)!, /rekening|NIK/i);
});

test("jam senyap 20:00 sampai 07:00 WIB", () => {
  const s = defaultSettings;
  assert.equal(isQuiet(s, new Date("2026-12-08T13:30:00Z")), true); // 20:30 WIB
  assert.equal(isQuiet(s, new Date("2026-12-08T23:59:00Z")), true); // 06:59 WIB
  assert.equal(isQuiet(s, new Date("2026-12-09T00:00:00Z")), false); // 07:00 WIB
  assert.equal(isQuiet(s, new Date("2026-12-08T12:59:00Z")), false); // 19:59 WIB
});

test("batas laju per menit, per hari, dan nomor yang belum pernah membalas", () => {
  const s = { ...defaultSettings, perMinute: 2, perDay: 3, coldPerDay: 1 };
  const now = new Date("2026-12-08T03:00:00Z");
  const at = (secondsAgo: number, cold = false) => ({ at: new Date(+now - secondsAgo * 1000).toISOString(), cold });
  assert.equal(canSendNow(s, [], now, false), true);
  assert.equal(canSendNow(s, [at(10), at(20)], now, false), false);
  assert.equal(canSendNow(s, [at(100), at(200), at(300)], now, false), false);
  assert.equal(canSendNow(s, [at(100, true)], now, true), false);
  assert.equal(canSendNow(s, [at(100, true)], now, false), true);
});

test("agen mati secara default dan tingkat otonomi sesuai tabel", () => {
  assert.equal(defaultSettings.enabled, false);
  assert.equal(defaultPolicies.saving_reminder.autonomy, "otomatis");
  assert.equal(defaultPolicies.payment_proof.autonomy, "otomatis");
  assert.equal(defaultPolicies.rescore_news.autonomy, "otomatis"); // tanpa antrean persetujuan (10 Des 2026)
  assert.equal(defaultPolicies.silent_followup.autonomy, "otomatis"); // tanpa antrean persetujuan (10 Des 2026)
  assert.equal(capabilities.length, 17);
  assert.equal(defaultPolicies.signature_request.autonomy, "otomatis"); // tanpa antrean persetujuan (10 Des 2026)
  // keringanan selalu eskalasi walau diubah di database
  assert.equal(resolvePolicies([{ kind: "relief_request", active: false, autonomy: "otomatis" }]).relief_request.autonomy, "usulan");
  assert.equal(resolvePolicies([{ kind: "saving_reminder", active: false, autonomy: "usulan" }]).saving_reminder.active, false);
});

test("pembacaan balasan nasabah", () => {
  assert.equal(classify("STOP"), "stop");
  assert.equal(classify(" berhenti. "), "stop");
  assert.equal(classify("Kapan jatuh tempo setoran saya?"), "ask_schedule");
  assert.equal(classify("berapa yang harus saya setor"), "ask_amount");
  assert.equal(classify("tugas saya apa saja yang belum"), "ask_tasks");
  assert.equal(classify("cara unggah bukti gimana"), "ask_upload");
  assert.equal(classify("bisa minta keringanan? bulan ini berat"), "relief");
  assert.equal(classify("boleh mundur jadwal setoran"), "relief");
  assert.equal(classify("saya kecewa, kok ditagih terus"), "complaint");
  assert.equal(classify("siap, terima kasih"), "ack");
  assert.equal(classify("anak saya sakit"), "relief");
  assert.equal(classify("rumahnya warna apa"), "other");
});

test("nomor HP dinormalkan ke format 62", () => {
  assert.equal(normalizePhone("0812-3456-7890"), "6281234567890");
  assert.equal(normalizePhone("+62 812 3456 7890"), "6281234567890");
  assert.equal(normalizePhone("123"), null);
});

test("LLM hanya memilih label: angka disamarkan, jawaban di luar daftar diabaikan, tanpa kunci tidak dipanggil", async () => {
  const labels = ["ask_schedule", "other"] as const;
  let body = "";
  const reply = (content: string) => (async (_u: any, i: any) => ((body = i.body), { ok: true, json: async () => ({ choices: [{ message: { content } }] }) })) as any;
  const openai = { AI_API_KEY: "k", AI_BASE_URL: "https://api.example.com/v1" };
  assert.equal(await classifyText("nik 3175020101900001 kapan", labels, openai, reply("ask_schedule")), "ask_schedule");
  assert.ok(!body.includes("3175020101900001"));
  assert.equal(await classifyText("x", labels, openai, reply("setor Rp 1 juta")), null);
  assert.equal(await classifyText("x", labels, {}, (() => { throw new Error("tidak boleh dipanggil"); }) as any), null);
});

test("Claude (bawaan): API Messages dengan x-api-key, model Claude, jawaban dibaca dari blok teks", async () => {
  const labels = ["ask_schedule", "other"] as const;
  const seen: { url: string; headers: any; body: any }[] = [];
  const claude = (content: unknown[], stop_reason = "end_turn") => (async (url: string, i: any) => (seen.push({ url, headers: i.headers, body: JSON.parse(i.body) }), { ok: true, status: 200, json: async () => ({ content, stop_reason }) })) as any;
  // Blok berpikir diabaikan; label dibaca dari blok teks, tanda baca dibuang.
  assert.equal(await classifyText("kapan ya nik 3175020101900001", labels, { AI_API_KEY: "kunci" }, claude([{ type: "thinking", thinking: "" }, { type: "text", text: " Ask_Schedule. " }])), "ask_schedule");
  const s = seen[0];
  assert.equal(s.url, "https://api.anthropic.com/v1/messages");
  assert.equal(s.headers["x-api-key"], "kunci");
  assert.ok(!("Authorization" in s.headers) && s.headers["anthropic-version"]);
  assert.equal(s.body.model, "claude-sonnet-5-5");
  assert.ok(!("temperature" in s.body), "Sonnet 5.5 menolak temperature");
  assert.equal(s.body.output_config.effort, "low");
  assert.ok(typeof s.body.system === "string" && !JSON.stringify(s.body).includes("3175020101900001"));
  assert.equal(await classifyText("x", labels, { AI_API_KEY: "kunci" }, claude([], "refusal")), null);
  assert.equal(await classifyText("x", labels, { AI_API_KEY: "kunci", AI_MODEL: "claude-haiku-4-5" }, claude([{ type: "text", text: "other" }])), "other");
  assert.ok(!("output_config" in seen.at(-1)!.body), "model lama tidak menerima effort");
});

test("persetujuan yang sudah berakhir memakai kalimat 'sudah berakhir', bukan 'berlaku sampai'", () => {
  const due = (expires: string) => listDueActions([{ lead_id: "L", name: "Budi", state: null, bi_consent_expires: expires }], "2026-12-08", { lastOut: {}, lastIn: {} })[0];
  assert.equal(due("2026-12-20").template, "consent_renewal");
  assert.equal(due("2026-12-04").template, "consent_expired");
  assert.match(render(defaultTemplates[due("2026-12-04").template!], due("2026-12-04").vars).body!, /sudah berakhir pada /);
});

test("render: nama sementara prospek disapa 'Kak' saja, nama asli tetap dipakai", () => {
  const t = "KTP-nya sudah saya terima, Kak {nama}. Saya baca datanya dulu ya.";
  assert.equal(render(t, { nama: "Prospek ····5033" }).body, "KTP-nya sudah saya terima, Kak. Saya baca datanya dulu ya.");
  assert.equal(render(t, { nama: "Draf lead" }).body, "KTP-nya sudah saya terima, Kak. Saya baca datanya dulu ya.");
  assert.equal(render(t, { nama: "Fitri" }).body, "KTP-nya sudah saya terima, Kak Fitri. Saya baca datanya dulu ya.");
});
