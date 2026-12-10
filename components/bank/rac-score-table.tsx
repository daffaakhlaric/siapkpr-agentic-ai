"use client";
// Skor total RAC: variabel utama tab Skor. Satu tabel 14 indikator dengan data lead, skor (100/75/50/25 atau rumus), bobot, poin,
// total 1-1000, hitungan indikator per pita, dan rincian sub tiap indikator yang dibuka dengan klik baris.
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { racMatrix, bandIndex } from "@/lib/v4/rac-matrix";
import { racTotal, type TotalRow } from "@/lib/v4/rac-total";
import { Badge, Card, Provisional } from "./ui";

export type RacRowView = TotalRow & { data: string; subs: [string, string][] };
const dec = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 });
const tone = (s: number | null) => (s === null ? "none" : s >= 100 ? "s100" : s >= 75 ? "s75" : s >= 50 ? "s50" : "s25");
const srcText = { resmi: "resmi", pratinjau: "pratinjau", sementara: "sementara" } as const;

export function RacScoreTable({ rows, title = "Skor total RAC", defaultOpen }: { rows: RacRowView[]; title?: string; defaultOpen?: string }) {
  const [open, setOpen] = useState<string | null>(defaultOpen ?? null);
  const t = racTotal(rows);
  const matrix = new Map(racMatrix.map((m) => [m.key, m]));
  return (
    <Card
      title={title}
      sub="Tiap indikator diberi skor 100, 75, 50, atau 25 (atau hasil rumus), dikali bobot, lalu dijumlah. Klik baris untuk melihat rincian."
      action={t.provisional ? <Provisional title="Sebagian skor masih pratinjau dari profil atau sementara (rumus belum final). Total resmi hanya bila semua indikator sudah dihitung model." /> : undefined}
    >
      <div className="bk-rt-head">
        <div className="bk-rt-total">
          <span className="bk-eyebrow">Skor total</span>
          <b>{t.score1000 === null ? "—" : t.score1000.toLocaleString("id-ID")}</b>
          <span>dari 1.000{t.score100 !== null ? ` · rata-rata tertimbang ${dec(t.score100)} dari 100` : ""}</span>
        </div>
        <div className="bk-rt-counts" aria-label="Jumlah indikator per skor">
          {([100, 75, 50, 25] as const).map((s) => <span key={s} className={"bk-rt-chip " + tone(s)}><b>{t.counts[s]}</b> indikator skor {s}</span>)}
          {t.counts.other > 0 && <span className="bk-rt-chip"><b>{t.counts.other}</b> hasil rumus lain</span>}
          <span className="bk-rt-chip none"><b>{t.counts.none}</b> belum ada skor</span>
        </div>
        <span className="bk-sub">{t.scoredCount} dari {t.total} indikator terhitung · {t.coverage}% bobot · poin {dec(t.points)} dari {dec(t.weightAll)} bobot. Indikator yang belum punya skor tidak dihitung nol.</span>
      </div>
      <div className="bk-table-wrap">
        <table className="bk-table bk-rt">
          <thead><tr><th>No</th><th>Indikator</th><th>Data lead</th><th className="num">Skor</th><th className="num">Bobot</th><th className="num">Poin</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const m = matrix.get(r.key), hit = bandIndex(r.score), isOpen = open === r.key;
              return [
                <tr key={r.key} className={"bk-rt-row " + tone(r.score) + (isOpen ? " open" : "")} onClick={() => setOpen(isOpen ? null : r.key)}>
                  <td>{i + 1}</td>
                  <td><b>{r.label}</b>{r.source && r.source !== "resmi" && <small>{srcText[r.source]}</small>}</td>
                  <td>{r.data || "—"}</td>
                  <td className="num"><span className={"bk-rt-score " + tone(r.score)}>{r.score === null ? "—" : dec(r.score)}</span></td>
                  <td className="num">{dec(r.weight)}%</td>
                  <td className="num">{r.score === null ? "—" : dec((r.score * r.weight) / 100)}</td>
                  <td className="num"><ChevronDown size={15} style={{ transform: isOpen ? "rotate(180deg)" : undefined }} aria-hidden="true" /></td>
                </tr>,
                isOpen && (
                  <tr key={r.key + "-d"} className="bk-rt-detail"><td colSpan={7}>
                    {r.subs.length > 0 && <ul className="bk-rt-subs">{r.subs.map(([k, v]) => <li key={k}><span>{k}</span><b>{v}</b></li>)}</ul>}
                    {m?.bands && (
                      <div className="bk-rt-bands">
                        {m.bands.map((txt, bi) => <div key={bi} className={hit === bi ? "hit" : ""}><span>Skor {[100, 75, 50, 25][bi]}</span>{txt}</div>)}
                      </div>
                    )}
                    {!r.subs.length && !m?.bands && <span className="bk-sub">Dihitung dari rumus; rincian ada di bagian Credit Score di bawah.</span>}
                    {m?.note && <span className="bk-sub">{m.note}</span>}
                  </td></tr>
                ),
              ];
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
