// Saran jenis, pemilik, dan periode dari ISI berkas yang akan diunggah petugas (tab Dokumen nasabah).
// Hanya membaca: berkas tidak disimpan. Admin SiapKPR saja; peran lain mendapat 403 dan formulir tetap manual.
import { NextResponse } from "next/server";
import { HttpError, context, lead } from "@/lib/v2/server";
import { isInternal } from "@/lib/v2/portal";
import { missingDocuments } from "@/lib/v4/agent/playbook-engine";
import { wibDate } from "@/lib/v4/agent/policy";
import { SupabaseStore } from "@/lib/v4/agent/supabase-store";
import { readEvidence } from "@/lib/v4/companion/document-evidence";
import { suggestFromEvidence } from "@/lib/v4/companion/document-suggest";

export const dynamic = "force-dynamic";
const MAX = 10 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    const c = await context(req);
    if (!isInternal(c.role)) throw new HttpError(403, "Saran dokumen hanya untuk admin SiapKPR.");
    const form = await req.formData();
    const file = form.get("file");
    const leadId = String(form.get("lead_id") ?? "");
    if (!(file instanceof File) || !file.size || file.size > MAX) throw new HttpError(422, "Berkas tidak valid atau lebih dari 10 MB.");
    await lead(c, leadId);
    const store = new SupabaseStore(c.db, c.org);
    const customer = (await store.customers()).find((x) => x.lead_id === leadId);
    if (!customer) throw new HttpError(404, "Nasabah tidak ditemukan.");
    const today = wibDate(new Date());
    const evidence = await readEvidence(new Uint8Array(await file.arrayBuffer()), file.type, file.name);
    const suggestion = suggestFromEvidence(evidence, { customer, today, existingHashes: new Set(await store.documentHashes(leadId)), wanted: missingDocuments(customer, today, true) });
    return NextResponse.json(suggestion, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: "Saran dokumen gagal dibuat." }, { status: 422 });
  }
}
