"use client";
// Tab Insight (Agentic AI · Jennie): laporan 24 jam dan rencana per nasabah. Hanya membaca data yang sudah tercatat;
// satu-satunya aksi adalah Ambil alih (sama dengan di Inbox) dan tautan ke percakapan.
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { agentApi } from "@/lib/v4/agent/client";
import type { PlanRow, Report } from "@/lib/v4/companion/insight";
import { useAgent } from "./agent-pages";
import { StageTag } from "./inbox-page";
import { Avatar, Badge, Button, Empty, Notice, QueryState, fmtWhen, type Tone } from "./ui";

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "N";
const statusTone: Record<PlanRow["status"], Tone> = { ok: "green", slow: "amber", attention: "red" };

/** Kalimat laporan dari angka; bagian yang nol tidak ditulis supaya tidak bertele-tele. */
export function reportText(r: Report): string {
  const did = [r.replied ? `membalas ${r.replied} pesan` : "", r.docsMapped ? `memetakan ${r.docsMapped} dokumen` : ""].filter(Boolean);
  const first = did.length ? `Dalam 24 jam terakhir saya ${did.join(" dan ")}.` : "Dalam 24 jam terakhir belum ada pesan atau dokumen yang saya tangani.";
  const watch = [r.attention ? `${r.attention} nasabah menunggu Anda` : "", r.slow ? `${r.slow} nasabah berisiko tertinggal` : "", r.silentProspects ? `${r.silentProspects} prospek belum membalas` : ""].filter(Boolean);
  return `${first} ${watch.length ? `Yang perlu perhatian: ${watch.join(", ")}.` : "Tidak ada yang perlu perhatian khusus."} Saya mendampingi ${r.customers} nasabah.`;
}
const dateLabel = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "short", timeZone: "Asia/Jakarta" });

export function InsightTab() {
  const q = useAgent({ resource: "insight" }, { refetchInterval: 60_000 });
  const qc = useQueryClient();
  const d = q.data as { report: Report; plans: PlanRow[] } | undefined;
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const plans = d?.plans ?? [];
  const cur = plans.find((p) => p.lead_id === sel) ?? plans[0] ?? null;
  useEffect(() => { if (cur && cur.lead_id !== sel) setSel(cur.lead_id); }, [cur, sel]);
  async function takeover(id: string) {
    setBusy(true); setError(null);
    try { await agentApi({ action: "takeover", lead_id: id }, "POST"); await qc.invalidateQueries({ queryKey: ["agent"] }); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return (
    <div className="bk-ins">
      <QueryState q={q} />
      {d && (
        <>
          <section className="bk-ins-report" aria-label="Laporan Jennie">
            <h2>Laporan Jennie · {dateLabel(new Date().toISOString())} <small>disusun dari data, angka dari database</small></h2>
            <p>{reportText(d.report)}</p>
          </section>
          {error && <Notice tone="error">{error}</Notice>}
          {!plans.length ? <Empty title="Belum ada nasabah yang didampingi">Rencana muncul setelah ada nasabah yang setuju dihubungi.</Empty> : cur && (
            <div className="bk-ins-grid">
              <aside className="bk-ins-list" aria-label="Rencana per nasabah">
                <h3>Rencana per nasabah</h3>
                <p className="bk-sub">{plans.length} nasabah ditangani · urut: perlu Anda, lalu berisiko, lalu paling maju</p>
                <ul>
                  {plans.map((p) => (
                    <li key={p.lead_id}>
                      <button type="button" className={"bk-ins-row" + (p.lead_id === cur.lead_id ? " on" : "")} aria-current={p.lead_id === cur.lead_id ? "true" : undefined} onClick={() => setSel(p.lead_id)}>
                        <Avatar text={initials(p.name)} size="sm" />
                        <span className="bk-ins-main">
                          <span className="bk-ins-top"><b>{p.name}</b><small>{p.next?.when ?? ""}</small></span>
                          <span className="bk-ins-next">{p.next?.text ?? "Menunggu respons nasabah"}</span>
                          <Badge tone={statusTone[p.status]}>{p.status_label}</Badge>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </aside>
              <section className="bk-ins-detail" aria-label={`Rencana ${cur.name}`}>
                <header>
                  <div>
                    <span className="bk-ins-crumb"><StageTag stage={cur.stage} /></span>
                    <h3>{cur.name}</h3>
                  </div>
                  <div className="bk-ins-actions">
                    <Button size="sm" variant="secondary" href={`/operations/inbox?lead=${cur.lead_id}`}>Buka percakapan</Button>
                    <Button size="sm" variant="secondary" href={`/leads/${cur.lead_id}`}>Detail nasabah</Button>
                    <Button size="sm" disabled={busy} onClick={() => void takeover(cur.lead_id)}>Ambil alih</Button>
                  </div>
                </header>
                <div className="bk-ins-target"><small>Target tahap ini</small><b>{cur.target}</b></div>
                <div className="bk-ins-cols">
                  <div>
                    <h4>Sudah dilakukan</h4>
                    {!cur.done.length ? <p className="bk-sub">Belum ada pesan terkirim.</p> : <ul className="bk-ins-steps done">{cur.done.map((s, i) => <li key={i}><b>{s.text}</b><small>{fmtWhen(s.at)}</small></li>)}</ul>}
                  </div>
                  <div>
                    <h4>Akan dilakukan</h4>
                    {!cur.todo.length ? <p className="bk-sub">Tidak ada langkah terjadwal; Jennie menunggu respons nasabah.</p> : <ul className="bk-ins-steps todo">{cur.todo.map((s, i) => <li key={i}><b>{s.text}</b>{s.when && <small>{s.when}</small>}</li>)}</ul>}
                  </div>
                </div>
                <div className="bk-ins-why"><h4>Kenapa urutan ini</h4><p>{cur.why}</p></div>
                {cur.needs.length > 0 && <p className="bk-ins-needs"><b>Butuh dari Anda:</b> {cur.needs.map((n) => <Badge key={n} tone="amber">{n}</Badge>)}</p>}
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
