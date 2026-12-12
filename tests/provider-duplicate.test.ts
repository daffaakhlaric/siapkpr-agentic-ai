import test from "node:test";
import assert from "node:assert/strict";
import { providerNameCandidates, sameName } from "../lib/v2/provider-duplicate";

test("nama dicocokkan tanpa beda huruf besar/kecil, spasi ganda, gelar titik", () => {
  assert.ok(sameName("RUSHAN  ILHAMDRY", "rushan ilhamdry"));
  assert.ok(sameName("Budi Santoso, S.T.", "BUDI SANTOSO ST"));
  assert.ok(!sameName("Budi Santoso", "Budi Santosa"));
  assert.ok(!sameName("", ""));
});

test("calon lead SkorPintar: nama sama, bukan draf itu sendiri", () => {
  const rows = [{ lead_id: "a", borrower_name: "Budi Contoh" }, { lead_id: "self", borrower_name: "BUDI CONTOH" }, { lead_id: "c", borrower_name: "Ani" }, { lead_id: "d", borrower_name: "budi  contoh" }];
  assert.deepEqual(providerNameCandidates(rows, "BUDI CONTOH", "self"), ["a", "d"]);
  assert.deepEqual(providerNameCandidates(rows, "", "self"), []);
});

test("nama pasangan di daftar lead ikut menjadi calon, urutan kata tidak berpengaruh", () => {
  const rows = [{ lead_id: "a", borrower_name: "ANDRIOS", co_borrower_name: "Sonia Sherla" }, { lead_id: "b", borrower_name: "LAIN" }];
  assert.deepEqual(providerNameCandidates(rows, "SHERLA SONIA", "self"), ["a"]);
});
