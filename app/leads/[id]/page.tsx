import { V2Shell } from "@/components/v2/shell";
import { LeadDetail } from "@/components/v2/lead-detail";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <V2Shell>
      <LeadDetail id={id} />
    </V2Shell>
  );
}
