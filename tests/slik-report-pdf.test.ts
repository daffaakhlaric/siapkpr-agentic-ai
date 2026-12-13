import test from "node:test";
import assert from "node:assert/strict";
import { buildSlikReport } from "../lib/v4/slik-report";
import { slikReportPdf } from "../lib/v4/slik-report-pdf";
import { EXAMPLE_CREDITS } from "./fixtures/slik-example";

const base = { checkDate: "2026-12-10", printDate: "2026-12-11", checkNo: "CONTOH-20261210", name: "CONTOH NASABAH", birthDate: "1998-05-01" };
async function extract(bytes: Uint8Array) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, verbosity: 0 }).promise;
  const out: { size: [number, number]; text: string }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i), vp = p.getViewport({ scale: 1 });
    const t = await p.getTextContent();
    out.push({ size: [Math.round(vp.width), Math.round(vp.height)], text: t.items.map((x) => ("str" in x ? x.str : "")).join(" ") });
  }
  return out;
}
const inside = (r: Awaited<ReturnType<typeof slikReportPdf>>) => {
  const [w, h] = r.size;
  return r.boxes.filter((b) => b.x < 0 || b.top < 0 || b.x + b.w > w + 0.5 || b.top + b.h > h + 0.5);
};

test("data contoh: A4, 4 halaman, teks kunci ada, tidak ada teks di luar halaman", async () => {
  const r = await slikReportPdf(buildSlikReport({ ...base, credits: EXAMPLE_CREDITS }));
  assert.equal(r.pages, 4);
  assert.deepEqual(r.size.map(Math.round), [595, 842]);
  assert.deepEqual(inside(r), []);
  const pages = await extract(r.bytes);
  assert.equal(pages.length, 4);
  assert.ok(pages.every((p) => p.size[0] === 595 && p.size[1] === 842), "semua halaman A4");
  const all = pages.map((p) => p.text).join(" ");
  for (const needle of ["Ada 3 pinjaman yang perlu diselesaikan", "1.506.858", "1.081.168", "425.690", "12.649", "20.061.296", "Program Pelunasan dulu", "PT Pinjaman Kemakmuran Rakyat", "Catatan pemeriksaan data", "Halaman 1 dari 4", "Halaman 4 dari 4", "Mengikuti program tidak menjamin KPR disetujui", "Skor SLIK", "Cara hitung", "Kolektibilitas per bulan, 5 tahun"]) assert.ok(all.includes(needle), `harus memuat: ${needle}`);
  assert.ok(!/logo/i.test(all));
});

test("tanpa fasilitas dan semua lunas: tetap menjadi PDF yang utuh", async () => {
  const empty = await slikReportPdf(buildSlikReport({ ...base, credits: [] }));
  assert.ok(empty.pages >= 1);
  assert.deepEqual(inside(empty), []);
  assert.ok((await extract(empty.bytes)).map((p) => p.text).join(" ").includes("Tidak ada riwayat kredit tercatat"));
  const lunas = await slikReportPdf(buildSlikReport({ ...base, credits: EXAMPLE_CREDITS.filter((c) => c.status === "Paid Off").map((c) => ({ ...c, kol_terburuk: "1" })) }));
  assert.deepEqual(inside(lunas), []);
  assert.ok((await extract(lunas.bytes)).map((p) => p.text).join(" ").includes("Riwayat kredit lancar"));
});

test("40 fasilitas: tabel berlanjut dengan kepala diulang, nomor halaman benar, semua di dalam halaman", async () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ ...EXAMPLE_CREDITS[i % 7], credit_id: `m${i}` }));
  const r = await slikReportPdf(buildSlikReport({ ...base, credits: many }));
  assert.ok(r.pages > 3, `halaman bertambah (${r.pages})`);
  assert.deepEqual(inside(r), []);
  const pages = await extract(r.bytes);
  assert.equal(pages.length, r.pages);
  pages.forEach((p, i) => assert.ok(p.text.includes(`Halaman ${i + 1} dari ${r.pages}`)));
  const withHead = pages.filter((p) => p.text.includes("LEMBAGA DAN JENIS")).length;
  assert.ok(withHead >= 2, "kepala tabel diulang di halaman lanjutan");
  const lastNo = pages.map((p) => p.text).join(" ");
  assert.ok(lastNo.includes("Mengikuti program tidak menjamin"));
});

test("nama lembaga sangat panjang dan karakter di luar font tidak merusak halaman", async () => {
  const long = "PT " + "Lembaga Keuangan Sangat Panjang ".repeat(5) + "Tbk 😀 日本";
  const credits = [{ ...EXAMPLE_CREDITS[5], organisasi: long }, { ...EXAMPLE_CREDITS[3], organisasi: "ANTARAKATAMEGAPANJANGTANPASPASIYANGHARUSDIPOTONGPERHURUFSUPAYATIDAKKELUARDARIKOLOM".repeat(2) }];
  const r = await slikReportPdf(buildSlikReport({ ...base, credits }));
  assert.deepEqual(inside(r), []);
  assert.ok(r.pages >= 1);
});

test("NIK dan data pribadi lain tidak ikut tercetak", async () => {
  const credits = EXAMPLE_CREDITS.map((c) => ({ ...c, nik: "3174010101010001", nomor_rekening: "1234567890" }));
  const r = await slikReportPdf(buildSlikReport({ ...base, credits }));
  const all = (await extract(r.bytes)).map((p) => p.text).join(" ");
  assert.ok(!/3174010101010001|1234567890/.test(all));
});
