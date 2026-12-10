"use client";
// Grafik SVG sederhana untuk halaman bank (tanpa pustaka tambahan). Nilai null digambar sebagai "tidak ada data", bukan nol.
import { useId } from "react";

const BLUE = "#0851ef", LIGHT = "#9fbaf5", AMBER = "#e3b323", GREY = "#9aa8c4", INK = "#0b1f4b", MUTED = "#5a6783", LINE = "#d6e2f6";
const fmt = (n: number) => (Math.abs(n) >= 100 ? Math.round(n).toLocaleString("id-ID") : (Math.round(n * 10) / 10).toLocaleString("id-ID"));

/** Batang berpasangan per bulan (dana masuk dan keluar), satuan bebas. */
export function PairBars({ labels, a, b, aLabel = "Dana masuk", bLabel = "Dana keluar", height = 150, aColor = BLUE, bColor = LIGHT }: { labels: string[]; a: (number | null)[]; b: (number | null)[]; aLabel?: string; bLabel?: string; height?: number; aColor?: string; bColor?: string }) {
  const max = Math.max(1, ...a.map((x) => x ?? 0), ...b.map((x) => x ?? 0));
  const W = Math.max(560, labels.length * 44), slot = W / Math.max(1, labels.length), bw = Math.min(16, slot / 3);
  return (
    <figure style={{ margin: 0, display: "grid", gap: 8 }}>
      <svg viewBox={`0 0 ${W} ${height + 22}`} width="100%" role="img" aria-label={`${aLabel} dan ${bLabel} per bulan`}>
        <line x1="0" x2={W} y1={height} y2={height} stroke={LINE} />
        {labels.map((l, i) => {
          const x = i * slot + slot / 2, ha = a[i] == null ? 0 : (a[i]! / max) * (height - 10), hb = b[i] == null ? 0 : (b[i]! / max) * (height - 10);
          return (
            <g key={l + i}>
              <title>{`${l}: ${aLabel.toLowerCase()} ${a[i] == null ? "—" : fmt(a[i]!)}, ${bLabel.toLowerCase()} ${b[i] == null ? "—" : fmt(b[i]!)}`}</title>
              <rect x={x - bw - 1} y={height - ha} width={bw} height={ha} rx="3" fill={aColor} />
              <rect x={x + 1} y={height - hb} width={bw} height={hb} rx="3" fill={bColor} />
              <text x={x} y={height + 15} fontSize="10" textAnchor="middle" fill={MUTED}>{l}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="bk-legend"><span><i style={{ background: aColor }} />{aLabel}</span><span><i style={{ background: bColor }} />{bLabel}</span></figcaption>
    </figure>
  );
}

/** Batang tunggal dengan angka di atasnya. */
export function Bars({ labels, values, color = BLUE, height = 120, unit = "" }: { labels: string[]; values: (number | null)[]; color?: string; height?: number; unit?: string }) {
  const max = Math.max(1, ...values.map((x) => x ?? 0));
  const W = Math.max(320, labels.length * 56), slot = W / Math.max(1, labels.length), bw = Math.min(30, slot * 0.55);
  return (
    <svg viewBox={`0 0 ${W} ${height + 34}`} width="100%" role="img" aria-label={labels.map((l, i) => `${l}: ${values[i] ?? "—"}${unit}`).join(", ")}>
      <line x1="0" x2={W} y1={height + 14} y2={height + 14} stroke={LINE} />
      {labels.map((l, i) => {
        const v = values[i], h = v == null ? 0 : Math.max(v > 0 ? 3 : 0, (v / max) * (height - 6)), x = i * slot + slot / 2;
        return (
          <g key={l + i}>
            <rect x={x - bw / 2} y={height + 14 - h} width={bw} height={h} rx="4" fill={color} />
            <text x={x} y={height + 10 - h} fontSize="10" fontWeight="600" textAnchor="middle" fill={INK}>{v == null ? "—" : fmt(v)}</text>
            <text x={x} y={height + 28} fontSize="10" textAnchor="middle" fill={MUTED}>{l}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** Garis dengan area dan label nilai per titik. */
export function LineArea({ labels, values, height = 120 }: { labels: string[]; values: (number | null)[]; height?: number }) {
  const id = useId();
  const known = values.filter((v): v is number => v != null);
  if (known.length < 2) return <p className="bk-sub">Butuh minimal dua bulan data.</p>;
  const min = Math.min(0, ...known), max = Math.max(...known), span = max - min || 1;
  const W = Math.max(560, labels.length * 44), slot = W / labels.length;
  const pts = values.map((v, i) => (v == null ? null : { x: i * slot + slot / 2, y: 14 + (1 - (v - min) / span) * (height - 24) }));
  const path = pts.filter(Boolean).map((p, i) => `${i ? "L" : "M"}${p!.x},${p!.y}`).join(" ");
  const first = pts.find(Boolean)!, last = [...pts].reverse().find(Boolean)!;
  return (
    <svg viewBox={`0 0 ${W} ${height + 20}`} width="100%" role="img" aria-label={labels.map((l, i) => `${l}: ${values[i] == null ? "—" : fmt(values[i]!)}`).join(", ")}>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={BLUE} stopOpacity=".16" /><stop offset="1" stopColor={BLUE} stopOpacity=".02" /></linearGradient></defs>
      <path d={`${path} L${last.x},${height} L${first.x},${height} Z`} fill={`url(#${id})`} />
      <path d={path} fill="none" stroke={BLUE} strokeWidth="2" />
      {pts.map((p, i) => p && (
        <g key={i}><circle cx={p.x} cy={p.y} r="3.5" fill="#fff" stroke={BLUE} strokeWidth="2" /><text x={p.x} y={p.y - 8} fontSize="10" fontWeight="600" textAnchor="middle" fill={INK}>{fmt(values[i]!)}</text></g>
      ))}
      {labels.map((l, i) => <text key={l + i} x={i * slot + slot / 2} y={height + 16} fontSize="10" textAnchor="middle" fill={MUTED}>{l}</text>)}
    </svg>
  );
}

/** Radar 0–100 per sumbu. Nilai null digambar di pusat dan ditandai "—". */
export function Radar({ axes }: { axes: { label: string; value: number | null }[] }) {
  const n = axes.length, cx = 190, cy = 122, r = 80;
  const at = (i: number, v: number) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return { x: cx + Math.cos(a) * r * (v / 100), y: cy + Math.sin(a) * r * (v / 100) }; };
  const ring = (v: number) => axes.map((_, i) => at(i, v)).map((p) => `${p.x},${p.y}`).join(" ");
  const poly = axes.map((a, i) => at(i, a.value ?? 0)).map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <svg viewBox="0 0 380 250" width="100%" role="img" aria-label={axes.map((a) => `${a.label}: ${a.value ?? "belum ada"}`).join(", ")}>
      {[25, 50, 75, 100].map((v) => <polygon key={v} points={ring(v)} fill="none" stroke={LINE} />)}
      {axes.map((_, i) => { const p = at(i, 100); return <line key={i} x1={cx} y1={cy} x2={p.x} y2={p.y} stroke={LINE} />; })}
      <polygon points={poly} fill={BLUE} fillOpacity=".18" stroke={BLUE} strokeWidth="2" />
      {axes.map((a, i) => { const p = at(i, a.value ?? 0); return <circle key={i} cx={p.x} cy={p.y} r="3.5" fill={BLUE} />; })}
      {axes.map((a, i) => {
        const p = at(i, 124), anchor = Math.abs(p.x - cx) < 10 ? "middle" : p.x > cx ? "start" : "end";
        return (
          <g key={a.label}>
            <text x={p.x} y={p.y} fontSize="9.5" textAnchor={anchor} fill={MUTED}>{a.label}</text>
            <text x={p.x} y={p.y + 12} fontSize="10.5" fontWeight="700" textAnchor={anchor} fill={INK}>{a.value == null ? "—" : Math.round(a.value)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** Setengah lingkaran 0–100. */
export function Gauge({ value, label = "dari 100", light }: { value: number | null; label?: string; light?: boolean }) {
  const v = Math.max(0, Math.min(100, value ?? 0)), a = Math.PI * (1 - v / 100);
  const x = 80 + 62 * Math.cos(a), y = 80 - 62 * Math.sin(a);
  const fg = light ? "#fff" : BLUE, bg = light ? "rgba(255,255,255,.25)" : "#e1ebff", ink = light ? "#fff" : INK;
  return (
    <svg viewBox="0 0 160 100" width="100%" style={{ maxWidth: 200 }} role="img" aria-label={`${value ?? "belum ada"} ${label}`}>
      <path d="M18 80 A62 62 0 0 1 142 80" fill="none" stroke={bg} strokeWidth="12" strokeLinecap="round" />
      {value != null && v > 0 && <path d={`M18 80 A62 62 0 0 1 ${x} ${y}`} fill="none" stroke={fg} strokeWidth="12" strokeLinecap="round" />}
      <text x="80" y="76" textAnchor="middle" fontSize="26" fontWeight="700" fill={ink}>{value == null ? "—" : fmt(value)}</text>
      <text x="80" y="92" textAnchor="middle" fontSize="9" fill={ink} opacity=".8">{label}</text>
    </svg>
  );
}

/** Kurva beban (DTI %) menurut tenor, dengan garis batas putus-putus dan titik terpilih. */
export function TenorCurve({ points, limit, pick }: { points: { tenor: number; dti: number }[]; limit: number | null; pick: number }) {
  if (points.length < 2) return null;
  const W = 640, H = 230, x0 = 44, x1 = 620, lo = Math.min(...points.map((p) => p.tenor)), hi = Math.max(...points.map((p) => p.tenor));
  const dmax = Math.max(60, limit ?? 0, ...points.map((p) => p.dti)) * 1.1;
  const X = (t: number) => x0 + ((t - lo) / (hi - lo || 1)) * (x1 - x0), Y = (d: number) => 200 - (Math.min(d, dmax) / dmax) * 180;
  const path = points.map((p, i) => `${i ? "L" : "M"}${X(p.tenor)},${Y(p.dti)}`).join(" ");
  const sel = points.find((p) => p.tenor === pick);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Beban cicilan terhadap penghasilan menurut tenor">
      <line x1={x0} x2={x1} y1="200" y2="200" stroke={LINE} />
      {[0, 0.25, 0.5, 0.75, 1].map((f) => <text key={f} x={x0 - 6} y={Y(dmax * f) + 4} fontSize="10" textAnchor="end" fill={MUTED}>{Math.round(dmax * f)}%</text>)}
      <path d={`${path} L${X(hi)},200 L${X(lo)},200 Z`} fill={BLUE} fillOpacity=".08" />
      <path d={path} fill="none" stroke={BLUE} strokeWidth="2.5" />
      {limit != null && <><line x1={x0} x2={x1} y1={Y(limit)} y2={Y(limit)} stroke="#e5202e" strokeDasharray="6 5" /><text x={x1} y={Y(limit) - 6} fontSize="10" textAnchor="end" fill="#a60f16">batas {limit}%</text></>}
      {sel && <circle cx={X(sel.tenor)} cy={Y(sel.dti)} r="6" fill={BLUE} stroke="#fff" strokeWidth="2" />}
      {points.filter((p, i) => i === 0 || i === points.length - 1 || p.tenor % 5 === 0).map((p) => <text key={p.tenor} x={X(p.tenor)} y="216" fontSize="10" textAnchor="middle" fill={MUTED}>{p.tenor} th</text>)}
    </svg>
  );
}

export const chartColors = { BLUE, LIGHT, AMBER, GREY };
