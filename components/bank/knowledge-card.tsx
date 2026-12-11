"use client";
// Basis pengetahuan Jennie (Agen pendamping > Aturan). Impor, ubah butir, ambil dari situs: semuanya menjadi DRAF.
// Agen hanya memakai versi yang disetujui admin; butir bertanda konflik menahan persetujuan.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { agentApi } from "@/lib/v4/agent/client";
import { useAgent } from "./agent-pages";
import { Badge, Button, Card, Empty, Field, Fields, Input, Notice, QueryState, fmtWhen } from "./ui";

type Item = { id: string; title: string; text: string; tags?: string[]; conflict?: string | null; source: string };
const blank: Item = { id: "", title: "", text: "", conflict: null, source: "manual" };

export function KnowledgeCard() {
  const q = useAgent({ resource: "knowledge" });
  const qc = useQueryClient();
  const [md, setMd] = useState("");
  const [item, setItem] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const d = q.data;
  const run = async (input: Record<string, unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await agentApi(input, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
      after?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const draft = d?.draft ?? null;
  const approved = d?.approved ?? null;
  return (
    <Card title="Basis pengetahuan" sub="Butir fakta yang boleh dijawab Jennie (jam layanan, program, dokumen). Hanya versi yang disetujui di sini yang dipakai; isi situs dan impor selalu menjadi draf dulu.">
      <QueryState q={q} />
      {d && (
        <>
          {approved ? (
            <p className="bk-sub">Versi aktif: <b>{approved.version}</b> ({approved.items.length} butir, disetujui {fmtWhen(approved.approved_at)}).</p>
          ) : (
            <Notice tone="warn">Belum ada versi yang disetujui. Pertanyaan produk, biaya, atau syarat diserahkan Jennie ke admin.</Notice>
          )}
          {error && <Notice tone="error">{error}</Notice>}

          {draft ? (
            <>
              <Notice tone="info">
                <b>Draf versi {draft.version}</b> ({draft.source}, {draft.items.length} butir).
                {d.diff && <> Dibanding versi aktif: {d.diff.added.length} baru, {d.diff.changed.length} berubah, {d.diff.removed.length} dihapus.</>}
                {d.conflicts > 0 && <> <b>{d.conflicts} butir bertanda konflik</b> dan harus diselesaikan sebelum disetujui.</>}
              </Notice>
              <div className="bk-table-wrap">
                <table className="bk-table">
                  <thead><tr><th>Id</th><th>Judul</th><th>Isi</th><th /></tr></thead>
                  <tbody>
                    {draft.items.map((i: Item) => (
                      <tr key={i.id}>
                        <td className="bk-mono">{i.id}</td>
                        <td><b>{i.title}</b>{i.conflict && <small><Badge tone="red">Konflik</Badge> {i.conflict}</small>}</td>
                        <td style={{ whiteSpace: "normal", minWidth: 260 }}>{i.text.length > 160 ? i.text.slice(0, 160) + "…" : i.text}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setItem(i)}>Ubah</Button>{" "}
                          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run({ action: "knowledge-remove", id: i.id })}>Hapus</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button disabled={busy || d.conflicts > 0 || !draft.items.length} onClick={() => void run({ action: "knowledge-approve", version: draft.version })}>Setujui draf ini</Button>
                <Button variant="ghost" disabled={busy} onClick={() => void run({ action: "knowledge-discard", version: draft.version })}>Buang draf</Button>
              </div>
            </>
          ) : (
            <Empty title="Tidak ada draf">Impor markdown, ambil dari situs, atau tambah butir sendiri. Semuanya menjadi draf yang perlu Anda setujui.</Empty>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Button variant="secondary" disabled={busy} onClick={() => setItem({ ...blank })}>Tambah butir</Button>
            <Button variant="secondary" disabled={busy || !!draft} onClick={() => void run({ action: "knowledge-sync" })}>Ambil dari situs SiapKPR</Button>
          </div>

          {item && (
            <Card title={draft?.items.some((i: Item) => i.id === item.id) ? "Ubah butir" : "Butir baru"}>
              <Fields>
                <Field label="Id" help="Mis. K-010"><Input value={item.id} onChange={(e) => setItem({ ...item, id: e.target.value })} /></Field>
                <Field label="Judul"><Input value={item.title} onChange={(e) => setItem({ ...item, title: e.target.value })} /></Field>
                <Field label="Isi" full><textarea className="bk-input" rows={4} maxLength={1500} value={item.text} onChange={(e) => setItem({ ...item, text: e.target.value })} style={{ padding: 12 }} /></Field>
                <Field label="Konflik" help="Kosongkan bila sudah jelas" full><Input value={item.conflict ?? ""} onChange={(e) => setItem({ ...item, conflict: e.target.value || null })} /></Field>
              </Fields>
              <div style={{ display: "flex", gap: 8 }}>
                <Button disabled={busy || !item.id.trim() || !item.title.trim() || !item.text.trim()} onClick={() => void run({ action: "knowledge-item", item: { ...item, conflict: item.conflict || null } }, () => setItem(null))}>Simpan ke draf</Button>
                <Button variant="ghost" onClick={() => setItem(null)}>Batal</Button>
              </div>
            </Card>
          )}

          <details>
            <summary className="bk-sub">Impor dari markdown</summary>
            <p className="bk-sub">Tiap butir diawali heading level 2 atau 3, mis. <span className="bk-mono">## K-001 — Judul</span>. Baris <span className="bk-mono">⚠ konflik: …</span> menandai butir yang harus diputuskan; <span className="bk-mono">tags: a, b</span> memberi tag.</p>
            <textarea className="bk-input" rows={8} aria-label="Markdown basis pengetahuan" value={md} onChange={(e) => setMd(e.target.value)} style={{ padding: 12 }} />
            <div><Button size="sm" disabled={busy || !!draft || md.trim().length < 10} onClick={() => void run({ action: "knowledge-import", markdown: md }, () => setMd(""))}>Impor menjadi draf</Button></div>
          </details>
        </>
      )}
    </Card>
  );
}
