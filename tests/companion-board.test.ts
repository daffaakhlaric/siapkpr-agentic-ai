// Papan "Nasabah dalam program": satu kolom per tahap siklus, kartu berisi tindakan berikutnya.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState } from "../lib/v4/engine";
import { companionBoard } from "../lib/v4/companion/board";
import { STAGES } from "../lib/v4/companion/lifecycle";
import type { Customer } from "../lib/v4/agent/types";

const saving = (): any => {
  const s: any = emptyState();
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z", terms: { price: 500_000_000, target: 20_000_000, calculation: { fee: 0, initial: 0 } }, schedule: [["2026-12-18", 1], ["2027-01-18", 2]].map(([due, month]) => ({ month, due, saving: 10_000_000, fee: 0, debt: 0, total: 10_000_000 })) }];
  return s;
};
const c = (lead: string, state: any, name = "Nasabah " + lead): Customer => ({ lead_id: lead, name, state, bi_consent_expires: null });
const input = { lastOut: {}, lastIn: {}, summaryDay: 99, actions: [], stopped: new Set<string>(), risk: { medium: 2, high: 4 } };

test("papan punya satu kolom per tahap dan menempatkan nasabah sesuai tahapnya", () => {
  const done = saving();
  done.programs[0].status = "completed";
  const board = companionBoard([c("a", saving()), c("b", emptyState()), c("d", done)], "2026-12-10", input);
  assert.deepEqual(board.columns.map((x) => x.stage), [...STAGES]);
  const at = (stage: string) => board.columns.find((x) => x.stage === stage)!.cards.map((k) => k.lead_id);
  assert.deepEqual(at("berjalan"), ["a"]);
  assert.deepEqual(at("onboarding"), ["b"]);
  assert.deepEqual(at("menuju_lulus"), ["d"]);
  assert.equal(board.total, 3);
});

test("nasabah yang berhenti masuk kolom Berhenti dan tidak punya pesan terjadwal", () => {
  const board = companionBoard([c("a", saving())], "2026-12-15", { ...input, stopped: new Set(["a"]) });
  const card = board.columns.find((x) => x.stage === "berhenti")!.cards[0];
  assert.equal(card.lead_id, "a");
  assert.equal(card.today, 0);
});

test("kartu menunjukkan langkah berikutnya dan jumlah pesan terjadwal hari ini", () => {
  const board = companionBoard([c("a", saving())], "2026-12-15", input); // sambutan program + pengingat H-3 setoran pertama
  const card = board.columns.find((x) => x.stage === "berjalan")!.cards[0];
  assert.equal(card.today, 2);
  assert.match(card.next ?? "", /pembayaran berikutnya/i);
});

test("kartu nasabah tanpa program menyebut dokumen yang kurang", () => {
  const board = companionBoard([c("b", emptyState())], "2026-12-10", input);
  const card = board.columns.find((x) => x.stage === "onboarding")!.cards[0];
  assert.match(card.next ?? "", /berkas|dokumen|rekening koran/i);
});

test("urutan kartu: berisiko dulu, lalu yang punya pesan hari ini, lalu nama", () => {
  const quiet = saving();
  const board = companionBoard([c("z", quiet, "Zed"), c("a", saving(), "Ani")], "2026-12-15", { ...input, lastOut: { z: "2026-11-01T00:00:00Z" } });
  const ids = board.columns.find((x) => x.stage === "berjalan")!.cards.map((k) => k.lead_id);
  assert.deepEqual([...ids].sort(), ["a", "z"]);
});
