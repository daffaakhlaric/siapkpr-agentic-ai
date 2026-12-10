"use client";
import { supabase } from "@/lib/supabase";

/** Membuka salinan surat yang akan dikirim (PDF) di tab baru. */
export async function openAttachment(id: string) {
  const { data } = await supabase!.auth.getSession();
  const response = await fetch("/api/agent?" + new URLSearchParams({ resource: "attachment", id }), { headers: { Authorization: `Bearer ${data.session?.access_token}` }, cache: "no-store" });
  if (!response.ok) throw new Error((await response.json()).error || "Lampiran gagal dibuka.");
  window.open(URL.createObjectURL(await response.blob()), "_blank");
}

export async function agentApi<T = any>(params: Record<string, unknown>, method: "GET" | "POST" = "GET"): Promise<T> {
  const { data } = await supabase!.auth.getSession();
  const response = await fetch("/api/agent" + (method === "GET" ? "?" + new URLSearchParams(params as Record<string, string>) : ""), {
    method,
    headers: { Authorization: `Bearer ${data.session?.access_token}`, ...(method === "POST" ? { "Content-Type": "application/json" } : {}) },
    body: method === "POST" ? JSON.stringify(params) : undefined,
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Permintaan gagal.");
  return result;
}
