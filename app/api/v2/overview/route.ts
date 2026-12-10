import { NextResponse } from "next/server";
import { context, HttpError } from "@/lib/v2/server";
export async function GET(req: Request) {
  try {
    const c = await context(req);
    async function all(table: string) {
      const result: any[] = [];
      for (let offset = 0; offset < 100000; offset += 1000) {
        const { data, error } = await c.db
          .from(table)
          .select("*")
          .eq("organization_id", c.org)
          .order("id")
          .range(offset, offset + 999);
        if (error) throw new Error("Ringkasan gagal dimuat.");
        result.push(...data);
        if (data.length < 1000) return result;
      }
      throw new Error(
        "Jumlah data melampaui batas ringkasan. Gunakan laporan tersegmentasi.",
      );
    }
    const [leads, tasks, savings, debt, activities] = await Promise.all(
      [
        "leads",
        "tasks",
        "saving_transactions",
        "debt_payments",
        "v2_audit_logs",
      ].map(all),
    );
    const total = (rows: any[]) =>
      rows
        .filter((r) => r.status === "verified")
        .reduce((s, r) => s + Number(r.data.amount || 0), 0);
    const monthly: Record<string, number> = {};
    for (const s of savings.filter((r) => r.status === "verified")) {
      const month = String(s.data.paid_at).slice(0, 7);
      monthly[month] = (monthly[month] || 0) + Number(s.data.amount);
    }
    const group = (key: string) =>
      Object.entries(
        leads.reduce(
          (a, l) => ({
            ...a,
            [l[key] || "Belum tersedia"]:
              (a[l[key] || "Belum tersedia"] || 0) + 1,
          }),
          {} as Record<string, number>,
        ),
      ).map(([name, value]) => ({ name, value }));
    return NextResponse.json(
      {
        kpis: {
          total: leads.length,
          active: leads.filter(
            (l) =>
              !["ownership_completed", "rejected"].includes(l.journey_status),
          ).length,
          bi: leads.filter((l) => l.last_checked_at).length,
          ready: leads.filter((l) => l.journey_status === "kpr_ready").length,
          improvement: leads.filter(
            (l) => l.journey_status === "credit_improvement",
          ).length,
          saving: leads.filter((l) => l.program_status === "saving_active")
            .length,
          rent: leads.filter((l) => l.program_status === "rent_active").length,
          saved: total(savings),
          overdue: tasks.filter(
            (t) =>
              !["completed", "cancelled"].includes(t.status) &&
              t.data.due_date < new Date().toISOString().slice(0, 10),
          ).length,
        },
        monthly: Object.entries(monthly)
          .sort()
          .map(([month, amount]) => ({ month, amount })),
        journey: group("journey_status"),
        projects: group("project_id"),
        readiness: [
          {
            name: "Belum dinilai",
            value: leads.filter((l) => l.readiness === null).length,
          },
          ...[
            [0, 49],
            [50, 79],
            [80, 100],
          ].map(([min, max]) => ({
            name: `${min}–${max}%`,
            value: leads.filter(
              (l) =>
                l.readiness !== null &&
                l.readiness >= min &&
                l.readiness <= max,
            ).length,
          })),
        ],
        rac: [
          {
            name: "Belum lengkap",
            value: leads.filter((l) => l.rac_score === null).length,
          },
          ...[
            [0, 49],
            [50, 79],
            [80, 100],
          ].map(([min, max]) => ({
            name: `${min}–${max}`,
            value: leads.filter(
              (l) =>
                l.rac_score !== null &&
                l.rac_score >= min &&
                l.rac_score <= max,
            ).length,
          })),
        ],
        debt_verified: total(debt),
        tasks: tasks
          .filter((t) => t.status !== "completed")
          .sort((a, b) =>
            String(a.data.due_date).localeCompare(String(b.data.due_date)),
          )
          .slice(0, 5),
        activities: activities
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 5),
        priority: leads
          .filter(
            (l) =>
              l.journey_status === "credit_improvement" ||
              l.intake_status !== "published",
          )
          .slice(0, 5),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Ringkasan gagal." },
      { status: e instanceof HttpError ? e.status : 500 },
    );
  }
}
