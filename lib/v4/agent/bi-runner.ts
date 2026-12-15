// Pelaksana SkorPintar nyata untuk agen: memakai runIntake yang sama dengan route admin (pagar token, idempotensi, audit),
// atas nama akun agen (WA_AGENT_USER_ID). Tidak dipakai di tes; tes memakai BiRunner tiruan.
import { encrypt } from "@/lib/v2/crypto";
import { findDuplicateLead } from "@/lib/v2/duplicate-lead";
import { ensureDraft, refresh, runIntake } from "@/lib/v2/intake";
import { HttpError, audit, connector, insert, latestSnapshot, lead, snapshot, update, type Context } from "@/lib/v2/server";
import { ProviderError } from "@/lib/v2/skorpintar";
import type { BiRunner } from "../companion/bi-flow";
import { demoCreditsSnapshot } from "./demo-slik";
import { readKtpLocal } from "./ktp-local";

/** Sama dengan wizard: NIK yang sudah dipakai lead lain ditolak SkorPintar (400/409/422). Konflik operasi yang sedang berjalan bukan NIK ganda. */
const nikUsed = (e: unknown) => {
  const m = e instanceof Error ? e.message : String(e);
  return /(400)|(409)|(422)|sudah|already|digunakan|terdaftar|duplicate|exist/i.test(m) && !/sedang berjalan|rekonsiliasi/i.test(m);
};
const DAY = 86_400_000;

const LOCAL_RUN = "local-ktp-";
const PLACEHOLDER_NAME = /^(draf|draft|prospek\b)/i;

/**
 * `fallback` (hanya organisasi demo portal): bila SkorPintar error saat unggah/OCR KTP, KTP dibaca Tesseract lokal;
 * bila BI Checking gagal atau KTP dibaca lokal, hasilnya contoh (demo-slik.ts, ditandai demo_fallback). Tanpa biaya token.
 */
export function createBiRunner(db: unknown, org: string, userId: string, role = "organization_admin", opts: { fallback?: boolean } = {}): BiRunner {
  const c = { db, org, user: userId, role } as unknown as Context;
  const fallback = !!opts.fallback;
  const localReading = async (leadId: string) => {
    const v = (await latestSnapshot(c, leadId, "ktp-local"))?.value as { cleared?: boolean; name?: string | null; dob?: string | null; nik?: string | null } | undefined;
    return v && !v.cleared ? v : null;
  };
  /** KTP dibaca lokal: simpan sebagai "ocr" (nama dan tanggal lahir dipakai PDF/layar detail) dan "ktp-local" (penanda jalur lokal). */
  const localUpload = async (leadId: string, path: string, key: string) => {
    const dl = await (db as { storage: { from: (b: string) => { download: (p: string) => Promise<{ data: Blob | null; error: unknown }> } } }).storage.from("lead-documents").download(path);
    if (dl.error || !dl.data) throw new HttpError(500, "KTP gagal dibaca.");
    const r = await readKtpLocal(new Uint8Array(await dl.data.arrayBuffer()));
    const runId = `${LOCAL_RUN}${key.slice(0, 8)}`;
    if (r.name && r.dob && r.nik) {
      await snapshot(c, leadId, "ktp-local", { name: r.name, dob: r.dob, nik: r.nik, run_id: runId });
      await snapshot(c, leadId, "ocr", [{ id: runId, scope: "borrower", extracted_fields: { full_name: r.name, date_of_birth: r.dob, nik: r.nik } }]);
    }
    return { runId: r.name && r.dob && r.nik ? runId : "", name: r.name, dob: r.dob, nik4: r.nik ? r.nik.slice(-4) : null };
  };
  /** Hasil BI Checking contoh; nama lead pengganti sudah diganti nama KTP saat konfirmasi. */
  const demoCheck = async (leadId: string) => {
    await snapshot(c, leadId, "credits-borrower", demoCreditsSnapshot());
    try { await update(c, "leads", leadId, { last_checked_at: new Date().toISOString(), journey_status: "bi_completed" }); } catch { /* tampilan saja */ }
    await audit(c, "agent:bi-check:demo-fallback", leadId);
    return { status: "ok" as const };
  };
  const ctx = async (leadId: string) => {
    const l = await lead(c, leadId);
    if (!l.external_id) throw new HttpError(422, "Nasabah belum terhubung ke SkorPintar (buat draf lead dulu).");
    return { l, api: await connector(c) };
  };
  /** Sinkronisasi dari SkorPintar menimpa nama lead dengan "Draft" (nama bawaan draf). Nama prospek dari WhatsApp dikembalikan. */
  const keepName = async (leadId: string, name: string) => {
    try {
      if (name && (await lead(c, leadId)).name !== name) await update(c, "leads", leadId, { name });
    } catch { /* nama hanya tampilan; jangan menggagalkan pemeriksaan */ }
  };
  /** Cek ulang di lead lama (NIK ganda). Hasil segar milik lead lama dipakai ulang tanpa biaya; hasilnya disalin ke prospek. */
  const checkOnExisting = async (prospectId: string, existingId: string, o: { recheck: boolean; key: string }) => {
    try {
      const { l, api } = await ctx(existingId);
      const recent = await (db as { from: (t: string) => any }).from("bi_check_runs").select("status,created_at").eq("organization_id", org).eq("lead_id", existingId).in("status", ["succeeded", "processing", "uncertain"]).gte("created_at", new Date(Date.now() - 28 * DAY).toISOString());
      if (recent.error) throw new Error("Riwayat BI Checking gagal dibaca.");
      if ((recent.data ?? []).some((r: { status: string }) => r.status !== "succeeded")) return { status: "uncertain" as const, message: "BI Checking di nasabah lama belum pasti hasilnya; rekonsiliasi dulu." };
      let credits = (recent.data ?? []).length ? (await latestSnapshot(c, existingId, "credits-borrower"))?.value : null;
      if (!credits) {
        // Persetujuan prospek (pemberitahuan + KTP) berlaku juga untuk nasabah yang sama di lead lama.
        const { data: own } = await (db as { from: (t: string) => any }).from("customer_consents").select("expires_at").eq("organization_id", org).eq("lead_id", prospectId).eq("subject_type", "borrower").eq("credit_check", true).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (!own) throw new HttpError(422, "Persetujuan nasabah yang masih berlaku wajib tersedia.");
        const snap = await snapshot(c, existingId, "consent-ktp-notice", { via_lead: prospectId, reason: "NIK sama dengan prospek WhatsApp" });
        await insert(c, "customer_consents", { lead_id: existingId, subject_type: "borrower", version: "ktp-notice-v1", method: "ktp_after_notice", identity_cipher: encrypt({ agent: userId }), evidence_path: `attestation:${snap.id}`, data_processing: true, credit_check: true, operator_id: userId, expires_at: own.expires_at });
        await runIntake(c, existingId, l, "bi-check", "borrower", { authorized_paid_check: true, authorize_recheck: true, request_key: o.key }, api);
        credits = await api.credits(l.external_id!, "borrower");
        await snapshot(c, existingId, "credits-borrower", credits);
      }
      await snapshot(c, prospectId, "credits-borrower", credits);
      await audit(c, "agent:bi-check:nik-ganda", prospectId);
      return { status: "ok" as const };
    } catch (e) {
      const uncertain = e instanceof ProviderError ? e.uncertain : e instanceof HttpError ? e.status >= 500 || e.status === 409 : true;
      return { status: uncertain ? ("uncertain" as const) : ("failed" as const), message: e instanceof Error ? e.message.slice(0, 160) : "galat" };
    }
  };
  return {
    async upload(leadId, path, key) {
      const viaProvider = async () => {
        // Prospek dari WhatsApp baru punya lead lokal: draf SkorPintar (gratis) dibuat saat KTP pertama diterima.
        await ensureDraft(c, leadId, await connector(c));
        const { l, api } = await ctx(leadId);
        await runIntake(c, leadId, l, "upload-ktp", "borrower", { path, request_key: key }, api);
        await keepName(leadId, l.name);
        const runs = (await api.ocrRuns(l.external_id!)).data.ocr_runs as { id: string; scope?: string; extracted_fields?: Record<string, unknown> }[];
        const run = runs.filter((r) => ["borrower", "ktp"].includes(r.scope ?? "")).at(-1);
        const f = run?.extracted_fields ?? {};
        const nik = String(f.nik ?? "");
        return { runId: run?.id ?? "", name: (f.full_name ?? f.name ?? f.nama ?? null) as string | null, dob: (f.date_of_birth ?? f.tanggal_lahir ?? null) as string | null, nik4: nik.length >= 4 ? nik.slice(-4) : null };
      };
      if (!fallback) return viaProvider();
      let real: Awaited<ReturnType<typeof viaProvider>> | null = null;
      try { real = await viaProvider(); } catch (e) { console.error("[skorpintar] unggah KTP gagal, memakai OCR lokal:", e instanceof Error ? e.message.slice(0, 120) : "galat"); }
      if (real?.runId && real.name && real.dob && real.nik4) {
        if (await latestSnapshot(c, leadId, "ktp-local")) await snapshot(c, leadId, "ktp-local", { cleared: true });
        return real;
      }
      const local = await localUpload(leadId, path, key);
      // Bacaan lokal tidak lengkap dan penyedia juga kosong: kembalikan yang ada supaya nasabah diminta kirim ulang.
      return local.runId ? local : real ?? local;
    },
    async confirm(leadId, runId, key) {
      if (runId.startsWith(LOCAL_RUN)) {
        // KTP dibaca lokal: tidak ada OCR run di SkorPintar. Nama lead pengganti diganti nama KTP yang dikonfirmasi nasabah.
        const local = await localReading(leadId);
        const l = await lead(c, leadId);
        if (local?.name && PLACEHOLDER_NAME.test(String(l.name ?? "").trim())) await update(c, "leads", leadId, { name: local.name.slice(0, 120) });
        return;
      }
      const { l, api } = await ctx(leadId);
      try {
        await runIntake(c, leadId, l, "ocr-confirm", "borrower", { ocr_run_id: runId, corrections: {}, request_key: key }, api);
      } catch (e) {
        if (!nikUsed(e)) throw e;
        // Seperti wizard: NIK sudah dipakai lead lain -> lanjutkan di lead lama sebagai cek ulang (dicatat di prospek).
        // Bila tidak ada lead lama, NIK sudah terkonfirmasi untuk lead ini di SkorPintar: sinkronkan status lalu lanjut.
        const existing = await findDuplicateLead(c, leadId, l);
        if (existing && existing !== leadId) await snapshot(c, leadId, "duplicate-lead", { lead_id: existing });
        else await refresh(c, leadId).catch(() => null);
      }
      // Nama lead pengganti sementara ("Prospek ····1234") diganti nama di KTP yang sudah dikonfirmasi nasabah sendiri.
      if (!/^Prospek ····/.test(l.name)) await keepName(leadId, l.name);
      if (/^Prospek ····/.test(l.name)) {
        const run = ((await api.ocrRuns(l.external_id!)).data.ocr_runs as { id: string; extracted_fields?: Record<string, unknown> }[]).find((r) => r.id === runId);
        const name = String(run?.extracted_fields?.full_name ?? run?.extracted_fields?.name ?? run?.extracted_fields?.nama ?? "").trim();
        if (name) await update(c, "leads", leadId, { name: name.slice(0, 120) });
      }
    },
    async check(leadId, o) {
      if (fallback && (await localReading(leadId))) return demoCheck(leadId);
      const { l, api } = await ctx(leadId);
      const dup = (await latestSnapshot(c, leadId, "duplicate-lead"))?.value as { lead_id?: string } | undefined;
      if (dup?.lead_id) return checkOnExisting(leadId, dup.lead_id, o);
      try {
        await runIntake(c, leadId, l, "bi-check", "borrower", { authorized_paid_check: true, authorize_recheck: o.recheck, request_key: o.key }, api);
        // Sama dengan "fetch-results" di route admin: hasil kredit disimpan sebagai snapshot untuk perbandingan SLIK.
        const credits = await api.credits(l.external_id!, "borrower");
        await snapshot(c, leadId, "credits-borrower", credits);
        await audit(c, "agent:bi-check", leadId);
        return { status: "ok" as const };
      } catch (e) {
        if (fallback) { console.error("[skorpintar] BI Checking gagal, memakai hasil contoh:", e instanceof Error ? e.message.slice(0, 120) : "galat"); return demoCheck(leadId); }
        const uncertain = e instanceof ProviderError ? e.uncertain : e instanceof HttpError ? e.status >= 500 || e.status === 409 : true;
        return { status: uncertain ? ("uncertain" as const) : ("failed" as const), message: e instanceof Error ? e.message.slice(0, 160) : "galat" };
      }
    },
    async runs(sinceIso) {
      const { data, error } = await (db as { from: (t: string) => any }).from("bi_check_runs").select("lead_id,status,created_at").eq("organization_id", org).gte("created_at", sinceIso);
      if (error) throw new Error("Riwayat BI Checking gagal dibaca.");
      return (data ?? []) as { lead_id: string; status: string; created_at: string }[];
    },
    async recordConsent(leadId, evidence, expiresAt) {
      const snap = await snapshot(c, leadId, "consent-ktp-notice", evidence);
      await insert(c, "customer_consents", {
        lead_id: leadId,
        subject_type: "borrower",
        version: "ktp-notice-v1",
        method: "ktp_after_notice",
        identity_cipher: encrypt({ agent: userId }),
        evidence_path: `attestation:${snap.id}`,
        data_processing: true,
        credit_check: true,
        operator_id: userId,
        expires_at: expiresAt,
      });
    },
  };
}
