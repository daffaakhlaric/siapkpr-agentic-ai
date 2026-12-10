import { V2Shell } from "@/components/v2/shell";
import { LeadList } from "@/components/v2/leads";
export default function Page() {
  return (
    <V2Shell>
      <LeadList initialAdd />
    </V2Shell>
  );
}
