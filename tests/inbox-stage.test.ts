import assert from "node:assert/strict";
import test from "node:test";
import { inboxStage, journeySteps, FUNNEL_STEPS, FUNNEL_STEP_LABEL } from "../lib/v4/companion/inbox-stage";
import { FUNNEL, FUNNEL_LABEL } from "../lib/v4/companion/prospect";
import { buildInbox } from "../lib/v4/agent/inbox";

const p = (funnel: Record<string, string>, extra: Record<string, unknown> = {}) => ({ lead_id: "l", funnel, status: "aktif", ...extra }) as never;
const consent = (o: Record<string, unknown> = {}) => ({ lead_id: "l", opted_out_at: null, ...o }) as never;

test("tahap Inbox dari tonggak prospek", () => {
  assert.equal(inboxStage("onboarding", p({ registered_at: "x" }), consent()), "prospek");
  assert.equal(inboxStage("onboarding", p({ registered_at: "x", consented_at: "x" }), consent()), "ktp");
  assert.equal(inboxStage("onboarding", p({ registered_at: "x", consented_at: "x", ktp_at: "x" }), consent()), "slik");
  assert.equal(inboxStage("onboarding", p({ registered_at: "x", consented_at: "x", ktp_at: "x", slik_at: "x" }), consent()), "data");
  assert.equal(inboxStage("onboarding", p({ registered_at: "x", data_at: "x" }), consent()), "surat");
  assert.equal(inboxStage("onboarding", p({ program_at: "x" }), consent()), "jalan");
});

test("tahap siklus menang atas tonggak prospek; berhenti paling kuat", () => {
  assert.equal(inboxStage("berjalan", p({ registered_at: "x" }), consent()), "jalan");
  assert.equal(inboxStage("surat", null, null), "surat");
  assert.equal(inboxStage("menuju_lulus", null, null), "lulus");
  assert.equal(inboxStage("onboarding", null, null), "data");
  assert.equal(inboxStage("berjalan", null, consent({ opted_out_at: "2026-12-01" })), "berhenti");
  assert.equal(inboxStage("onboarding", p({}, { status: "berhenti" }), consent()), "berhenti");
});

test("perjalanan: selesai, sedang berjalan, belum", () => {
  const steps = journeySteps("slik", p({ registered_at: "a", consented_at: "b", ktp_at: "c" }));
  assert.deepEqual(steps.map((s) => s.state), ["done", "done", "done", "current", "todo", "todo", "todo"]);
  assert.equal(journeySteps("jalan", null).every((s) => s.state === "done"), true);
  assert.equal(journeySteps("berhenti", null).some((s) => s.state === "current"), false);
});

test("buildInbox membawa tahap bila diberikan dan tidak mengubah baris lain", () => {
  const rows = buildInbox({
    customers: [{ lead_id: "l", name: "Andi" }],
    consents: [],
    messages: [{ lead_id: "l", direction: "in", author: "customer", body: "halo", at: "2026-12-10T01:00:00Z" }],
    conversations: [],
    stages: { l: "slik" },
  });
  assert.equal(rows[0].stage, "slik");
  const plain = buildInbox({ customers: [{ lead_id: "l", name: "Andi" }], consents: [], messages: [{ lead_id: "l", direction: "in", author: "customer", body: "halo", at: "2026-12-10T01:00:00Z" }], conversations: [] });
  assert.equal("stage" in plain[0], false);
});

test("salinan corong di Inbox sama dengan prospect.ts", () => {
  assert.deepEqual([...FUNNEL_STEPS], [...FUNNEL]);
  assert.deepEqual(FUNNEL_STEP_LABEL, FUNNEL_LABEL);
});
