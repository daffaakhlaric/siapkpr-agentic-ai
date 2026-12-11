"use client";
// Meminta saran jenis, pemilik, dan periode dari isi berkas sebelum disimpan. Gagal atau bukan admin SiapKPR: null, formulir tetap manual.
import { supabase } from "@/lib/supabase";
import type { DocSuggestion } from "@/lib/v4/companion/document-suggest";

export type { DocSuggestion };

export async function suggestDocument(leadId: string, file: File): Promise<DocSuggestion | null> {
  try {
    const { data } = await supabase!.auth.getSession();
    const form = new FormData();
    form.set("file", file);
    form.set("lead_id", leadId);
    const res = await fetch("/api/agent/doc-suggest", { method: "POST", headers: { Authorization: `Bearer ${data.session?.access_token}` }, body: form });
    if (!res.ok) return null;
    return (await res.json()) as DocSuggestion;
  } catch {
    return null;
  }
}
