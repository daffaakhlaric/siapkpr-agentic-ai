"use client";
// Tampilan Meja Analis BRI dengan kasus contoh A/B/C (fiktif), dipakai di tab Ringkasan nasabah BRI yang belum punya data portal.
// Keputusan di sini hanya catatan demo; keputusan nasabah nyata diambil di Ringkasan nasabah dari portal.
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { agentApi } from "@/lib/v4/agent/client";
import type { CustomerTableRow } from "@/lib/v4/companion/customer-table";
import { leadHref } from "@/lib/v4/navigation";
import { inAnalisQueue } from "@/lib/v4/bri-ui";
import { DECISIONS, DEMO_CASES, WORK_TABS, structure, type DecisionKey, type DemoCase, type Level, type WorkTab } from "@/lib/v4/meja-analis";
import { Badge, Button, Card, Empty, Notice, PageHeader, fmtRp, type Tone } from "./ui";

type Filter = "all" | "siap" | "cek" | "wait";
const toneOf = (t?: string): Tone => (t === "green" ? "green" : t === "red" ? "red" : t === "amber" || t === "orange" ? "amber" : t === "blue" ? "blue" : "grey");
const col = (t?: string) => (t === "red" ? "#b42318" : t === "green" ? "#067647" : t === "amber" ? "#92400e" : undefined);
const lvTone = (s: string): Tone => (/^(Valid|Asli|Cocok|Kuat|Terjawab|Terkonfirmasi|OK)/.test(s) ? "green" : /^(Perlu|Sebagian|Cukup|Opsional|Diminta)/.test(s) ? "amber" : /^(Kurang|Tidak|Lemah|Wajib)/.test(s) ? "red" : "grey");
const nf = (v: number, d = 1) => v.toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (v: number | null) => (v === null ? "belum ada" : nf(v * 100) + "%");
const head: React.CSSProperties = { fontSize: 11.5, fontWeight: 800, letterSpacing: ".04em", color: "#5f6e7c" };

function Stats({ items }: { items: { l: string; v: string; n: string; tone?: string }[] }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(items.length, 7)}, minmax(0, 1fr))`, border: "1px solid #e6eaee", borderRadius: 10, background: "#fff" }}>
      {items.map((x, i) => (
        <div key={x.l} style={{ display: "flex", flexDirection: "column", padding: "10px 12px", borderRight: i < items.length - 1 ? "1px solid #f0f3f5" : 0 }}>
          <small className="bk-sub">{x.l}</small><b style={{ fontSize: 17, color: col(x.tone) }}>{x.v}</b><small className="bk-sub">{x.n}</small>
        </div>
      ))}
    </div>
  );
}

function Fig({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} style={{ background: on ? "#ffe9a8" : "#eef4fb", border: 0, borderBottom: "1.5px dotted #00529c", borderRadius: 3, padding: "0 2px", font: "inherit", fontWeight: 700, color: on ? "#15232e" : "#00529c", cursor: "pointer" }}>{children}</button>;
}

/** Kasus contoh: layar berkas lengkap. */
export function CaseView({ k }: { k: DemoCase }) {
  const [ws, setWs] = useState<WorkTab>("ver");
  const [fid, setFid] = useState(Object.keys(k.facts)[0]);
  const [side, setSide] = useState<"src" | "ask" | "doc">("src");
  const [ask, setAsk] = useState(-1);
  const [rev, setRev] = useState<Record<string, boolean>>({});
  const [sent, setSent] = useState<Record<number, boolean>>({});
  const [pl, setPl] = useState<number | null>(null);
  const [ten, setTen] = useState(20);
  const [fwd, setFwd] = useState(false);
  const [dec, setDec] = useState<DecisionKey | null>(null);
  const keys = Object.keys(k.facts);
  const fnum = (id: string) => "F" + String(keys.indexOf(id) + 1).padStart(2, "0");
  const open = (id: string) => { setFid(id); setSide("src"); };
  const revCount = WORK_TABS.filter(([t]) => rev[t]).length;
  const f = k.facts[fid] ?? k.facts[keys[0]];
  const st = structure(k, pl ?? k.rs.def, ten);
  const cur = WORK_TABS.find((w) => w[0] === ws)!;
  const ref = (id?: string) => (id ? <button type="button" className="bk-sub" onClick={() => open(id)} style={{ background: "#eef4fb", border: 0, borderBottom: "1.5px dotted #00529c", borderRadius: 3, color: "#00529c", font: "inherit", fontWeight: 700, cursor: "pointer" }}>{fnum(id)}</button> : null);
  const revBtn = (t: string, label: string) => <Button size="sm" variant={rev[t] ? "secondary" : "primary"} onClick={() => setRev({ ...rev, [t]: !rev[t] })}>{rev[t] ? `✓ ${label} sudah ditelaah · batalkan` : `Tandai ${label.toLowerCase()} sudah ditelaah`}</Button>;
  const decText = dec ? (dec === "cond" ? "Syarat: " + k.rs.condText + " Jennie menyampaikan syarat ke nasabah setelah ditandatangani." : DECISIONS[dec].text) : "";

  const memo = (
    <Card title="Memo & rekomendasi kredit" sub="Klik angka untuk melihat sumbernya" action={<Badge tone="blue">Draf agen · v1</Badge>}>
      <div style={{ display: "grid", gap: 12 }}>
        {k.memo.map((m) => (
          <div key={m.h}><span style={head}>{m.h}</span>
            <p style={{ margin: "3px 0 0", fontSize: 14.5, lineHeight: 1.65 }}>{m.parts.map((p, i) => p.f ? <Fig key={i} on={p.f === fid && side === "src"} onClick={() => open(p.f!)}>{p.t}</Fig> : <span key={i}>{p.t}</span>)}</p>
          </div>
        ))}
        <div style={{ border: "1px solid #cfe0f1", background: "#f7fafe", borderRadius: 12, padding: 14, display: "grid", gap: 10 }}>
          <span style={{ ...head, color: "#00529c" }}>REKOMENDASI STRUKTUR KREDIT</span>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
            <div><small className="bk-sub"><b>Plafon</b></small><div style={{ display: "flex", gap: 4, marginTop: 4 }}>{k.rs.plafons.map((p, i) => <Button key={i} size="sm" variant={(pl ?? k.rs.def) === i ? "primary" : "secondary"} onClick={() => setPl(i)}>Rp {nf(p[0], p[0] % 1 ? 1 : 0)} jt</Button>)}</div></div>
            <div><small className="bk-sub"><b>Tenor</b></small><div style={{ display: "flex", gap: 4, marginTop: 4 }}>{[15, 20, 25].map((t) => <Button key={t} size="sm" variant={ten === t ? "primary" : "secondary"} onClick={() => setTen(t)}>{t} th</Button>)}</div></div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
            {[["Cicilan fix 4,75%", "Rp " + nf(st.c1, 2) + " jt", undefined], ["Cicilan bunga 11%", "Rp " + nf(st.c2, 2) + " jt", undefined], ["DBR · " + k.rs.incL, nf(st.d1) + "%", st.d1 <= 40 ? "green" : "red"], ["DBR stress · bunga 11%", nf(st.d2) + "%", st.d2 <= 40 ? "green" : "red"]].map(([l, v, t]) => <div key={l as string} style={{ background: "#fff", borderRadius: 8, padding: "8px 10px" }}><small className="bk-sub">{l}</small><br /><b style={{ fontSize: 16, color: col(t as string) }}>{v}</b></div>)}
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}><small className="bk-sub"><b>Rekomendasi analis</b></small><b style={{ color: col(st.tone) }}>{st.rec}</b><small className="bk-sub">{k.rs.note}</small></div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Button onClick={() => setFwd(true)}>Teruskan ke pemutus</Button>
            <small className="bk-sub">{fwd ? `✓ Diteruskan ke Kepala Unit Consumer Loan · ${revCount}/5 bagian ditelaah` : revCount < 5 ? `Disarankan menelaah kelima bagian dulu (${revCount}/5)` : "Kelima bagian sudah ditelaah"}</small>
          </div>
        </div>
        <div style={{ borderTop: "1px solid #f0f3f5", paddingTop: 12 }}>{revBtn("memo", "Memo & rekomendasi")}</div>
      </div>
    </Card>
  );

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ display: "grid", gap: 3 }}>
          <small className="bk-sub">{k.app} · {k.product} · <Badge tone="grey">Contoh demo · fiktif</Badge></small>
          <h2 style={{ margin: 0, fontSize: 22 }}>{k.name}</h2>
          <span style={{ fontSize: 13.5 }}>{k.line}</span>
          <small className="bk-sub bk-mono">{k.clock}</small>
        </div>
        <div style={{ marginLeft: "auto", display: "grid", gap: 6, justifyItems: "end" }}>
          <small className="bk-sub">Keputusan pemutus · {revCount} dari 5 bagian sudah ditelaah analis</small>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
            <Button onClick={() => { if (window.confirm("Setujui KPR ini dan kirim SP3K ke WhatsApp nasabah sekarang? (simulasi demo)")) setDec("ok"); }}>Setujui KPR &amp; kirim SP3K</Button><Button variant="secondary" onClick={() => { if (window.confirm("Setujui dengan syarat dan kirim SP3K beserta syaratnya? (simulasi demo)")) setDec("cond"); }}>Setujui dengan syarat</Button>
            <Button variant="secondary" onClick={() => setDec("back")}>Kembalikan</Button><Button variant="secondary" onClick={() => setDec("no")}>Tolak</Button>
          </div>
        </div>
      </div>
      {dec && <Notice tone={dec === "no" ? "error" : dec === "back" ? "info" : "success"}><b>{dec === "ok" ? "Disetujui · SP3K terkirim ke WhatsApp nasabah (simulasi)" : dec === "cond" ? "Disetujui dengan syarat · SP3K beserta syarat terkirim (simulasi)" : DECISIONS[dec].title}</b><br />{decText}{(dec === "ok" || dec === "cond") && <span style={{ display: "block", marginTop: 6, padding: "8px 10px", background: "#fff", borderRadius: 8, fontSize: 13 }}><b>Pesan Jennie ke {k.name.split(" ")[0]}:</b> Selamat, {k.name.split(" ")[0]}! KPR Anda disetujui. SP3K dengan plafon Rp {nf(k.rs.plafons[pl ?? k.rs.def][0], k.rs.plafons[pl ?? k.rs.def][0] % 1 ? 1 : 0)} jt, tenor {ten} tahun, kami lampirkan di chat ini. {dec === "cond" ? "Syarat: " + k.rs.condText + " " : ""}Balas "Setuju" untuk menjadwalkan akad.</span>} <small className="bk-sub">(Simulasi demo: kasus contoh tidak mengirim WhatsApp dan tidak mengubah status kredit nyata. Nasabah dari portal memakai tombol yang sama dan benar-benar mengirim SP3K.)</small></Notice>}
      <Stats items={k.stats} />
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: 16, alignItems: "start" }}>
        <div style={{ display: "grid", gap: 12, minWidth: 0 }}>
          <nav aria-label="Tanggung jawab analis" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))", gap: 6 }}>
            {WORK_TABS.map(([t, l]) => { const s = k.wsS[t], done = !!rev[t], on = t === ws; return (
              <button key={t} type="button" onClick={() => setWs(t)} style={{ textAlign: "left", display: "grid", gap: 2, minWidth: 0, overflow: "hidden", padding: "9px 10px", border: on ? "1px solid #00529c" : "1px solid #e6eaee", boxShadow: on ? "0 0 0 1px #00529c" : undefined, borderRadius: 10, background: on ? "#f7fafe" : "#fff", cursor: "pointer", font: "inherit", color: "inherit" }}>
                <span style={{ display: "flex", gap: 6, alignItems: "center", minWidth: 0 }}><span aria-hidden="true" style={{ flex: "0 0 18px", width: 18, height: 18, borderRadius: 999, fontSize: 11, fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center", background: done ? "#087c80" : s[0] === "ok" ? "#eef1f4" : s[0] === "warn" ? "#fef3c7" : "#fee2e2", color: done ? "#fff" : s[0] === "ok" ? "#5f6e7c" : s[0] === "warn" ? "#92400e" : "#b42318" }}>{done ? "✓" : s[0] === "ok" ? "•" : "!"}</span><b style={{ fontSize: 13, minWidth: 0, overflowWrap: "anywhere" }}>{l}</b></span>
                <small className="bk-sub">{(done ? "ditelaah · " : "") + s[1]}</small>
              </button>); })}
          </nav>

          {ws !== "memo" ? (
            <Card title={cur[2]} sub={cur[3]} action={<Badge tone="blue">Disiapkan agen</Badge>}>
              <div style={{ display: "grid", gap: 14 }}>
                {ws === "ver" && <>
                  <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
                    <thead><tr style={{ textAlign: "left", color: "#5f6e7c", fontSize: 12 }}><th style={{ padding: "6px 8px 6px 0" }}>Dokumen</th><th style={{ padding: 6 }}>Keaslian</th><th style={{ padding: 6 }}>Kesesuaian data</th><th /></tr></thead>
                    <tbody>{k.ver.map((v) => <tr key={v.d} style={{ borderTop: "1px solid #f0f3f5", verticalAlign: "top" }}>
                      <td style={{ padding: "9px 8px 9px 0", fontWeight: 700, whiteSpace: "nowrap" }}>{v.d}</td>
                      <td style={{ padding: 8 }}><Badge tone={lvTone(v.a)}>{v.a}</Badge><br /><small className="bk-sub">{v.an}</small></td>
                      <td style={{ padding: 8 }}><Badge tone={lvTone(v.c)}>{v.c}</Badge><br /><small className="bk-sub">{v.cn}</small></td>
                      <td style={{ textAlign: "right" }}>{ref(v.ref)}</td></tr>)}</tbody></table></div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>{k.prof.map((p) => <div key={p.l} style={{ background: "#f5f7fa", borderRadius: 10, padding: "10px 12px" }}><small className="bk-sub">{p.l}</small><br /><b style={{ color: col(p.tone) }}>{p.v}</b><br /><small className="bk-sub">{p.n}</small></div>)}</div>
                  <div>
                    <span style={head}>VERIFIKASI SILANG · {k.checks.filter((c) => c.lv !== "OK").length ? `${k.checks.filter((c) => c.lv !== "OK").length} perlu perhatian dari ${k.checks.length}` : `semua ${k.checks.length} OK`}</span>
                    {k.checks.map((c, i) => <div key={i} style={{ display: "flex", gap: 10, padding: "9px 0", borderTop: "1px solid #f0f3f5", alignItems: "flex-start" }}>
                      <Badge tone={lvTone(c.lv)}>{c.lv}</Badge>
                      <div style={{ display: "grid", gap: 4, flex: 1 }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{c.title}</span>
                        <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          <Button size="sm" variant="secondary" onClick={() => open(c.ev)}>Lihat bukti</Button>
                          {c.ask && !sent[i] && <Button size="sm" onClick={() => setSent({ ...sent, [i]: true })}>Minta ke nasabah</Button>}
                          {sent[i] && <small style={{ color: "#0b4f52", fontWeight: 600 }}>✓ Jennie mengirim ke WhatsApp nasabah (simulasi demo) · menunggu jawaban</small>}
                        </span>
                        {c.ask && <small className="bk-sub">Teks ke nasabah: “{c.ask}”</small>}
                      </div></div>)}
                  </div>
                </>}
                {ws === "cap" && (
                  <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                    <div style={{ flex: "1 1 320px", minWidth: 0 }}>
                      <span style={head}>ARUS KAS BULANAN</span>
                      {k.cap.map((r) => <div key={r.l} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "9px 0", borderTop: "1px solid #f0f3f5" }}>
                        <span style={{ display: "grid" }}><span style={{ fontWeight: r.bold ? 700 : 400 }}>{r.l}</span><small className="bk-sub">{r.n}</small></span>
                        <span style={{ display: "flex", gap: 8, alignItems: "center" }}><b style={{ color: col(r.tone), fontSize: r.bold ? 16 : 14 }}>{r.v}</b>{ref(r.ref)}</span></div>)}
                    </div>
                    <div style={{ flex: "1 1 260px", minWidth: 0, display: "grid", gap: 10, alignContent: "start" }}>
                      <span style={head}>RASIO CICILAN</span>
                      {k.ratio.map((r) => <div key={r.l} style={{ display: "grid", gap: 4 }}>
                        <span style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}><span>{r.l}</span><b style={{ color: r.pct <= 40 ? "#087c80" : "#b42318" }}>{nf(r.pct)}%</b></span>
                        <span style={{ position: "relative", height: 10, background: "#eef1f4", borderRadius: 5, overflow: "hidden", display: "block" }}><span style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: Math.min(100, (r.pct / 60) * 100) + "%", background: r.pct <= 40 ? "#087c80" : "#b42318", borderRadius: 5 }} /><span style={{ position: "absolute", left: "66.6%", top: -2, bottom: -2, width: 2, background: "#15232e" }} /></span>
                        <small className="bk-sub">{r.n}</small></div>)}
                      <small className="bk-sub">Garis hitam = batas RAC bank 40% (skala 0–60%).</small>
                      <span style={{ ...head, paddingTop: 6 }}>UANG MUKA &amp; DANA</span>
                      {k.capital.map((r) => <span key={r.l} style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5 }}><span>{r.l}</span><b style={{ color: col(r.tone) }}>{r.v}</b></span>)}
                    </div>
                  </div>
                )}
                {ws === "c5" && <div style={{ display: "grid", gap: 8 }}>
                  {k.c5.map((c) => <div key={c.n} style={{ display: "grid", gridTemplateColumns: "150px 1fr auto", gap: 12, alignItems: "start", padding: "10px 12px", border: "1px solid #eef1f4", borderRadius: 10 }}>
                    <span style={{ display: "grid", gap: 4, justifyItems: "start" }}><b>{c.n}</b><small className="bk-sub">{c.d}</small><Badge tone={lvTone(c.lv)}>{c.lv}</Badge></span>
                    <span style={{ fontSize: 13.5, lineHeight: 1.55, color: "#33495a" }}>{c.t}</span>
                    <span style={{ display: "grid", gap: 4, justifyItems: "end" }}>{c.refs.map((r) => <span key={r}>{ref(r)}</span>)}</span></div>)}
                  <small className="bk-sub">Penilaian 5C memakai kebijakan bank yang dikonfigurasi; label dari aturan, bukan skor model AI.</small></div>}
                {ws === "iv" && <div style={{ display: "grid", gap: 12 }}>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", background: k.iv.tone === "green" ? "#ecfdf5" : k.iv.tone === "amber" ? "#fff7ef" : "#fef2f2", borderRadius: 10, padding: "10px 12px" }}><b>{k.iv.need}</b><small className="bk-sub">{k.iv.why}</small></div>
                  <span style={head}>PANDUAN WAWANCARA DARI AGEN</span>
                  {k.iv.qs.map((q, i) => <div key={i} style={{ display: "flex", gap: 10, padding: "9px 0", borderTop: "1px solid #f0f3f5", alignItems: "flex-start" }}>
                    <span style={{ flex: "0 0 24px", height: 24, borderRadius: 999, background: "#eef4fb", color: "#00529c", fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{i + 1}</span>
                    <div style={{ flex: 1, display: "grid", gap: 4 }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{q.q}</span><small className="bk-sub">Tujuan: {q.why}</small>{q.ans && <span style={{ fontSize: 13, background: "#f5f7fa", borderRadius: 8, padding: "6px 9px" }}>Jawaban ({q.via}): {q.ans}</span>}</div>
                    <Badge tone={lvTone(q.st)}>{q.st}</Badge></div>)}
                  <span style={head}>KONFIRMASI PIHAK TERKAIT</span>
                  {k.iv.third.map((t) => <div key={t.who} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><span style={{ flex: 1, fontSize: 13.5 }}><b>{t.who}</b> · {t.what}</span><Badge tone={lvTone(t.st)}>{t.st}</Badge></div>)}
                  <small className="bk-sub">Pertanyaan dikirim lewat Jennie, telepon, atau dicatat dari wawancara tatap muka. Pada kasus contoh, jawaban di atas adalah data ilustrasi.</small>
                </div>}
                <div style={{ borderTop: "1px solid #f0f3f5", paddingTop: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>{revBtn(ws, cur[1])}<small className="bk-sub">Tanda telaah atas nama analis.</small></div>
              </div>
            </Card>
          ) : null}
          {memo}
        </div>

        <Card flush>
          <div role="tablist" style={{ display: "flex", gap: 16, padding: "0 14px", borderBottom: "1px solid #e6eaee" }}>
            {([["src", "Sumber"], ["ask", "Tanya berkas"], ["doc", "Dokumen"]] as const).map(([key, l]) => <button key={key} type="button" role="tab" aria-selected={side === key} onClick={() => setSide(key)} style={{ background: "none", border: 0, borderBottom: side === key ? "2px solid #00529c" : "2px solid transparent", padding: "11px 0", font: "inherit", fontWeight: 600, color: side === key ? "#00529c" : "#5f6e7c", cursor: "pointer" }}>{l}</button>)}
          </div>
          <div style={{ padding: 14, display: "grid", gap: 10 }}>
            {side === "src" && <>
              <small className="bk-sub"><b>{fnum(fid)} · {f.label}</b></small><b style={{ fontSize: 20 }}>{f.value}</b>
              <div style={{ border: "1px solid #e6eaee", borderRadius: 10, overflow: "hidden" }}>
                <div style={{ background: "#f5f7fa", padding: "8px 10px", display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12.5 }}><b>{f.doc}</b><small className="bk-sub">{f.page}</small></div>
                <div style={{ padding: "10px 4px" }}>{f.lines.map((l, i) => { const hl = l.startsWith("*"); return <div key={i} className="bk-mono" style={{ fontSize: 12.5, lineHeight: 1.6, padding: "2px 8px", borderRadius: 4, whiteSpace: "pre-wrap", background: hl ? "#ffe9a8" : undefined, color: hl ? "#15232e" : "#33495a" }}>{hl ? l.slice(1) : l}</div>; })}</div>
              </div>
              <small className="bk-sub">{f.note}</small>
              <div><Button size="sm" variant="secondary" onClick={() => setSide("ask")}>Tanya soal ini</Button></div>
            </>}
            {side === "ask" && <>
              <small className="bk-sub">Tanya berkas: agen hanya membaca data berkas ini, dan setiap jawaban menyebut sumbernya.</small>
              <div style={{ display: "grid", gap: 6, justifyItems: "start" }}>{k.asks.map((a, i) => <Button key={i} size="sm" variant={ask === i ? "primary" : "secondary"} onClick={() => setAsk(i)}>{a.q}</Button>)}</div>
              {ask >= 0 && <div style={{ display: "grid", gap: 8, borderTop: "1px solid #f0f3f5", paddingTop: 8 }}>
                <div style={{ justifySelf: "end", maxWidth: "90%", background: "#eef4fb", borderRadius: 10, padding: "8px 10px", fontSize: 13.5 }}>{k.asks[ask].q}</div>
                <div style={{ fontSize: 13.5, lineHeight: 1.55, display: "grid", gap: 6 }}><span><b>AI:</b> {k.asks[ask].a}</span><span style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{k.asks[ask].refs.map((r) => <button key={r} type="button" onClick={() => open(r)} style={{ background: "#eef4fb", border: 0, borderBottom: "1.5px dotted #00529c", borderRadius: 3, color: "#00529c", font: "inherit", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>{fnum(r)} · {k.facts[r].label}</button>)}</span></div>
              </div>}
              <small className="bk-sub">Jawaban pada kasus contoh adalah data ilustrasi; alat Tanya berkas hanya membaca, tidak bisa mengubah keputusan.</small>
            </>}
            {side === "doc" && <>
              {k.docs.map((d) => <div key={d.n} style={{ display: "flex", gap: 10, alignItems: "center", padding: "9px 0", borderBottom: "1px solid #f0f3f5" }}><Badge tone={d.st === "Ada" ? "green" : d.st === "Cek" ? "amber" : "amber"}>{d.st}</Badge><span style={{ display: "grid" }}><span style={{ fontSize: 13.5, fontWeight: 600 }}>{d.n}</span><small className="bk-sub">{d.m}</small></span></div>)}
              <small className="bk-sub">KTP tidak ditampilkan di demo.</small>
            </>}
          </div>
        </Card>
      </div>
    </div>
  );
}

type QFilter = "all" | "siap" | "cek" | "wait";
const qStatus = (stage?: string): QFilter => (stage === "persetujuan" ? "siap" : stage === "dokumen" ? "cek" : "wait");
const stageLabel: Record<string, string> = { berjalan: "KTP dan SLIK berjalan", penghasilan: "Menunggu jawaban penghasilan", dokumen: "Mengumpulkan dokumen", persetujuan: "Menunggu keputusan" };
const qTone = (q: QFilter): Tone => (q === "siap" ? "green" : q === "cek" ? "amber" : "blue");

/** Menu Meja Analis: antrian pengajuan dari portal (WhatsApp) yang belum disetujui. Setelah disetujui nasabah pindah ke menu Nasabah. */
export function MejaAnalisPage() {
  const table = useQuery({ queryKey: ["agent", { resource: "customer-table" }], queryFn: () => agentApi<{ rows: CustomerTableRow[] }>({ resource: "customer-table" }), refetchInterval: 15_000 });
  const real = (table.data?.rows ?? []).filter((r) => inAnalisQueue(r.kpr));
  const [filter, setFilter] = useState<QFilter>("all");
  const [demo, setDemo] = useState<string>("A");
  const items = [
    ...real.map((r) => ({ id: r.lead_id, real: true, name: r.name, sub: [r.kpr?.house, r.kpr?.app_no].filter(Boolean).join(" · ") || "Pengajuan dari portal", age: stageLabel[r.kpr?.stage ?? ""] ?? "", status: qStatus(r.kpr?.stage), tags: [["Dari portal", "blue"]] as [string, string][] })),
    ...DEMO_CASES.map((c) => ({ id: c.id, real: false, name: c.name, sub: c.sub, age: c.age, status: c.status as QFilter, tags: [["Contoh demo", "grey"], ...c.tags] as [string, string][] })),
    { id: "D", real: false, name: "Dewi Lestari", sub: "Bumi Cendana · plafon Rp 436,5 jt · 15 th", age: "1 hari", status: "wait" as QFilter, tags: [["Contoh demo", "grey"], ["Menunggu nasabah", "blue"]] as [string, string][] },
  ];
  const shown = items.filter((i) => filter === "all" || i.status === filter);
  const count = (k: QFilter) => items.filter((i) => k === "all" || i.status === k).length;
  const selDemo = DEMO_CASES.find((c) => c.id === demo);
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <PageHeader title="Meja Analis KPR" desc="Pengajuan dari WhatsApp yang sudah onboarding lewat portal. Berkas disiapkan agen; keputusan tetap di pemutus. Setelah disetujui nasabah pindah ke menu Nasabah." />
      <div style={{ display: "grid", gridTemplateColumns: "300px minmax(0, 1fr)", gap: 16, alignItems: "start" }}>
        <Card flush>
          <div style={{ display: "flex", gap: 2, flexWrap: "wrap", padding: "10px 10px 6px" }}>
            {([["all", "Semua"], ["siap", "Siap diputus"], ["cek", "Perlu dicek"], ["wait", "Menunggu nasabah"]] as const).map(([k, l]) => <Button key={k} size="sm" variant={filter === k ? "primary" : "secondary"} onClick={() => setFilter(k)}>{l} {count(k)}</Button>)}
          </div>
          {shown.length === 0 && <div style={{ padding: 14 }}><Empty title="Tidak ada berkas">Tidak ada berkas di filter ini.</Empty></div>}
          {shown.map((i) => {
            const body = (<>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b style={{ fontSize: 14.5 }}>{i.name}</b><small className="bk-sub">{i.age}</small></span>
              <small className="bk-sub">{i.sub}</small>
              <span style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>{i.tags.map(([t, tn]) => <Badge key={t} tone={toneOf(tn)}>{t}</Badge>)}<Badge tone={qTone(i.status)}>{i.status === "siap" ? "Siap diputus" : i.status === "cek" ? "Perlu dicek" : "Menunggu nasabah"}</Badge></span>
            </>);
            const st: React.CSSProperties = { display: "grid", gap: 6, width: "100%", textAlign: "left", padding: "12px 14px", border: 0, borderBottom: "1px solid #f0f3f5", background: !i.real && i.id === demo ? "#eef4fb" : "#fff", boxShadow: !i.real && i.id === demo ? "inset 3px 0 0 #00529c" : undefined, cursor: "pointer", font: "inherit", color: "inherit", textDecoration: "none", boxSizing: "border-box" };
            return i.real
              ? <Link key={i.id} href={leadHref(i.id, "overview") + "&view=analis"} style={st}>{body}</Link>
              : <button key={i.id} type="button" onClick={() => setDemo(i.id)} style={st}>{body}</button>;
          })}
          <div style={{ padding: "12px 14px", borderTop: "1px solid #f0f3f5" }}><small className="bk-sub">Nasabah “Dari portal” dibuka di detail nasabah (tab sama, Ringkasan berisi lima langkah analis). Kasus “Contoh demo” fiktif untuk peragaan dan tampil di sini.</small></div>
        </Card>
        <div style={{ minWidth: 0 }}>
          {selDemo ? <CaseView key={selDemo.id} k={selDemo} /> : <Empty title="Berkas contoh">Kasus ini hanya contoh di antrian dan belum punya isi berkas. Pilih kasus lain.</Empty>}
        </div>
      </div>
    </div>
  );
}
