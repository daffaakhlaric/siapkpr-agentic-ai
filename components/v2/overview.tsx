"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Users,
  ShieldCheck,
  House,
  Wallet,
  Clock,
  Plus,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
} from "recharts";
import { supabase } from "@/lib/supabase";
import { Title, Empty, Status } from "./common";
import { shortMoney } from "@/lib/utils";
export function Overview() {
  const q = useQuery({
    queryKey: ["v2", "overview"],
    queryFn: async () => {
      const { data } = await supabase!.auth.getSession();
      const response = await fetch("/api/v2/overview", {
        headers: { Authorization: `Bearer ${data.session?.access_token}` },
      });
      const r = await response.json();
      if (!response.ok) throw new Error(r.error);
      return r;
    },
  });
  if (q.error) return <div className="v2-error">{q.error.message}</div>;
  if (q.isLoading) return <div className="v2-skeleton" />;
  const d = q.data;
  return (
    <>
      <Title
        title="Dashboard operasional"
        description="Setiap langkah nasabah, terlihat dalam satu ruang kendali."
      >
        <Link className="btn btn-primary" href="/leads/new">
          <Plus size={16} />
          Tambah Lead
        </Link>
      </Title>
      <div className="v2-date">
        {new Date().toLocaleDateString("id-ID", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Asia/Jakarta",
        })}
        <span>
          <i />
          Ringkasan database organisasi
        </span>
      </div>
      <div className="v2-kpis">
        {[
          [Users, "Total leads", d.kpis.total, `${d.kpis.active} lead aktif`],
          [
            ShieldCheck,
            "BI Checking selesai",
            d.kpis.bi,
            "Hasil pemeriksaan tercatat",
          ],
          [
            Wallet,
            "Tabungan terverifikasi",
            shortMoney(d.kpis.saved),
            `${d.kpis.saving} program tabungan aktif`,
          ],
          [
            House,
            "Siap pengajuan KPR",
            d.kpis.ready,
            "Tahap ditinjau oleh staf",
          ],
        ].map(([Icon, label, value, note]: any) => (
          <section className="v2-panel" key={label}>
            <div>
              <span>{label}</span>
              <Icon size={18} />
            </div>
            <strong>{value}</strong>
            <small>{note}</small>
          </section>
        ))}
      </div>
      <div className="v2-mini-kpis">
        <span>
          Perbaikan kredit <b>{d.kpis.improvement}</b>
        </span>
        <span>
          Rent to Own aktif <b>{d.kpis.rent}</b>
        </span>
        <span>
          Tugas overdue <b>{d.kpis.overdue}</b>
        </span>
        <span>
          Bayar utang terverifikasi <b>{shortMoney(d.debt_verified)}</b>
        </span>
      </div>
      <div className="v2-overview-grid">
        <section className="v2-panel v2-pad">
          <div className="v2-section-head">
            <h3>Pertumbuhan tabungan</h3>
            <span className="v2-small">Transaksi terverifikasi per bulan</span>
          </div>
          {d.monthly.length ? (
            <div className="v2-chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={d.monthly}>
                  <defs>
                    <linearGradient id="v2-saving" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-primary)" stopOpacity={0.2} />
                      <stop offset="100%" stopColor="var(--chart-primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--border-subtle)" />
                  <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                  <YAxis
                    tick={{ fontSize: 10 }}
                    tickFormatter={(n) => `${n / 1e6}jt`}
                  />
                  <Tooltip />
                  <Area
                    dataKey="amount"
                    name="Tabungan"
                    type="monotone"
                    fill="url(#v2-saving)"
                    stroke="var(--chart-primary)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Empty text="Grafik akan muncul setelah pembayaran tabungan diverifikasi." />
          )}
        </section>
        <section className="v2-panel v2-pad">
          <h3>
            <Sparkles size={16} />
            Lead prioritas
          </h3>
          {d.priority.map((l: any) => (
            <Link className="v2-priority" href={`/leads/${l.id}`} key={l.id}>
              <span>
                {l.name}
                <small>{l.next_action || "Tinjau kelengkapan intake"}</small>
              </span>
              <Status value={l.intake_status} />
              <ArrowRight size={14} />
            </Link>
          ))}
          {!d.priority.length && (
            <Empty text="Tidak ada lead yang memerlukan tindak lanjut intake." />
          )}
        </section>
      </div>
      <div className="v2-three-columns">
        {[
          ["Distribusi kesiapan KPR", d.readiness],
          ["Distribusi RAC", d.rac],
          ["Tahapan perjalanan", d.journey],
        ].map(([label, data]: any) => (
          <section className="v2-panel v2-pad" key={label}>
            <h3>{label}</h3>
            {data.some((r: any) => r.value > 0) ? (
              <div className="v2-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data}
                    layout="vertical"
                    margin={{ left: 5, right: 20 }}
                  >
                    <XAxis type="number" hide />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={95}
                      tick={{ fontSize: 9 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip />
                    <Bar
                      dataKey="value"
                      fill="var(--chart-primary)"
                      radius={[0, 4, 4, 0]}
                      barSize={13}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <Empty />
            )}
          </section>
        ))}
      </div>
      <div className="v2-two-columns">
        <section className="v2-panel v2-pad">
          <div className="v2-section-head">
            <h3>Tugas terdekat</h3>
            <Link className="v2-link" href="/workspace/tasks">
              Semua tugas
              <ArrowRight size={13} />
            </Link>
          </div>
          {d.tasks.map((t: any) => (
            <Link className="v2-record" href={`/leads/${t.lead_id}`} key={t.id}>
              <Clock size={15} />
              <div>
                <b>{t.data.title}</b>
                <small>{t.data.due_date}</small>
              </div>
              <Status value={t.status} />
            </Link>
          ))}
          {!d.tasks.length && <Empty text="Belum ada tugas aktif." />}
        </section>
        <section className="v2-panel v2-pad">
          <h3>Aktivitas terbaru</h3>
          {d.activities.map((a: any) => (
            <div className="v2-record" key={a.id}>
              <span className="v2-dot" />
              <div>
                <span>{a.action}</span>
                <small>{new Date(a.created_at).toLocaleString("id-ID")}</small>
              </div>
            </div>
          ))}
          {!d.activities.length && <Empty />}
        </section>
      </div>
    </>
  );
}
