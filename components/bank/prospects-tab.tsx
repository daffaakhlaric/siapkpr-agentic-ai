"use client";
// Tab "Prospek" (Fase 3B): tim memasukkan nomor yang sudah diberikan pemiliknya; Jennie menyapa, meminta persetujuan, lalu menuntun.
// Pesan pertama hanya keluar setelah legal menyetujui teksnya. Rancangan: docs/PROMPT-AGEN-PENDAMPING-NASABAH.md Fase 3B.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { agentApi } from "@/lib/v4/agent/client";
import { useAgent } from "./agent-pages";
import { Badge, Button, Card, Empty, Field, Fields, Input, Notice, QueryState, Select, TextLink, fmtNum, fmtWhen } from "./ui";

function useRun() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function run<T = any>(input: Record<string, unknown>, done?: string): Promise<T | null> {
    setBusy(true);
    setMsg(null);
    try {
      const r: any = await agentApi(input, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
      if (done) setMsg({ tone: "success", text: done });
      return (r?.result ?? true) as T;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, msg };
}

type Row = { phone: string; nickname?: string; source?: string; project?: string; master_id?: string; unit?: string };
/** Satu baris per nomor: nomor[,nama panggilan[,sumber[,proyek]]]. Baris judul "nomor" dilewati. */
function parseRows(text: string, sources: { key: string; label: string }[], source: string, project: string, master?: { master_id?: string; unit?: string }): Row[] {
  const match = (v: string) => sources.find((s) => s.key === v.trim().toLowerCase() || s.label.toLowerCase() === v.trim().toLowerCase())?.key;
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^nomor\b/i.test(l))
    .map((l) => {
      const [phone, nickname, src, proj] = l.split(/[,;\t]/).map((x) => x.trim());
      return { phone, nickname: nickname || undefined, source: (src && match(src)) || source, project: master?.master_id ? undefined : proj || project || undefined, ...(master?.master_id ? { master_id: master.master_id, ...(master.unit ? { unit: master.unit } : {}) } : {}) };
    });
}

function Register({ d }: { d: any }) {
  const { run, busy, msg } = useRun();
  const [text, setText] = useState(""),
    [source, setSource] = useState(""),
    [project, setProject] = useState(""),
    [masterId, setMasterId] = useState(""),
    [unit, setUnit] = useState(""),
    [attested, setAttested] = useState(false),
    [preview, setPreview] = useState<{ accepted: number; rejected: { row: number; phone: string; problem: string }[] } | null>(null);
  const chosen = (d.projects ?? []).find((p: any) => p.id === masterId);
  const chosenUnit = chosen?.units.find((u: any) => u.type === unit);
  const rows = parseRows(text, d.sources, source, project, masterId ? { master_id: masterId, unit: unit || undefined } : undefined);
  const ready = rows.length > 0 && rows.every((r) => !!r.source);
  return (
    <Card title="Tambah nomor" sub="Satu nomor WhatsApp per baris (nomor, nama panggilan, sumber, proyek; hanya nomor yang wajib), bisa juga tempel dari Excel atau unggah CSV. Nomor yang sudah jadi nasabah, prospek, atau pernah STOP ditolak.">
      <textarea className="bk-input" rows={5} value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} placeholder={"0812…, Sari\n0813…, Budi, acara"} />
      <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => { setText(t); setPreview(null); }); }} />
      <Fields>
        <Field label="Sumber nomor" help="Wajib. Dipakai di pesan pertama untuk menjelaskan dari mana nomor Anda didapat.">
          <select className="bk-input" value={source} onChange={(e) => { setSource(e.target.value); setPreview(null); }}>
            <option value="">Pilih sumber</option>
            {d.sources.map((s: any) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Proyek dari Master proyek" help="Opsional. Pilih proyek dan unitnya: harga unit dipakai otomatis untuk program. Satu unit boleh dipakai banyak prospek.">
          <select className="bk-input" value={masterId} onChange={(e) => { setMasterId(e.target.value); setUnit(""); setPreview(null); }}>
            <option value="">Tidak dipilih</option>
            {(d.projects ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.name}{p.developer ? ` · ${p.developer}` : ""} ({p.kind === "subsidy" ? "Subsidi" : "Komersil"})</option>)}
          </select>
        </Field>
        {chosen ? (
          <Field label="Unit" help={chosenUnit ? `Harga unit Rp ${fmtNum(chosenUnit.price)}` : "Opsional"}>
            <select className="bk-input" value={unit} onChange={(e) => { setUnit(e.target.value); setPreview(null); }}>
              <option value="">Belum dipilih</option>
              {chosen.units.map((u: any) => <option key={u.type} value={u.type}>{u.type} · Rp {fmtNum(u.price)}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Proyek atau developer incaran (teks bebas)" help="Opsional, bila belum ada di Master proyek"><Input value={project} onChange={(e) => setProject(e.target.value)} /></Field>
        )}
      </Fields>
      <label className="bk-auto-check">
        <input type="checkbox" checked={attested} onChange={(e) => { setAttested(e.target.checked); setPreview(null); }} />
        Pemilik nomor sudah memberi nomor ini untuk dihubungi SiapKPR
      </label>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button size="sm" variant="secondary" disabled={busy || !ready || !attested} onClick={() => void run<any>({ action: "prospects-import", dry: true, attested, rows }).then((r) => r && setPreview(r))}>Periksa {rows.length ? `(${rows.length} nomor)` : ""}</Button>
        <Button size="sm" disabled={busy || !preview || !preview.accepted} onClick={() => void run<any>({ action: "prospects-import", dry: false, attested, rows }, "Prospek didaftarkan. Pesan pertama menunggu persetujuan legal dan jatah harian.").then((r) => r && (setPreview(r), r.accepted && setText("")))}>Daftarkan yang valid</Button>
      </div>
      {preview && (
        <>
          <div className="bk-pr-chips" aria-label="Hasil pemeriksaan">
            <Badge tone="green">{preview.accepted} siap didaftarkan</Badge>
            {[...new Set(preview.rejected.map((p) => p.problem))].map((pr) => <Badge key={pr} tone="amber">{preview.rejected.filter((p) => p.problem === pr).length} {pr}</Badge>)}
          </div>
          {preview.rejected.length > 0 && (
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>Baris</th><th>Nomor</th><th>Alasan</th></tr></thead>
                <tbody>{preview.rejected.map((p) => <tr key={p.row}><td>{p.row}</td><td>{p.phone}</td><td><Badge tone="red">{p.problem}</Badge></td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

const phoneOf = (r: any) => r.phone ?? "Belum ada nomor";
const lastText = (r: any) => (r.last ? `${r.last.direction === "in" ? "" : "Jennie: "}${r.last.body ?? ""}` : "—");

export function ProspectsTab() {
  const q = useAgent({ resource: "prospects" }, { refetchInterval: 60_000 });
  const { run, busy, msg } = useRun();
  const [stage, setStage] = useState(""), [src, setSrc] = useState(""), [term, setTerm] = useState("");
  const d = q.data;
  const rows: any[] = (d?.rows ?? []).filter((r: any) => (!stage || r.stage === stage) && (!src || r.source === src) && (!term.trim() || `${r.name} ${r.phone ?? ""}`.toLowerCase().includes(term.trim().toLowerCase())));
  return (
    <>
      <QueryState q={q} />
      {d && (
        <div className="bk-pr">
          <div className="bk-pr-top">
            <Register d={d} />
            <aside className="bk-pr-side">
              <Card title="Aturan Jennie untuk prospek">
                <dl className="bk-pr-rules">
                  <div><dt>Nomor baru per hari</dt><dd className="bk-mono">{d.coldPerDay}</dd></div>
                  <div><dt>BI Checking prospek</dt><dd>Satu klik admin</dd></div>
                  <div><dt>Teks pembuka disetujui legal</dt><dd>{d.approved ? "Sudah" : "Belum"}</dd></div>
                </dl>
                <label className="bk-auto-check">
                  <input type="checkbox" checked={d.approved} disabled={busy} onChange={(e) => void run({ action: "settings", prospectApproved: e.target.checked }, "Tersimpan.")} />
                  Teks pembuka prospek sudah disetujui legal
                </label>
                <TextLink href="/operations/companion?tab=aturan">Ubah di Aturan</TextLink>
              </Card>
              {!d.approved && <Notice tone="warn">Belum disetujui legal, jadi semua pesan pertama ditahan.</Notice>}
              <Notice tone="warn">Pesan pertama ke nomor yang belum pernah menghubungi SiapKPR paling berisiko membuat nomor WhatsApp diblokir (jalur Baileys). Jalur WhatsApp Business Cloud API dengan templat yang disetujui Meta belum disiapkan. Pakai jatah harian kecil.</Notice>
            </aside>
          </div>
          <div className="bk-pr-funnel" role="group" aria-label="Corong prospek">
            {d.funnel.map((f: any) => <div key={f.step}><small>{f.label}</small><b className="bk-mono">{fmtNum(f.count)}</b></div>)}
          </div>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <Card title="Semua prospek" sub="Biaya token per prospek belum dicatat, jadi belum ditampilkan.">
            <div className="bk-pr-tools">
              <Select aria-label="Saring tahap" value={stage} onChange={setStage} placeholder="Tahap: semua" options={[...new Set<string>(d.rows.map((r: any) => r.stage))].map((s) => [s, s] as [string, string])} />
              <Select aria-label="Saring sumber" value={src} onChange={setSrc} placeholder="Sumber: semua" options={[...new Set<string>(d.rows.map((r: any) => r.source))].map((s) => [s, s] as [string, string])} />
              <Input aria-label="Cari nama atau nomor" placeholder="Cari nama atau nomor" value={term} onChange={(e) => setTerm(e.target.value)} />
            </div>
            {d.rows.length === 0 ? <Empty title="Belum ada prospek." /> : !rows.length ? <Empty title="Tidak ada prospek yang cocok">Ubah saringan atau pencarian.</Empty> : (
              <div className="bk-table-wrap">
                <table className="bk-table bk-pr-table">
                  <thead><tr><th>Prospek</th><th>Sumber</th><th>Tahap</th><th>Pesan terakhir</th><th>Berikutnya</th><th>Jalur</th><th></th></tr></thead>
                  <tbody>
                    {rows.map((r: any) => (
                      <tr key={r.lead_id}>
                        <td><b>{r.name}</b><small className="bk-mono">{phoneOf(r)}</small>{r.project ? <small>{r.project}</small> : null}</td>
                        <td>{r.source}</td>
                        <td><Badge tone={r.status === "aktif" ? "blue" : "grey"}>{r.stage}</Badge>{r.paused && <> <Badge tone="amber">Dijeda</Badge></>}</td>
                        <td>{lastText(r)}{r.last ? <small>{fmtWhen(r.last.at)}</small> : null}</td>
                        <td>{r.next ? <>{r.next.text}{r.next.held ? <small>{r.next.held}</small> : null}</> : "—"}</td>
                        <td>{r.path ?? "—"}</td>
                        <td>
                          {r.status === "aktif" && (
                            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ action: "takeover", lead_id: r.lead_id }, "Percakapan diambil alih.")}>Ambil alih</Button>
                              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ action: "prospect-pause", lead_id: r.lead_id, pause: !r.paused }, r.paused ? "Dilanjutkan." : "Dijeda.")}>{r.paused ? "Lanjutkan" : "Jeda"}</Button>
                              <Button size="sm" variant="secondary" disabled={busy} onClick={() => window.confirm("Hentikan semua pesan ke prospek ini? Nomornya tidak bisa didaftarkan lagi.") && void run({ action: "optout", lead_id: r.lead_id }, "Dihentikan.")}>Hentikan</Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
