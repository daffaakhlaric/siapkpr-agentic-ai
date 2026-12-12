// Pencarian lead lama untuk NIK yang sudah dipakai lead lain (SkorPintar menolak konfirmasi OCR ulang).
// Dipakai route admin (wizard) dan agen WhatsApp supaya keduanya melanjutkan di lead lama sebagai cek ulang.
import { z } from "zod";
import { providerNameCandidates, remoteConfirmed, sameName } from "@/lib/v2/provider-duplicate";
import { HttpError, audit, connector, latestSnapshot, sharedProvider, snapshot, type Context } from "@/lib/v2/server";
import { validNik } from "@/lib/v4/vendor/multiplatform";

export async function ownedExternal(c: Context, externalId: string) {
  const { data, error } = await c.db
    .from("leads")
    .select("id")
    .eq("organization_id", c.org)
    .eq("external_id", externalId)
    .maybeSingle();
  if (error) throw new HttpError(503, "Mapping lead gagal dimuat");
  if (!data) throw new HttpError(404, "Lead SkorPintar tidak ditemukan di organisasi ini.");
  return data.id as string;
}
export /** Salin lead yang sudah ada di SkorPintar ke SiapKPR (tab "Dari SkorPintar" dan pencarian NIK ganda). */
async function importProviderLead(c: any, externalId: string): Promise<{ id: string; lifecycle_status: string | null }> {
  if (await sharedProvider(c)) await ownedExternal(c, externalId);
  const provider = await connector(c),
    remote = (await provider.detail(externalId)).data.lead;
  const profile = z
    .object({ company_id: z.string(), project_ids: z.array(z.string()) })
    .parse((await provider.profile()).data);
  const project =
    typeof remote.project_id === "string" ? remote.project_id : null;
  if (
    (project && !profile.project_ids.includes(project)) ||
    (remote.company_id && remote.company_id !== profile.company_id)
  )
    throw new HttpError(403, "Lead di luar akses organisasi provider");
  const date = remote.last_bi_checked_at || remote.last_checked_at;
  const { data: id, error } = await c.db.rpc("v42_import_lead", {
    p_org: c.org,
    p_user: c.user,
    p_external: externalId,
    p_data: {
      name: remote.borrower_name || null,
      project_id: project,
      company_id: profile.company_id,
      intake_status: remote.lifecycle_status || null,
      assigned_sales: remote.sales_name || null,
      next_action: remote.pipeline?.next_action || null,
      last_checked_at:
        typeof date === "string" && Number.isFinite(Date.parse(date))
          ? date
          : null,
    },
  });
  if (error || !id)
    throw new HttpError(
      503,
      "Impor lead gagal (" +
        (error?.code || "unknown") +
        "). Periksa migrasi V4.2 dan izin database.",
    );
  await snapshot(c, id, "detail", remote);
  // Tahap kelengkapan hanya ada di detail; daftar provider cuma memuat status pipeline.
  return { id, lifecycle_status: remote.lifecycle_status || null };
}


/** Id lead SiapKPR yang NIK-nya sama dengan lead `id` (lead lama yang paling maju), atau null bila tidak ada. */
export async function findDuplicateLead(c: Context, id: string, l: { external_id: string | null }): Promise<string | null> {
  // NIK sudah dipakai lead lain (SkorPintar menolak): cari lead SiapKPR dengan NIK yang sama agar proses dilanjutkan di lead itu sebagai rescore.
  const pickRun = (v: any) => (Array.isArray(v) ? v : []).find((r: any) => ["borrower", "ktp"].includes(r?.scope));
  let nik: any = pickRun((await latestSnapshot(c, id, "ocr"))?.value)?.extracted_fields?.nik;
  if (!validNik(nik) && l.external_id) {
    try { const runs = await (await connector(c)).ocrRuns(l.external_id); await snapshot(c, id, "ocr", runs.data.ocr_runs); nik = pickRun(runs.data.ocr_runs)?.extracted_fields?.nik; } catch { /* tanpa NIK tidak bisa dicocokkan */ }
  }
  if (!validNik(nik)) return null;
  const ocrName = String(pickRun((await latestSnapshot(c, id, "ocr"))?.value)?.extracted_fields?.full_name ?? pickRun((await latestSnapshot(c, id, "ocr"))?.value)?.extracted_fields?.name ?? "");
  const { data: others } = await c.db.from("leads").select("id,name,external_id,intake_status,updated_at").eq("organization_id", c.org).neq("id", id).order("created_at", { ascending: false }).limit(200);
  const rank = (s: string | null) => (s === "published" ? 3 : s === "bi_completed" ? 2 : s === "ocr_confirmed" ? 1 : 0);
  const list = (others || []) as { id: string; name: string; external_id: string | null; intake_status: string | null; updated_at: string }[];
  const matches: typeof list = [];
  for (let i = 0; i < list.length; i += 20) {
    const hit = await Promise.all(list.slice(i, i + 20).map(async (o) => {
      const d = (await latestSnapshot(c, o.id, "detail"))?.value as any;
      const n = validNik(d?.id_card_extract?.nik) ? d.id_card_extract.nik : pickRun((await latestSnapshot(c, o.id, "ocr"))?.value)?.extracted_fields?.nik;
      if (n === nik) return o;
      // Snapshot lead lama tidak memuat NIK utuh (tersamar atau belum pernah dibaca): bila namanya sama, pastikan lewat OCR lead itu di SkorPintar.
      if (!validNik(n) && o.external_id && sameName(o.name, ocrName)) {
        const runs = await (await connector(c)).ocrRuns(o.external_id).catch(() => null);
        if (pickRun(runs?.data?.ocr_runs)?.extracted_fields?.nik === nik) return o;
      }
      return null;
    }));
    matches.push(...(hit.filter(Boolean) as typeof list));
  }
  // Pilih lead yang paling maju (identitas terkonfirmasi / BI selesai), bukan draf kosong hasil percobaan unggah ulang.
  const best = matches.filter((m) => rank(m.intake_status) > 0).sort((x, y) => rank(y.intake_status) - rank(x.intake_status) || String(y.updated_at).localeCompare(String(x.updated_at)))[0];
  if (best) return best.id;
  // NIK sama tetapi status lokal belum "terkonfirmasi" (konfirmasi di SkorPintar berhasil, sinkronisasi lokal tertinggal, atau percobaan unggah sebelumnya):
  // tanyakan status aslinya ke SkorPintar dan pakai lead yang memang sudah terkonfirmasi di sana.
  for (const m of matches.filter((x) => x.external_id)) {
    try {
      const d: any = (await (await connector(c)).detail(m.external_id as string)).data.lead;
      if (remoteConfirmed(d)) {
        await audit(c, "intake:duplicate-nik-unsynced", id);
        return m.id;
      }
    } catch { /* lead itu tidak terbaca di SkorPintar: coba calon berikutnya */ }
  }
  // Tidak ada di SiapKPR: lead lama bisa hanya ada di SkorPintar (dibuat langsung di sana atau lewat organisasi lain).
  // Cari calon dari nama OCR di daftar SkorPintar, pastikan NIK sama lewat OCR lead itu, lalu salin ke SiapKPR.
  if (!l.external_id) return null;
  try {
    const provider = await connector(c);
    const name = ocrName;
    const seen = { rows: 0, name: 0, nikMismatch: 0 };
    // Dua daftar SkorPintar: semua lead non-draf, dan lead yang pernah di-BI Checking (calon utama untuk cek ulang).
    for (const biList of [false, true]) for (let page = 1; page <= 60; page++) {
      const rowsPage = ((await provider.leadPage(page, biList)) as any).data;
      const list = Array.isArray(rowsPage) ? rowsPage : [];
      seen.rows += list.length;
      for (const ext of providerNameCandidates(list, name, String(l.external_id))) {
        seen.name++;
        const runs = await provider.ocrRuns(ext).catch(() => null);
        if (pickRun(runs?.data?.ocr_runs)?.extracted_fields?.nik !== nik) { seen.nikMismatch++; continue; }
        const { data: mapped } = await c.db.from("leads").select("id").eq("organization_id", c.org).eq("external_id", ext).maybeSingle();
        const target = mapped?.id ?? (await importProviderLead(c, ext)).id;
        await audit(c, "intake:duplicate-nik-provider", id);
        return target;
      }
      if (list.length < 10) break;
    }
    console.error("[duplicate-nik] daftar SkorPintar dipindai:", JSON.stringify(seen));
  } catch (e) {
    console.error("[duplicate-nik] pencarian di SkorPintar gagal:", e instanceof Error ? e.message : "galat");
  }
  console.error("[duplicate-nik] tidak ada lead lama terkonfirmasi: kecocokan lokal", matches.length);
  return null;
}
