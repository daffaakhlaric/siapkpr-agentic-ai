// Diagnosis per nasabah (Fase 3C): kekurangan berurutan dan langkah berikutnya beserta alasannya. Murni; dihitung ulang tiap data berubah.
import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, transition, type State } from "../lib/v4/engine";
import { initialEnrichment } from "../lib/v4/enrichment";
import { diagnose } from "../lib/v4/companion/diagnose";
import { PEMBUKAAN_SOURCE } from "../lib/v4/companion/opening";
import type { Consent, Customer } from "../lib/v4/agent/types";

const TODAY = "2026-12-11";
const c = (state: State | null, extra: Partial<Customer> = {}): Customer => ({ lead_id: "l1", name: "Budi Santoso", state, bi_consent_expires: null, ...extra });
const consent = (over: Partial<Consent> = {}): Consent => ({ lead_id: "l1", phone: "6281200000001", phone_hash: "h", opted_in_at: "2026-12-01T00:00:00Z", opted_out_at: null, source: "formulir", paused: false, paused_reason: null, ...over });
const withProfile = (phone: string | null, over: Record<string, unknown> = {}): State => {
  const s: any = emptyState();
  const base: any = initialEnrichment(s);
  s.enrichment = { data: { ...base, borrower: { ...base.borrower, ...(phone ? { phone } : {}), ...over } }, status: "draft", updated_at: "", updated_by: "" };
  return s;
};
const keys = (d: ReturnType<typeof diagnose>) => d.gaps.map((g) => g.key);

test("tanpa nomor: kekurangan pertama adalah nomor, dan langkahnya untuk admin", () => {
  const d = diagnose(c(withProfile(null)), TODAY, { consent: null });
  assert.equal(d.gaps[0].key, "nomor");
  assert.equal(d.next?.who, "admin");
  assert.match(d.next!.action, /nomor WhatsApp/i);
  assert.equal(d.blocked, null);
});

test("nomor sudah di data tetapi kontak belum dibuat: bukan kekurangan nomor", () => {
  const d = diagnose(c(withProfile("081200000001")), TODAY, { consent: null });
  assert.ok(!keys(d).includes("nomor"));
});

test("kontak berstatus pembukaan: menunggu konfirmasi identitas, tidak ada urusan data lain dulu", () => {
  const d = diagnose(c(withProfile("081200000001", { birth_date: "1998-04-08" })), TODAY, { consent: consent({ opted_in_at: null, source: PEMBUKAAN_SOURCE }) });
  assert.equal(d.gaps[0].key, "identitas");
  assert.equal(d.next?.who, "agen");
  assert.match(d.next!.action, /tanggal lahir/i);
});

test("tanggal lahir tidak ada di data: konfirmasi identitas harus manual oleh admin", () => {
  const d = diagnose(c(withProfile("081200000001")), TODAY, { consent: consent({ opted_in_at: null, source: PEMBUKAAN_SOURCE }) });
  assert.match(d.gaps[0].detail ?? "", /tanggal lahir belum ada/i);
  const known = diagnose(c(withProfile("081200000001", { birth_date: "1998-04-08" })), TODAY, { consent: consent({ opted_in_at: null, source: PEMBUKAAN_SOURCE }) });
  assert.ok(!/belum ada/i.test(known.gaps[0].detail ?? ""));
});

test("nasabah berhenti atau nomor salah: tidak dihubungi, dengan alasannya", () => {
  const stopped = diagnose(c(withProfile("081200000001")), TODAY, { consent: consent({ opted_out_at: "2026-12-05T00:00:00Z" }) });
  assert.match(stopped.blocked ?? "", /berhenti|tidak dihubungi/i);
  assert.equal(stopped.next, null);
  const wrong = diagnose(c(withProfile("081200000001")), TODAY, { consent: consent({ opted_out_at: "2026-12-05T00:00:00Z", paused_reason: "Nomor salah" }) });
  assert.match(wrong.blocked ?? "", /nomor salah/i);
});

test("persetujuan BI Checking kedaluwarsa atau hampir habis", () => {
  const near = diagnose(c(withProfile("081200000001"), { bi_consent_expires: "2026-12-20T00:00:00Z" }), TODAY, { consent: consent() });
  assert.ok(keys(near).includes("persetujuan"));
  const ended = diagnose(c(withProfile("081200000001"), { bi_consent_expires: "2026-12-01T00:00:00Z" }), TODAY, { consent: consent() });
  assert.match(ended.gaps.find((g) => g.key === "persetujuan")!.detail ?? "", /berakhir/i);
  const fine = diagnose(c(withProfile("081200000001"), { bi_consent_expires: "2027-06-01T00:00:00Z" }), TODAY, { consent: consent() });
  assert.ok(!keys(fine).includes("persetujuan"));
});

test("SLIK lama ditawarkan pemeriksaan ulang hanya bila umurnya diketahui dan lewat batas", () => {
  const old = diagnose(c(withProfile("081200000001")), TODAY, { consent: consent(), slikAgeDays: 120 });
  assert.ok(keys(old).includes("slik"));
  assert.ok(!keys(diagnose(c(withProfile("081200000001")), TODAY, { consent: consent(), slikAgeDays: 30 })).includes("slik"));
  assert.ok(!keys(diagnose(c(withProfile("081200000001")), TODAY, { consent: consent() })).includes("slik"), "umur tidak diketahui: tidak ditebak");
});

test("profil dan dokumen kurang disebut berikut jumlahnya; urutan: nomor, persetujuan, profil, dokumen", () => {
  const d = diagnose(c(withProfile("081200000001"), { bi_consent_expires: "2026-12-20T00:00:00Z" }), TODAY, { consent: consent() });
  const order = keys(d);
  assert.ok(order.indexOf("persetujuan") < order.indexOf("profil"));
  assert.ok(order.indexOf("profil") < order.indexOf("dokumen"));
  assert.match(d.gaps.find((g) => g.key === "profil")!.detail ?? "", /\d+ isian/);
  assert.match(d.gaps.find((g) => g.key === "dokumen")!.detail ?? "", /rekening koran/i);
});

test("diagnosis dihitung ulang dari data: rekening koran yang sudah diunggah tidak ditanyakan lagi", () => {
  const before = diagnose(c(withProfile("081200000001")), TODAY, { consent: consent() });
  assert.match(before.gaps.find((g) => g.key === "dokumen")!.detail ?? "", /rekening koran/i);
  let s = withProfile("081200000001");
  for (const month of ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"])
    s = transition(s, { action: "financial-document-save", data: { kind: "statement", owner: "borrower", month, periods: [month], path: "x/" + month, name: month + ".pdf", metadata: {} } }, "admin", "organization_admin", "2026-12-10T05:00:00Z", "e" + month);
  const after = diagnose(c(s), TODAY, { consent: consent() });
  assert.ok(!/rekening koran/i.test(after.gaps.find((g) => g.key === "dokumen")?.detail ?? ""), after.gaps.map((g) => g.detail).join("|"));
});

test("program draf tanpa surat: langkah berikutnya membuat SP; surat menunggu tanda tangan: menunggu nasabah", () => {
  const s: any = withProfile("081200000001");
  s.programs = [{ id: "p1", kind: "sto", status: "draft", created_at: "2026-12-01T00:00:00Z", terms: { facilities: [] }, schedule: [], version: "1" }];
  const draft = diagnose(c(s), TODAY, { consent: consent() });
  assert.ok(keys(draft).includes("surat"));
  s.declarations = [{ id: "d1", type: "sto", program: "p1", status: "awaiting_signature", fields: {}, history: [], created_at: "", template: { title: "SP" } }];
  const waiting = diagnose(c(s), TODAY, { consent: consent() });
  assert.equal(waiting.gaps.find((g) => g.key === "surat")!.detail, "SP menunggu tanda tangan nasabah");
});

test("program berjalan: langkah berikutnya mengikuti jadwal (pembayaran), dan tahap ikut dilaporkan", () => {
  const s: any = withProfile("081200000001");
  s.programs = [{ id: "p1", kind: "saving", status: "active", created_at: "2026-10-01T00:00:00Z", terms: { price: 500_000_000, target: 20_000_000, calculation: { fee: 0, initial: 0 } }, schedule: [{ month: 1, due: "2026-12-18", saving: 10_000_000, fee: 0, debt: 0, total: 10_000_000 }] }];
  const d = diagnose(c(s), TODAY, { consent: consent() });
  assert.equal(d.stage, "berjalan");
  assert.match(d.next!.action, /pembayaran berikutnya/i);
});
