// Pelaksana SkorPintar nyata untuk agen: memakai runIntake yang sama dengan route admin (pagar token, idempotensi, audit),
// atas nama akun agen (WA_AGENT_USER_ID). Tidak dipakai di tes; tes memakai BiRunner tiruan.
import { encrypt } from "@/lib/v2/crypto";
import { ensureDraft, runIntake } from "@/lib/v2/intake";
import { HttpError, audit, connector, insert, lead, snapshot, update, type Context } from "@/lib/v2/server";
import { ProviderError } from "@/lib/v2/skorpintar";
import type { BiRunner } from "../companion/bi-flow";

export function createBiRunner(db: unknown, org: string, userId: string, role = "organization_admin"): BiRunner {
  const c = { db, org, user: userId, role } as unknown as Context;
  const ctx = async (leadId: string) => {
    const l = await lead(c, leadId);
    if (!l.external_id) throw new HttpError(422, "Nasabah belum terhubung ke SkorPintar (buat draf lead dulu).");
    return { l, api: await connector(c) };
  };
  return {
    async upload(leadId, path, key) {
      // Prospek dari WhatsApp baru punya lead lokal: draf SkorPintar (gratis) dibuat saat KTP pertama diterima.
      await ensureDraft(c, leadId, await connector(c));
      const { l, api } = await ctx(leadId);
      await runIntake(c, leadId, l, "upload-ktp", "borrower", { path, request_key: key }, api);
      const runs = (await api.ocrRuns(l.external_id!)).data.ocr_runs as { id: string; scope?: string; extracted_fields?: Record<string, unknown> }[];
      const run = runs.filter((r) => ["borrower", "ktp"].includes(r.scope ?? "")).at(-1);
      const f = run?.extracted_fields ?? {};
      const nik = String(f.nik ?? "");
      return { runId: run?.id ?? "", name: (f.full_name ?? f.name ?? f.nama ?? null) as string | null, dob: (f.date_of_birth ?? f.tanggal_lahir ?? null) as string | null, nik4: nik.length >= 4 ? nik.slice(-4) : null };
    },
    async confirm(leadId, runId, key) {
      const { l, api } = await ctx(leadId);
      await runIntake(c, leadId, l, "ocr-confirm", "borrower", { ocr_run_id: runId, corrections: {}, request_key: key }, api);
      // Nama lead pengganti sementara ("Prospek ····1234") diganti nama di KTP yang sudah dikonfirmasi nasabah sendiri.
      if (/^Prospek ····/.test(l.name)) {
        const run = ((await api.ocrRuns(l.external_id!)).data.ocr_runs as { id: string; extracted_fields?: Record<string, unknown> }[]).find((r) => r.id === runId);
        const name = String(run?.extracted_fields?.full_name ?? run?.extracted_fields?.name ?? run?.extracted_fields?.nama ?? "").trim();
        if (name) await update(c, "leads", leadId, { name: name.slice(0, 120) });
      }
    },
    async check(leadId, o) {
      const { l, api } = await ctx(leadId);
      try {
        await runIntake(c, leadId, l, "bi-check", "borrower", { authorized_paid_check: true, authorize_recheck: o.recheck, request_key: o.key }, api);
        // Sama dengan "fetch-results" di route admin: hasil kredit disimpan sebagai snapshot untuk perbandingan SLIK.
        const credits = await api.credits(l.external_id!, "borrower");
        await snapshot(c, leadId, "credits-borrower", credits);
        await audit(c, "agent:bi-check", leadId);
        return { status: "ok" as const };
      } catch (e) {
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
