"use client";
// true untuk admin internal SiapKPR. Memakai query workspace yang sama dengan kerangka aplikasi.
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { isInternal } from "@/lib/v2/portal";
export function useInternal() {
  const q = useQuery({ queryKey: ["v2", "workspace"], queryFn: () => api({ resource: "workspace" }) });
  return isInternal(q.data?.role);
}
