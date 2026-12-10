import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { emptyState, transition, type State } from "../lib/v4/engine";
import { enrichmentSchema } from "../lib/v4/enrichment";
import { detailGroups, groupTabs } from "../lib/v4/detail-nav";
import { planSto } from "../lib/v4/sto-plan";
import { bankTabs } from "../components/bank/bank-detail";
import { StoTab } from "../components/bank/sto-tab";

let n = 0;
const run = (s: State, a: string, d: any) => transition(s, { action: a, data: d }, "x", "organization_admin", `2026-12-10T0${(n++ % 9) + 1}:00:00Z`, "t" + n);
const debts = [
  { owner: "borrower" as const, id: "f1", lender: "Kredivo", kol: 5, outstanding: 509_500 },
  { owner: "borrower" as const, id: "f2", lender: "Bank Neo Commerce", kol: 5, outstanding: 496_736 },
];
function withDebts(): State {
  let s = emptyState();
  for (const d of debts) s = run(s, "obligation-save", { ...d, monthly: null, active: true, source: "SLIK", evidence: "" });
  const base: any = enrichmentSchema.parse({});
  s.enrichment = { data: { ...base, borrower: { ...base.borrower, salary: 3_200_000, expenses: 1_000_000 }, property: { ...base.property, target: 3_000_000, price: 150_000_000 } }, status: "draft", updated_at: "", updated_by: "" } as any;
  return s;
}
const render = (s: State) =>
  renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <StoTab id="11111111-2222-4333-8444-555555555555" state={s} act={async () => ({})} canWrite />
    </QueryClientProvider>,
  ).replace(/<!-- -->/g, "");
const program = detailGroups.find((g) => g.id === "program")!;

test("program group: Save to Own first, legacy tabs only when the lead has them", () => {
  assert.deepEqual(groupTabs(program, emptyState()).map((t) => t.id), ["sto", "pembayaran"]);
  const legacy: any = { ...emptyState(), programs: [{ id: "d", kind: "debt", status: "active", created_at: "", terms: { facilities: [] }, schedule: [], version: "1" }] };
  const tabs = groupTabs(program, legacy);
  assert.deepEqual(tabs.map((t) => t.id), ["cicilan", "sto", "pembayaran"]);
  assert.equal(tabs.find((t) => t.id === "cicilan")!.label, "Pelunasan utang (lama)");
  // Tautan lama ke tab yang tersembunyi tetap terbuka.
  assert.ok(groupTabs(program, emptyState(), "menabung").some((t) => t.id === "menabung"));
});

test("sto tab hidden on BTN portal", () => {
  assert.equal(bankTabs.some(([k]) => (k as string) === "sto"), false);
});

test("auto plan renders priority list and milestone rows", () => {
  const html = render(withDebts());
  assert.match(html, /Susun otomatis/);
  assert.match(html, /Bulan ke-1/);
  assert.ok(html.indexOf("Bank Neo Commerce") < html.indexOf("Kredivo"), "Neo (lebih kecil) didahulukan");
  assert.match(html, /Rp 1\.000\.000/);
});

test("activate disabled until SP verified", () => {
  const s = run(withDebts(), "sto-save", {
    period: 3, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Dev",
    rows: planSto({ period: 3, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts }).rows,
  });
  const html = render(s);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Aktifkan program<\/button>/);
  assert.match(html, /SP belum ditandatangani/);
});

test("deep link ?tab=sto opens the Save to Own tab", async () => {
  const { leadLocation } = await import("../lib/v4/navigation");
  const { bankTab } = await import("../lib/v2/portal");
  assert.equal(bankTab("organization_admin", leadLocation(new URLSearchParams("tab=sto"))), "sto");
});

test("saved draft is shown as saved (custom task kept) until the admin chooses to edit", () => {
  const rows = planSto({ period: 3, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis_amount: 0, budget: 2_000_000, bank: "NOBU", debts }).rows;
  rows[1].tasks.push({ id: "m2-custom-1", kind: "custom", label: "Kirim slip gaji terbaru" });
  const s = run(withDebts(), "sto-save", { period: 3, deposit_day: 5, start: "2026-12-05", target: 3_000_000, initial: 0, fee_basis: "property", fee_basis_amount: 0, bank: "NOBU", developer: "Dev", rows });
  const html = render(s);
  assert.match(html, /Kirim slip gaji terbaru/);
  assert.match(html, /Ubah rencana/);
  assert.ok(!/Simpan ulang draf/.test(html), "tombol simpan muncul setelah Ubah rencana");
});
