"use client";
// Tab "Nomor nasabah" (Fase 3C): mengisi nomor WhatsApp nasabah eksisting dengan aman. Nomor yang diisi di sini TIDAK langsung opt-in:
// nasabah menerima pesan pembukaan tanpa data pribadi, lalu mengonfirmasi identitas lewat tanggal lahir. Gelombang dilepas bertahap.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { agentApi } from "@/lib/v4/agent/client";
import { parseNumbersCsv } from "@/lib/v4/companion/numbers";
import { useAgent } from "./agent-pages";
import { Badge, Button, Card, Empty, Field, Fields, Grid, Input, Notice, QueryState, Stat, fmtNum } from "./ui";

const statusLabel: Record<string, [string, "blue" | "green" | "amber" | "red" | "grey"]> = {
  tanpa_nomor: ["Belum ada nomor", "grey"],
  pembukaan: ["Menunggu konfirmasi", "amber"],
  aktif: ["Aktif", "green"],
  berhenti: ["Berhenti (STOP)", "red"],
  nomor_salah: ["Nomor salah", "red"],
};
const openingLabel: Record<string, string> = { menunggu: "Menunggu gelombang", dilepas: "Antre kirim", terkirim: "Terkirim, belum dibalas", dibalas: "Dibalas, identitas belum cocok" };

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

function Wave({ d }: { d: any }) {
  const { run, busy, msg } = useRun();
  const [size, setSize] = useState(String(d.waveSize));
  return (
    <Card title="Pelepasan gelombang" sub="Pesan pembukaan ditahan sampai dilepas, sebanyak ukuran gelombang per hari. Yang punya program dan persetujuan BI aktif didahulukan.">
      <Grid cols={3}>
        <Stat label="Menunggu gelombang" value={fmtNum(d.held)} />
        <Stat label="Dilepas hari ini" value={`${fmtNum(d.releasedToday)} / ${fmtNum(d.waveSize)}`} />
        <Stat label="Persetujuan legal" value={d.approved ? "Sudah" : "Belum"} tone={d.approved ? "green" : "amber"} />
      </Grid>
      {!d.approved && <Notice tone="warn">Teks pembukaan belum disetujui legal, jadi gelombang tidak bisa dilepas. Centang persetujuan di bawah hanya setelah legal menyetujui teksnya.</Notice>}
      <label className="bk-auto-check">
        <input type="checkbox" checked={d.approved} disabled={busy} onChange={(e) => void run({ action: "settings", openingApproved: e.target.checked }, "Tersimpan.")} />
        Teks pembukaan sudah disetujui legal
      </label>
      <Fields>
        <Field label="Ukuran gelombang per hari" help="Bawaan 20"><Input type="number" min={1} max={200} value={size} onChange={(e) => setSize(e.target.value)} /></Field>
      </Fields>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ action: "settings", waveSize: Number(size) }, "Ukuran gelombang tersimpan.")}>Simpan ukuran</Button>
        <Button size="sm" disabled={busy || !d.approved || !d.held} onClick={() => void run<{ released: number }>({ action: "wave-release" }).then((r) => r && alert(`${r.released} pesan pembukaan dilepas ke antrean kirim.`))}>Lepas gelombang hari ini</Button>
      </div>
    </Card>
  );
}

function Single({ rows }: { rows: any[] }) {
  const { run, busy, msg } = useRun();
  const [lead, setLead] = useState("");
  const [phone, setPhone] = useState("");
  const choices = rows.filter((r) => r.status === "tanpa_nomor" || r.status === "nomor_salah");
  return (
    <Card title="Isi nomor satu nasabah" sub="Nomor dicatat sebagai menunggu konfirmasi. Tidak ada pesan yang keluar sebelum gelombang dilepas.">
      <Fields>
        <Field label="Nasabah">
          <select className="bk-input" value={lead} onChange={(e) => setLead(e.target.value)}>
            <option value="">Pilih nasabah</option>
            {choices.map((r) => <option key={r.lead_id} value={r.lead_id}>{r.name}{r.status === "nomor_salah" ? " (nomor salah)" : ""}</option>)}
          </select>
        </Field>
        <Field label="Nomor WhatsApp"><Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08…" /></Field>
      </Fields>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div><Button size="sm" disabled={busy || !lead || !phone} onClick={() => void run({ action: "number-set", lead_id: lead, phone }, "Nomor dicatat, menunggu gelombang.").then((r) => r && (setPhone(""), setLead("")))}>Catat nomor</Button></div>
    </Card>
  );
}

function Csv({ rows }: { rows: any[] }) {
  const { run, busy, msg } = useRun();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<{ lead_id: string; phone_tail: string | null; ok: boolean; problem: string | null }[] | null>(null);
  const parsed = parseNumbersCsv(text);
  const name = (id: string) => rows.find((r) => r.lead_id === id)?.name ?? "—";
  return (
    <Card title="Impor dari CSV" sub="Dua kolom: id nasabah dan nomor WhatsApp. Tanpa NIK atau data pribadi lain. Periksa pratinjau dulu sebelum mengimpor.">
      <textarea className="bk-input" rows={5} value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} placeholder={"id,nomor\n<id nasabah>,0812…"} />
      <input type="file" accept=".csv,text/csv,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then((t) => { setText(t); setPreview(null); }); }} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div style={{ display: "flex", gap: 8 }}>
        <Button size="sm" variant="secondary" disabled={busy || !parsed.length} onClick={() => void run<any[]>({ action: "numbers-import", dry: true, rows: parsed }).then((r) => r && setPreview(r))}>Periksa {parsed.length ? `(${parsed.length} baris)` : ""}</Button>
        <Button size="sm" disabled={busy || !preview || !preview.some((p) => p.ok)} onClick={() => void run<any[]>({ action: "numbers-import", dry: false, rows: parsed }, "Impor selesai.").then((r) => r && setPreview(r))}>Impor yang valid</Button>
      </div>
      {preview && (
        <div className="bk-table-wrap">
          <table className="bk-table">
            <thead><tr><th>Nasabah</th><th>Nomor</th><th>Hasil</th></tr></thead>
            <tbody>
              {preview.map((p, i) => (
                <tr key={i}><td>{name(p.lead_id)}</td><td>{p.phone_tail ? "•••• " + p.phone_tail : "—"}</td><td>{p.ok ? <Badge tone="green">Siap</Badge> : <Badge tone="red">{p.problem}</Badge>}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function NumbersTab() {
  const q = useAgent({ resource: "numbers" }, { refetchInterval: 60_000 });
  const { run, busy, msg } = useRun();
  const d = q.data;
  return (
    <>
      <QueryState q={q} />
      {d && (
        <>
          <Notice>Nomor yang diisi di tab ini tidak otomatis opt-in. Nasabah dikirimi pesan pembukaan tanpa data pribadi, lalu mengonfirmasi identitas dengan tanggal lahir. Nomor yang diisi di tempat lain (profil, formulir) tetap mengikuti aturan lama.{d.profileOnly > 0 && <> <b>{fmtNum(d.profileOnly)}</b> nasabah punya nomor di profil tetapi belum tercatat sebagai kontak.</>}</Notice>
          <Grid cols={4}>
            <Stat label="Belum ada nomor" value={fmtNum(d.counts.tanpa_nomor)} />
            <Stat label="Menunggu konfirmasi" value={fmtNum(d.counts.pembukaan)} tone="amber" />
            <Stat label="Aktif" value={fmtNum(d.counts.aktif)} tone="green" />
            <Stat label="Berhenti atau salah" value={fmtNum(d.counts.berhenti)} />
          </Grid>
          <Wave d={d} />
          <Grid cols={2}>
            <Single rows={d.rows} />
            <Csv rows={d.rows} />
          </Grid>
          <Card title="Status kontak nasabah" sub={`${fmtNum(d.total)} nasabah`}>
            {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
            {!d.rows.length ? <Empty title="Belum ada nasabah" /> : (
              <div className="bk-table-wrap">
                <table className="bk-table">
                  <thead><tr><th>Nasabah</th><th>Status</th><th>Nomor</th><th>Pembukaan</th><th /></tr></thead>
                  <tbody>
                    {d.rows.map((r: any) => (
                      <tr key={r.lead_id}>
                        <td>{r.name}</td>
                        <td><Badge tone={statusLabel[r.status][1]}>{statusLabel[r.status][0]}</Badge></td>
                        <td>{r.tail ? "•••• " + r.tail : "—"}</td>
                        <td>{r.opening ? openingLabel[r.opening] : "—"}</td>
                        <td>{r.status === "pembukaan" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run({ action: "opening-confirm", lead_id: r.lead_id }, "Identitas dikonfirmasi admin.")}>Konfirmasi manual</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}
