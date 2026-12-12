import type {TokenSource} from "./skorpintar-auth";
import {
  creditsEnvelope,
  leadEnvelope,
  ocrEnvelope,
  envelope,
  Party,
} from "./contracts";
export class ProviderError extends Error {
  constructor(
    public status: number,
    public uncertain: boolean = false,
    public detail: string = "",
  ) {
    super(
      uncertain
        ? "Hasil permintaan belum pasti. Rekonsiliasi sebelum mencoba lagi."
        : `SkorPintar menolak permintaan (${status})${detail ? ": " + detail : ""}.`,
    );
  }
}
/** Alasan penolakan dari penyedia (field message/error/detail), dipotong dan tanpa angka panjang seperti NIK/nomor. */
async function providerDetail(response: Response): Promise<string> {
  try {
    const text = (await response.text()).slice(0, 2000);
    let msg = "";
    try {
      const j: any = JSON.parse(text);
      const pick = (v: any): string => (typeof v === "string" ? v : Array.isArray(v) ? v.map(pick).filter(Boolean).join("; ") : v && typeof v === "object" ? pick(v.message ?? v.error ?? v.detail ?? v.errors) : "");
      msg = pick(j.message) || pick(j.error) || pick(j.detail) || pick(j.errors) || "";
      // Pesan umum ("... gagal") tidak menjelaskan sebab: sertakan kode dan rincian lain bila penyedia mengirimnya.
      const extra = [j.code, j.error_code, j.reason, j.data && typeof j.data === "object" ? JSON.stringify(j.data).slice(0, 160) : ""].filter((v) => typeof v === "string" && v).join(" | ");
      if (extra) msg += ` [${extra}]`;
    } catch {
      msg = "";
    }
    return msg.replace(/\d{9,}/g, "•••").replace(/\s+/g, " ").trim().slice(0, 220);
  } catch {
    return "";
  }
}
export class SkorPintar {
  constructor(
    private origin: string,
    private token: string | TokenSource,
    private transport: typeof fetch = fetch,
  ) {
    const url = new URL(origin);
    const allowed = (
      process.env.SKORPINTAR_ALLOWED_ORIGINS ||
      "https://api.beta.skorpintar.com"
    )
      .split(",")
      .map((v) => v.trim().replace(/\/$/, ""));
    if (!allowed.includes(url.origin))
      throw new Error(
        "Origin belum diizinkan pada SKORPINTAR_ALLOWED_ORIGINS di server.",
      );
    if (
      url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        process.env.ALLOW_INSECURE_SKORPINTAR === "true"
      )
    )
      throw new Error("Gunakan HTTPS untuk koneksi SkorPintar.");
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !["/", "/api/v1", "/api/v1/"].includes(url.pathname)
    )
      throw new Error(
        "Base URL harus berupa host atau berakhiran /api/v1 tanpa query.",
      );
    this.origin = url.origin;
  }
  async authDiagnostics(){return typeof this.token==='string'?{status:'manual_token',automatic_renewal:false}:this.token.diagnostics?.()}
  async request(path: string, method = "GET", body?: unknown, recovered = false): Promise<ReturnType<typeof envelope.parse>> {
    const token = typeof this.token === "string" ? this.token : await this.token.getValidAccessToken();
    let response: Response;
    try {
      response = await this.transport(
        this.origin.replace(/\/$/, "") + "/api/v1" + path,
        {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            ...(body && !(body instanceof FormData)
              ? { "Content-Type": "application/json" }
              : {}),
          },
          body:
            body instanceof FormData
              ? body
              : body === undefined
                ? undefined
                : JSON.stringify(body),
          signal: AbortSignal.timeout(90000),
          redirect: "error",
          cache: "no-store",
        },
      );
    } catch {
      throw new ProviderError(
        0,
        method !== "GET" || path.includes("ktp-detail"),
      );
    }
    if (response.status === 401 && recovered && typeof this.token !== 'string') await this.token.rejectAccessToken?.(token);
    if (response.status === 401 && !recovered && typeof this.token !== 'string') {
      await this.token.getValidAccessToken(token);
      if ((method === 'GET' || method === 'HEAD') && !path.includes('ktp-detail'))
        return this.request(path, method, body, true);
      // Mutations, including paid BI/OCR, are never replayed automatically.
    }
    if (!response.ok) {
      const uncertain = response.status >= 500 && (method !== "GET" || path.includes("ktp-detail"));
      const detail = uncertain ? "" : await providerDetail(response);
      // Log server: metode, jalur, status, alasan singkat dari penyedia. Tanpa token, tanpa isi permintaan.
      console.error("[skorpintar]", method, path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id"), response.status, detail || "(tanpa pesan)");
      throw new ProviderError(response.status, uncertain, detail);
    }
    try {
      const value = envelope.parse(await response.json());
      if (value.success === false) throw new ProviderError(response.status);
      return value;
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      throw new ProviderError(502, method !== "GET");
    }
  }
  draft(project_id: string, company_id: string) {
    return this.request("/leads", "POST", {
      intake: true,
      project_id,
      company_id,
    }).then((x) => leadEnvelope.parse(x));
  }
  detail(id: string) {
    return this.request(`/leads/${encodeURIComponent(id)}`).then((x) =>
      leadEnvelope.parse(x),
    );
  }
  profile() {
    return this.request("/users/me");
  }
  upload(id: string, file: File, party: Party) {
    const form = new FormData();
    form.set("file", file);
    if (party === "co_borrower") form.set("subject_type", party);
    return this.request(
      `/leads/${encodeURIComponent(id)}/upload-ktp`,
      "POST",
      form,
    );
  }
  ocrRuns(id: string) {
    return this.request(`/leads/${encodeURIComponent(id)}/ocr-runs`).then((x) =>
      ocrEnvelope.parse(x),
    );
  }
  retryOcr(id: string, party: Party) {
    return this.request(
      `/leads/${encodeURIComponent(id)}/ktp-detail?subject_type=${party}`,
    );
  }
  confirm(
    id: string,
    run: string,
    extractedFields: Record<string, unknown> = {},
  ) {
    return this.request(
      `/leads/${encodeURIComponent(id)}/ocr-runs/${encodeURIComponent(run)}/confirm`,
      "POST",
      Object.keys(extractedFields).length
        ? { extracted_fields: extractedFields }
        : {},
    );
  }
  updateLead(
    id: string,
    fields: { phone?: string; email?: string; sales_name?: string },
  ) {
    return this.request(`/leads/${encodeURIComponent(id)}`, "PUT", fields);
  }
  leadPage(page = 1, bi = false) {
    return this.request(
      bi
        ? `/leads/bi-checking?page=${page}&limit=10&sort_by=last_bi_checked_at&sort_order=desc`
        : `/leads?page=${page}&limit=10&include_drafts=false`,
    );
  }
  check(id: string, party: Party) {
    return this.request(
      `/leads/${encodeURIComponent(id)}/bi-checking`,
      "POST",
      party === "borrower" ? {} : { subject_type: party },
    );
  }
  finalize(id: string) {
    return this.request(
      `/leads/${encodeURIComponent(id)}/finalize`,
      "POST",
      {},
    ).then((x) => leadEnvelope.parse(x));
  }
  dbr(id: string) {
    return this.request(`/leads/${encodeURIComponent(id)}/dbr-simulation`);
  }
  async credits(id: string, party: Party) {
    const result: Record<string, unknown>[] = [];
    let expected: number | undefined;
    for (let page = 1; page <= 1000; page++) {
      const r = creditsEnvelope.parse(
        await this.request(
          `/leads/${encodeURIComponent(id)}/credits?limit=100&page=${page}&subject_type=${party}`,
        ),
      );
      if (r.data.lead_id !== id)
        throw new Error("Lead pada respons kredit tidak sesuai.");
      if (expected !== undefined && expected !== r.pagination.total)
        throw new Error(
          "Data berubah saat pagination; ulangi sinkronisasi baca-saja.",
        );
      expected = r.pagination.total;
      result.push(...r.data.credits);
      if (result.length === expected)
        return {
          credits: result,
          total: expected,
          bi_check_run_id: r.data.bi_check_run_id,
          visible_summary: r.data.visible_summary,
          all_summary: r.data.all_summary,
          merged_summary: r.data.merged_summary,
        };
      if (result.length > expected || !r.data.credits.length)
        throw new Error("Pagination kredit tidak konsisten.");
    }
    throw new Error(
      "Pagination melampaui batas aman; hasil tidak disimpan sebagian.",
    );
  }
  async leads() {
    const result: Record<string, unknown>[] = [];
    for (let page = 1; page <= 1000; page++) {
      const r = await this.request(
        `/leads?page=${page}&limit=100&include_drafts=true`,
      );
      if (!Array.isArray(r.data))
        throw new Error("Format daftar lead tidak sesuai kontrak.");
      result.push(...r.data);
      if (r.pagination) {
        if (result.length >= r.pagination.total) return result;
        if (!r.data.length) throw new Error("Pagination lead tidak konsisten.");
      } else
        throw new Error(
          "Metadata pagination lead belum tersedia; sinkronisasi dihentikan.",
        );
    }
    throw new Error("Batas pagination terlampaui.");
  }
}
