import test from "node:test";
import assert from "node:assert/strict";
import { matchMessageFiles } from "../lib/v4/agent/files";

const msg = (id: string, body: string, at: string, direction = "in") => ({ id, direction, body, at });
const file = (path: string, name: string, created_at: string) => ({ path, name, category: "whatsapp-masuk", created_at });

test("berkas dicocokkan ke pesan masuk terdekat sebelumnya, nama diutamakan", () => {
  const messages = [
    msg("m1", "yuhuuuu", "2026-12-10T06:35:00Z"),
    msg("m2", "[berkas] JANUARY 2026.png", "2026-12-10T06:39:00Z"),
    msg("m3", "[berkas] FEBURARY 2026 - PART 1.png", "2026-12-10T06:39:05Z"),
    msg("m4", "halo", "2026-12-10T06:39:06Z", "out"),
  ];
  const files = [file("p1", "JANUARY 2026.png", "2026-12-10T06:39:02Z"), file("p2", "FEBURARY 2026 - PART 1.png", "2026-12-10T06:39:07Z")];
  assert.deepEqual(matchMessageFiles(messages, files), { m2: "p1", m3: "p2" });
});

test("pesan berketerangan (bukan nama berkas) tetap dapat berkasnya; terlalu jauh atau pesan keluar tidak", () => {
  const messages = [msg("a", "ini rekening koran saya", "2026-12-10T06:00:00Z"), msg("b", "[foto]", "2026-12-10T07:00:00Z"), msg("c", "[berkas] x.pdf", "2026-12-10T08:00:00Z", "out")];
  const files = [file("f1", "rk.pdf", "2026-12-10T06:00:03Z"), file("f2", "foto-whatsapp", "2026-12-10T07:30:00Z"), file("f3", "x.pdf", "2026-12-10T08:00:01Z")];
  assert.deepEqual(matchMessageFiles(messages, files), { a: "f1" });
});
