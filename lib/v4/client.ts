"use client";
// Pemanggil API V4 dari browser (dipakai komponen lama dan design system bank).
import { supabase } from "@/lib/supabase";
export async function v4Request(leadId?: string, body?: any) {
  const { data } = await supabase!.auth.getSession();
  const r = await fetch(
    "/api/v4" + (!body && leadId ? "?lead_id=" + leadId : ""),
    {
      method: body ? "POST" : "GET",
      // Server dan database bisa lambat untuk lead besar; jangan memutus permintaan yang masih berjalan.
      signal: AbortSignal.timeout(body ? 150000 : 60000),
      headers: {
        Authorization: `Bearer ${data.session?.access_token}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    },
  );
  const value = await r.json();
  if (!r.ok) throw new Error(value.error || "Permintaan gagal");
  return value;
}
