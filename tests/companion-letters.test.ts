import test from "node:test";
import assert from "node:assert/strict";
import { lettersForAdmin } from "../lib/v4/companion/letters";

const dec = (status: string, extra: object = {}) => ({ id: "d-" + status, type: "sto", status, created_at: "2026-12-01T00:00:00Z", template: { title: "SP" }, history: [{ action: "x", at: "2026-12-02T00:00:00Z", actor: "a" }], ...extra });
const cust = (id: string, ds: object[]) => ({ lead_id: id, name: "N" + id, state: { declarations: ds } }) as any;

test("surat yang perlu admin: periksa isi sebelum dikirim, verifikasi setelah ditandatangani", () => {
  const rows = lettersForAdmin([
    cust("1", [dec("draft")]),
    cust("2", [dec("generated")]),
    cust("3", [dec("generated", { content_reviewed_by: "u" })]),
    cust("4", [dec("awaiting_signature", { content_reviewed_by: "u" })]),
    cust("5", [dec("signed", { content_reviewed_by: "u" })]),
    cust("6", [dec("verified", { content_reviewed_by: "u" })]),
    cust("7", [{ ...dec("draft"), type: "accuracy" }]),
  ]);
  assert.deepEqual(rows.map((r) => [r.lead_id, r.step]), [["1", "periksa"], ["2", "periksa"], ["5", "verifikasi"]]);
});
