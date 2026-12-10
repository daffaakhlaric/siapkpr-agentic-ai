"use client";
import { supabase } from "@/lib/supabase";

async function call(path: string, init: RequestInit = {}) {
  const { data } = await supabase!.auth.getSession();
  const response = await fetch(path, { ...init, cache: "no-store", headers: { Authorization: `Bearer ${data.session?.access_token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || "Permintaan gagal.");
  return response;
}
export const reportApi = <T = any,>(search: string) => call("/api/report?" + search).then((r) => r.json() as Promise<T>);
export const reportAction = (body: Record<string, unknown>) => call("/api/report", { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
export async function reportDownload(search: string, format: "csv" | "xlsx") {
  const p = new URLSearchParams(search);
  p.set("format", format);
  const response = await call("/api/report?" + p);
  const url = URL.createObjectURL(await response.blob()),
    a = document.createElement("a");
  a.href = url;
  a.download = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") || "")?.[1] || "siapkpr-laporan." + format;
  a.click();
  URL.revokeObjectURL(url);
}
