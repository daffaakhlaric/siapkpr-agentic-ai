// Tampilan demo BRI: menu dan tab tanpa bagian khusus SiapKPR, sementara susunan SiapKPR tidak berubah.
import test from "node:test";
import assert from "node:assert/strict";
import { mainMenu, masterMenu, moreMenu, ownMenuGroups } from "../lib/v4/admin-menu";
import { detailGroups, resolveTab } from "../lib/v4/detail-nav";
import { briDetailGroups, briMenuGroups, briMenuItems, inAnalisQueue, isBriOrg } from "../lib/v4/bri-ui";

test("organisasi BRI dikenali dari nama; organisasi lain tidak", () => {
  assert.equal(isBriOrg("Bank BRI"), true);
  assert.equal(isBriOrg("Bank BRI (Demo)"), true);
  assert.equal(isBriOrg("SiapKPR"), false);
  assert.equal(isBriOrg("Bank BTN"), false);
  assert.equal(isBriOrg(null), false);
});

test("menu BRI tanpa Master proyek, Jadwal rescore, Tambah nasabah dan menu SiapKPR lain; WhatsApp dan Nasabah tetap", () => {
  const hrefs = briMenuGroups(ownMenuGroups).flatMap(([, i]) => i.map((x) => x.href)).concat(briMenuItems(moreMenu).map((x) => x.href));
  for (const gone of ["/operations/projects", "/operations/rescore", "/leads/new", "/operations/tasks", "/operations/history", "/operations/insights", "/operations/alerts"]) assert.ok(!hrefs.includes(gone), gone);
  for (const kept of ["/operations/inbox", "/leads", "/operations/documents", "/operations/companion", "/operations/reports", "/operations/whatsapp", "/operations/audit", "/operations/settings"]) assert.ok(hrefs.includes(kept), kept);
});

test("tab detail BRI tanpa Program dan Rescore; tab program dibuka sebagai Ringkasan", () => {
  const groups = briDetailGroups(detailGroups);
  assert.ok(!groups.some((g) => g.id === "program"));
  assert.ok(!groups.flatMap((g) => g.tabs).some((t) => ["sto", "cicilan", "menabung", "pembayaran", "rescore"].includes(t.id)));
  assert.deepEqual(groups.map((g) => g.id), ["ringkasan", "data", "penilaian", "aktivitas"]);
  assert.equal(resolveTab("sto", groups).tab, "overview");
  assert.equal(resolveTab("skor", groups).tab, "skor");
});

test("susunan menu dan tab SiapKPR tidak berubah", () => {
  assert.deepEqual(mainMenu.map((i) => i.label), ["Inbox", "Tambah nasabah", "Nasabah", "Dokumen dari WhatsApp", "Agentic AI", "Laporan & analitik"]);
  assert.deepEqual(masterMenu.map((i) => i.label), ["Master proyek", "WhatsApp", "Jadwal rescore"]);
  assert.deepEqual(detailGroups.map((g) => g.id), ["ringkasan", "data", "penilaian", "program", "aktivitas"]);
  assert.equal(resolveTab("sto").tab, "sto");
});

test("di BRI ada menu Meja Analis sebelum Nasabah; Nasabah tetap Nasabah", () => {
  const bri = briMenuGroups(ownMenuGroups).flatMap(([, i]) => i);
  assert.equal(bri.find((x) => x.href === "/operations/analis")?.label, "Meja Analis");
  assert.ok(bri.findIndex((x) => x.href === "/operations/analis") < bri.findIndex((x) => x.href === "/leads"));
  assert.equal(bri.find((x) => x.href === "/leads")?.label, "Nasabah");
  assert.ok(!ownMenuGroups.flatMap(([, i]) => i).some((x) => x.href === "/operations/analis"));
});

test("antrian Meja Analis: tahap sebelum SP3K; setelah disetujui masuk Nasabah", () => {
  assert.equal(inAnalisQueue({ stage: "persetujuan" }), true);
  assert.equal(inAnalisQueue({ stage: "dokumen" }), true);
  for (const s of ["rumah", "sp3k", "akad", "selesai", "ditolak"]) assert.equal(inAnalisQueue({ stage: s }), false, s);
  assert.equal(inAnalisQueue(null), false);
});
