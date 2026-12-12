import assert from "node:assert/strict";
import test from "node:test";
import { mainMenu, masterMenu, moreMenu, ownMenuGroups, menuActive } from "../lib/v4/admin-menu";
import { filterFiles, type WaFileRow } from "../components/bank/documents-page";

const find = (href: string) => [...mainMenu, ...masterMenu, ...moreMenu].find((i) => i.href === href)!;

test("urutan menu utama admin persis seperti yang diminta pemilik", () => {
  assert.deepEqual(mainMenu.map((i) => i.label), ["Inbox", "Tambah nasabah", "Nasabah", "Dokumen dari WhatsApp", "Agentic AI", "Laporan & analitik"]);
  assert.deepEqual(mainMenu.map((i) => i.href), ["/operations/inbox", "/leads/new", "/leads", "/operations/documents", "/operations/companion", "/operations/reports"]);
  assert.equal(ownMenuGroups[0][0], null);
  assert.equal(ownMenuGroups[1][0], "MASTER");
  assert.deepEqual(masterMenu.map((i) => i.label), ["Master proyek", "WhatsApp", "Jadwal rescore"]);
  assert.deepEqual(moreMenu.map((i) => i.label), ["Tugas & AI", "Riwayat scoring", "Insight AI", "Peringatan dini", "Audit log", "Pengaturan"]);
});

test("rute lama yang digabung tetap menyalakan menu induknya", () => {
  assert.ok(menuActive("/operations/proofs", find("/operations/documents")));
  assert.ok(menuActive("/operations/dashboard", find("/operations/reports")));
  assert.ok(menuActive("/operations/automation", find("/operations/companion")));
  assert.ok(menuActive("/operations/agent", find("/operations/companion")));
  assert.ok(!menuActive("/operations/proofs", find("/operations/reports")));
});

test("Nasabah menyala di detail lead tapi bukan di Tambah nasabah", () => {
  assert.ok(menuActive("/leads", find("/leads")));
  assert.ok(menuActive("/leads/abc?tab=bi", find("/leads")));
  assert.ok(!menuActive("/leads/new", find("/leads")));
  assert.ok(menuActive("/leads/new", find("/leads/new")));
});

const row = (o: Partial<WaFileRow>): WaFileRow => ({ id: "1", lead_id: "l", customer: "Andi", path: "p", name: "rek koran.pdf", mime: "application/pdf", size: 10, category: "whatsapp-masuk", created_at: "2026-12-10T03:00:00Z", mapped: null, ...o });
test("saringan halaman dokumen: belum dipetakan, pencarian, tanggal", () => {
  const rows = [row({ id: "a" }), row({ id: "b", mapped: { kind: "statement", month: "2026-07" } }), row({ id: "c", category: "payment_proof" }), row({ id: "d", customer: "Budi", created_at: "2026-12-01T03:00:00Z" })];
  assert.deepEqual(filterFiles(rows, "semua", "", "", "").map((r) => r.id), ["a", "b", "c", "d"]);
  assert.deepEqual(filterFiles(rows, "belum", "", "", "").map((r) => r.id), ["a", "d"]);
  assert.deepEqual(filterFiles(rows, "semua", "budi", "", "").map((r) => r.id), ["d"]);
  assert.deepEqual(filterFiles(rows, "semua", "", "2026-12-05", "").map((r) => r.id), ["a", "b", "c"]);
});
