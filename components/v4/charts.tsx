"use client";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from "recharts";
import { State, totals } from "@/lib/v4/engine";
import { rupiah } from "@/lib/utils";
export function ProgressCharts({ state }: { state: State }) {
  return (
    <div className="sp-grid">
      {(["saving", "debt"] as const).map((kind) => {
        const programs = state.programs.filter(
            (p) => p.kind === kind && p.status !== "draft",
          ),
          rows = programs.flatMap((p) =>
            p.schedule.map((r) => ({
              label: r.due,
              target: kind === "saving" ? r.saving : r.debt,
              verified: totals(state, p.id, r.month)[kind],
            })),
          );
        return (
          <section className="v4-card" key={kind}>
            <h3>
              {kind === "saving" ? "Tabungan DP" : "Pembayaran utang"}: jadwal
              vs terverifikasi
            </h3>
            {rows.length ? (
              <>
                <div style={{ height: 220 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={rows}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                      <YAxis
                        tickFormatter={(n) =>
                          n >= 1000000 ? n / 1000000 + "jt" : String(n)
                        }
                        width={55}
                      />
                      <Tooltip formatter={(v) => rupiah(Number(v))} />
                      <Legend />
                      <Bar dataKey="target" name="Terjadwal" fill="#b9dcd7" />
                      <Bar
                        dataKey="verified"
                        name="Terverifikasi"
                        fill={kind === "saving" ? "#087c80" : "#378864"}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <small>
                  Hanya alokasi terverifikasi; biaya platform ditampilkan
                  terpisah pada program.
                </small>
              </>
            ) : (
              <p>Belum ada program aktif.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
