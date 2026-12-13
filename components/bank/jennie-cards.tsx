"use client";
// Kartu Fase 3D: persona berversi (Aturan), level otonomi dan audit sampel (Kinerja), ingatan per nasabah (percakapan).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { agentApi } from "@/lib/v4/agent/client";
import { factLabels, type Fact, type FactKind } from "@/lib/v4/companion/memory";
import { levelLabels, type Level } from "@/lib/v4/companion/autonomy";
import { useAgent } from "./agent-pages";
import { Badge, Button, Card, Empty, Field, Fields, Input, Notice, QueryState } from "./ui";

function useRun() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function run(input: Record<string, unknown>, done?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await agentApi(input, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
      if (done) setMsg({ tone: "success", text: done });
      return true;
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, msg };
}

export function PersonaCard() {
  const q = useAgent({ resource: "persona" });
  const { run, busy, msg } = useRun();
  const [text, setText] = useState<string | null>(null);
  const [ex, setEx] = useState<{ customer: string; jennie: string }[] | null>(null);
  const d = q.data;
  const value = text ?? (d?.draft || d?.active || "");
  const examples: { customer: string; jennie: string }[] = ex ?? d?.examplesDraft ?? d?.examples ?? [];
  const edit = (i: number, k: "customer" | "jennie", v: string) => setEx(examples.map((e, j) => (j === i ? { ...e, [k]: v } : e)));
  const reset = () => { setText(null); setEx(null); };
  return (
    <Card title="Persona Jennie" sub="Gaya bicara. Berversi: perubahan berlaku setelah disetujui. Aturan kejujuran (asisten digital, angka dari data) tidak bisa diubah di sini.">
      <QueryState q={q} />
      {d && (
        <>
          <p className="bk-sub">Versi berlaku: {d.isDefault ? "bawaan" : d.version}{d.draft ? " · ada draf menunggu persetujuan" : ""}</p>
          <textarea className="bk-input" rows={8} maxLength={2000} value={value} onChange={(e) => setText(e.target.value)} />
          <p className="bk-sub" style={{ marginTop: 12 }}>Contoh percakapan (maksimal 5). Hanya untuk meniru nada dan panjang; tanpa nominal, nomor, atau tautan.</p>
          {examples.map((e, i) => (
            <div key={i} style={{ display: "grid", gap: 6, marginBottom: 8 }}>
              <Input placeholder="Pesan nasabah" maxLength={300} value={e.customer} onChange={(ev) => edit(i, "customer", ev.target.value)} />
              <Input placeholder="Balasan Jennie" maxLength={400} value={e.jennie} onChange={(ev) => edit(i, "jennie", ev.target.value)} />
              <div><Button size="sm" variant="secondary" onClick={() => setEx(examples.filter((_, j) => j !== i))}>Hapus contoh</Button></div>
            </div>
          ))}
          {examples.length < 5 && <Button size="sm" variant="secondary" onClick={() => setEx([...examples, { customer: "", jennie: "" }])}>Tambah contoh</Button>}
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <Button size="sm" variant="secondary" disabled={busy || value.trim().length < 20} onClick={() => void run({ action: "persona-draft", text: value, examples }, "Draf tersimpan.")}>Simpan draf</Button>
            <Button size="sm" disabled={busy || !d.draft} onClick={() => void run({ action: "persona-approve" }, "Persona disetujui dan berlaku.").then(reset)}>Setujui draf</Button>
            <Button size="sm" variant="secondary" disabled={busy || !d.draft} onClick={() => void run({ action: "persona-discard" }).then(reset)}>Buang draf</Button>
          </div>
        </>
      )}
    </Card>
  );
}

/** Status singkat kenaikan level, dari aturan yang sama dengan evaluasi harian. */
export function levelStatus(r: { level: number; cap: number; events: number; accuracy: number | null; violations: number }): [string, "green" | "amber" | "blue" | "grey"] {
  if (r.violations > 0) return ["Ada pelanggaran", "amber"];
  if (r.level >= r.cap) return r.level >= 3 && (r.accuracy ?? 0) >= 95 ? ["Stabil", "green"] : ["Sudah di batas maksimum", "grey"];
  if (r.accuracy !== null && r.accuracy < 95) return ["Akurasi di bawah 95%", "amber"];
  if (r.events < 50) return [`Butuh ${50 - r.events} kejadian lagi`, "grey"];
  return ["Siap naik (menunggu evaluasi harian)", "blue"];
}

export function LevelsCard() {
  const q = useAgent({ resource: "levels" }, { refetchInterval: 120_000 });
  const { run, busy, msg } = useRun();
  const d = q.data;
  return (
    <Card title="Level otonomi per kemampuan" sub="Naik satu level setelah 50 kejadian dalam 14 hari dengan akurasi 95% tanpa pelanggaran atau keluhan; turun begitu ada pelanggaran, keluhan, atau akurasi sampel di bawah 90%. Pemilik bisa mengunci level maksimum.">
      <QueryState q={q} />
      {d && (
        <>
          <Notice>Level tercatat dan dihitung otomatis. Karena keputusan 10 Des (tanpa antrean persetujuan), level 0 dan 1 belum menahan pesan; yang berjalan: naik-turun, batas maksimum, audit sampel, dan pemberitahuan.</Notice>
          {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
          <div className="bk-table-wrap">
            <table className="bk-table bk-lv">
              <thead><tr><th>Kemampuan</th><th>Level</th><th>Akurasi 14 hari</th><th>Kejadian</th><th>Status</th><th>Kunci maks.</th></tr></thead>
              <tbody>
                {d.rows.map((r: any) => {
                  const [status, tone] = levelStatus(r);
                  return (
                    <tr key={r.kind}>
                      <td><b>{r.label}</b></td>
                      <td>
                        <span className="bk-lv-bars" title={r.why || undefined}>
                          {[0, 1, 2].map((i) => <i key={i} className={i < r.level ? "on" : i >= r.cap ? "cap" : ""} />)}
                        </span>
                        <span className="bk-lv-label">{levelLabels[r.level as Level].toLowerCase()}</span>
                      </td>
                      <td className="bk-mono">{r.accuracy === null ? "—" : r.accuracy.toLocaleString("id-ID") + "%"}</td>
                      <td className="bk-mono">{r.events}</td>
                      <td><Badge tone={tone}>{status}</Badge></td>
                      <td>
                        <select className="bk-input" aria-label={`Kunci level ${r.label}`} disabled={busy} value={r.lock ?? ""} onChange={(e) => void run({ action: "level-lock", kind: r.kind, lock: e.target.value === "" ? null : Number(e.target.value) })}>
                          <option value="">Tanpa kunci</option>
                          {[0, 1, 2, 3].filter((n) => n <= r.cap).map((n) => <option key={n} value={n}>Maks. {n}</option>)}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <h4>Audit sampel</h4>
          {!d.sample.length ? <Empty title="Tidak ada pesan yang perlu ditinjau" /> : (
            <ul className="bk-doc-list">
              {d.sample.map((s: any) => (
                <li key={s.id} className="bk-doc-item">
                  <p className="bk-sub">{s.kind}</p>
                  <p>{s.body}</p>
                  <div style={{ display: "flex", gap: 8 }}>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ action: "audit-review", id: s.id, verdict: "ok" })}>Tepat</Button>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ action: "audit-review", id: s.id, verdict: "kurang_tepat" })}>Kurang tepat</Button>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ action: "audit-review", id: s.id, verdict: "pelanggaran" })}>Pelanggaran</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

export function MemoryCard({ id, facts, canWrite }: { id: string; facts: Fact[]; canWrite: boolean }) {
  const { run, busy, msg } = useRun();
  const [kind, setKind] = useState<FactKind>("nama_panggilan");
  const [value, setValue] = useState("");
  return (
    <Card title="Ingatan Jennie" sub="Yang disebut nasabah sendiri. Dipakai untuk konteks, bukan sumber angka uang. Hal sensitif (kesehatan, agama, politik) tidak disimpan.">
      {!facts.length ? <p className="bk-sub">Belum ada.</p> : (
        <ul className="bk-doc-list">
          {facts.map((f) => (
            <li key={f.id} className="bk-doc-item" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span><b>{factLabels[f.kind]}:</b> {f.value} <span className="bk-sub">({f.source})</span></span>
              {canWrite && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ action: "memory-remove", lead_id: id, id: f.id })}>Hapus</Button>}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <Fields>
          <Field label="Jenis">
            <select className="bk-input" value={kind} onChange={(e) => setKind(e.target.value as FactKind)}>
              {(Object.keys(factLabels) as FactKind[]).map((k) => <option key={k} value={k}>{factLabels[k]}</option>)}
            </select>
          </Field>
          <Field label="Isi"><Input value={value} maxLength={120} onChange={(e) => setValue(e.target.value)} /></Field>
        </Fields>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {canWrite && <div><Button size="sm" disabled={busy || !value.trim()} onClick={() => void run({ action: "memory-add", lead_id: id, kind, value }).then((ok) => ok && setValue(""))}>Tambah</Button></div>}
    </Card>
  );
}

export function ReliefPolicyCard({ policy }: { policy: { enabled: boolean; maxDays: number; oncePerProgram: boolean } }) {
  const { run, busy, msg } = useRun();
  const [v, setV] = useState({ enabled: policy.enabled, maxDays: String(policy.maxDays), oncePerProgram: policy.oncePerProgram });
  return (
    <Card title="Keringanan dalam batas kebijakan" sub="Bila menyala, Jennie boleh menawarkan geser tanggal setor sampai batas ini. Nasabah menjawab ya, lalu perubahan diajukan ke Anda dan baru berlaku setelah disetujui. Di luar batas, permintaan tetap diserahkan ke admin.">
      <label className="bk-auto-check">
        <input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />
        Jennie boleh menawarkan geser tanggal setor
      </label>
      <Fields>
        <Field label="Geser paling lama (hari)" help="1 sampai 14. Tidak boleh melewati jatuh tempo bulan berikutnya."><Input type="number" min={1} max={14} value={v.maxDays} onChange={(e) => setV({ ...v, maxDays: e.target.value })} /></Field>
      </Fields>
      <label className="bk-auto-check">
        <input type="checkbox" checked={v.oncePerProgram} onChange={(e) => setV({ ...v, oncePerProgram: e.target.checked })} />
        Hanya sekali per program
      </label>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div><Button size="sm" disabled={busy} onClick={() => void run({ action: "settings", reliefPolicy: { enabled: v.enabled, maxDays: Number(v.maxDays), oncePerProgram: v.oncePerProgram } }, "Tersimpan.")}>Simpan</Button></div>
    </Card>
  );
}
