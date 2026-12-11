import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BankFrame } from "../components/bank/bank-sidebar";
import { BankLeadDetail } from "../components/bank/bank-detail";
import { emptyState } from "../lib/v4/engine";
import { leadLocation } from "../lib/v4/navigation";

const wrap = (node: React.ReactNode) => renderToString(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

test("kerangka SiapKPR tanpa merek BTN, token, dan VVIP; kerangka BTN tetap", () => {
  const own = wrap(<BankFrame portal="siapkpr" email="a@siapkpr.com" onSignOut={() => {}}>isi</BankFrame>);
  assert.ok(!/BTN|Token &amp; pemakaian|VVIP/.test(own));
  assert.match(own, /Admin SiapKPR/);
  assert.match(own, /portal-siapkpr/);
  // Menu diringkas: Dashboard paling atas, yang jarang dipakai dilipat di LAINNYA.
  for (const label of ["Dashboard", "Nasabah", "Pengajuan baru", "Bukti bayar", "Jadwal rescore", "Master proyek", "Laporan &amp; analitik", "Agen pendamping", "WhatsApp", "LAINNYA"]) assert.ok(own.includes(label), label);
  assert.ok(!/Pusat otomasi|>Agen AI</.test(own), "dua menu lama sudah digabung menjadi Agen pendamping");
  assert.ok(own.indexOf("Dashboard") < own.indexOf("Pengajuan baru"));
  assert.ok(!/Detail nasabah|Nasabah SkorPintar|Simulasi chat|Audit log/.test(own));
  const btn = wrap(<BankFrame portal="btn" email="a@btn.co.id" onSignOut={() => {}}>isi</BankFrame>);
  assert.match(btn, /BTN/);
  assert.match(btn, /Token &amp; pemakaian/);
  assert.ok(!/Jadwal rescore|Master proyek|LAINNYA|Agen AI|Agen pendamping|WhatsApp/.test(btn));
});

test("tab program hanya untuk admin SiapKPR", () => {
  const id = "11111111-2222-4333-8444-555555555555";
  const view = (role: string, tab: string) => wrap(<BankLeadDetail id={id} lead={{ id, name: "Contoh", updated_at: "2026-12-01T00:00:00Z", intake_status: "ocr_review" }} state={emptyState() as any} source={{}} canWrite role={role} act={async () => null} tab={tab} onTab={() => {}} internal={(k) => <div>isi-{k}</div>} />);
  const own = view("organization_admin", "menabung");
  for (const label of ["Ringkasan", "Data nasabah", "Penilaian", "Program", "Aktivitas", "Pelunasan utang", "Save to Own", "Pembayaran", "Tampilan lengkap"]) assert.ok(own.includes(label), label);
  assert.ok(!/>Percakapan<|>Rescore<|>Milestone</.test(own), "sub-tab grup lain tidak ditampilkan");
  assert.match(own, /isi-(<!-- -->)?saving/);
  assert.match(view("organization_admin", "cicilan"), /isi-(<!-- -->)?debt/);
  assert.match(view("organization_admin", "milestone"), /isi-(<!-- -->)?milestones/);
  assert.match(view("organization_admin", "pembayaran"), /isi-(<!-- -->)?payments/);
  const btn = view("bank_admin", "menabung");
  assert.ok(!btn.includes("Save to Own") && !btn.includes("isi-"));
  assert.match(view("organization_admin", "rescore"), /Riwayat rescore/);
  assert.ok(!view("bank_admin", "rescore").includes("Riwayat rescore"));
  assert.equal(leadLocation(new URLSearchParams("tab=cicilan")).tab, "cicilan");
  assert.equal(leadLocation(new URLSearchParams("tab=percakapan")).tab, "percakapan");
  assert.ok(!view("bank_admin", "percakapan").includes("Percakapan"));
});
