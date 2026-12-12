import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InboxPage, LeadPanel } from "../components/bank/inbox-page";

const client = () => new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchInterval: false } } });
const render = (qc: QueryClient, node: React.ReactElement) => renderToStaticMarkup(React.createElement(QueryClientProvider, { client: qc }, node));

test("Inbox menampilkan folder, tahap nasabah, dan daftar dengan penanda tahap", () => {
  const qc = client();
  qc.setQueryData(["agent", { resource: "inbox" }], {
    migrated: true,
    labels: ["prioritas"],
    rows: [
      { lead_id: "a", name: "Dedi Contoh", phone: null, last: { body: "betul kak", author: "customer", at: "2026-12-12T10:41:00Z" }, unread: true, handler: "escalated", paused_reason: null, resume_at: null, labels: ["prioritas"], stage: "slik" },
      { lead_id: "b", name: "Siti Contoh", phone: null, last: { body: "Gaji berapa?", author: "agent", at: "2026-12-12T10:05:00Z" }, unread: false, handler: "agent", paused_reason: null, resume_at: null, labels: [], stage: "data" },
    ],
  });
  const html = render(qc, React.createElement(InboxPage));
  for (const t of ["Perlu Anda", "Ditangani Jennie", "Ditangani admin", "Belum dibaca", "Tahap nasabah", "Menunggu KTP", "SLIK diproses", "Lengkapi data", "Program berjalan", "WhatsApp utama", "Dedi Contoh", "Siti Contoh", "Jennie menangani"]) assert.ok(html.includes(t), "tidak ada: " + t);
  assert.ok(html.includes('data-stage="slik"'));
});

test("Panel nasabah: perjalanan, dokumen kiriman dan buatan sistem", () => {
  const qc = client();
  qc.setQueryData(["agent", { resource: "lead-panel", lead_id: "a" }], {
    stage: "slik",
    stage_label: "SLIK diproses",
    journey: [{ key: "registered_at", label: "Didaftarkan", state: "done", at: null }, { key: "ktp_at", label: "KTP diterima", state: "current", at: null }],
    facts: { phone: "•••• 4417", source: "Acara", project: null, program: null, programs: 0 },
    files: [{ id: "f", path: "p", name: "rek koran.pdf", mime: "application/pdf", category: "whatsapp-masuk", created_at: "2026-12-12T10:00:00Z", mapped: null }],
    generated: [{ id: "d", type: "saving", status: "awaiting_signature", title: "Surat pernyataan Save to Own" }],
    history: [],
  });
  const html = render(qc, React.createElement(LeadPanel, { leadId: "a", name: "Dedi Contoh" }));
  for (const t of ["Perjalanan", "Didaftarkan", "Berikutnya", "Data singkat", "Belum disebut", "Profil", "Dokumen", "Riwayat"]) assert.ok(html.includes(t), "tidak ada: " + t);
});
