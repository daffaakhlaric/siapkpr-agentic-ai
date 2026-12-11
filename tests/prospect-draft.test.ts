// Draf SkorPintar untuk prospek: lead lokal baru dihubungkan sekali, aman diulang, dan ditolak bila proyek di luar akses koneksi.
import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { createRequire } from "node:module";

// "server-only" melempar galat di luar server Next; untuk tes, modul itu diganti kosong sebelum intake dimuat.
const req = createRequire(import.meta.url);
req.cache[req.resolve("server-only")] = { id: "server-only", exports: {}, loaded: true } as never;
process.env.INTEGRATION_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");
const load = () => import("../lib/v2/intake");

type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>) {
  let seq = 0;
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const filters: [string, unknown][] = [];
    let op: "select" | "insert" | "update" = "select", patch: Row = {};
    const hit = () => rows.filter((r) => filters.every(([k, v]) => r[k] === v));
    const run = () => {
      if (op === "insert") { const r = { id: "r" + ++seq, ...patch }; rows.push(r); return [r]; }
      if (op === "update") { const h = hit(); h.forEach((r) => Object.assign(r, patch)); return h; }
      return hit();
    };
    const q: any = {
      select: () => q, eq: (k: string, v: unknown) => (filters.push([k, v]), q),
      insert: (p: Row) => ((op = "insert"), (patch = p), q), update: (p: Row) => ((op = "update"), (patch = p), q),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      single: async () => { const r = run()[0]; return r ? { data: r, error: null } : { data: null, error: { message: "tidak ada" } }; },
    };
    return q;
  };
  return { from };
}
const ctx = (tables: Record<string, Row[]>) => ({ db: fakeDb(tables), org: "o1", user: "u1", role: "organization_admin" }) as any;
const api = (calls: string[], access = { company_id: "c1", project_ids: ["p1"] }) => ({
  async profile() { return { data: access }; },
  async draft(p: string, c: string) { calls.push(`draft:${p}:${c}`); return { data: { lead: { lead_id: "ext-1", lifecycle_status: "draft", pipeline: { next_action: "upload_ktp" } } } }; },
}) as any;
const newTables = () => ({ leads: [{ id: "L1", organization_id: "o1", name: "Prospek ····1234", project_id: "p1", company_id: "c1", external_id: null }], provider_snapshots: [] as Row[], integration_operations: [] as Row[] });

test("draftKey: UUID sah, tetap untuk lead yang sama, berbeda antar lead", async () => {
  const { draftKey } = await load();
  assert.ok(z.uuid().safeParse(draftKey("L1")).success);
  assert.equal(draftKey("L1"), draftKey("L1"));
  assert.notEqual(draftKey("L1"), draftKey("L2"));
});

test("ensureDraft: membuat draf sekali, mengisi external_id, dan tidak membuat draf ganda saat diulang", async () => {
  const { ensureDraft } = await load();
  const t = newTables(), calls: string[] = [], c = ctx(t);
  const first = await ensureDraft(c, "L1", api(calls));
  assert.equal(first.external_id, "ext-1");
  assert.equal(first.intake_status, "draft");
  assert.deepEqual(calls, ["draft:p1:c1"]);
  assert.equal(t.integration_operations[0].status, "succeeded");
  await ensureDraft(c, "L1", api(calls));
  assert.equal(calls.length, 1, "lead yang sudah terhubung tidak memanggil SkorPintar lagi");
  t.leads[0].external_id = null; // seandainya kolom kosong lagi, operasi tersimpan dipakai ulang, bukan draf baru
  await ensureDraft(c, "L1", api(calls));
  assert.equal(calls.length, 1);
});

test("ensureDraft: proyek di luar akses koneksi ditolak dan tidak memanggil draf", async () => {
  const { ensureDraft } = await load();
  const t = newTables(), calls: string[] = [];
  await assert.rejects(ensureDraft(ctx(t), "L1", api(calls, { company_id: "c1", project_ids: ["lain"] })), /tidak termasuk akses/);
  assert.deepEqual(calls, []);
  assert.equal(t.integration_operations.length, 0);
});
