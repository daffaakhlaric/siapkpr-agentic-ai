"use client";
import { useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
export async function api<T = any>(
  params: Record<string, string> | Record<string, unknown>,
  method = "GET",
): Promise<T> {
  const { data } = await supabase!.auth.getSession();
  const response = await fetch(
    "/api/v2" +
      (method === "GET"
        ? "?" + new URLSearchParams(params as Record<string, string>)
        : ""),
    {
      method,
      headers: {
        Authorization: `Bearer ${data.session?.access_token}`,
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      body: method === "POST" ? JSON.stringify(params) : undefined,
      cache: "no-store",
    },
  );
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Permintaan gagal.");
  return result;
}
export async function upload(
  file: File,
  leadId: string,
  category = "supporting",
) {
  const { data } = await supabase!.auth.getSession();
  const form = new FormData();
  form.set("file", file);
  form.set("lead_id", leadId);
  form.set("category", category);
  const res = await fetch("/api/v2", {
    method: "POST",
    headers: { Authorization: `Bearer ${data.session?.access_token}` },
    body: form,
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error);
  return result as { path: string; id: string };
}
export function useRows(
  resource: string,
  leadId?: string,
  extra: Record<string, string> = {},
) {
  return useQuery({
    queryKey: ["v2", resource, leadId, extra],
    queryFn: () =>
      api<{ rows: any[]; total: number }>({
        resource,
        ...(leadId ? { lead_id: leadId } : {}),
        limit: "100",
        ...extra,
      }),
  });
}
const makeClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: 0, staleTime: 30000, refetchOnWindowFocus: false },
    },
  });
// Satu QueryClient di browser untuk semua halaman, supaya role dan data tidak dimuat ulang tiap pindah halaman.
// Di server tetap dibuat per permintaan. Cache dibersihkan saat sesi berakhir (shell memanggil qc.clear()).
let browserClient: QueryClient | undefined;
function getClient() {
  if (typeof window === "undefined") return makeClient();
  return (browserClient ??= makeClient());
}
export function V2Provider({ children }: { children: React.ReactNode }) {
  const [client] = useState(getClient);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
