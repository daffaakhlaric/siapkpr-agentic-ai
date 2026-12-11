import test from "node:test";
import assert from "node:assert/strict";
import { docItems, matchDocument } from "../lib/v4/agent/doc-intake";
import { defaultTemplates, render } from "../lib/v4/agent/text";

const gaps = ["Rekening koran 2026-09", "Rekening koran 2026-10", "Slip gaji 2026-10", "KTP"];

test("docItems mengelompokkan per jenis dengan label bulan", () => {
  const items = docItems(gaps);
  assert.deepEqual(items.map((i) => i.key), ["rekening koran", "slip gaji", "ktp"]);
  assert.equal(items[0].label, "rekening koran (Sep 2026, Okt 2026)");
});

test("matchDocument mengenali dari keterangan, hanya yang masih kurang", () => {
  const items = docItems(gaps);
  assert.equal(matchDocument("ini rek koran bulan lalu", items)?.key, "rekening koran");
  assert.equal(matchDocument("SLIP GAJI", items)?.key, "slip gaji");
  assert.equal(matchDocument("foto e-ktp saya", items)?.key, "ktp");
  assert.equal(matchDocument("foto rumah", items), null);
  assert.equal(matchDocument("npwp", items), null);
  assert.equal(matchDocument("", items), null);
});

test("templat penerimaan dokumen", () => {
  assert.match(render(defaultTemplates.reply_doc_received, { nama: "Budi", dokumen: "slip gaji", sisa: "KTP" }).body!, /slip gaji sudah masuk, Kak Budi\. Masih kurang: KTP/);
  assert.match(render(defaultTemplates.reply_doc_which, { nama: "Budi", contoh: "rekening koran, KTP" }).body!, /berkas ini dokumen apa\? Contoh: rekening koran, KTP/);
  assert.match(render(defaultTemplates.reply_docs_complete, { nama: "Budi" }).body!, /Dokumen Kakak sudah lengkap/);
});
