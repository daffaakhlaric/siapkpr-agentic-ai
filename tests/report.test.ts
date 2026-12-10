import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { programRow } from "../lib/v4/program-summary";
import { buildReport, exportTable, pageSize, parseReportQuery, percentChange, reportRange, toCsv, toSearchParams, UNMAPPED, type ReportLead } from "../lib/v4/report-analytics";
import { automationImpact } from "../lib/v4/report-impact";
import { projectResolver } from "../lib/v4/report-data";
import { scheduleSchema } from "../lib/v4/report-schedule";
import { xlsx } from "../lib/v4/xlsx";

const today = "2026-12-09";
const query = (s = "") => parseReportQuery(new URLSearchParams(s));
const pay = (id: string, program: string, date: string, alloc: Partial<Record<"saving" | "fee" | "debt" | "unapplied", number>>, status = "verified", month = 1) => ({ id, program, month, date, amount: 0, status, allocation: status === "verified" ? { saving: 0, fee: 0, debt: 0, unapplied: 0, ...alloc } : undefined });
const program = (id: string, kind: "saving" | "debt", activated: string, status = "active") => ({ id, kind, status, created_at: activated, activated_at: activated + "T03:00:00Z", terms: kind === "saving" ? { target: 1000, calculation: { initial: 999, fee: 0 } } : { facilities: [] }, schedule: [], version: "1" });
function lead(id: string, project: [string, string], programs: any[], payments: any[]): ReportLead {
  const state = emptyState() as any;
  state.programs = programs;
  state.payments = payments;
  return { id, name: "Nasabah " + id, reference: "KPR-" + id.toUpperCase(), external_id: null, project: { id: project[0], name: project[1] }, state, program: programRow(state, { needsData: false, stage: "profiling", kolCurrent: 1, docs: { missing: [] } }, today) };
}
const A: [string, string] = ["idA", "Griya Contoh"],
  B: [string, string] = ["idB", "Taman Contoh"];
// Nasabah "a" sengaja punya dua program aktif: total tabel proyek tetap harus sama dengan KPI.
const leads = [
  lead("a", A, [program("s1", "saving", "2026-10-01"), program("d1", "debt", "2026-12-02")], [
    pay("1", "s1", "2026-12-05", { saving: 300, fee: 30, unapplied: 5 }),
    pay("2", "s1", "2026-10-20", { saving: 200, fee: 20 }),
    pay("3", "d1", "2026-12-07", { debt: 400 }),
    pay("4", "s1", "2026-12-06", {}, "pending"),
  ]),
  lead("b", B, [program("s2", "saving", "2026-11-01")], [pay("5", "s2", "2026-12-09", { saving: 100 })]),
  lead("c", B, [], []),
];

test("periode: rentang, pembanding sama panjang, kustom tidak sah jatuh ke 30 hari", () => {
  assert.deepEqual(reportRange(query("period=7d"), today), { from: "2026-12-03", to: today, length: 7, prevFrom: "2026-11-26", prevTo: "2026-12-02" });
  assert.equal(reportRange(query("period=month"), today).from, "2026-12-01");
  assert.deepEqual(reportRange(query("period=custom&from=2026-12-01&to=2026-12-02"), today), { from: "2026-12-01", to: "2026-12-02", length: 2, prevFrom: "2026-11-29", prevTo: "2026-11-30" });
  assert.equal(query("period=custom&from=2026-12-09&to=2026-12-01").period, "30d");
  assert.equal(query("period=custom&from=2026-02-30&to=2026-03-01").period, "30d");
  const q = query("period=7d&project=idA&q=ana&page=3&status=active");
  assert.deepEqual(parseReportQuery(toSearchParams(q)), q);
});

test("pembanding kosong ditandai baru, bukan persentase", () => {
  assert.deepEqual(percentChange(10, 0), { kind: "baru" });
  assert.deepEqual(percentChange(0, 0), { kind: "sama" });
  assert.deepEqual(percentChange(150, 100), { kind: "persen", value: 50 });
});

test("KPI cocok dengan data sumber; komposisi dan total proyek sama dengan KPI", () => {
  const r = buildReport(leads, query(), today);
  assert.equal(r.kpi.active.value, 3);
  assert.equal(r.kpi.saving.value, 400);
  assert.equal(r.kpi.fee.value, 30);
  assert.equal(r.kpi.debt.value, 400);
  assert.equal(r.kpi.unapplied.value, 5);
  assert.equal(r.kpi.unapplied.customers, 1);
  assert.equal(r.kpi.waiting.value, 1);
  assert.equal(r.kpi.waiting.late, 1);
  assert.deepEqual(r.kpi.saving.change, { kind: "persen", value: 100 });
  assert.deepEqual(r.kpi.debt.change, { kind: "baru" });
  assert.equal(r.kpi.saving.spark.length, 7);
  assert.equal(r.kpi.saving.spark.reduce((a, n) => a + n, 0), 400);
  assert.equal(r.composition.total, 830);
  assert.equal(Math.round(r.composition.parts.reduce((a, p) => a + p.percent, 0)), 100);
  for (const key of ["active", "saving", "fee", "debt", "unapplied"] as const) assert.equal(r.projectTotal[key], r.kpi[key].value, key);
  assert.equal(r.projectTotal.pending, r.kpi.waiting.value);
  assert.equal(r.table.rows.reduce((a, x) => a + x.collected, 0), r.composition.total);
  assert.equal(r.weeks.length, 6);
  assert.equal(r.programs[0].customers, 2);
  assert.equal(r.programs[1].customers, 1);
});

test("bukti WhatsApp memberi jam pengajuan untuk aturan 24 jam", () => {
  const now = new Date("2026-12-09T05:00:00Z");
  assert.equal(buildReport(leads, query(), today, { now, proofReceived: { "4": "2026-12-09T01:00:00Z" } }).kpi.waiting.late, 0);
});

test("filter di URL menghasilkan angka yang sama di kartu, tabel proyek, tabel nasabah, dan ekspor", () => {
  for (const s of ["", "project=idB", "program=saving", "program=debt", "status=active&period=7d", "q=kpr-a", "project=idA&program=saving&period=month"]) {
    const q = query(s),
      r = buildReport(leads, q, today),
      table = exportTable(leads, q, today);
    assert.equal(table.length - 1, r.table.total, "baris ekspor " + s);
    const column = (name: string) => table.slice(1).reduce((a, row) => a + Number(row[table[0].indexOf(name)]), 0);
    assert.equal(column("Setoran DP"), r.kpi.saving.value, s);
    assert.equal(column("Pembayaran utang"), r.kpi.debt.value, s);
    assert.equal(column("Menunggu verifikasi"), r.kpi.waiting.value, s);
    assert.equal(r.projectTotal.saving, r.kpi.saving.value, s);
  }
  const onlyDebt = buildReport(leads, query("program=debt"), today);
  assert.equal(onlyDebt.kpi.saving.value, 0);
  assert.equal(onlyDebt.table.total, 1);
});

test("paginasi di server; ekspor memuat semua baris", () => {
  const many = Array.from({ length: pageSize * 2 + 3 }, (_, i) => lead("n" + i, A, [], []));
  const r = buildReport(many, query("page=3"), today);
  assert.equal(r.table.rows.length, 3);
  assert.equal(r.table.total, many.length);
  assert.equal(buildReport(many, query("page=99"), today).table.page, 3);
  assert.equal(exportTable(many, query("page=3"), today).length, many.length + 1);
});

test("ekspor: angka mentah, tanggal ISO, rumus dijinakkan, tanpa UUID", () => {
  const evil = { ...lead("x", ["11111111-1111-4111-8111-111111111111", "Griya Contoh"], [program("s9", "saving", "2026-12-01")], [pay("9", "s9", "2026-12-08", { saving: 12_500_000 })]), name: "=HYPERLINK(1)" };
  const csv = toCsv(exportTable([evil], query(), today));
  assert.match(csv, /"'=HYPERLINK\(1\)"/);
  assert.match(csv, /,12500000,/);
  assert.match(csv, /"2026-11-10","2026-12-09"/);
  assert.doesNotMatch(csv, /[0-9a-f]{8}-[0-9a-f]{4}-/i);
  const file = xlsx(exportTable([evil], query(), today));
  assert.equal(file.readUInt32LE(0), 0x04034b50);
  assert.match(file.toString("utf8"), /<v>12500000<\/v>/);
});

test("nama proyek tidak pernah berupa ID", () => {
  const uuid = "22222222-2222-4222-8222-222222222222";
  const resolve = projectResolver([{ id: "m1", name: "Griya Contoh" }], [{ external_id: "ext1", name: "griya contoh " }, { external_id: "ext2", name: uuid }]);
  assert.deepEqual(resolve(null, "ext1"), { id: "m1", name: "Griya Contoh" });
  assert.equal(resolve(null, "ext2").id, UNMAPPED);
  assert.equal(resolve(null, uuid).name, "Belum dipetakan");
});

test("dampak otomasi: hanya dari log; tanpa data bernilai null", () => {
  const range = { from: "2026-12-01", to: today };
  const none = automationImpact({ leads, actions: [], messages: [], proofs: [], firstSentAt: null, range, today, minutesPerAction: 5 });
  assert.deepEqual([none.sent, none.replyRate, none.autoProofRate, none.onTimeDelta, none.responseHours, none.hoursSaved], [0, null, null, null, null, 0]);
  const some = automationImpact({
    leads,
    actions: [
      { lead_id: "a", kind: "saving_reminder", status: "terkirim", recipient: "customer", sent_at: "2026-12-02T02:00:00Z", approved: false },
      { lead_id: "b", kind: "silent_followup", status: "terkirim", recipient: "customer", sent_at: "2026-12-02T02:00:00Z", approved: true },
      { lead_id: "a", kind: "manual", status: "terkirim", recipient: "customer", sent_at: "2026-12-03T02:00:00Z", approved: false },
    ],
    messages: [{ lead_id: "a", direction: "in", at: "2026-12-02T03:00:00Z" }, { lead_id: "a", direction: "out", at: "2026-12-02T05:00:00Z" }],
    proofs: [{ lead_id: "a", status: "otomatis", received_at: "2026-12-02T03:00:00Z" }, { lead_id: "a", status: "perlu_cek", received_at: "2026-12-02T03:00:00Z" }],
    firstSentAt: "2026-12-02T02:00:00Z",
    range,
    today,
    minutesPerAction: 30,
  });
  assert.deepEqual([some.sent, some.replyRate, some.autoProofRate, some.responseHours, some.automatic, some.hoursSaved], [2, 50, 50, 2, 2, 1]);
});

test("jadwal laporan: email divalidasi dan filter dinormalkan", () => {
  assert.equal(scheduleSchema.safeParse({ frequency: "mingguan", recipients: ["bukan-email"], filter: "" }).success, false);
  assert.equal(scheduleSchema.parse({ frequency: "bulanan", recipients: ["admin@contoh.id"], filter: "project=idA&page=4&asing=1" }).filter, "project=idA");
});
