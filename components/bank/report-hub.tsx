"use client";
// Laporan & analitik: tab Ringkasan (dulu halaman Dashboard) dan Laporan. Rute lama tetap bisa dibuka.
import { usePathname, useRouter } from "next/navigation";
import { DashboardPage } from "./admin-dashboard";
import { ReportPage } from "./admin-report";
import { Tabs } from "./ui";

const tabs = [["ringkasan", "Ringkasan"], ["laporan", "Laporan"]] as const;
export function ReportHub() {
  const path = usePathname() || "";
  const router = useRouter();
  const tab = path.startsWith("/operations/dashboard") ? "ringkasan" : "laporan";
  return (
    <>
      <div className="bk-page" style={{ paddingBottom: 0 }}>
        <Tabs items={tabs} value={tab} onChange={(v) => router.push(v === "ringkasan" ? "/operations/dashboard" : "/operations/reports")} />
      </div>
      {tab === "ringkasan" ? <DashboardPage /> : <ReportPage />}
    </>
  );
}
