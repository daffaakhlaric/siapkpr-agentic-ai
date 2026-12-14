"use client";
// Tab Ringkasan nasabah Bank BRI (demo): strip angka, memo kredit yang disusun dari data nyata, verifikasi silang, dan panel sumber.
// Semua angka berasal dari sistem: simulasi KPR yang dikirim Jennie di chat, penghasilan jawaban nasabah, cicilan di SLIK, dan dokumen yang masuk.
// Tidak ada angka karangan: yang belum ada tampil "belum ada". Keputusan kredit tetap di tombol Setujui KPR (manusia).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { agentApi } from "@/lib/v4/agent/client";
import type { State } from "@/lib/v4/engine";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { crossChecks } from "@/lib/v4/document-readout";
import { Badge, Button, Card, Empty, Notice, fmtRp, fmtWhen, type Tone } from "./ui";

type Check = { label: string; value: string; ok: boolean };
type Summary = {
  app_no: string | null; stage: string; product: string;
  house: { name: string; cluster: string; price: number; developer: string };
  sim: { price: number; dp_pct: number; dp: number; loan: number; tenor: number; promo_rate: number; promo_installment: number; float_rate: number; float_installment: number; saved_at: string };
  income: number | null; income_source: string | null; has_slik: boolean; kol: number | null;
  obligations: { type: string; kol: number | null; cicilan: number; baki: number | null }[]; obligations_total: number;
  dbr: number | null; dbr_stress: number | null; dbr_max: number; dbr_stress_max: number; ltv: number;
  rac: { checks: Check[]; passed: boolean } | null; score: number | null;
  docs: { id: string; label: string; status: "ada" | "lewati" | null; count: number }[];
  approval: { status: string } | null;
  times: { started_at: string; applied_at: string | null; docs_done_at: string | null; sp3k_at: string | null };
};
type Src = { title: string; value: string; lines: string[] };

const pct = (v: number | null) => (v === null ? "belum ada" : (v * 100).toFixed(1).replace(".", ",") + "%");
const rate = (v: number) => String(+(v * 100).toFixed(2)).replace(".", ",") + "%";
const stageText: Record<string, string> = { rumah: "memilih rumah", berjalan: "KTP dan SLIK berjalan", penghasilan: "menunggu jawaban penghasilan", dokumen: "mengumpulkan dokumen", ditolak: "ditutup di tahap SLIK", persetujuan: "menunggu keputusan", sp3k: "SP3K terkirim", akad: "memilih jadwal akad", selesai: "akad terjadwal" };

/** Angka yang bisa diklik: membuka panel Sumber di kanan. */
function Fig({ src, set, children }: { src: Src; set: (s: Src) => void; children: React.ReactNode }) {
  return <button type="button" className="bk-fig" onClick={() => set(src)} style={{ background: "none", border: 0, padding: 0, font: "inherit", fontWeight: 700, color: "var(--bk-blue, #1d4ed8)", borderBottom: "1px dotted currentColor", cursor: "pointer" }}>{children}</button>;
}

export function BriOverview({ id, state, onTab, fallback }: { id: string; state: State; onTab: (t: string) => void; fallback: React.ReactNode }) {
  const q = useQuery({ queryKey: ["agent", { resource: "portal-summary", lead_id: id }], queryFn: () => agentApi<{ summary: Summary | null }>({ resource: "portal-summary", lead_id: id }), refetchInterval: 15_000 });
  const [src, setSrc] = useState<Src | null>(null);
  const [side, setSide] = useState<"sumber" | "dokumen">("sumber");
  const s = q.data?.summary;
  if (q.isLoading) return <Empty title="Memuat ringkasan">Mengambil data pengajuan.</Empty>;
  // Nasabah BRI yang bukan dari portal memakai ringkasan bawaan.
  if (!s) return <>{fallback}</>;

  const docsOk = s.docs.filter((d) => d.status).length;
  const racOk = s.rac?.checks.filter((c) => c.ok).length ?? null;
  const dbrTone: Tone = s.dbr === null ? "grey" : s.dbr <= s.dbr_max ? "green" : "red";
  const stressTone: Tone = s.dbr_stress === null ? "grey" : s.dbr_stress <= s.dbr_stress_max ? "green" : "red";
  const e = (() => { try { return initialEnrichment(state); } catch { return null; } })();
  const cross = crossChecks(state.financial_documents || [], "borrower", e?.borrower.name);
  const known = cross.filter((c) => c.status !== "unknown");
  const sim = s.sim;
  const simSrc: Src = { title: "Simulasi KPR", value: fmtRp(sim.loan), lines: [`Dihitung Jennie dan dikirim ke nasabah di chat WhatsApp (${fmtWhen(sim.saved_at)}).`, `Harga ${fmtRp(sim.price)}, uang muka ${sim.dp_pct}% (${fmtRp(sim.dp)}), plafon ${fmtRp(sim.loan)}, tenor ${sim.tenor} tahun.`, `Angsuran promo ${rate(sim.promo_rate)} fix 3 tahun: ${fmtRp(sim.promo_installment)}. Floating ${rate(sim.float_rate)}: ${fmtRp(sim.float_installment)}.`, "Juga tersimpan di profil properti nasabah (tab Profil keuangan dan Simulasi)."] };
  const incomeSrc: Src = { title: "Penghasilan bersih", value: fmtRp(s.income), lines: [s.income_source ? `${s.income_source}. Belum dicocokkan dengan slip gaji atau mutasi rekening.` : "Nasabah belum menjawab pertanyaan penghasilan."] };
  const oblSrc: Src = { title: "Cicilan berjalan", value: fmtRp(s.obligations_total), lines: s.obligations.length ? [...s.obligations.map((o) => `${o.type}${o.kol ? ` · Kol ${o.kol}` : ""}: ${fmtRp(o.cicilan)} per bulan${o.baki ? ` (baki debet ${fmtRp(o.baki)})` : ""}`), "Sumber: hasil SLIK OJK, kolom estimasi cicilan. Untuk kartu kredit angka ini estimasi dari SLIK, bukan tagihan bulanan sebenarnya."] : ["Tidak ada fasilitas berjalan dengan cicilan di hasil SLIK."] };
  const total = sim.promo_installment + s.obligations_total, totalStress = sim.float_installment + s.obligations_total;
  const dbrSrc: Src = { title: "DBR (bunga promo)", value: pct(s.dbr), lines: [`DBR = total cicilan utang per bulan ÷ penghasilan bersih per bulan × 100%.`, `Total cicilan = angsuran KPR ${fmtRp(sim.promo_installment)} + cicilan berjalan ${fmtRp(s.obligations_total)} = ${fmtRp(total)}.`, s.income ? `${fmtRp(total)} ÷ ${fmtRp(s.income)} = ${pct(s.dbr)}. Batas ${s.dbr_max * 100}%.` : "Penghasilan belum ada, DBR belum bisa dihitung."] };
  const stressSrc: Src = { title: "DBR stress test (bunga 11%)", value: pct(s.dbr_stress), lines: [`Angsuran KPR dengan bunga floating ${rate(sim.float_rate)}: ${fmtRp(sim.float_installment)}.`, `Total cicilan = ${fmtRp(sim.float_installment)} + ${fmtRp(s.obligations_total)} = ${fmtRp(totalStress)}.`, s.income ? `${fmtRp(totalStress)} ÷ ${fmtRp(s.income)} = ${pct(s.dbr_stress)}. Batas ${s.dbr_stress_max * 100}%.` : "Penghasilan belum ada."] };
  const tiles: { k: string; v: React.ReactNode; sub: string; tone?: Tone }[] = [
    { k: "SLIK", v: s.kol ? `Kol ${s.kol}` : "belum ada", sub: s.has_slik ? `${s.obligations.length} fasilitas bercicilan` : "menunggu pemeriksaan", tone: s.kol === null ? "grey" : s.kol <= 2 ? "green" : "red" },
    { k: "DBR", v: pct(s.dbr), sub: `bunga promo · batas ${s.dbr_max * 100}%`, tone: dbrTone },
    { k: "DBR stress", v: pct(s.dbr_stress), sub: `bunga 11% · batas ${s.dbr_stress_max * 100}%`, tone: stressTone },
    { k: "RAC bank", v: racOk === null ? "belum ada" : `${racOk} / ${s.rac!.checks.length}`, sub: racOk === null ? "menunggu dokumen lengkap" : "terpenuhi", tone: racOk === null ? "grey" : s.rac!.passed ? "green" : "amber" },
    { k: "LTV", v: `${Math.round(s.ltv * 100)}%`, sub: "rumah pertama", tone: s.ltv <= 0.9 + 1e-9 ? "green" : "red" },
    { k: "Dokumen", v: `${docsOk} / ${s.docs.length}`, sub: docsOk === s.docs.length ? "lengkap" : "diterima", tone: docsOk === s.docs.length ? "green" : "amber" },
  ];
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div>
        <span className="bk-sub bk-mono">{[s.app_no, s.product].filter(Boolean).join(" · ")}</span>
        <p className="bk-sub" style={{ margin: "4px 0 0" }}>{s.house.name}, {s.house.cluster} · {s.house.developer} · plafon {fmtRp(sim.loan)} · {sim.tenor} tahun · tahap: {stageText[s.stage] ?? s.stage}</p>
        <p className="bk-sub bk-mono" style={{ margin: "2px 0 0" }}>masuk {fmtWhen(s.times.started_at)}{s.times.docs_done_at ? ` · dokumen lengkap ${fmtWhen(s.times.docs_done_at)}` : ""}{s.times.sp3k_at ? ` · SP3K ${fmtWhen(s.times.sp3k_at)}` : ""}</p>
      </div>
      <Card flush>
        <div className="bk-facts" style={{ padding: "12px 16px" }}>
          {tiles.map((t) => <div key={t.k}><small>{t.k}</small><b style={{ color: t.tone === "red" ? "#b42318" : t.tone === "green" ? "#067647" : undefined }}>{t.v}</b><small>{t.sub}</small></div>)}
        </div>
      </Card>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.6fr) minmax(260px, 1fr)", gap: 16, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 16 }}>
          <Card title="Memo kredit" sub="Disusun otomatis dari data pengajuan. Klik angka untuk melihat sumbernya." action={<Badge tone="blue">Draf agen</Badge>}>
            <div style={{ display: "grid", gap: 12, fontSize: 14, lineHeight: 1.55 }}>
              <div><b className="bk-sub" style={{ fontSize: 11, letterSpacing: ".06em" }}>PENGAJUAN</b><br />
                Mengajukan KPR <Fig src={simSrc} set={setSrc}>{fmtRp(sim.loan)}</Fig> untuk {s.house.name}, harga {fmtRp(sim.price)}, uang muka {sim.dp_pct}%, tenor {sim.tenor} tahun. Angsuran <Fig src={simSrc} set={setSrc}>{fmtRp(sim.promo_installment)}</Fig> per bulan (bunga promo {rate(sim.promo_rate)}), {fmtRp(sim.float_installment)} bila floating {rate(sim.float_rate)}.</div>
              <div><b className="bk-sub" style={{ fontSize: 11, letterSpacing: ".06em" }}>PENGHASILAN</b><br />
                {s.income ? <>Penghasilan bersih <Fig src={incomeSrc} set={setSrc}>{fmtRp(s.income)}</Fig> per bulan, sesuai jawaban nasabah di WhatsApp. Belum dicocokkan dengan slip gaji atau mutasi.</> : "Nasabah belum menjawab pertanyaan penghasilan."}</div>
              <div><b className="bk-sub" style={{ fontSize: 11, letterSpacing: ".06em" }}>KEWAJIBAN DAN SLIK</b><br />
                {s.has_slik ? <>Riwayat kredit Kol {s.kol ?? "—"}. {s.obligations.length ? <>Ada {s.obligations.length} fasilitas berjalan dengan total cicilan <Fig src={oblSrc} set={setSrc}>{fmtRp(s.obligations_total)}</Fig> per bulan.</> : "Tidak ada cicilan berjalan di SLIK."}</> : "Hasil SLIK belum ada."}</div>
              <div><b className="bk-sub" style={{ fontSize: 11, letterSpacing: ".06em" }}>KEMAMPUAN BAYAR</b><br />
                {s.income ? <>DBR <Fig src={dbrSrc} set={setSrc}>{pct(s.dbr)}</Fig> (angsuran KPR + cicilan berjalan ÷ penghasilan), {s.dbr! <= s.dbr_max ? "di bawah" : "melebihi"} batas {s.dbr_max * 100}%. Stress test bunga 11%: <Fig src={stressSrc} set={setSrc}>{pct(s.dbr_stress)}</Fig>, {s.dbr_stress! <= s.dbr_stress_max ? "di bawah" : "melebihi"} batas {s.dbr_stress_max * 100}%.</> : "DBR belum bisa dihitung karena penghasilan belum ada."}</div>
              <div><b className="bk-sub" style={{ fontSize: 11, letterSpacing: ".06em" }}>AGUNAN</b><br />
                LTV {Math.round(s.ltv * 100)}% untuk rumah pertama (batas 90%). Developer mitra: {s.house.developer}.</div>
              {s.rac && <div style={{ background: "#f4f6f8", borderRadius: 8, padding: "10px 12px" }}><b>Rekomendasi agen: </b>{s.rac.passed ? "semua pemeriksaan RAC terpenuhi, lanjut ke keputusan." : `${s.rac.checks.filter((c) => !c.ok).length} pemeriksaan RAC belum terpenuhi, perlu ditinjau sebelum diputuskan.`} <span className="bk-sub">Label dari aturan, bukan keputusan.</span></div>}
            </div>
          </Card>
          {s.rac && (
            <Card title="Pemeriksaan RAC" sub={`${racOk} dari ${s.rac.checks.length} terpenuhi`}>
              <ul className="bk-list">{s.rac.checks.map((c) => <li key={c.label} style={{ alignItems: "flex-start" }}><Badge tone={c.ok ? "green" : "amber"}>{c.ok ? "OK" : "Perlu cek"}</Badge><span className="grow"><b>{c.label}</b> <span className="bk-sub">{c.value}</span></span></li>)}</ul>
            </Card>
          )}
          <Card title="Verifikasi silang" sub={known.length ? `${known.filter((c) => c.status === "match").length} dari ${known.length} pemeriksaan cocok` : "Dokumen belum terbaca, jadi belum ada yang bisa dicocokkan"}>
            {known.length ? (
              <ul className="bk-list">{known.map((c) => <li key={c.label} style={{ alignItems: "flex-start" }}><Badge tone={c.status === "match" ? "green" : "amber"}>{c.status === "match" ? "OK" : "Perlu cek"}</Badge><span className="grow"><b>{c.label}</b> <span className="bk-sub">{c.detail}</span></span></li>)}</ul>
            ) : <Notice>Slip gaji, rekening koran, dan KTP yang dikirim nasabah dibaca otomatis di tab Dokumen. Setelah terbaca, hasil pencocokan muncul di sini.</Notice>}
          </Card>
        </div>
        <Card flush>
          <div role="tablist" style={{ display: "flex", gap: 4, padding: "10px 12px 0", borderBottom: "1px solid #e4e7ec" }}>
            {([["sumber", "Sumber"], ["dokumen", "Dokumen"]] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={side === k} onClick={() => setSide(k)} style={{ background: "none", border: 0, padding: "8px 10px", font: "inherit", fontWeight: side === k ? 700 : 500, borderBottom: side === k ? "2px solid #0b6bcb" : "2px solid transparent", cursor: "pointer" }}>{l}</button>)}
          </div>
          <div style={{ padding: 16 }}>
            {side === "sumber" ? (
              src ? (
                <div style={{ display: "grid", gap: 8 }}>
                  <small className="bk-sub">{src.title}</small>
                  <b style={{ fontSize: 22 }}>{src.value}</b>
                  {src.lines.map((l) => <p key={l} className="bk-sub" style={{ margin: 0 }}>{l}</p>)}
                </div>
              ) : <p className="bk-sub" style={{ margin: 0 }}>Klik angka di memo untuk melihat dari mana angka itu berasal.</p>
            ) : (
              <div style={{ display: "grid", gap: 8 }}>
                <ul className="bk-list">{s.docs.map((d) => <li key={d.id}><Badge tone={d.status === "ada" ? "green" : d.status === "lewati" ? "grey" : "amber"}>{d.status === "ada" ? "Diterima" : d.status === "lewati" ? "Dilewati" : "Belum"}</Badge><span className="grow">{d.label}{d.count > 1 ? <span className="bk-sub"> · {d.count} file</span> : null}</span></li>)}</ul>
                <Button variant="secondary" onClick={() => onTab("documents")}>Buka tab Dokumen</Button>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
