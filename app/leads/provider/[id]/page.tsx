import { V2Shell } from "@/components/v2/shell";
import { ProviderLeadDetail } from "@/components/v2/provider-lead-detail";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <V2Shell>
      <ProviderLeadDetail id={id} />
    </V2Shell>
  );
}
