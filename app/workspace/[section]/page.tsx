import { V2Shell } from "@/components/v2/shell";
import { WorkspacePage } from "@/components/v2/workspace";
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const { section } = await params;
  return (
    <V2Shell>
      <WorkspacePage section={section} />
    </V2Shell>
  );
}
