// Meja Analis: fixture tiga kasus konsisten dan hitungan struktur sama dengan rumus anuitas.
import test from "node:test";
import assert from "node:assert/strict";
import { DEMO_CASES, annuity, structure } from "../lib/v4/meja-analis";

test("setiap angka di memo merujuk fakta yang ada, dan setiap fakta punya dokumen dan halaman", () => {
  for (const c of DEMO_CASES) {
    for (const m of c.memo) for (const p of m.parts) if (p.f) assert.ok(c.facts[p.f], `${c.id}:${p.f}`);
    for (const x of c.checks) assert.ok(c.facts[x.ev], `${c.id} check ${x.ev}`);
    for (const x of c.c5) for (const r of x.refs) assert.ok(c.facts[r], `${c.id} 5C ${r}`);
    for (const x of c.cap) if (x.ref) assert.ok(c.facts[x.ref], `${c.id} cap ${x.ref}`);
    for (const x of c.ver) if (x.ref) assert.ok(c.facts[x.ref], `${c.id} ver ${x.ref}`);
    for (const a of c.asks) for (const r of a.refs) assert.ok(c.facts[r], `${c.id} ask ${r}`);
    for (const f of Object.values(c.facts)) assert.ok(f.doc && f.page && f.lines.length, c.id);
  }
});

test("temuan perlu cek dan kurang membawa kalimat untuk nasabah (kecuali stress test)", () => {
  const c = DEMO_CASES.find((x) => x.id === "C")!;
  assert.equal(c.checks.filter((x) => x.lv === "Perlu cek").length, 5);
  assert.ok(c.checks.filter((x) => x.lv !== "OK").every((x) => x.ask));
});

test("struktur kredit: anuitas bunga 4,75% dan stress 11%, rekomendasi dari aturan", () => {
  const a = DEMO_CASES[0], b = DEMO_CASES[1], c = DEMO_CASES[2];
  assert.ok(Math.abs(annuity(886.5, 0.0475, 20) - 5.73) < 0.01);
  assert.equal(structure(a, 0, 20).rec, "Setujui");
  const s1 = structure(b, 0, 20), s2 = structure(b, 1, 20);
  assert.ok(s1.d2 > 40 && s1.rec === "Tidak direkomendasikan pada struktur ini");
  assert.ok(s2.d2 <= 40 && s2.rec === "Setujui dengan syarat");
  assert.ok(structure(c, 0, 20).rec.startsWith("Tunda"));
});
