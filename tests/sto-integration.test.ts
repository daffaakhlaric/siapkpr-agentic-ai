// Program sto di halaman lain: daftar Program dan konfirmasi bukti bayar lewat WhatsApp.
import test from "node:test";
import assert from "node:assert/strict";
import { inTab, programName } from "../components/bank/program-pages";
import { proofTemplate } from "../lib/v4/agent/validation";

const row = (kind: any, months = 3): any => ({ kind, months, status: "running" });

test("program list names sto as Save to Own and files it under the Save to Own tab", () => {
  assert.equal(programName(row("sto", 6)), "Save to Own · 6 bln");
  assert.equal(inTab(row("sto"), "saving"), true);
  assert.equal(inTab(row("sto"), "debt"), false);
  assert.equal(programName(row("debt")), "Pelunasan utang");
});

test("proof confirmation for sto reports DP savings, not debt tasks", () => {
  assert.equal(proofTemplate("sto"), "proof_validated");
  assert.equal(proofTemplate("saving"), "proof_validated");
  assert.equal(proofTemplate("debt"), "proof_validated_debt");
});
