// Jenis proyek (komersil/subsidi), pasangan prospek-unit dari Master proyek, dan pembuatan draf program memakai harga unit.
import test from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../lib/v4/agent/store";
import { registerProspects } from "../lib/v4/companion/prospect";
import { projectSchema } from "../lib/v4/projects";
import { FIELDS, periodQuestion } from "../lib/v4/companion/profile-chat";

const ID = "22222222-2222-4222-8222-222222222222";
const project = { id: ID, name: "Pesona Kahuripan", developer: "PT Pesona", location: "", bank_name: "BTN", account_number: "", account_holder: "", units: [{ type: "Tipe 36", price: 700_000_000, land: null, building: null, bedrooms: null, bathrooms: null, spec: "" }], active: true, kind: "commercial" };
const at = new Date("2026-12-11T09:00:00+07:00");

test("skema proyek: tanpa tag dianggap komersil; tag subsidi diterima; nilai lain ditolak", () => {
  const base = { name: "Proyek A", units: [] };
  assert.equal(projectSchema.parse(base).kind, "commercial");
  assert.equal(projectSchema.parse({ ...base, kind: "subsidy" }).kind, "subsidy");
  assert.equal(projectSchema.safeParse({ ...base, kind: "mewah" }).success, false);
});

test("satu unit master boleh dipakai banyak prospek; proyek atau unit yang tidak ada ditolak", async () => {
  const store = new MemoryStore([]);
  store.projectRows.push(project as never);
  const res = await registerProspects(store, [
    { phone: "081200000001", source: "acara", master_id: ID, unit: "Tipe 36" },
    { phone: "081200000002", source: "acara", master_id: ID, unit: "Tipe 36" },
    { phone: "081200000003", source: "acara", master_id: ID, unit: "Tipe 99" },
    { phone: "081200000004", source: "acara", master_id: "33333333-3333-4333-8333-333333333333" },
  ], { attested: true }, "a", at);
  assert.equal(res.accepted, 2);
  assert.deepEqual(res.rejected.map((r) => r.problem), ["Tipe unit tidak ada di proyek ini.", "Proyek tidak ditemukan di Master proyek."]);
  const ps = await store.prospects();
  assert.deepEqual(ps.map((p) => [p.master_id, p.unit, p.project]), [[ID, "Tipe 36", "Pesona Kahuripan"], [ID, "Tipe 36", "Pesona Kahuripan"]]);
});

test("pertanyaan periode mengikuti jenis proyek dan menolak pilihan di luarnya", () => {
  assert.match(periodQuestion("commercial"), /6 atau 12 bulan/);
  assert.match(periodQuestion("subsidy"), /3 atau 6 bulan/);
  const f = FIELDS.find((x) => x.key === "period")!;
  const ctx = (kind: "commercial" | "subsidy") => ({ kind, unitPrice: null, prop: {}, prospect: undefined, known: true }) as never;
  assert.deepEqual(f.parse("1", "2026-12-11", ctx("subsidy")), { period: 3 });
  assert.deepEqual(f.parse("2", "2026-12-11", ctx("subsidy")), { period: 6 });
  assert.deepEqual(f.parse("1", "2026-12-11", ctx("commercial")), { period: 6 });
  assert.equal(f.parse("12 bulan", "2026-12-11", ctx("subsidy")), null);
  assert.equal(f.parse("3 bulan", "2026-12-11", ctx("commercial")), null);
  assert.deepEqual(f.parse("12 bulan", "2026-12-11", ctx("commercial")), { period: 12 });
});

test("harga dan target tidak ditanyakan lagi bila unit master sudah dipilih (target komersil = DP 5%)", () => {
  const price = FIELDS.find((x) => x.key === "price")!, target = FIELDS.find((x) => x.key === "target")!;
  const x = (kind: "commercial" | "subsidy", unitPrice: number | null) => ({ kind, unitPrice, prop: {}, prospect: undefined, known: true }) as never;
  assert.equal(price.blank({}, x("commercial", 700_000_000)), false);
  assert.equal(target.blank({}, x("commercial", 700_000_000)), false);
  assert.equal(target.blank({}, x("subsidy", 166_000_000)), true, "subsidi: target DP belum ada aturannya, tetap diisi manual");
  assert.equal(price.blank({}, x("commercial", null)), true);
});
