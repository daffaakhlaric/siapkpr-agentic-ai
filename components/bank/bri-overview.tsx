"use client";
// Tab Ringkasan nasabah Bank BRI, tampilan Meja Analis: header keputusan, strip angka, lima bagian kerja analis,
// memo dengan angka yang bisa dilacak, struktur kredit, dan panel kanan (Sumber, Tanya berkas, Dokumen).
// Semua angka dari data nyata (simulasi chat, jawaban penghasilan, SLIK, hasil baca dokumen). Yang belum ada tampil "belum ada".
// Keputusan kredit selalu oleh manusia: tombol di header mengirim keputusan pemutus ke sistem.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { WORK_TABS, type WorkTab } from "@/lib/v4/meja-analis";
import { bankStructure, fiveC, interview, plafonOptions } from "@/lib/v4/bri-analysis";
import { SUGGESTED_ASKS, askFile, buildFacts, cashRows, crossRows, profileCards, type Ask, type FullSum, type Level } from "@/lib/v4/bri-facts";
import { agentApi } from "@/lib/v4/agent/client";
import type { State } from "@/lib/v4/engine";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { documentTitles } from "@/lib/v4/financial-documents";
import { Badge, Button, Card, Empty, Notice, fmtRp, fmtWhen, type Tone } from "./ui";

const pct = (v: number | null) => (v === null ? "belum ada" : (v * 100).toFixed(1).replace(".", ",") + "%");
const rate = (v: number) => String(+(v * 100).toFixed(2)).replace(".", ",") + "%";
const col = (t?: string) => (t === "red" ? "#b42318" : t === "green" ? "#067647" : t === "amber" ? "#92400e" : undefined);
const lvTone = (l: string): Tone => (l === "OK" || l === "Kuat" || l === "Terverifikasi" || l === "Cocok" ? "green" : l === "Perlu cek" || l === "Cukup" || l === "Perlu perhatian" ? "amber" : l === "Lemah" ? "red" : "grey");
const head: React.CSSProperties = { fontSize: 11.5, fontWeight: 800, letterSpacing: ".04em", color: "#5f6e7c" };
const stageText: Record<string, string> = { rumah: "memilih rumah", berjalan: "KTP dan SLIK berjalan", penghasilan: "menunggu jawaban penghasilan", dokumen: "mengumpulkan dokumen", ditolak: "ditutup di tahap SLIK", persetujuan: "menunggu keputusan", sp3k: "SP3K terkirim", akad: "memilih jadwal akad", selesai: "akad terjadwal" };

function Stats({ items }: { items: { l: string; v: string; n: string; tone?: string }[] }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, border: "1px solid #e6eaee", borderRadius: 10, background: "#fff" }}>
      {items.map((x, i) => (
        <div key={x.l} style={{ display: "flex", flexDirection: "column", padding: "10px 12px", borderRight: i < items.length - 1 ? "1px solid #f0f3f5" : 0 }}>
          <small className="bk-sub">{x.l}</small><b style={{ fontSize: 17, color: col(x.tone) }}>{x.v}</b><small className="bk-sub">{x.n}</small>
        </div>
      ))}
    </div>
  );
}

export function BriOverview({ id, state, onTab, fallback, initialTab = "ver" }: { id: string; state: State; onTab: (t: string) => void; fallback: React.ReactNode; initialTab?: WorkTab }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["agent", { resource: "portal-summary", lead_id: id }], queryFn: () => agentApi<{ summary: FullSum | null }>({ resource: "portal-summary", lead_id: id }), refetchInterval: 15_000 });
  const [ws, setWs] = useState<WorkTab>(initialTab);
  const [rev, setRev] = useState<Record<string, boolean>>({});
  const [pl, setPl] = useState<number | null>(null);
  const [tn, setTn] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [fwd, setFwd] = useState(false);
  const [fid, setFid] = useState("sim");
  const [side, setSide] = useState<"src" | "ask" | "doc">("src");
  const [asked, setAsked] = useState<Ask | null>(null);
  const [typed, setTyped] = useState("");
  const [sent, setSent] = useState<Record<string, "sending" | "sent" | string>>({});
  const storeKey = "bri-telaah:" + id;
  useEffect(() => { try { const v = window.localStorage.getItem(storeKey); if (v) setRev(JSON.parse(v)); } catch { /* abaikan */ } }, [storeKey]);
  const mark = (t: string) => { const n = { ...rev, [t]: !rev[t] }; setRev(n); try { window.localStorage.setItem(storeKey, JSON.stringify(n)); } catch { /* abaikan */ } };

  const s = q.data?.summary;
  const now = useMemo(() => new Date(), []);
  const docs = state.financial_documents || [];
  const e = useMemo(() => { try { return initialEnrichment(state); } catch { return null; } }, [state]);
  const b = e?.borrower;
  const facts = useMemo(() => (s ? buildFacts(s, docs, now) : []), [s, docs, now]); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.isLoading) return <Empty title="Memuat ringkasan">Mengambil data pengajuan.</Empty>;
  // Nasabah BRI yang bukan dari portal memakai ringkasan bawaan.
  if (!s) return <>{fallback}</>;

  const keys = facts.map((f) => f.key);
  const fnum = (k: string) => "F" + String(keys.indexOf(k) + 1).padStart(2, "0");
  const f = facts.find((x) => x.key === fid) ?? facts[0];
  const open = (k: string) => { if (!keys.includes(k)) return; setFid(k); setSide("src"); };
  const sim = s.sim;
  const racOk = s.rac?.checks.filter((c) => c.ok).length ?? null;
  const docsOk = s.docs.filter((d) => d.status).length;
  const cross = crossRows(docs, b?.name, { birth_date: b?.birth_date || b?.manual_birth_date, dependent_category: b?.dependent_category });
  const known = cross.filter((c) => c.level !== "Kurang").map((c) => ({ label: c.label, status: c.level === "OK" ? "match" : "mismatch", detail: c.detail }));
  const cs = fiveC(s), iv = interview(s, known);
  const prof = profileCards(s, docs, now), cash = cashRows(s, docs);
  const plafons = plafonOptions(s), plafon = pl ?? sim.loan, tenor = tn ?? sim.tenor, st = bankStructure(s, plafon, tenor);
  const revCount = WORK_TABS.filter(([t]) => rev[t]).length;
  const canDecide = s.stage === "dokumen" || s.stage === "persetujuan";
  const attention = cross.filter((c) => c.level !== "OK").length + (s.rac ? s.rac.checks.filter((c) => !c.ok).length : 0);
  const status = (t: WorkTab): ["ok" | "warn" | "bad", string] => {
    if (t === "ver") return cross.some((c) => c.level === "Perlu cek") ? ["warn", `${cross.filter((c) => c.level === "Perlu cek").length} temuan perlu dicek`] : cross.length && cross.every((c) => c.level === "OK") ? ["ok", "semua cocok"] : ["warn", `${docsOk}/${s.docs.length} dokumen diterima`];
    if (t === "cap") return s.dbr === null ? ["warn", "penghasilan belum ada"] : s.dbr > s.dbr_max ? ["bad", "DBR melewati batas"] : (s.dbr_stress ?? 0) > s.dbr_stress_max ? ["warn", "stress test melewati batas"] : ["ok", `DBR ${pct(s.dbr)}`];
    if (t === "c5") { const lv = cs.map((c) => c.lv); return lv.includes("Lemah") ? ["bad", "ada yang lemah"] : lv.includes("Perlu perhatian") || lv.includes("Belum ada data") ? ["warn", "sebagian belum lengkap"] : ["ok", "kuat / cukup"]; }
    if (t === "iv") return [iv.need.tone === "red" ? "bad" : iv.need.tone === "amber" ? "warn" : "ok", iv.need.k.replace("Wawancara ", "")];
    return [st.tone === "green" ? "ok" : "bad", st.rec.split(":")[0]];
  };

  const decide = async (decision: "setuju" | "syarat" | "info" | "tolak") => {
    let note: string | undefined;
    if (decision === "setuju") { if (!window.confirm("Setujui KPR ini dan kirim SP3K ke WhatsApp nasabah sekarang?")) return; }
    else {
      const ask = decision === "syarat" ? "Tulis syarat yang harus dipenuhi nasabah (akan dicantumkan di pesan SP3K):" : decision === "info" ? "Dokumen atau informasi apa yang perlu dilengkapi nasabah?" : "Tulis alasan penolakan (dicatat di audit, tidak dikirim ke nasabah):";
      const v = window.prompt(ask, ""); if (v === null) return; note = v.trim();
      if (decision !== "info" && !note) { setMsg({ tone: "error", text: "Catatan wajib diisi." }); return; }
    }
    setBusy(true); setMsg(null);
    try {
      await agentApi({ action: "portal-decision", lead_id: id, decision, ...(note ? { note } : {}) }, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
      setMsg({ tone: decision === "tolak" ? "info" : "success", text: decision === "setuju" ? "Disetujui. SP3K diantrekan ke WhatsApp nasabah." : decision === "syarat" ? "Disetujui dengan syarat. SP3K diantrekan beserta syaratnya." : decision === "info" ? "Dikembalikan. Jennie meminta kelengkapan ke nasabah." : "Ditolak. Nasabah diberi kabar singkat oleh Jennie." });
    } catch (x) { setMsg({ tone: "error", text: x instanceof Error ? x.message : "Gagal menyimpan keputusan." }); } finally { setBusy(false); }
  };
  const sendAsk = async (key: string, text: string) => {
    setSent((o) => ({ ...o, [key]: "sending" }));
    try { await agentApi({ action: "portal-ask", lead_id: id, text }, "POST"); setSent((o) => ({ ...o, [key]: "sent" })); }
    catch (x) { setSent((o) => ({ ...o, [key]: "gagal: " + (x instanceof Error ? x.message : "tidak terkirim") })); }
  };
  const approvalBanner = s.approval && s.approval.status !== "menunggu" ? { disetujui: ["success", s.times.sp3k_at ? `Disetujui · SP3K terkirim ${fmtWhen(s.times.sp3k_at)}` : "Disetujui"], info: ["info", "Dikembalikan · menunggu kelengkapan dari nasabah"], ditolak: ["error", "Ditolak"] }[s.approval.status] as ["success" | "info" | "error", string] | undefined : undefined;

  const Fig = ({ k, children }: { k: string; children: React.ReactNode }) => { const on = k === fid && side === "src"; return <button type="button" onClick={() => open(k)} style={{ background: on ? "#ffe9a8" : "#eef4fb", border: 0, borderBottom: "1.5px dotted #00529c", borderRadius: 3, padding: "0 2px", font: "inherit", fontWeight: 700, color: on ? "#15232e" : "#00529c", cursor: "pointer" }}>{children}</button>; };
  const ref = (k?: string) => (k && keys.includes(k) ? <button type="button" className="bk-sub" onClick={() => open(k)} style={{ background: "#eef4fb", border: 0, borderBottom: "1.5px dotted #00529c", borderRadius: 3, color: "#00529c", font: "inherit", fontWeight: 700, cursor: "pointer" }}>{fnum(k)}</button> : null);
  const revBtn = (t: WorkTab, label: string) => <Button size="sm" variant={rev[t] ? "secondary" : "primary"} onClick={() => mark(t)}>{rev[t] ? `✓ ${label} sudah ditelaah · batalkan` : `Tandai ${label.toLowerCase()} sudah ditelaah`}</Button>;
  const cur = WORK_TABS.find((w) => w[0] === ws)!;
  const liveDocs = docs.filter((d) => d.status !== "superseded" && d.status !== "rejected");
  const docRow = (d: (typeof liveDocs)[number]) => {
    const key = d.kind === "salary" ? "slip-" + d.month : d.kind === "statement" ? "stmt-" + d.month : d.kind === "employment" ? "job" : d.kind;
    const rows = cross.filter((c) => c.ev === key), bad = rows.filter((c) => c.level === "Perlu cek"), okRows = rows.filter((c) => c.level === "OK");
    const auth = d.status === "verified" ? "Terverifikasi" : "Belum diverifikasi";
    const fit = bad.length ? "Perlu cek" : okRows.length ? "Cocok" : "Belum dicocokkan";
    return { d, key, auth, fit, note: bad[0]?.detail ?? okRows[0]?.detail ?? "belum ada pemeriksaan silang untuk dokumen ini" };
  };
  const total = sim.promo_installment + s.obligations_total;

  const memoParts: { h: string; body: React.ReactNode }[] = [
    { h: "RINGKASAN", body: <>Mengajukan KPR <Fig k="sim">{fmtRp(sim.loan)}</Fig> untuk {s.house.name}, harga {fmtRp(sim.price)}, uang muka {sim.dp_pct}%, tenor {sim.tenor} tahun. Angsuran <Fig k="sim">{fmtRp(sim.promo_installment)}</Fig> per bulan (bunga promo {rate(sim.promo_rate)}), {fmtRp(sim.float_installment)} bila floating {rate(sim.float_rate)}. {s.income ? <>Penghasilan bersih <Fig k="income">{fmtRp(s.income)}</Fig> per bulan.</> : "Penghasilan belum ada."}</> },
    { h: "KEWAJIBAN & SLIK", body: s.has_slik ? <>Riwayat kredit <Fig k="slik">Kol {s.kol ?? "—"}</Fig>. {s.obligations.length ? <>Ada {s.obligations.length} fasilitas berjalan dengan total cicilan <Fig k="obl">{fmtRp(s.obligations_total)}</Fig> per bulan.</> : "Tidak ada cicilan berjalan di SLIK."}</> : <>Hasil SLIK belum ada.</> },
    { h: "KEMAMPUAN BAYAR", body: s.income ? <>DBR <Fig k="dbr">{pct(s.dbr)}</Fig> ({fmtRp(total)} ÷ {fmtRp(s.income)}), {s.dbr! <= s.dbr_max ? "di bawah" : "melebihi"} batas {s.dbr_max * 100}%. Stress test bunga 11%: <Fig k="stress">{pct(s.dbr_stress)}</Fig>, {s.dbr_stress! <= s.dbr_stress_max ? "di bawah" : "melebihi"} batas {s.dbr_stress_max * 100}%. LTV <Fig k="ltv">{Math.round(s.ltv * 100)}%</Fig>.</> : <>DBR belum bisa dihitung karena penghasilan belum ada.</> },
    ...(attention ? [{ h: "SYARAT YANG DISARANKAN", body: <>{cross.filter((c) => c.level !== "OK").map((c) => <span key={c.label} style={{ display: "block" }}>• {c.level === "Kurang" ? "Lengkapi data untuk" : "Klarifikasi"}: {c.label.toLowerCase()}.</span>)}{s.rac?.checks.filter((c) => !c.ok).map((c) => <span key={c.label} style={{ display: "block" }}>• Penuhi RAC: {c.label.toLowerCase()} ({c.value}).</span>)}</> }] : []),
  ];

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ display: "grid", gap: 3 }}>
          <small className="bk-sub bk-mono">{[s.app_no, s.product].filter(Boolean).join(" · ")}</small>
          <h2 style={{ margin: 0, fontSize: 22 }}>{b?.name || "Nasabah"}</h2>
          <span style={{ fontSize: 13.5 }}>{s.house.name}, {s.house.cluster} · {s.house.developer} · plafon {fmtRp(sim.loan)} · {sim.tenor} tahun · tahap: {stageText[s.stage] ?? s.stage}</span>
          <small className="bk-sub bk-mono">masuk {fmtWhen(s.times.started_at)}{s.times.docs_done_at ? ` · dokumen lengkap ${fmtWhen(s.times.docs_done_at)}` : ""}{s.times.sp3k_at ? ` · SP3K ${fmtWhen(s.times.sp3k_at)}` : ""}</small>
        </div>
        <div style={{ marginLeft: "auto", display: "grid", gap: 6, justifyItems: "end" }}>
          <small className="bk-sub">Keputusan pemutus · {revCount} dari 5 bagian sudah ditelaah analis</small>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Button disabled={busy || !canDecide} onClick={() => decide("setuju")}>Setujui KPR &amp; kirim SP3K</Button>
            <Button variant="secondary" disabled={busy || !canDecide} onClick={() => decide("syarat")}>Setujui dengan syarat</Button>
            <Button variant="secondary" disabled={busy || s.stage !== "persetujuan"} onClick={() => decide("info")}>Kembalikan</Button>
            <Button variant="secondary" disabled={busy || !canDecide} onClick={() => decide("tolak")}>Tolak</Button>
          </div>
          {!canDecide && !approvalBanner && <small className="bk-sub">Tombol aktif setelah dokumen lengkap.</small>}
          {fwd && <small className="bk-sub">Pilih keputusan di tombol di atas.</small>}
        </div>
      </div>
      {approvalBanner && <Notice tone={approvalBanner[0]}><b>{approvalBanner[1]}</b></Notice>}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Stats items={[
        { l: "SLIK", v: s.kol ? `Kol ${s.kol}` : "belum ada", n: s.has_slik ? `${s.obligations.length} fasilitas bercicilan` : "menunggu pemeriksaan", tone: s.kol === null ? undefined : s.kol <= 2 ? "green" : "red" },
        { l: "DBR", v: pct(s.dbr), n: `bunga promo · batas ${s.dbr_max * 100}%`, tone: s.dbr === null ? undefined : s.dbr <= s.dbr_max ? "green" : "red" },
        { l: "DBR stress", v: pct(s.dbr_stress), n: `bunga 11% · batas ${s.dbr_stress_max * 100}%`, tone: s.dbr_stress === null ? undefined : s.dbr_stress <= s.dbr_stress_max ? "green" : "red" },
        { l: "RAC bank", v: racOk === null ? "belum ada" : `${racOk} / ${s.rac!.checks.length}`, n: racOk === null ? "menunggu dokumen lengkap" : "terpenuhi", tone: racOk === null ? undefined : s.rac!.passed ? "green" : "amber" },
        { l: "LTV", v: `${Math.round(s.ltv * 100)}%`, n: "rumah pertama", tone: s.ltv <= 0.9 + 1e-9 ? "green" : "red" },
        { l: "Perlu cek", v: String(attention), n: attention ? "temuan atau RAC" : "tidak ada", tone: attention ? "amber" : "green" },
        { l: "Dokumen", v: `${docsOk} / ${s.docs.length}`, n: docsOk === s.docs.length ? "lengkap" : "diterima", tone: docsOk === s.docs.length ? "green" : "amber" },
      ]} />
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: 16, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
          <nav aria-label="Tanggung jawab analis" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))", gap: 6 }}>
            {WORK_TABS.map(([t, l]) => { const [lv, sub] = status(t), done = !!rev[t], on = t === ws; return (
              <button key={t} type="button" onClick={() => setWs(t)} style={{ textAlign: "left", display: "grid", gap: 2, minWidth: 0, overflow: "hidden", padding: "9px 10px", border: on ? "1px solid #00529c" : "1px solid #e6eaee", boxShadow: on ? "0 0 0 1px #00529c" : undefined, borderRadius: 10, background: on ? "#f7fafe" : "#fff", cursor: "pointer", font: "inherit", color: "inherit" }}>
                <span style={{ display: "flex", gap: 6, alignItems: "center", minWidth: 0 }}><span aria-hidden="true" style={{ flex: "0 0 18px", width: 18, height: 18, borderRadius: 999, fontSize: 11, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center", background: done ? "#087c80" : lv === "ok" ? "#eef1f4" : lv === "warn" ? "#fef3c7" : "#fee2e2", color: done ? "#fff" : lv === "ok" ? "#5f6e7c" : lv === "warn" ? "#92400e" : "#b42318" }}>{done ? "✓" : lv === "ok" ? "•" : "!"}</span><b style={{ fontSize: 13, minWidth: 0, overflowWrap: "anywhere" }}>{l}</b></span>
                <small className="bk-sub">{(done ? "ditelaah · " : "") + sub}</small>
              </button>); })}
          </nav>

          {ws !== "memo" && (
            <Card title={cur[2]} sub={cur[3]} action={<Badge tone="blue">Disiapkan agen</Badge>}>
              <div style={{ display: "grid", gap: 14 }}>
                {ws === "ver" && <>
                  {liveDocs.length ? <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
                    <thead><tr style={{ textAlign: "left", color: "#5f6e7c", fontSize: 12 }}><th style={{ padding: "6px 8px 6px 0" }}>Dokumen</th><th style={{ padding: 6 }}>Keaslian</th><th style={{ padding: 6 }}>Kesesuaian data</th><th /></tr></thead>
                    <tbody>{liveDocs.map(docRow).map((r) => <tr key={r.d.id} style={{ borderTop: "1px solid #f0f3f5", verticalAlign: "top" }}>
                      <td style={{ padding: "9px 8px 9px 0", fontWeight: 700 }}>{documentTitles[r.d.kind] ?? r.d.kind}<br /><small className="bk-sub" style={{ fontWeight: 400 }}>{r.d.month}</small></td>
                      <td style={{ padding: 8 }}><Badge tone={r.auth === "Terverifikasi" ? "green" : "grey"}>{r.auth}</Badge><br /><small className="bk-sub">{r.auth === "Terverifikasi" ? "sudah diverifikasi admin" : "menunggu verifikasi admin"}</small></td>
                      <td style={{ padding: 8 }}><Badge tone={lvTone(r.fit)}>{r.fit}</Badge><br /><small className="bk-sub">{r.note}</small></td>
                      <td style={{ textAlign: "right" }}>{ref(r.key)}</td></tr>)}</tbody></table></div>
                    : <ul className="bk-list">{s.docs.map((d) => <li key={d.id}><Badge tone={d.status === "ada" ? "green" : d.status === "lewati" ? "grey" : "amber"}>{d.status === "ada" ? "Diterima" : d.status === "lewati" ? "Dilewati" : "Belum"}</Badge><span className="grow">{d.label}{d.count > 1 ? <span className="bk-sub"> · {d.count} file</span> : null}</span></li>)}</ul>}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>{prof.map((p) => <div key={p.l} style={{ background: "#f5f7fa", borderRadius: 10, padding: "10px 12px" }}><small className="bk-sub">{p.l}</small><br /><b style={{ color: col(p.tone) }}>{p.v}</b><br /><small className="bk-sub">{p.n}</small></div>)}</div>
                  <div>
                    <span style={head}>VERIFIKASI SILANG · {cross.filter((c) => c.level !== "OK").length ? `${cross.filter((c) => c.level !== "OK").length} perlu perhatian dari ${cross.length}` : `semua ${cross.length} OK`}</span>
                    {cross.map((c, i) => <div key={c.label} style={{ display: "flex", gap: 10, padding: "9px 0", borderTop: "1px solid #f0f3f5", alignItems: "flex-start" }}>
                      <Badge tone={lvTone(c.level)}>{c.level}</Badge>
                      <div style={{ display: "grid", gap: 4, flex: 1 }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{c.label} <span className="bk-sub" style={{ fontWeight: 400 }}>{c.detail}</span></span>
                        <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          {keys.includes(c.ev) && <Button size="sm" variant="secondary" onClick={() => open(c.ev)}>Lihat bukti</Button>}
                          {c.ask && sent["c" + i] !== "sent" && <Button size="sm" disabled={sent["c" + i] === "sending"} onClick={() => sendAsk("c" + i, c.ask!)}>{sent["c" + i] === "sending" ? "Mengirim…" : "Minta ke nasabah"}</Button>}
                          {sent["c" + i] === "sent" && <small style={{ color: "#0b4f52", fontWeight: 600 }}>✓ Jennie mengirim ke WhatsApp nasabah · menunggu jawaban</small>}
                          {sent["c" + i]?.startsWith("gagal") && <small role="alert" style={{ color: "#b42318" }}>{sent["c" + i]}</small>}
                        </span>
                        {c.ask && sent["c" + i] !== "sent" && <small className="bk-sub">Teks ke nasabah: “{c.ask}”</small>}
                      </div></div>)}
                  </div>
                  {s.rac && <div><span style={head}>PEMERIKSAAN RAC · {racOk} dari {s.rac.checks.length} terpenuhi</span>{s.rac.checks.map((c) => <div key={c.label} style={{ display: "flex", gap: 10, padding: "8px 0", borderTop: "1px solid #f0f3f5", alignItems: "flex-start" }}><Badge tone={c.ok ? "green" : "amber"}>{c.ok ? "OK" : "Perlu cek"}</Badge><span style={{ fontSize: 13.5 }}><b>{c.label}</b> <span className="bk-sub">{c.value}</span></span></div>)}</div>}
                </>}
                {ws === "cap" && (
                  <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                    <div style={{ flex: "1 1 320px", minWidth: 0 }}>
                      <span style={head}>ARUS KAS BULANAN</span>
                      {cash.map((r) => <div key={r.l} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "9px 0", borderTop: "1px solid #f0f3f5" }}>
                        <span style={{ display: "grid" }}><span style={{ fontWeight: r.bold ? 700 : 400 }}>{r.l}</span><small className="bk-sub">{r.n}</small></span>
                        <span style={{ display: "flex", gap: 8, alignItems: "center" }}><b style={{ fontSize: r.bold ? 16 : 14 }}>{r.v}</b>{ref(r.ref)}</span></div>)}
                    </div>
                    <div style={{ flex: "1 1 260px", minWidth: 0, display: "grid", gap: 10, alignContent: "start" }}>
                      <span style={head}>RASIO CICILAN</span>
                      {([["DBR (bunga promo)", s.dbr, s.dbr_max, "dbr"], ["DBR stress (bunga 11%)", s.dbr_stress, s.dbr_stress_max, "stress"]] as const).map(([l, v, max, k]) => <div key={l} style={{ display: "grid", gap: 4 }}>
                        <span style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}><span>{l}</span>{v === null ? <b>belum ada</b> : <b style={{ color: v <= max ? "#087c80" : "#b42318" }}>{pct(v)} {ref(k)}</b>}</span>
                        <span style={{ position: "relative", height: 10, background: "#eef1f4", borderRadius: 5, overflow: "hidden", display: "block" }}>
                          {v !== null && <span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: Math.min(100, (v / 0.6) * 100) + "%", background: v <= max ? "#087c80" : "#b42318", borderRadius: 5 }} />}
                          <span style={{ position: "absolute", left: (max / 0.6) * 100 + "%", top: -2, bottom: -2, width: 2, background: "#15232e" }} /></span>
                        <small className="bk-sub">Garis hitam = batas {max * 100}% (skala 0–60%).</small></div>)}
                      <span style={{ ...head, paddingTop: 6 }}>UANG MUKA &amp; DANA</span>
                      <span style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}><span>Uang muka {sim.dp_pct}%</span><b>{fmtRp(sim.dp)}</b></span>
                      <span style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}><span>Saldo rekening terakhir</span><b>{(() => { const x = facts.filter((y) => y.key.startsWith("stmt-")).slice(-1)[0]; return x ? x.value : "belum ada"; })()}</b></span>
                      <small className="bk-sub">Asal dana uang muka belum diverifikasi otomatis; tanyakan lewat wawancara.</small>
                    </div>
                  </div>
                )}
                {ws === "c5" && <div style={{ display: "grid", gap: 8 }}>
                  {cs.map((c) => <div key={c.n} style={{ display: "grid", gridTemplateColumns: "150px 1fr auto", gap: 12, alignItems: "start", padding: "10px 12px", border: "1px solid #eef1f4", borderRadius: 10 }}>
                    <span style={{ display: "grid", gap: 4, justifyItems: "start" }}><b>{c.n}</b><small className="bk-sub">{c.d}</small><Badge tone={lvTone(c.lv)}>{c.lv}</Badge></span>
                    <span style={{ fontSize: 13.5, lineHeight: 1.55, color: "#33495a" }}>{c.t}</span>
                    <span style={{ display: "grid", gap: 4, justifyItems: "end" }}>{ref(({ Character: "slik", Capacity: "dbr", Capital: "sim", Collateral: "ltv", Condition: "job" } as Record<string, string>)[c.n])}</span></div>)}
                  <small className="bk-sub">Label dari aturan, bukan skor model AI.</small></div>}
                {ws === "iv" && <div style={{ display: "grid", gap: 12 }}>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", background: iv.need.tone === "green" ? "#ecfdf5" : iv.need.tone === "amber" ? "#fff7ef" : "#fef2f2", borderRadius: 10, padding: "10px 12px" }}><b>{iv.need.k}</b><small className="bk-sub">{iv.need.why}</small></div>
                  <span style={head}>PANDUAN WAWANCARA DARI AGEN</span>
                  {iv.qs.map((x, i) => <div key={x.q} style={{ display: "flex", gap: 10, padding: "9px 0", borderTop: "1px solid #f0f3f5", alignItems: "flex-start" }}>
                    <span style={{ flex: "0 0 24px", height: 24, borderRadius: 999, background: "#eef4fb", color: "#00529c", fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
                    <div style={{ flex: 1, display: "grid", gap: 4 }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{x.q}</span><small className="bk-sub">Tujuan: {x.why}</small></div>
                    {sent["q" + i] === "sent" ? <Badge tone="green">Terkirim</Badge> : <Button size="sm" variant="secondary" disabled={sent["q" + i] === "sending"} onClick={() => sendAsk("q" + i, x.q)}>{sent["q" + i] === "sending" ? "Mengirim…" : "Kirim lewat Jennie"}</Button>}</div>)}
                  <span style={head}>KONFIRMASI PIHAK TERKAIT</span>
                  {iv.third.map((t) => <div key={t.who} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><span style={{ flex: 1, fontSize: 13.5 }}><b>{t.who}</b> · {t.what}</span><Badge tone="amber">{t.st}</Badge></div>)}
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><Button size="sm" variant="secondary" onClick={() => onTab("percakapan")}>Buka percakapan untuk membaca jawaban</Button><small className="bk-sub">Jawaban nasabah masuk ke tab Percakapan; telepon dan wawancara tatap muka dicatat di tab Catatan bila ada.</small></div>
                </div>}
                <div style={{ borderTop: "1px solid #f0f3f5", paddingTop: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>{revBtn(ws, cur[1])}<small className="bk-sub">Tanda telaah tersimpan di peramban ini.</small></div>
              </div>
            </Card>
          )}

          <Card title="Memo & rekomendasi kredit" sub="Klik angka untuk melihat sumbernya" action={<Badge tone="blue">Draf agen</Badge>}>
            <div style={{ display: "grid", gap: 12 }}>
              {memoParts.map((m) => <div key={m.h}><span style={head}>{m.h}</span><p style={{ margin: "3px 0 0", fontSize: 14.5, lineHeight: 1.65 }}>{m.body}</p></div>)}
              <div style={{ border: "1px solid #cfe0f1", background: "#f7fafe", borderRadius: 12, padding: 14, display: "grid", gap: 10 }}>
                <span style={{ ...head, color: "#00529c" }}>REKOMENDASI STRUKTUR KREDIT</span>
                <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                  <div><small className="bk-sub"><b>Plafon</b></small><div style={{ display: "flex", gap: 4, marginTop: 4 }}>{plafons.map((v) => <Button key={v} size="sm" variant={v === plafon ? "primary" : "secondary"} onClick={() => setPl(v)}>{fmtRp(v)}</Button>)}</div></div>
                  <div><small className="bk-sub"><b>Tenor</b></small><div style={{ display: "flex", gap: 4, marginTop: 4 }}>{[15, 20, 25].map((t) => <Button key={t} size="sm" variant={t === tenor ? "primary" : "secondary"} onClick={() => setTn(t)}>{t} th</Button>)}</div></div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
                  {([[`Cicilan fix ${rate(sim.promo_rate)}`, fmtRp(st.inst), undefined], ["Cicilan bunga 11%", fmtRp(st.instStress), undefined], ["DBR", pct(st.dbr), st.dbr === null ? undefined : st.dbr <= s.dbr_max ? "green" : "red"], ["DBR stress", pct(st.stress), st.stress === null ? undefined : st.stress <= s.dbr_stress_max ? "green" : "red"]] as const).map(([l, v, t]) => <div key={l} style={{ background: "#fff", borderRadius: 8, padding: "8px 10px" }}><small className="bk-sub">{l}</small><br /><b style={{ fontSize: 16, color: col(t) }}>{v}</b></div>)}
                </div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}><small className="bk-sub"><b>Rekomendasi analis</b></small><b style={{ color: col(st.tone) }}>{st.rec}</b><small className="bk-sub">Label dari aturan, bukan keputusan.</small></div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <Button onClick={() => setFwd(true)}>Teruskan ke pemutus</Button>
                  <small className="bk-sub">{fwd ? `✓ Siap diputuskan · ${revCount}/5 bagian ditelaah. Pemutus memilih keputusan di bagian atas halaman.` : revCount < 5 ? `Disarankan menelaah kelima bagian dulu (${revCount}/5)` : "Kelima bagian sudah ditelaah"}</small>
                </div>
              </div>
              <div style={{ borderTop: "1px solid #f0f3f5", paddingTop: 12 }}>{revBtn("memo", "Memo & rekomendasi")}</div>
            </div>
          </Card>
        </div>

        <Card flush>
          <div role="tablist" style={{ display: "flex", gap: 16, padding: "0 14px", borderBottom: "1px solid #e6eaee" }}>
            {([["src", "Sumber"], ["ask", "Tanya berkas"], ["doc", "Dokumen"]] as const).map(([key, l]) => <button key={key} type="button" role="tab" aria-selected={side === key} onClick={() => setSide(key)} style={{ background: "none", border: 0, borderBottom: side === key ? "2px solid #00529c" : "2px solid transparent", padding: "11px 0", font: "inherit", fontWeight: 600, color: side === key ? "#00529c" : "#5f6e7c", cursor: "pointer" }}>{l}</button>)}
          </div>
          <div style={{ padding: 14, display: "grid", gap: 10 }}>
            {side === "src" && f && <>
              <small className="bk-sub"><b>{fnum(f.key)} · {f.label}</b></small><b style={{ fontSize: 20 }}>{f.value}</b>
              <div style={{ border: "1px solid #e6eaee", borderRadius: 10, overflow: "hidden" }}>
                <div style={{ background: "#f5f7fa", padding: "8px 10px", display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12.5 }}><b>{f.doc}</b><small className="bk-sub">{f.page}</small></div>
                <div style={{ padding: "10px 4px" }}>{f.lines.map((l, i) => { const hl = l.startsWith("*"); return <div key={i} className="bk-mono" style={{ fontSize: 12.5, lineHeight: 1.6, padding: "2px 8px", borderRadius: 4, whiteSpace: "pre-wrap", background: hl ? "#ffe9a8" : undefined, color: hl ? "#15232e" : "#33495a" }}>{hl ? l.slice(1) : l}</div>; })}</div>
              </div>
              <small className="bk-sub">{f.note}</small>
              <div style={{ display: "flex", gap: 6 }}><Button size="sm" variant="secondary" onClick={() => onTab("documents")}>Buka dokumen</Button><Button size="sm" variant="secondary" onClick={() => { setAsked(askFile("Berapa " + f.label + "?", s, facts)); setSide("ask"); }}>Tanya soal ini</Button></div>
            </>}
            {side === "ask" && <>
              <small className="bk-sub">Tanya berkas: agen hanya membaca data berkas ini, dan setiap jawaban menyebut sumbernya. Tidak mengubah keputusan.</small>
              <div style={{ display: "grid", gap: 6, justifyItems: "start" }}>{SUGGESTED_ASKS.map((x) => <Button key={x} size="sm" variant={asked?.q === x ? "primary" : "secondary"} onClick={() => setAsked(askFile(x, s, facts))}>{x}</Button>)}</div>
              <form onSubmit={(ev) => { ev.preventDefault(); if (typed.trim()) { setAsked(askFile(typed.trim(), s, facts)); setTyped(""); } }} style={{ display: "flex", gap: 6 }}>
                <input value={typed} onChange={(ev) => setTyped(ev.target.value)} placeholder="Tanya sesuatu tentang berkas ini" aria-label="Pertanyaan tentang berkas" style={{ flex: 1, minWidth: 0, padding: "7px 9px", border: "1px solid #d5dbe1", borderRadius: 8, font: "inherit" }} />
                <Button size="sm" type="submit">Tanya</Button>
              </form>
              {asked && <div style={{ display: "grid", gap: 8, borderTop: "1px solid #f0f3f5", paddingTop: 8 }}>
                <div style={{ justifySelf: "end", maxWidth: "90%", background: "#eef4fb", borderRadius: 10, padding: "8px 10px", fontSize: 13.5 }}>{asked.q}</div>
                <div style={{ fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 6 }}><span><b>AI:</b> {asked.a}</span><span style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{asked.refs.map((r) => <button key={r} type="button" onClick={() => open(r)} style={{ background: "#eef4fb", border: 0, borderBottom: "1.5px dotted #00529c", borderRadius: 3, color: "#00529c", font: "inherit", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>{fnum(r)} · {facts.find((x) => x.key === r)?.label}</button>)}</span></div>
              </div>}
            </>}
            {side === "doc" && <>
              {s.docs.map((d) => <div key={d.id} style={{ display: "flex", gap: 10, alignItems: "center", padding: "9px 0", borderBottom: "1px solid #f0f3f5" }}><Badge tone={d.status === "ada" ? "green" : d.status === "lewati" ? "grey" : "amber"}>{d.status === "ada" ? "Ada" : d.status === "lewati" ? "Dilewati" : "Belum"}</Badge><span style={{ display: "grid" }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{d.label}</span>{d.count > 1 && <small className="bk-sub">{d.count} file</small>}</span></div>)}
              <div><Button size="sm" variant="secondary" onClick={() => onTab("documents")}>Buka tab Dokumen</Button></div>
              <small className="bk-sub">Nomor KTP tidak ditampilkan penuh.</small>
            </>}
          </div>
        </Card>
      </div>
    </div>
  );
}
