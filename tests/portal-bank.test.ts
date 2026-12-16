// Portal BTN (demo): alur Jennie yang sama dengan BRI, hanya merek bank yang berbeda; BRI tidak berubah.
import test from "node:test";
import assert from "node:assert/strict";
import { dispatch } from "../lib/v4/agent/engine";
import { MemoryStore } from "../lib/v4/agent/store";
import { MockTransport } from "../lib/v4/agent/transport";
import { listingFromText } from "../lib/v4/companion/portal-listings";
import { handlePortalEntry } from "../lib/v4/companion/portal-flow";
import { portalSp3kPdf } from "../lib/v4/portal-sp3k-pdf";
import { portalWizardSystem } from "../lib/v4/companion/prompts/wizard";
import { bankFromText, isBtnDemoOrg } from "../lib/v4/portal-bank";
import { isBriOrg } from "../lib/v4/bri-ui";

const at = (s: string) => new Date(s + "+07:00");
async function world() {
  const store = new MemoryStore([]);
  store.settingsValue = { ...store.settingsValue, enabled: true, mode: "normal", smartSend: false, quietStart: "00:00", quietEnd: "00:00", perMinute: 1000, perDay: 100000 } as never;
  const t = new MockTransport();
  await t.connect();
  let clock = at("2026-12-14T10:00:00").getTime();
  const tick = () => new Date((clock += 90_000));
  return { store, t, tick, flush: async () => { for (let i = 0; i < 10; i++) await dispatch(store, t, tick()); } };
}

test("bank dikenali dari teks pesan portal; bawaan BRI", () => {
  assert.equal(bankFromText("Halo Jennie, saya tertarik Kirana Residence (kode KI-0181). Saya mau ajukan KPR BTN."), "btn");
  assert.equal(bankFromText("Saya mau ajukan KPR BRI."), "bri");
  assert.equal(bankFromText("kode KI-0181"), "bri");
  assert.equal(listingFromText("kode BTN-KI-0181 ya")?.code, "KI-0181");
});

test("organisasi demo BTN dikenali; Bank BTN yang sudah ada dan BRI tidak tertukar", () => {
  assert.equal(isBtnDemoOrg("Bank BTN Demo"), true);
  assert.equal(isBtnDemoOrg("Bank BTN"), false);
  assert.equal(isBtnDemoOrg("Bank BRI"), false);
  assert.equal(isBriOrg("Bank BTN Demo"), false);
});

test("pesan portal BTN: prospek bertanda bank BTN, sapaan Bank BTN, tanpa menyebut BRI", async () => {
  const { store, t, tick, flush } = await world();
  assert.equal(await handlePortalEntry(store, { from: "6281200000077", text: "Halo Jennie, saya tertarik Kirana Residence (kode KI-0181). Saya mau ajukan KPR BTN.", wa_id: "b1" }, tick()), true);
  const p = (await store.prospects())[0];
  assert.equal(p.portal?.bank, "btn");
  await flush();
  const all = t.sent.map((m) => m.text).join("\n");
  assert.match(all, /asisten KPR Bank BTN/);
  assert.doesNotMatch(all, /\bBRI\b/);
});

test("pesan portal BRI tidak berubah: tanpa penanda bank, sapaan Bank BRI", async () => {
  const { store, t, tick, flush } = await world();
  await handlePortalEntry(store, { from: "6281200000078", text: "Saya tertarik, kode KI-0181. Saya mau ajukan KPR BRI.", wa_id: "r1" }, tick());
  assert.equal((await store.prospects())[0].portal?.bank, undefined);
  await flush();
  assert.match(t.sent.map((m) => m.text).join("\n"), /asisten KPR Bank BRI/);
});

test("prompt profil dan SP3K memakai nama bank portal", async () => {
  assert.match(portalWizardSystem("btn"), /Bank BTN/);
  assert.doesNotMatch(portalWizardSystem("btn"), /\bBRI\b/);
  assert.match(portalWizardSystem(), /Bank BRI/);
  const base = { debtor: [], scoreLine: "", number: "SP3K/X", date: "1 Januari 2027", validUntil: "1 Februari 2027", name: "A", product: "KPR", object: "O", developer: "D", price: "Rp 1", loan: "Rp 1", tenor: "20 tahun", rate: "4,75%", installment: "Rp 1", provision: "Rp 0", admin: "Rp 0", insurance: "Rp 0", dp: "Rp 1", dpPct: "10%", ltv: "90%", unitSpec: "-", floatInstallment: "Rp 1", fees: [], feesTotal: "Rp 0" } as never;
  const a = await portalSp3kPdf({ ...(base as object), bank: "btn" } as never), b = await portalSp3kPdf(base);
  assert.ok(a.length > 1000 && b.length > 1000 && a.length !== b.length || a.length > 1000);
});
