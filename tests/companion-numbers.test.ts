// Tab Nomor nasabah: pratinjau dan impor CSV (hanya id dan nomor), status kontak.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { optIn } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { importNumbers, numbersView, parseNumbersCsv } from "../lib/v4/companion/numbers";
import type { Customer } from "../lib/v4/agent/types";

const now = new Date("2026-12-11T10:00:00+07:00");
const cust = (lead: string): Customer => ({ lead_id: lead, name: "Nasabah " + lead, state: emptyState() as any, bi_consent_expires: null, created_at: "2026-10-01T00:00:00+07:00" });

test("parseNumbersCsv: judul dilewati, pemisah koma/titik koma/tab, baris kosong diabaikan", () => {
  assert.deepEqual(parseNumbersCsv('id,nomor\nl1,0812000000001\n\nl2;0812000000002\n"l3"\t0812000000003'), [
    { lead_id: "l1", phone: "0812000000001" }, { lead_id: "l2", phone: "0812000000002" }, { lead_id: "l3", phone: "0812000000003" },
  ]);
});

test("importNumbers: pratinjau tidak menulis; impor melewati baris bermasalah dan menandai ganda", async () => {
  const store = new MemoryStore([cust("l1"), cust("l2"), cust("l3"), cust("l4")]);
  await optIn(store, "l4", "081299999999", "formulir", "a", now);
  const rows = [
    { lead_id: "l1", phone: "081200000001" }, { lead_id: "l2", phone: "123" }, { lead_id: "l3", phone: "081200000001" },
    { lead_id: "l4", phone: "081200000004" }, { lead_id: "zzz", phone: "081200000005" },
  ];
  const dry = await importNumbers(store, rows, { dry: true }, "a", now);
  assert.deepEqual(dry.map((r) => r.ok), [true, false, false, false, false]);
  assert.match(dry[2].problem!, /ganda/);
  assert.equal((await store.consent("l1")), null, "pratinjau tidak menulis");
  await importNumbers(store, rows, { dry: false }, "a", now);
  assert.equal((await store.consent("l1"))!.opted_in_at, null);
  assert.equal(store.actionRows.filter((a) => a.kind === ("opening" as any)).length, 1);
  const v = await numbersView(store, now);
  assert.equal(v.counts.pembukaan, 1);
  assert.equal(v.counts.aktif, 1);
  assert.ok(v.rows.every((r) => !r.tail || r.tail.length === 4), "hanya 4 digit terakhir");
});
