// Langkah intake SkorPintar (upload KTP, OCR, BI Checking berbayar, finalisasi) yang dipakai route admin DAN agen pendamping.
// Dipindahkan apa adanya dari app/api/v2/route.ts supaya pagar token, idempotensi, otorisasi ulang, dan audit hanya ada di satu tempat.
import { createHash } from "node:crypto";
import { z } from "zod";
import { encrypt, decrypt } from "@/lib/v2/crypto";
import { ProviderError } from "@/lib/v2/skorpintar";
import { isCheckPackage, packageTokens, tokenErrorMessage, validatePackageFields } from "@/lib/v4/check-packages";
import { HttpError, audit, connector, consent, evidence, insert, lead, snapshot, update, type Context } from "@/lib/v2/server";

export async function tokenAccount(c: Context) {
  const { data, error } = await c.db
    .from("token_accounts")
    .select("label,quota")
    .eq("organization_id", c.org)
    .maybeSingle();
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code || "")) return null;
    throw new HttpError(503, "Akun token gagal dimuat.");
  }
  return data as { label: string; quota: number } | null;
}
export function readPackageFields(cipher: unknown): Record<string, unknown> {
  if (typeof cipher !== "string" || !cipher) return {};
  try {
    const v = decrypt(cipher);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
export function tokenFailure(error: { message?: string } | null): never {
  const msg = tokenErrorMessage(error?.message || "");
  throw new HttpError(msg?.startsWith("Saldo") ? 402 : msg ? 409 : 500, msg || "Potongan token gagal. Tidak ada token yang terpotong.");
}
export async function operation(
  c: Context,
  id: string,
  kind: string,
  key: string,
  fn: () => Promise<unknown>,
) {
  const resource = `${id}:${kind}`;
  const existing = await c.db
    .from("integration_operations")
    .select("*")
    .eq("organization_id", c.org)
    .eq("request_key", key)
    .maybeSingle();
  if (existing.data) {
    if (existing.data.lead_id !== id || existing.data.operation !== kind)
      throw new HttpError(
        409,
        "Kunci permintaan telah dipakai untuk operasi lain.",
      );
    if (existing.data.status === "succeeded")
      return decrypt(existing.data.response_cipher);
    if (existing.data.status !== "failed")
      throw new HttpError(
        409,
        "Permintaan sudah diproses atau hasilnya belum pasti. Rekonsiliasi sebelum pengulangan.",
      );
  }
  const claim =
    existing.data?.status === "failed"
      ? c.db
          .from("integration_operations")
          .update({ status: "running", error_code: null })
          .eq("id", existing.data.id)
          .eq("organization_id", c.org)
          .eq("status", "failed")
      : c.db.from("integration_operations").insert({
          organization_id: c.org,
          lead_id: id,
          operation: kind,
          resource_key: resource,
          request_key: key,
          operator_id: c.user,
        });
  const { data: job, error } = await claim.select().single();
  if (error)
    throw new HttpError(
      409,
      "Operasi yang sama sedang berjalan atau membutuhkan rekonsiliasi.",
    );
  try {
    const result = await fn();
    await update(c, "integration_operations", job.id, {
      status: "succeeded",
      response_cipher: encrypt(result),
    });
    return result;
  } catch (e) {
    await update(c, "integration_operations", job.id, {
      status:
        e instanceof ProviderError
          ? e.uncertain
            ? "uncertain"
            : "failed"
          : e instanceof HttpError && e.status < 500
            ? "failed"
            : "uncertain",
      error_code:
        e instanceof ProviderError ? `HTTP_${e.status}` : "OPERATION_FAILED",
    });
    throw e;
  }
}
export async function refresh(c: Context, id: string) {
  const l = await lead(c, id);
  if (!l.external_id)
    throw new HttpError(422, "Draft belum memiliki mapping SkorPintar.");
  const api = await connector(c);
  const r = await api.detail(l.external_id);
  if (r.data.lead.lead_id !== l.external_id)
    throw new HttpError(502, "Respons lead tidak sesuai.");
  await snapshot(c, id, "detail", r.data.lead);
  await update(c, "leads", id, {
    intake_status: r.data.lead.lifecycle_status || l.intake_status,
    next_action: r.data.lead.pipeline?.next_action ?? null,
    ...(r.data.lead.borrower_name ? { name: r.data.lead.borrower_name } : {}),
    ...(r.data.lead.sales_name
      ? { assigned_sales: r.data.lead.sales_name }
      : {}),
  });
  return r.data.lead;
}
export async function rows(c: Context, table: string, id: string) {
  const { data, error } = await c.db
    .from(table)
    .select("*")
    .eq("organization_id", c.org)
    .eq("lead_id", id)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Data pendukung gagal dimuat.");
  return data || [];
}

type Api = Awaited<ReturnType<typeof connector>>;
export async function runIntake(c: Context, id: string, l: Awaited<ReturnType<typeof lead>>, action: string, party: z.infer<typeof import("@/lib/v2/contracts").partySchema>, b: any, api: Api) {
  // Persetujuan wajib berlaku untuk setiap langkah yang menyentuh data kredit: pagar ini ikut berpindah ke semua pemanggil.
  if (["upload-ktp", "ocr-retry", "ocr-confirm", "bi-check"].includes(action)) await consent(c, id, party);
      const key = z.uuid().parse(b.request_key);
      // Langkah 8 "Jalankan dan potong N token": potong token paket SEKALI sebelum BI Checking debitur.
      // Gagal pasti -> token dikembalikan otomatis (refund di buku besar). Hasil belum pasti -> tidak dikembalikan, perlu rekonsiliasi.
      if (action === "bi-check" && party === "borrower" && isCheckPackage(l.check_package) && (await tokenAccount(c))) {
        const { data: already, error: ce } = await c.db.rpc("token_lead_charged", { p_org: c.org, p_lead: id });
        if (ce) throw new HttpError(503, "Status token lead gagal dibaca.");
        if (!already) {
          const fields = validatePackageFields(l.check_package, readPackageFields(l.package_fields_cipher));
          if (!fields.complete)
            throw new HttpError(422, "Isian paket belum lengkap: " + Object.values(fields.errors).join(" "));
          const { data: charged, error } = await c.db.rpc("token_charge_lead", {
            p_org: c.org,
            p_actor: c.user,
            p_request: z.uuid().parse(b.charge_request_key ?? key),
            p_lead: id,
            p_package: l.check_package,
            p_cost: packageTokens(l.check_package), // harga dari katalog server
          });
          if (error || !charged) tokenFailure(error);
          await audit(c, `token:package:${l.check_package}:${packageTokens(l.check_package)}`, id);
        }
      }
      const refundOnFailure = async (e: unknown) => {
        if (!(action === "bi-check" && party === "borrower" && isCheckPackage(l.check_package))) return;
        // 409 = operasi yang sama sedang berjalan atau perlu rekonsiliasi: jangan kembalikan token.
        const definite = (e instanceof ProviderError && !e.uncertain) || (e instanceof HttpError && e.status < 500 && e.status !== 409);
        if (!definite) return;
        const { data: refunded } = await c.db.rpc("token_refund_lead", {
          p_org: c.org,
          p_lead: id,
          p_note: "Pemeriksaan gagal: " + (e instanceof Error ? e.message : "galat").slice(0, 150),
        });
        if (refunded) await audit(c, `token:refund:${refunded}`, id);
      };
      if (action === "bi-check")
        try {
          return await operation(c, id, `${action}:${party}`, key, () => intakeStep());
        } catch (e) {
          await refundOnFailure(e);
          throw e;
        }
      return await operation(c, id, `${action}:${party}`, key, () => intakeStep());
      async function intakeStep() {
        {
          let result: unknown;
          if (action === "upload-ktp") {
            const path = z.string().parse(b.path);
            await evidence(c, id, path);
            const { data: doc } = await c.db
              .from("v2_documents")
              .select("*")
              .eq("organization_id", c.org)
              .eq("path", path)
              .single();
            if (
              !doc ||
              !["image/jpeg", "image/png", "image/webp"].includes(doc.mime) ||
              doc.size > 5 * 1024 * 1024
            )
              throw new HttpError(
                422,
                "KTP harus JPG, PNG, atau WEBP maksimal 5 MB.",
              );
            const { data: blob, error } = await c.db.storage
              .from("lead-documents")
              .download(path);
            if (error || !blob) throw new HttpError(500, "KTP gagal dibaca.");
            result = await api.upload(
              l.external_id,
              new File([blob], doc.name, { type: doc.mime }),
              party,
            );
          }
          if (action === "ocr-retry")
            result = await api.retryOcr(l.external_id, party);
          if (action === "ocr-confirm") {
            const run = z.string().parse(b.ocr_run_id);
            const history = await api.ocrRuns(l.external_id);
            const found = history.data.ocr_runs.find((r) => r.id === run);
            const scopes =
              party === "borrower"
                ? ["borrower", "ktp"]
                : ["co_borrower", "ktp_pasangan"];
            if (!found || !found.scope || !scopes.includes(found.scope))
              throw new HttpError(
                422,
                "OCR run bukan milik pihak yang dipilih.",
              );
            const corrections = z
              .record(z.string(), z.unknown())
              .parse(b.corrections || {});
            const original = (await api.detail(l.external_id)).data.lead;
            const reviewAudit = await insert(c, "ocr_audit_logs", {
              lead_id: id,
              status: "review_submitted",
              data: {
                run_id: run,
                party,
                operator_id: c.user,
                corrections_cipher: encrypt(corrections),
                original_cipher: encrypt(
                  (party === "borrower"
                    ? original.id_card_extract
                    : original.spouse_id_card_extract) ?? null,
                ),
              },
            });
            const confirmedRemote = (d: any) =>
              Boolean(
                d?.confirmed_ocr ||
                  d?.confirmed_ocr_run_id ||
                  ["ocr_confirmed", "bi_completed", "published"].includes(d?.lifecycle_status || ""),
              );
            try {
              result = await api.confirm(l.external_id, run, corrections);
            } catch (e) {
              // SkorPintar menolak (400) bila OCR lead ini sudah terkonfirmasi (klik ganda, percobaan sebelumnya, atau langsung di sana).
              // Cek status terbaru: bila sudah terkonfirmasi, lanjutkan seperti berhasil; bila belum, teruskan galat aslinya.
              const now = party === "borrower" ? (await api.detail(l.external_id).catch(() => null))?.data.lead : null;
              if (!(e instanceof ProviderError) || e.status !== 400 || !confirmedRemote(now)) throw e;
              result = { success: true, already_confirmed: true } as typeof result;
            }
            await update(c, "ocr_audit_logs", reviewAudit.id, {
              status: "confirmed",
            });
          }
          if (action === "bi-check") {
            z.literal(true).parse(b.authorized_paid_check);
            const remote = (await api.detail(l.external_id)).data.lead;
            const confirmed =
              party === "borrower"
                ? remote.confirmed_ocr ||
                  remote.confirmed_ocr_run_id ||
                  ["ocr_confirmed", "bi_completed", "published"].includes(
                    remote.lifecycle_status || "",
                  )
                : remote.spouse_id_card_extract;
            if (!confirmed)
              throw new HttpError(
                422,
                "OCR pihak ini harus dikonfirmasi terlebih dahulu.",
              );
            const previous = await rows(c, "bi_check_runs", id);
            if (
              previous.some(
                (r) => r.status === "succeeded" && r.data.party === party,
              ) &&
              b.authorize_recheck !== true
            )
              throw new HttpError(
                422,
                "Pemeriksaan ulang memerlukan otorisasi eksplisit.",
              );
            const profile = await api.profile();
            const tokens = z
              .object({
                project_bi_tokens: z.array(
                  z.object({
                    project_id: z.string(),
                    total_remaining_tokens: z.number(),
                    periods: z.array(
                      z.object({
                        remaining_tokens: z.number(),
                        expires_at: z.string().nullable().optional(),
                      }),
                    ),
                  }),
                ),
              })
              .parse(profile.data);
            const balance = tokens.project_bi_tokens.find(
              (t) => t.project_id === l.project_id,
            );
            if (
              !balance ||
              balance.total_remaining_tokens <= 0 ||
              !balance.periods.some(
                (p) =>
                  p.remaining_tokens > 0 &&
                  (!p.expires_at || Date.parse(p.expires_at) > Date.now()),
              )
            )
              throw new HttpError(
                422,
                "Saldo token aktif proyek tidak mencukupi.",
              );
            const run = await insert(c, "bi_check_runs", {
              lead_id: id,
              status: "processing",
              data: {
                party,
                operator_id: c.user,
                authorized_at: new Date().toISOString(),
              },
            });
            try {
              result = await api.check(l.external_id, party);
              await snapshot(c, id, `bi-${party}`, result);
              await update(c, "bi_check_runs", run.id, { status: "succeeded" });
              await update(c, "leads", id, {
                last_checked_at: new Date().toISOString(),
                journey_status: "bi_completed",
              });
            } catch (e) {
              await update(c, "bi_check_runs", run.id, {
                status:
                  e instanceof ProviderError && e.uncertain
                    ? "uncertain"
                    : "failed",
              });
              throw e;
            }
          }
          if (action === "finalize") {
            if (isCheckPackage(l.check_package)) {
              const check = validatePackageFields(l.check_package, readPackageFields(l.package_fields_cipher));
              if (!check.complete)
                throw new HttpError(422, "Isian paket belum lengkap: " + Object.values(check.errors).join(" "));
            }
            const remote = (await api.detail(l.external_id)).data.lead;
            const localBI = (await rows(c, "bi_check_runs", id)).some(
              (r) => r.status === "succeeded" && r.data.party === "borrower",
            );
            if (
              !["bi_completed", "published"].includes(
                remote.lifecycle_status || "",
              ) ||
              (remote.lifecycle_status === "published" && !localBI)
            )
              throw new HttpError(
                422,
                "BI Checking harus terkonfirmasi selesai. Status published saja bukan bukti pemeriksaan kredit.",
              );
            const fields = z
              .object({
                phone: z.string().max(40).optional(),
                email: z.email().optional(),
                sales_name: z.string().max(150).optional(),
              })
              .parse(b.lead_fields || {});
            if (remote.lifecycle_status !== "published")
              await api.updateLead(l.external_id, fields);
            result =
              remote.lifecycle_status === "published"
                ? { data: { lead: remote } }
                : await api.finalize(l.external_id);
            const { error } = await c.db.rpc("v2_finalize_lead", {
              p_org: c.org,
              p_lead: id,
            });
            if (error)
              throw new HttpError(
                500,
                "Provider selesai; sinkronisasi lokal perlu dicoba ulang melalui Finalisasi.",
              );
          }
          await refresh(c, id);
          await audit(c, `intake:${action}:${party}`, id);
          return { result, lead_id: id };
        }
      }
}

/** Kunci permintaan tetap per lead (bentuk UUID) supaya pembuatan draf prospek aman diulang tanpa membuat draf ganda. */
export function draftKey(leadId: string) {
  const h = createHash("sha256").update(`prospect-draft:${leadId}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Membuat draf SkorPintar untuk lead lokal yang belum punya `external_id` (prospek dari WhatsApp). Gratis; token baru dipotong saat BI Checking.
 * Sama dengan "create-draft" di route v2 kecuali lead-nya sudah ada. Idempoten lewat draftKey. Mengembalikan lead yang sudah terhubung.
 */
export async function ensureDraft(c: Context, leadId: string, api: Api) {
  const l = await lead(c, leadId);
  if (l.external_id) return l;
  const profile = await api.profile();
  const p = z.object({ company_id: z.string(), project_ids: z.array(z.string()) }).parse(profile.data);
  if (p.company_id !== l.company_id || !p.project_ids.includes(l.project_id)) throw new HttpError(403, "Proyek atau perusahaan prospek tidak termasuk akses koneksi SkorPintar.");
  await operation(c, leadId, "create-draft", draftKey(leadId), async () => {
    const r = await api.draft(l.project_id, l.company_id);
    await snapshot(c, leadId, "detail", r.data.lead);
    await update(c, "leads", leadId, { external_id: r.data.lead.lead_id, intake_status: r.data.lead.lifecycle_status || "draft", next_action: r.data.lead.pipeline?.next_action || null });
    return { id: leadId };
  });
  return lead(c, leadId);
}
