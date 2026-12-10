import test from "node:test";
import assert from "node:assert/strict";
import { enrichmentSchema } from "../lib/v4/enrichment";
import { ktpAddress, prefillEnrichment } from "../lib/v4/prefill";

const source = { phone: "081234567890", email: "salah", primary_income_idr: "7500000", borrower_name: "Contoh Nasabah" };

test("isi otomatis hanya mengisi yang kosong", () => {
  const data = enrichmentSchema.parse({ borrower: { salary: 9000000 } });
  const r = prefillEnrichment(data, { source });
  assert.equal(r.changed, true);
  assert.deepEqual([r.data.borrower.phone, r.data.borrower.salary, r.data.borrower.name, r.data.borrower.email], ["081234567890", 9000000, "Contoh Nasabah", undefined]);
  assert.equal(data.borrower.phone, undefined);
  assert.equal(prefillEnrichment(r.data, { source }).changed, false);
});

test("hasilnya lolos skema simpan", () => {
  const r = prefillEnrichment(enrichmentSchema.parse({}), { source, ocr: [{ scope: "ktp", extracted_fields: { full_name: "Contoh", date_of_birth: "01-02-1990", marriage_status: "BELUM KAWIN" } }] });
  const parsed = enrichmentSchema.parse(r.data);
  assert.equal(parsed.borrower.marital, "single");
  assert.equal(ktpAddress({ address: "Jl. Contoh 1", city_regency: "Serang" }), "Jl. Contoh 1, Serang");
});
