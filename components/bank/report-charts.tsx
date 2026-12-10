// Grafik SVG sederhana untuk Laporan & Analitik. Seri dibedakan juga lewat bentuk titik dan pola garis, bukan warna saja.
import type { Report } from "@/lib/v4/report-analytics";
import { fmtJt, fmtNum, fmtRp } from "./ui";

export const shortDate = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
export const decimal = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 1 });
export const colors = { saving: "var(--bk-blue)", debt: "#e0742c", fee: "#6cc3c1" } as const;

export function Spark({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(...values, 1);
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 104 + 1},${31 - (v / max) * 28}`).join(" ");
  return (
    <svg className="bk-rep-spark" width="106" height="34" viewBox="0 0 106 34" aria-hidden="true">
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const marker = {
  saving: (x: number, y: number) => <circle cx={x} cy={y} r="3.6" />,
  debt: (x: number, y: number) => <rect x={x - 3.4} y={y - 3.4} width="6.8" height="6.8" />,
  fee: (x: number, y: number) => <path d={`M${x} ${y - 4.4}L${x + 4.2} ${y + 3}L${x - 4.2} ${y + 3}Z`} />,
};
const series = [["saving", "Setoran DP", undefined], ["debt", "Pembayaran utang", "7 4"], ["fee", "Fee", "2 4"]] as const;

export function WeeklyChart({ weeks, summary }: { weeks: Report["weeks"]; summary: string }) {
  const W = 560, H = 210, left = 40, right = 24, top = 18, bottom = 30;
  const peak = Math.max(...weeks.flatMap((w) => [w.saving, w.debt, w.fee]), 0) / 1e6;
  // Skala bulat sehingga empat garis bantunya angka utuh.
  const step = [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500].find((s) => s * 4 >= peak) ?? Math.ceil(peak / 4);
  const x = (i: number) => left + (i * (W - left - right)) / (weeks.length - 1);
  const y = (v: number) => top + (1 - v / 1e6 / (step * 4)) * (H - top - bottom);
  const text = weeks.map((w) => `minggu ${shortDate(w.from)}: setoran DP ${fmtRp(w.saving)}, utang ${fmtRp(w.debt)}, fee ${fmtRp(w.fee)}`).join("; ");
  return (
    <>
      <div className="bk-rep-legend">
        {series.map(([key, label, dash]) => (
          <span key={key}>
            <svg width="26" height="10" aria-hidden="true" style={{ color: colors[key] }}>
              <line x1="0" y1="5" x2="26" y2="5" stroke="currentColor" strokeWidth="2" strokeDasharray={dash} />
              <g fill="currentColor">{marker[key](13, 5)}</g>
            </svg>
            {label}
          </span>
        ))}
      </div>
      <div className="bk-rep-scroll">
        <svg className="bk-rep-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Dana terverifikasi enam minggu. ${summary} Rincian: ${text}.`}>
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <line x1={left} x2={W - right} y1={y(i * step * 1e6)} y2={y(i * step * 1e6)} stroke="var(--bk-line)" />
              <text x={left - 8} y={y(i * step * 1e6) + 3.5} textAnchor="end">{fmtNum(i * step)}</text>
            </g>
          ))}
          {weeks.map((w, i) => <text key={w.from} x={x(i)} y={H - 8} textAnchor="middle">{shortDate(w.from)}</text>)}
          {series.map(([key, , dash]) => (
            <g key={key} style={{ color: colors[key] }} fill="currentColor">
              <polyline points={weeks.map((w, i) => `${x(i)},${y(w[key])}`).join(" ")} fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={dash} />
              {weeks.map((w, i) => <g key={w.from}>{marker[key](x(i), y(w[key]))}</g>)}
            </g>
          ))}
          {weeks[5].saving > 0 && <text className="bk-rep-last" x={x(5)} y={y(weeks[5].saving) - 9} textAnchor="middle">{decimal(weeks[5].saving / 1e6)}</text>}
        </svg>
      </div>
      <p className="bk-sub">Juta rupiah per minggu. {summary}</p>
    </>
  );
}

export function Composition({ data }: { data: Report["composition"] }) {
  const alt = data.total ? `Komposisi dana terverifikasi: ${data.parts.map((p) => `${p.label} ${decimal(p.percent)}%`).join(", ")}.` : "Belum ada dana terverifikasi pada periode ini.";
  return (
    <>
      <div className="bk-rep-stack" role="img" aria-label={alt}>
        {data.parts.map((p) => p.value > 0 && <span key={p.key} style={{ width: `${p.percent}%`, background: colors[p.key] }} />)}
      </div>
      <dl className="bk-rep-list">
        {data.parts.map((p) => (
          <div key={p.key}>
            <dt><i style={{ background: colors[p.key] }} aria-hidden="true" />{p.label}</dt>
            <dd><b>{fmtJt(p.value)}</b><small>{decimal(p.percent)}%</small></dd>
          </div>
        ))}
        <div className="total">
          <dt>Total terverifikasi</dt>
          <dd><b>{fmtJt(data.total)}</b></dd>
        </div>
      </dl>
    </>
  );
}
