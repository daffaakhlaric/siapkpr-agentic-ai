import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BankLeadDetail, bankTabs, internalTabs } from "../components/bank/bank-detail";
import { emptyState } from "../lib/v4/engine";
import { wizardHref } from "../lib/v4/navigation";

const id = "11111111-2222-4333-8444-555555555555";
const view = (tab: string, role = "organization_admin") =>
  renderToString(
    <QueryClientProvider client={new QueryClient()}>
      <BankLeadDetail id={id} lead={{ id, name: "Contoh", updated_at: "2026-12-01T00:00:00Z", intake_status: "published" }} state={emptyState() as any} source={{ visible_summary: { kolektabilitas: 5 } }} canWrite role={role} act={async () => null} tab={tab} onTab={() => {}} internal={(k) => <div>isi-{k}</div>} />
    </QueryClientProvider>,
  );

test("nasabah yang baru punya BI Checking: semua tab terbuka (kosong) dan ada tombol Lanjutkan proses", () => {
  for (const [tab] of [...bankTabs, ...internalTabs]) assert.match(view(tab), /Lanjutkan proses/, tab);
  assert.match(view("bi"), /step=3&amp;mode=rescore/);
  assert.ok(!view("bi", "bank_admin").includes("Lanjutkan proses"));
});

test("wizard dibuka di langkah pertama yang belum ada datanya", () => {
  assert.equal(wizardHref("a", "published"), "/leads/new?lead=a&step=3&mode=rescore");
  assert.equal(wizardHref("a", "ocr_confirmed"), "/leads/new?lead=a&step=3");
  assert.equal(wizardHref("a", "ocr_uploaded"), "/leads/new?lead=a&step=2");
  assert.equal(wizardHref("a", null), "/leads/new?lead=a&step=1");
});
