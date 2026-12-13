"use client";
// Kinerja agen dan catatan mingguan per nasabah (Fase 6). Angka dari data; yang belum bisa dihitung ditulis apa adanya.
import { useAgent } from "./agent-pages";
import { Badge, Card, Empty, Grid, Notice, QueryState, Stat, TextLink } from "./ui";

const show = (m: { value: number | null }, suffix = "%") => (m.value === null ? "—" : `${m.value.toLocaleString("id-ID")}${suffix}`);

export function PerformanceCards() {
  const q = useAgent({ resource: "performance" }, { refetchInterval: 300_000 });
  const d = q.data;
  return (
    <>
      <QueryState q={q} />
      {d?.metrics && (
        <>
          <Card title="Kinerja agen" sub="Dihitung dari catatan agen, pesan, dokumen, dan pembayaran. Tanda — berarti belum ada data.">
            <Grid cols={4}>
              <Stat label="Berkas dipetakan tanpa admin" value={show(d.metrics.docs.withoutAdmin)} note={`dari ${d.metrics.docs.withoutAdmin.n} berkas dipetakan`} />
              <Stat label="Saran pemetaan sesuai admin" value={show(d.metrics.docs.suggestionAccuracy)} note={`dari ${d.metrics.docs.suggestionAccuracy.n} keputusan admin`} />
              <Stat label="Jawaban lolos validator pertama" value={show(d.metrics.conversation.firstPass)} note={`dari ${d.metrics.conversation.firstPass.n} jawaban`} />
              <Stat label="Median surat ditandatangani" value={show(d.metrics.letterDays, " hari")} note={`dari ${d.metrics.letterDays.n} surat`} />
              <Stat label="Setoran tepat waktu sebelum agen" value={show(d.metrics.onTime.before)} note={`${d.metrics.onTime.before.n} setoran`} />
              <Stat label="Setoran tepat waktu sesudah agen" value={show(d.metrics.onTime.after)} note={`${d.metrics.onTime.after.n} setoran`} />
              <Stat label="Tingkat lulus" value={show(d.metrics.graduation.rate)} note={`${d.metrics.graduation.graduated} lulus dari ${d.metrics.graduation.completed} program selesai`} />
              <Stat label="Nomor eksisting" value={String(d.metrics.existing.total)} note={`${d.metrics.existing.optedIn} terkonfirmasi, ${d.metrics.existing.pending} menunggu konfirmasi, ${d.metrics.existing.stopped} berhenti`} />
            </Grid>
            {d.funnel?.[0]?.count > 0 && <Notice>Corong prospek: {d.funnel.map((f: any) => f.label + " " + f.count).join(" → ")}. Biaya model per prospek belum dicatat.</Notice>}
            <Notice>Sebelum vs sesudah agen aktif memakai pesan keluar pertama agen sebagai batas per nasabah; ini perbandingan kasar, bukan uji sebab-akibat.</Notice>
            {d.metrics.unavailable.length > 0 && <Notice tone="warn">Belum bisa dihitung: {d.metrics.unavailable.join("; ")}.</Notice>}
          </Card>
          <Card title="Gerbang mode bayangan ke normal" sub="Kemampuan baru boleh ke mode normal setelah 2 minggu di bayangan dengan akurasi di atas ambang (bawaan 95% pemetaan, 90% jawaban).">
            <p><b>Pemetaan dokumen:</b> {d.metrics.gate.pemetaan.status === "lolos" ? <Badge tone="green">Lolos</Badge> : <Badge tone="amber">Belum</Badge>} {d.metrics.gate.pemetaan.reason}</p>
            <p><b>Jawaban percakapan:</b> <Badge tone="amber">Belum</Badge> {d.metrics.gate.jawaban.reason}</p>
          </Card>
        </>
      )}
      {d?.notes && (
        <Card title="Catatan agen per nasabah" sub="Ringkasan untuk admin dari data program berjalan. Satu tindakan paling berguna dipilih aturan tetap.">
          {!d.notes.length ? (
            <Empty title="Belum ada nasabah dengan program berjalan" />
          ) : (
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>Nasabah</th><th>Pembayaran</th><th>Balasan</th><th>Dokumen</th><th>SLIK</th><th>Risiko putus</th><th>Tindakan minggu ini</th></tr></thead>
                <tbody>
                  {d.notes.map((n: any) => (
                    <tr key={n.lead_id} title={n.narrative}>
                      <td><TextLink href={`/leads/${n.lead_id}`}>{n.name}</TextLink></td>
                      <td>{n.payment}</td>
                      <td>{n.replySpeed}</td>
                      <td>{n.docs}</td>
                      <td>{n.slik}</td>
                      <td>{n.risk}</td>
                      <td><b>{n.action}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </>
  );
}

/** Pita angka utama Jennie (tab Kinerja & otonomi). Hanya angka yang benar-benar tercatat; sisanya "—" dengan alasan. */
export function JennieKpi() {
  const q = useAgent({ resource: "performance" }, { refetchInterval: 300_000 });
  const d = q.data;
  const m = d?.metrics;
  const reply = d?.reply as { minutes: number | null; n: number } | undefined;
  return (
    <>
      <QueryState q={q} />
      {m && (
        <section className="bk-kpi" aria-label="Angka utama Jennie">
          <div><small>Dokumen terpetakan benar</small><b className="bk-mono">{show(m.docs.suggestionAccuracy)}</b><span>dari {m.docs.suggestionAccuracy.n} keputusan admin</span></div>
          <div><small>Jawaban lolos validator pertama</small><b className="bk-mono">{show(m.conversation.firstPass)}</b><span>dari {m.conversation.firstPass.n} jawaban</span></div>
          <div><small>Median waktu balas</small><b className="bk-mono">{reply?.minutes == null ? "—" : `${reply.minutes.toLocaleString("id-ID")} mnt`}</b><span>{reply?.n ? `dari ${reply.n} pesan nasabah, 30 hari` : "belum ada data"}</span></div>
          <div><small>Setoran tepat waktu sesudah agen</small><b className="bk-mono">{show(m.onTime.after)}</b><span>{m.onTime.after.n} setoran</span></div>
          <div><small>Biaya model</small><b className="bk-mono">—</b><span>token model belum dicatat</span></div>
        </section>
      )}
    </>
  );
}

/** Koreksi admin terbaru atas kerja Jennie; kosong bila belum ada koreksi tercatat. */
export function CorrectionsCard() {
  const q = useAgent({ resource: "performance" }, { refetchInterval: 300_000 });
  const rows: { at: string; text: string; tag: string }[] = q.data?.corrections ?? [];
  if (!q.data) return null;
  return (
    <Card title="Koreksi admin terbaru" sub="Perubahan yang Anda buat atas jawaban dan pemetaan Jennie. Dipakai untuk menilai akurasi dan level otonomi.">
      {!rows.length ? <Empty title="Belum ada koreksi tercatat" /> : (
        <ul className="bk-corr">
          {rows.map((r, i) => <li key={i}><small>{new Date(r.at).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" })}</small><span>{r.text}</span><Badge tone="grey">{r.tag}</Badge></li>)}
        </ul>
      )}
    </Card>
  );
}
