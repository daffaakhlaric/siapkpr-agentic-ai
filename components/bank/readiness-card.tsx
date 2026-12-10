"use client";
// Kartu sorotan Mortgage Readiness Score (1–1.000): gauge berwarna, grade risiko, peluang persetujuan, plafon disarankan, poin utama.
import type { readinessSummary } from "@/lib/v4/readiness";

type Sum = ReturnType<typeof readinessSummary>;
const levelText = { high: "Tinggi", medium: "Sedang", low: "Rendah" } as const;
const levelColor = { high: "#1f8a4c", medium: "#b7791f", low: "#c2410c" } as const;
const gradeText: Record<string, string> = { "Low Risk": "Risiko rendah", "Medium Risk": "Risiko sedang", "High Risk": "Risiko tinggi" };

function Dial({ score }: { score: number | null }) {
  const v = Math.max(0, Math.min(1000, score ?? 0)), a = Math.PI * (1 - v / 1000);
  const arc = (from: number, to: number, color: string) => {
    const p = (t: number) => { const ang = Math.PI * (1 - t); return `${100 + 80 * Math.cos(ang)} ${100 - 80 * Math.sin(ang)}`; };
    return <path d={`M${p(from)} A80 80 0 0 1 ${p(to)}`} fill="none" stroke={color} strokeWidth="18" />;
  };
  return (
    <svg viewBox="0 0 200 125" width="100%" style={{ maxWidth: 260 }} role="img" aria-label={`Mortgage Readiness Score ${score ?? "belum ada"} dari 1000`}>
      {arc(0, 0.25, "#e5484d")}{arc(0.25, 0.5, "#f5a524")}{arc(0.5, 0.75, "#a3cf3a")}{arc(0.75, 1, "#2fa862")}
      {score !== null && <><line x1="100" y1="100" x2={100 + 62 * Math.cos(a)} y2={100 - 62 * Math.sin(a)} stroke="#0f1f3d" strokeWidth="3" strokeLinecap="round" /><circle cx="100" cy="100" r="6" fill="#0f1f3d" /></>}
      <text x="100" y="92" textAnchor="middle" fontSize="30" fontWeight="800" fill="#0f1f3d" style={{ display: score === null ? "block" : "none" }}>—</text>
    </svg>
  );
}

export function ReadinessCard({ sum, compact }: { sum: Sum; compact?: boolean }) {
  const lvl = sum.level;
  const row = (k: string, v: React.ReactNode, color?: string) => (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "8px 12px", border: "1px solid #dfe6f2", borderRadius: 10, background: "#fff" }}>
      <span style={{ color: "#4a5873", fontSize: compact ? "9pt" : 14 }}>{k}</span><b style={{ color: color || "#0f1f3d", fontSize: compact ? "9.5pt" : 15 }}>{v}</b>
    </div>
  );
  return (
    <div style={{ display: "grid", gridTemplateColumns: compact ? "190px 1fr" : "minmax(220px, 280px) 1fr", gap: compact ? 12 : 24, alignItems: "center", padding: compact ? 10 : 20, border: "1px solid #dfe6f2", borderRadius: 16, background: "#f7faff", breakInside: "avoid" }}>
      <div style={{ textAlign: "center" }}>
        <Dial score={sum.score} />
        <div style={{ fontSize: compact ? "26pt" : 44, fontWeight: 800, lineHeight: 1, color: "#0f1f3d", marginTop: -6 }}>{sum.score === null ? "—" : sum.score.toLocaleString("id-ID")}</div>
        <div style={{ fontWeight: 700, color: "#0f1f3d", marginTop: 4 }}>Mortgage Readiness Score</div>
        <div style={{ fontSize: compact ? "7.5pt" : 12, color: "#4a5873" }}>skala 1–1.000{sum.provisional ? " · sementara" : ""}</div>
      </div>
      <div style={{ display: "grid", gap: 8 }}>
        {row("Risk Grade", sum.grade ? `${sum.grade} · ${gradeText[sum.grade]}` : "Belum ada", lvl ? levelColor[lvl === "high" ? "high" : lvl === "medium" ? "medium" : "low"] : undefined)}
        {row("Peluang persetujuan", lvl ? levelText[lvl] : "Belum ada", lvl ? levelColor[lvl] : undefined)}
        {row("Plafon disarankan", sum.recommended ? "Rp " + sum.recommended.toLocaleString("id-ID") : lvl === "low" ? "Belum direkomendasikan" : "—")}
        <div style={{ padding: "8px 12px", border: "1px solid #dfe6f2", borderRadius: 10, background: "#fff" }}>
          <b style={{ fontSize: compact ? "9pt" : 14, color: "#0f1f3d" }}>Poin utama</b>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18, color: "#4a5873", fontSize: compact ? "8.5pt" : 13 }}>{sum.insights.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
        <span style={{ fontSize: compact ? "7pt" : 11, color: "#6b7894" }}>Gabungan seluruh indikator profil dan kredit. Batas grade (750 dan 500), peluang persetujuan, dan plafon (bunga 7%, tenor maksimum) adalah asumsi sementara, bukan ketetapan BTN.</span>
      </div>
    </div>
  );
}
