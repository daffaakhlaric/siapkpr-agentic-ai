"use client";
// Tab Pelunasan utang, Save to Own, dan Rescore pada detail nasabah admin SiapKPR (mockup admin SiapKPR).
// Angka dari state V4 (lib/v4/program-summary.ts). Penjadwal rescore otomatis belum ada, jadi tidak ada tanggal jadwal.
import { useState } from "react";
import type { State } from "@/lib/v4/engine";
import { scoringEntries } from "@/lib/v4/bank-queue";
import { primaryKind, programView, rowStatusLabels, type ProgramView, type RowStatus } from "@/lib/v4/program-summary";
import { readiness, scoreChange } from "@/lib/v4/agent/insights";
import { useBankQueue } from "./bank-sidebar";
import { Badge, Button, Card, Empty, Grid, Notice, Pills, Progress, Provisional, Stat, TextLink, fmtDate, fmtRp, fmtWhen, type Tone } from "./ui";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const rowTone: Record<RowStatus, Tone> = { paid: "green", pending: "amber", rejected: "red", overdue: "red", next: "blue", upcoming: "grey" };
const num = (v: number | null) => (v === null ? "—" : v.toLocaleString("id-ID", { maximumFractionDigits: 1 }));
export const deltaText = (d: number | null) => (d === null ? "baru" : (d > 0 ? "+" : d < 0 ? "−" : "") + num(Math.abs(d)));

function Checklist({ items }: { items: { label: string; done: boolean; note?: string }[] }) {
  return (
    <ul className="bk-todo">
      {items.map((t, i) => (
        <li key={i} className={t.done ? "done" : ""}>
          <i aria-hidden="true">{t.done ? "✓" : ""}</i>
          <span>
            {t.label}
            {t.note && <small>{t.note}</small>}
          </span>
          <span className="bk-sr">{t.done ? "selesai" : "belum"}</span>
        </li>
      ))}
    </ul>
  );
}

function ScheduleLink({ lead }: { lead?: string }) {
  return (
    <Card title="Rescore otomatis untuk nasabah ini" sub="Penjadwal backend belum aktif">
      <p className="bk-sub">Belum ada BI Checking yang berjalan sendiri. Hitung ulang dilakukan manual lewat form pengajuan.</p>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        {lead && <Button variant="secondary" size="sm" href={`/leads/new?lead=${lead}&step=2&mode=rescore`}>Rescore sekarang</Button>}
        <TextLink href="/operations/rescore">Buka pengaturan jadwal</TextLink>
      </div>
    </Card>
  );
}

const flow: [string, string][] = [
  ["Minta quote", "Kreditur memberi nominal pelunasan"],
  ["Quote terverifikasi", "Admin memeriksa dokumen quote"],
  ["Bayar dan unggah bukti", "Nasabah membayar sesuai quote"],
  ["Kreditur konfirmasi lunas", "Surat atau konfirmasi tertulis"],
  ["SLIK ulang", "Dijalankan lewat rescore"],
];

function DebtPlan({ view }: { view: ProgramView }) {
  return (
    <Grid cols={3}>
      {view.months.map((m) => {
        const done = m.tasks.filter((t) => t.done).length;
        return (
          <Card key={m.n} title={`Bulan ke-${m.n}`} sub={`${m.done ? "Selesai " : ""}${done} dari ${m.tasks.length} tugas · jatuh tempo ${fmtDate(m.due)} · ${fmtRp(m.total)}`} tone={m.done ? "tinted" : undefined}>
            <Checklist items={m.tasks} />
          </Card>
        );
      })}
    </Grid>
  );
}

function DebtFlow({ view, onPay }: { view: ProgramView; onPay: () => void }) {
  const active = Math.min(...view.facilityList.map((f) => f.step));
  return (
    <Card title="Alur pelunasan utang" sub="Setiap fasilitas melewati lima langkah ini">
      <ol className="bk-prog-flow">
        {flow.map(([title, desc], i) => (
          <li key={title} className={i + 1 < active ? "done" : i + 1 === active ? "on" : ""}>
            <small>LANGKAH {i + 1}{i + 1 < active ? " · SELESAI" : i + 1 === active ? " · SAAT INI" : ""}</small>
            <b>{title}</b>
            <span>{desc}</span>
          </li>
        ))}
      </ol>
      <div className="bk-table-wrap">
        <table className="bk-table">
          <thead><tr><th>Fasilitas</th><th>Kol</th><th>Outstanding</th><th>Status</th><th /></tr></thead>
          <tbody>
            {view.facilityList.map((f) => (
              <tr key={f.key}>
                <td>
                  <b>{f.lender}</b>
                  <small className="bk-sub">{f.closed ? `Dilunasi ${fmtDate(f.closedAt)}` : f.expires ? `Quote berlaku s.d. ${fmtDate(f.expires)}` : "Masa berlaku quote belum diisi"}</small>
                </td>
                <td>{f.kol === null ? "—" : `Kol ${f.kol}`}</td>
                <td className="bk-mono">{fmtRp(f.outstanding)}</td>
                <td><Badge tone={f.closed ? "green" : f.paid ? "amber" : "blue"}>{f.closed ? "Lunas, terverifikasi" : f.paid ? "Menunggu konfirmasi" : f.step < 3 ? "Menunggu verifikasi quote" : "Menunggu pembayaran"}</Badge></td>
                <td>{!f.closed && !f.paid && view.program.status === "active" && <TextLink onClick={onPay}>Unggah bukti</TextLink>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function DebtTab({ id, state, onTab, canWrite, editor }: { id: string; state: State; onTab: (t: string) => void; canWrite: boolean; editor: React.ReactNode }) {
  const [mode, setMode] = useState<"plan" | "flow">("plan");
  const view = programView(state, "debt", today());
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {!view ? (
        <Empty title="Belum ada program pelunasan utang">Susun rencananya di bawah. Fasilitas diambil dari data kewajiban nasabah.</Empty>
      ) : (
        <>
          {view.program.status === "draft" && <Notice tone="warn">Program masih draf. Verifikasi quote lalu aktifkan di bagian bawah sebelum mencatat pembayaran.</Notice>}
          <Pills items={[{ key: "plan", label: "Rencana per bulan" }, { key: "flow", label: "Alur pelunasan utang" }]} value={mode} onChange={setMode} />
          <Grid cols={3}>
            <Stat label="Tugas selesai" value={`${view.tasksDone} / ${view.tasksTotal}`} note={`bulan ${view.currentMonth} dari ${view.months.length}`} />
            <Stat label="Utang diselesaikan" value={`${view.settled} / ${view.facilities}`} note="dengan konfirmasi lunas kreditur" />
            <Stat label="Outstanding tersisa" value={fmtRp(view.outstanding)} note="fasilitas dalam program" />
          </Grid>
          {mode === "plan" ? <DebtPlan view={view} /> : <DebtFlow view={view} onPay={() => onTab("pembayaran")} />}
        </>
      )}
      <Grid cols={2}>
        <Card title="Aturan program">
          <ul className="bk-rules">
            <li>Dilarang menambah utang dalam bentuk apa pun</li>
            <li>Bukti bayar atau bukti lunas wajib diunggah</li>
            <li>Gagal memenuhi tahapan bisa membuat bank tidak menyetujui KPR</li>
          </ul>
        </Card>
        <ScheduleLink lead={canWrite ? id : undefined} />
      </Grid>
      <h2 className="bk-h2">Susun dan kelola rencana</h2>
      {editor}
    </div>
  );
}

export function SavingTab({ id, state, onTab, canWrite, editor }: { id: string; state: State; onTab: (t: string) => void; canWrite: boolean; editor: React.ReactNode }) {
  const view = programView(state, "saving", today());
  const other = primaryKind(state) === "debt";
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {other && <Notice>Nasabah ini menjalankan <b>Pelunasan utang</b>. Save to Own adalah program alternatif.</Notice>}
      {!view ? (
        <Empty title="Belum ada program Save to Own">Hitung simulasinya di bawah, lalu simpan sebagai rencana.</Empty>
      ) : (
        <>
          {view.program.status === "draft" && <Notice tone="warn">Program masih draf. Aktifkan di bagian bawah sebelum mencatat setoran.</Notice>}
          <Grid cols={4}>
            <Stat label="DP terkumpul" value={fmtRp(view.collected)} note={`${view.collectedPct}% dari target ${fmtRp(view.target)}`} />
            <Stat label="Setoran berikutnya" value={view.next ? fmtDate(view.next.due) : "Selesai"} note={view.next ? fmtRp(view.next.total) : "semua setoran terverifikasi"} />
            <Stat label="Biaya platform" value={fmtRp(view.fee)} note={`2% flat dari ${view.program.terms?.fee_basis === "plafond" ? "plafond" : "harga properti"}, dihitung sekali`} />
            <Stat label="Rescore berikutnya" value="—" note="penjadwal belum aktif" />
          </Grid>
          <Card title="Jadwal setoran dan progres DP" sub="Status dari pembayaran yang dicatat dan diverifikasi" action={<TextLink onClick={() => onTab("pembayaran")}>Catat setoran</TextLink>}>
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>Setoran</th><th>Jatuh tempo</th><th>Nominal</th><th>Status</th></tr></thead>
                <tbody>
                  {view.rows.map((r) => (
                    <tr key={r.month}>
                      <td>Setoran {r.month}</td>
                      <td>{fmtDate(r.due)}</td>
                      <td className="bk-mono">{fmtRp(r.total)}</td>
                      <td><Badge tone={rowTone[r.status]}>{rowStatusLabels[r.status]}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="bk-meter"><span>Progres DP</span><Progress value={view.collectedPct} /><b>{view.collectedPct}%</b></div>
          </Card>
          <Card title="Milestone program">
            <Checklist items={[
              { label: "Tidak ada setoran lewat jatuh tempo", done: view.program.status !== "draft" && !view.rows.some((r) => r.status === "overdue" || r.status === "rejected") },
              { label: "Seluruh setoran terverifikasi", done: view.paidRows === view.rows.length, note: `${view.paidRows} dari ${view.rows.length}` },
              { label: "DP 100% terkumpul, lalu ajukan ke bank", done: !!view.target && view.collected >= view.target },
            ]} />
          </Card>
        </>
      )}
      <Card title="Pemicu rescore khusus Save to Own" sub="Rencana, belum berjalan otomatis">
        <ul className="bk-rules">
          <li>Setoran terlambat lebih dari 3 hari</li>
          <li>Saldo tabungan turun dari setoran sebelumnya</li>
          <li>DP 100% tercapai, hasil dipakai untuk pengajuan</li>
        </ul>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {canWrite && <Button variant="secondary" size="sm" href={`/leads/new?lead=${id}&step=2&mode=rescore`}>Rescore sekarang</Button>}
          <TextLink href="/operations/rescore">Buka pengaturan jadwal</TextLink>
        </div>
      </Card>
      <h2 className="bk-h2">Simulasi Save to Own</h2>
      {editor}
    </div>
  );
}

export function RescoreTab({ id, name, state, canWrite }: { id: string; name: string; state: State; canWrite: boolean }) {
  const queue = useBankQueue();
  const row = queue.data?.rows.find((r) => r.id === id);
  const history = scoringEntries({ id, name }, state).reverse();
  const last = history[0];
  const debt = programView(state, "debt", today());
  const change = scoreChange(state),
    pack = readiness(state, today());
  const consent: boolean | null = row ? !!row.consent : null;
  const checks = [
    ...(debt?.facilityList.map((f) => ({ label: `Fasilitas ${f.lender} lunas`, done: f.closed })) ?? []),
    { label: "Dokumen wajib lengkap", done: !!row && !row.docs.missing.length },
    { label: "Persetujuan cek ulang aktif", done: consent === true },
  ];
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <Grid cols={4}>
        <Stat label="Skor SiapKPR" value={last ? num(last.value) : "—"} note={!last ? "belum pernah dihitung" : last.delta === null ? "perhitungan pertama" : `${deltaText(last.delta)} dari perhitungan sebelumnya`} />
        <Stat label="Rescore berikutnya" value="—" note="penjadwal belum aktif" />
        <Stat label="Frekuensi" value="Manual" note="lewat form pengajuan" />
        <Stat label="Persetujuan cek ulang" value={consent === null ? "—" : consent ? "Aktif" : "Tidak ada"} tone={consent === false ? "amber" : undefined} note={consent === false ? "belum diberikan, dicabut, atau kedaluwarsa" : undefined} />
      </Grid>
      <Card title="Riwayat rescore" sub="Setiap perhitungan menyimpan waktu, pemicu, dan selisih skor" action={canWrite ? <Button variant="secondary" size="sm" href={`/leads/new?lead=${id}&step=2&mode=rescore`}>Rescore sekarang</Button> : undefined}>
        {!history.length ? (
          <Empty title="Belum ada perhitungan skor">Jalankan pemeriksaan dari form pengajuan.</Empty>
        ) : (
          <div className="bk-table-wrap">
            <table className="bk-table">
              <thead><tr><th>Waktu</th><th>Pemicu</th><th>Skor</th><th>Perubahan</th></tr></thead>
              <tbody>
                {history.map((h, i) => (
                  <tr key={h.at + i}>
                    <td>{fmtWhen(h.at)}</td>
                    <td>{h.trigger}</td>
                    <td className="bk-mono">{num(h.value)}</td>
                    <td className="bk-mono">{h.delta === null ? "—" : deltaText(h.delta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title="Penjelasan perubahan skor" sub="Selisih per faktor dari mesin scoring; hanya untuk admin">
        {!change ? (
          <Empty title="Perlu dua perhitungan skor" />
        ) : (
          <>
            <p className="bk-sub">Skor {num(change.before)} menjadi {num(change.after)} ({deltaText(change.delta)}).</p>
            {change.factors.slice(0, 6).map((f) => (
              <p key={f.key}>{f.label}: <b className="bk-mono">{deltaText(f.delta)}</b></p>
            ))}
            {!change.factors.length && <p className="bk-sub">Tidak ada faktor yang berubah.</p>}
          </>
        )}
      </Card>
      <Card title={<>Kesiapan diajukan ke bank <Provisional title="Syarat resmi belum ditetapkan." /></>} sub="Daftar periksa dari data yang tersimpan; keputusan KPR tetap di bank">
        <Checklist items={checks} />
        {pack && (
          <p className="bk-sub">
            Tugas {pack.tasks.done} dari {pack.tasks.total} · Pembayaran terverifikasi {pack.payments.verified} dari {pack.payments.total} · Kol terburuk {pack.kolBefore ?? "—"} menjadi {pack.kolAfter ?? "—"}.{" "}
            {pack.ready ? "Tidak ada penghalang." : "Belum siap: " + pack.blockers.join("; ") + "."}
          </p>
        )}
      </Card>
    </div>
  );
}
