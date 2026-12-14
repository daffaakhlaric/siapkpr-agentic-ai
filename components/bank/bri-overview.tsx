"use client";
// Tab Ringkasan nasabah Bank BRI (demo): strip angka, memo kredit yang disusun dari data nyata, verifikasi silang, dan panel sumber.
// Semua angka berasal dari sistem: simulasi KPR yang dikirim Jennie di chat, penghasilan jawaban nasabah, cicilan di SLIK, dan dokumen yang masuk.
// Tidak ada angka karangan: yang belum ada tampil "belum ada". Keputusan kredit tetap di tombol Setujui KPR (manusia).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { WORK_TABS, type WorkTab } from "@/lib/v4/meja-analis";
import { bankStructure, fiveC, interview, plafonOptions } from "@/lib/v4/bri-analysis";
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

export function BriOverview({ id, state, onTab, fallback, initialTab = "ver" }: { id: string; state: State; onTab: (t: string) => void; fallback: React.ReactNode; initialTab?: WorkTab }) {
  const qc = useQueryClient();
  const [ws, setWs] = useState<WorkTab>(initialTab);
  const [rev, setRev] = useState<Record<string, boolean>>({});
  const [pl, setPl] = useState<number | null>(null);
  const [tn, setTn] = useState<number | null>(null);
  const [approving, setApproving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["agent", { resource: "portal-summary", lead_id: id }], queryFn: () => agentApi<{ summary: Summary | null }>({ resource: "portal-summary", lead_id: id }), refetchInterval: 15_000 });
  const [src, setSrc] = useState<Src | null>(null);
  const [side, setSide] = useState<"sumber" | "dokumen">("sumber");
  const s = q.data?.summary;
  if (q.isLoading) return <Empty title="Memuat ringkasan">Mengambil data pengajuan.</Empty>;
  // Nasabah BRI yang bukan dari portal memakai ringkasan bawaan.
  if (!s) return <>{fallback}</>;

  const revCount = WORK_TABS.filter(([t]) => rev[t]).length;
  const docsOk = s.docs.filter((d) => d.status).length;
  const racOk = s.rac?.checks.filter((c) => c.ok).length ?? null;
  const dbrTone: Tone = s.dbr === null ? "grey" : s.dbr <= s.dbr_max ? "green" : "red";
  const stressTone: Tone = s.dbr_stress === null ? "grey" : s.dbr_stress <= s.dbr_stress_max ? "green" : "red";
  const e = (() => { try { return initialEnrichment(state); } catch { return null; } })();
  const cross = crossChecks(state.financial_documents || [], "borrower", e?.borrower.name);
  const known = cross.filter((c) => c.status !== "unknown");
  const sim = s.sim;
  const cs = fiveC(s), iv = interview(s, known);
  const plafons = plafonOptions(s), plafon = pl ?? sim.loan, tenor = tn ?? sim.tenor, st = bankStructure(s, plafon, tenor);
  const canApprove = s.stage === "dokumen" || s.stage === "persetujuan";
  const approve = async () => {
    if (!window.confirm("Setujui KPR ini dan kirim SP3K ke WhatsApp nasabah sekarang?")) return;
    setApproving(true); setErr(null);
    try { await agentApi({ action: "portal-decision", lead_id: id, decision: "setuju" }, "POST"); await qc.invalidateQueries({ queryKey: ["agent"] }); }
    catch (e) { setErr(e instanceof Error ? e.message : "Gagal menyetujui."); } finally { setApproving(false); }
  };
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
      <nav aria-label="Tanggung jawab analis" style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 6 }}>
        {WORK_TABS.map(([t, l, , sub]) => { const on = t === ws, done = !!rev[t]; return (
          <button key={t} type="button" onClick={() => setWs(t)} style={{ textAlign: "left", display: "grid", gap: 2, padding: "9px 10px", border: on ? "1px solid #00529c" : "1px solid #e6eaee", boxShadow: on ? "0 0 0 1px #00529c" : undefined, borderRadius: 10, background: on ? "#f7fafe" : "#fff", cursor: "pointer", font: "inherit", color: "inherit" }}>
            <b style={{ fontSize: 13 }}>{done ? "✓ " : ""}{l}</b><small className="bk-sub">{done ? "ditelaah" : sub.split(",")[0]}</small>
          </button>); })}
      </nav>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.6fr) minmax(260px, 1fr)", gap: 16, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 16 }}>
          {ws === "ver" && <>
            <Card title="Dokumen" sub={`${docsOk} dari ${s.docs.length} diterima`}>
              <ul className="bk-list">{s.docs.map((d) => <li key={d.id}><Badge tone={d.status === "ada" ? "green" : d.status === "lewati" ? "grey" : "amber"}>{d.status === "ada" ? "Diterima" : d.status === "lewati" ? "Dilewati" : "Belum"}</Badge><span className="grow">{d.label}{d.count > 1 ? <span className="bk-sub"> · {d.count} file</span> : null}</span></li>)}</ul>
              <p className="bk-sub" style={{ margin: "8px 0 0" }}>"Diterima" berarti berkas masuk dari WhatsApp. Keaslian dan kesesuaian isi dicocokkan di kartu Verifikasi silang setelah dokumen terbaca.</p>
            </Card>
            <Card title="Verifikasi silang" sub={known.length ? `${known.filter((c) => c.status === "match").length} dari ${known.length} pemeriksaan cocok` : "Dokumen belum terbaca, jadi belum ada yang bisa dicocokkan"}>
              {known.length ? <ul className="bk-list">{known.map((c) => <li key={c.label} style={{ alignItems: "flex-start" }}><Badge tone={c.status === "match" ? "green" : "amber"}>{c.status === "match" ? "OK" : "Perlu cek"}</Badge><span className="grow"><b>{c.label}</b> <span className="bk-sub">{c.detail}</span></span></li>)}</ul>
                : <Notice>Slip gaji, rekening koran, dan KTP yang dikirim nasabah dibaca otomatis di tab Dokumen. Setelah terbaca, hasil pencocokan muncul di sini.</Notice>}
            </Card>
            {s.rac && <Card title="Pemeriksaan RAC" sub={`${racOk} dari ${s.rac.checks.length} terpenuhi`}><ul className="bk-list">{s.rac.checks.map((c) => <li key={c.label} style={{ alignItems: "flex-start" }}><Badge tone={c.ok ? "green" : "amber"}>{c.ok ? "OK" : "Perlu cek"}</Badge><span className="grow"><b>{c.label}</b> <span className="bk-sub">{c.value}</span></span></li>)}</ul></Card>}
          </>}
          {ws === "cap" && (
            <Card title="Analisis kemampuan bayar" sub="Arus kas bulanan dari data sistem. Klik angka untuk sumbernya.">
              <div style={{ display: "grid", gap: 0 }}>
                {[
                  { l: "Pendapatan bersih", n: s.income_source ?? "belum ada", v: <Fig src={incomeSrc} set={setSrc}>{fmtRp(s.income)}</Fig> },
                  { l: "Cicilan berjalan", n: "dari SLIK (estimasi cicilan)", v: <Fig src={oblSrc} set={setSrc}>− {fmtRp(s.obligations_total)}</Fig> },
                  { l: "Cicilan KPR baru", n: `bunga promo ${rate(sim.promo_rate)} · ${sim.tenor} th`, v: <Fig src={simSrc} set={setSrc}>− {fmtRp(sim.promo_installment)}</Fig> },
                  { l: "Sisa per bulan", n: "sebelum pengeluaran rutin (belum dihitung dari mutasi)", v: <b>{s.income ? fmtRp(s.income - s.obligations_total - sim.promo_installment) : "belum ada"}</b> },
                ].map((r) => <div key={r.l} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "9px 0", borderTop: "1px solid #f0f3f5" }}><span style={{ display: "grid" }}><span>{r.l}</span><small className="bk-sub">{r.n}</small></span><span>{r.v}</span></div>)}
              </div>
              <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                {([["DBR (bunga promo)", s.dbr, s.dbr_max, dbrSrc], ["DBR stress (bunga 11%)", s.dbr_stress, s.dbr_stress_max, stressSrc]] as const).map(([l, v, max, sr]) => (
                  <div key={l} style={{ display: "grid", gap: 4 }}>
                    <span style={{ display: "flex", justifyContent: "space-between" }}><span>{l}</span>{v === null ? <b>belum ada</b> : <Fig src={sr} set={setSrc}>{pct(v)}</Fig>}</span>
                    <span style={{ position: "relative", height: 10, background: "#eef1f4", borderRadius: 5, overflow: "hidden", display: "block" }}>
                      {v !== null && <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: Math.min(100, (v / 0.6) * 100) + "%", background: v <= max ? "#087c80" : "#b42318", borderRadius: 5 }} />}
                      <span style={{ position: "absolute", left: (max / 0.6) * 100 + "%", top: -2, bottom: -2, width: 2, background: "#15232e" }} /></span>
                    <small className="bk-sub">Garis hitam = batas {max * 100}% (skala 0–60%).</small>
                  </div>))}
              </div>
              <p className="bk-sub" style={{ margin: "12px 0 0" }}>Uang muka {sim.dp_pct}% = {fmtRp(sim.dp)}. Dana tersedia belum diverifikasi; dibaca dari rekening koran setelah dokumen terbaca.</p>
            </Card>
          )}
          {ws === "c5" && (
            <Card title="Prinsip analisis kredit 5C" sub="Label dari aturan, bukan skor model AI.">
              <div style={{ display: "grid", gap: 8 }}>{cs.map((c) => (
                <div key={c.n} style={{ display: "grid", gridTemplateColumns: "130px 1fr", gap: 12, padding: "10px 12px", border: "1px solid #eef1f4", borderRadius: 10 }}>
                  <span style={{ display: "grid", gap: 4, justifyItems: "start" }}><b>{c.n}</b><small className="bk-sub">{c.d}</small><Badge tone={c.lv === "Kuat" ? "green" : c.lv === "Cukup" ? "blue" : c.lv === "Belum ada data" ? "grey" : c.lv === "Lemah" ? "red" : "amber"}>{c.lv}</Badge></span>
                  <span style={{ fontSize: 13.5, lineHeight: 1.55 }}>{c.t}</span>
                </div>))}</div>
            </Card>
          )}
          {ws === "iv" && (
            <Card title="Wawancara & konfirmasi" sub="Pertanyaan disusun otomatis dari temuan berkas.">
              <div style={{ display: "grid", gap: 10 }}>
                <div style={{ background: iv.need.tone === "green" ? "#ecfdf5" : iv.need.tone === "amber" ? "#fff7ef" : "#fef2f2", borderRadius: 10, padding: "10px 12px" }}><b>{iv.need.k}</b> <span className="bk-sub">{iv.need.why}</span></div>
                <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 8 }}>{iv.qs.map((q) => <li key={q.q}><b style={{ fontSize: 13.5 }}>{q.q}</b><br /><small className="bk-sub">Tujuan: {q.why}</small></li>)}</ol>
                <b className="bk-sub" style={{ fontSize: 11, letterSpacing: ".06em" }}>KONFIRMASI PIHAK TERKAIT</b>
                {iv.third.map((t) => <div key={t.who} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><span style={{ flex: 1 }}><b>{t.who}</b> · {t.what}</span><Badge tone="amber">{t.st}</Badge></div>)}
                <div><Button variant="secondary" onClick={() => onTab("percakapan")}>Kirim pertanyaan lewat Jennie (tab Percakapan)</Button></div>
              </div>
            </Card>
          )}
          {ws === "memo" && <>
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
              </div>
            </Card>
            <Card title="Rekomendasi struktur kredit" sub="Hitung ulang plafon dan tenor. Keputusan tetap di pemutus.">
              <div style={{ display: "grid", gap: 10 }}>
                <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                  <div><small className="bk-sub"><b>Plafon</b></small><div style={{ display: "flex", gap: 4, marginTop: 4 }}>{plafons.map((v) => <Button key={v} size="sm" variant={v === plafon ? "primary" : "secondary"} onClick={() => setPl(v)}>{fmtRp(v)}</Button>)}</div></div>
                  <div><small className="bk-sub"><b>Tenor</b></small><div style={{ display: "flex", gap: 4, marginTop: 4 }}>{[15, 20, 25].map((t) => <Button key={t} size="sm" variant={t === tenor ? "primary" : "secondary"} onClick={() => setTn(t)}>{t} th</Button>)}</div></div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
                  {[["Cicilan promo", fmtRp(st.inst)], ["Cicilan bunga 11%", fmtRp(st.instStress)], ["DBR", pct(st.dbr)], ["DBR stress", pct(st.stress)]].map(([l, v]) => <div key={l} style={{ background: "#f4f6f8", borderRadius: 8, padding: "8px 10px" }}><small className="bk-sub">{l}</small><br /><b>{v}</b></div>)}
                </div>
                <div><b>Rekomendasi analis: </b><b style={{ color: st.tone === "green" ? "#067647" : "#b42318" }}>{st.rec}</b> <span className="bk-sub">Label dari aturan, bukan keputusan.</span></div>
                {canApprove ? <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <Button disabled={approving} onClick={approve}>{approving ? "Mengirim SP3K…" : "Setujui KPR dan kirim SP3K"}</Button>
                  <small className="bk-sub">SP3K dikirim ke WhatsApp nasabah. Tindakan ini keputusan manusia.</small></div>
                  : s.approval?.status === "disetujui" ? <Notice tone="success">KPR sudah disetujui{s.times.sp3k_at ? `, SP3K terkirim ${fmtWhen(s.times.sp3k_at)}` : ""}.</Notice>
                  : <Notice>Tombol setujui aktif setelah dokumen lengkap.</Notice>}
                {err && <p role="alert" style={{ color: "#b42318", margin: 0 }}>{err}</p>}
              </div>
            </Card>
          </>}
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <Button size="sm" variant={rev[ws] ? "secondary" : "primary"} onClick={() => setRev({ ...rev, [ws]: !rev[ws] })}>{rev[ws] ? "✓ Sudah ditelaah · batalkan" : "Tandai bagian ini sudah ditelaah"}</Button>
            <small className="bk-sub">{revCount} dari 5 bagian ditandai (catatan layar ini, belum tersimpan di audit).</small>
          </div>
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
              ) : <p className="bk-sub" style={{ margin: 0 }}>Klik angka untuk melihat dari mana angka itu berasal.</p>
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
