"use client";
// Daftar nasabah langsung dari SkorPintar (admin SiapKPR). Antrean utama hanya berisi lead yang sudah tersimpan di SiapKPR.
import { useRouter } from "next/navigation";
import { V2Shell } from "@/components/v2/shell";
import { ProviderLeads } from "@/components/v2/provider-leads";
export default function Page() {
  const router = useRouter();
  return (
    <V2Shell>
      <ProviderLeads onAdd={() => router.push("/leads/new")} />
    </V2Shell>
  );
}
