"use client";
// Halaman "Validasi bukti bayar" admin SiapKPR.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { agentApi } from "@/lib/v4/agent/client";
import { useAgent } from "./agent-pages";
import { Badge, Button, Card, Empty, Field, Fields, Grid, Input, Notice, PageHeader, QueryState, Sheet, Stat, TextLink, fmtNum, fmtWhen } from "./ui";

const rupiah = (n: number | null) => (n === null ? "tidak terbaca" : "Rp " + fmtNum(n));
const steps = [
  ["Foto masuk", "Nasabah kirim bukti ke WhatsApp"],
  ["Agen membaca", "Nominal, tanggal, rekening, pengirim"],
  ["5 pemeriksaan", "Semua harus lolos"],
  ["Validasi otomatis", "Setoran atau pelunasan ditandai lunas"],
  ["Konfirmasi WhatsApp", "Total tertabung dikirim ke nasabah"],
];

function useProofAct() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  async function act(input: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await agentApi(input, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { act, busy, error };
}

function Waiting({ p }: { p: any }) {
  const { act, busy, error } = useProofAct();
  const [open, setOpen] = useState(false),
    [amount, setAmount] = useState(String(p.amount ?? p.expected ?? "")),
    [date, setDate] = useState(p.date ?? "");
  return (
    <div className="bk-proposal">
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <TextLink href={`/leads/${p.lead_id}?tab=pembayaran`}>{p.name}</TextLink>
        <span className="bk-sub">· {p.label}</span>
        <Badge tone="amber">{p.reason?.split(". ")[0] ?? "Perlu dicek"}</Badge>
      </div>
      <p className="bk-sub">Terbaca {rupiah(p.amount)} · tagihan {rupiah(p.expected)} · {fmtWhen(p.received_at)}. {p.reason}</p>
      {p.url && <a className="bk-link" href={p.url} target="_blank" rel="noopener noreferrer">Lihat foto bukti</a>}
      {open && (
        <Fields>
          <Field label="Nominal sesuai bukti"><Input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Tanggal transfer"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </Fields>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {open ? (
          <Button size="sm" disabled={busy || !Number(amount) || !date} onClick={() => act({ action: "proof-validate", id: p.id, amount: Number(amount), date })}>Tandai lunas</Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => setOpen(true)}>Validasi manual</Button>
        )}
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => act({ action: "proof-retry", id: p.id })}>Minta bukti ulang</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => act({ action: "proof-flag", id: p.id })}>Tandai janggal</Button>
      </div>
    </div>
  );
}

function Rules({ d }: { d: any }) {
  const { act, busy, error } = useProofAct();
  const [threshold, setThreshold] = useState(String(d.threshold));
  return (
    <Card title="Syarat validasi otomatis" sub="Semua harus lolos">
      <ul className="bk-sub">
        <li>Nominal sama dengan setoran atau pelunasan yang ditagih</li>
        <li>Rekening tujuan sesuai rekening program di <TextLink href="/operations/projects">proyek nasabah</TextLink></li>
        <li>Tanggal transfer terbaca dan masuk akal (terlambat tetap sah, diberi tanda)</li>
        <li>Bukti belum pernah dipakai (foto dan kombinasi nominal, tanggal, rekening)</li>
        <li>Tidak ada jejak aplikasi edit di berkas gambar</li>
        <li>Keyakinan baca {d.threshold}% atau lebih</li>
      </ul>
      <Fields>
        <Field label="Ambang keyakinan baca (%)"><Input type="number" min={50} max={100} value={threshold} onChange={(e) => setThreshold(e.target.value)} /></Field>
      </Fields>
      {error && <Notice tone="error">{error}</Notice>}
      <Button size="sm" disabled={busy} onClick={() => act({ action: "settings", proofThreshold: Number(threshold) })}>Simpan syarat</Button>
    </Card>
  );
}

export function ProofPage() {
  const q = useAgent({ resource: "proofs" }, { refetchInterval: 30_000 });
  const { act, busy, error } = useProofAct();
  const d = q.data;
  return (
    <Sheet>
      <PageHeader title="Validasi bukti bayar" desc="Nasabah mengirim foto bukti lewat WhatsApp. Agen membaca, mencocokkan, dan langsung memvalidasi bila semua pemeriksaan lolos. Admin hanya menangani yang tidak lolos." />
      <QueryState q={q} />
      {d && !d.migrated && <Notice tone="warn">{d.message}</Notice>}
      {d?.migrated && (
        <>
          {(!d.accountsReady || !d.agentReady) && (
            <Notice tone="warn">
              <b>Validasi otomatis belum bisa berjalan.</b> {!d.accountsReady && "Belum ada nasabah dengan proyek yang punya rekening program (menu Master proyek). "}
              {!d.agentReady && "Isi WA_AGENT_USER_ID (anggota finance/admin) di env server dan worker."} Semua bukti masuk antrean admin.
            </Notice>
          )}
          {d.accountsReady > 0 && d.accountsReady < d.customers && <p className="bk-sub">{d.customers - d.accountsReady} nasabah belum terhubung ke proyek berekening; bukti mereka masuk antrean admin.</p>}
          <Notice tone="warn">Pemeriksaan suntingan hanya melihat jejak di berkas dan tidak bisa mendeteksi bukti palsu yang rapi. Cocokkan juga dengan mutasi rekening secara berkala.</Notice>
          {error && <Notice tone="error">{error}</Notice>}
          <Grid cols={4}>
            <Stat label="Bukti masuk hari ini" value={fmtNum(d.stats.today)} note="lewat WhatsApp" />
            <Stat label="Divalidasi otomatis" value={fmtNum(d.stats.auto)} note="hari ini, tanpa tindakan admin" />
            <Stat label="Perlu cek admin" value={fmtNum(d.queue.length)} note="tidak lolos pemeriksaan" />
            <Stat label="Rata-rata waktu validasi" value={d.stats.seconds === null ? "—" : `${d.stats.seconds} detik`} note="sejak foto diterima" />
          </Grid>
          <Card title="Alur otomatis" sub="Berjalan di worker, tercatat di audit agen">
            <Grid cols={4}>
              {steps.map(([title, note], i) => <Stat key={title} label={`Langkah ${i + 1}`} value={title} note={note} />)}
            </Grid>
          </Card>
          <Card title="Divalidasi terbaru" sub="Admin dapat membatalkan bila ada yang janggal">
            {!d.recent.length ? (
              <Empty title="Belum ada bukti yang divalidasi" />
            ) : (
              <div className="bk-table-wrap">
                <table className="bk-table">
                  <thead><tr><th>Nasabah</th><th>Untuk</th><th>Nominal</th><th>Masuk</th><th>Hasil</th><th /></tr></thead>
                  <tbody>
                    {d.recent.map((p: any) => (
                      <tr key={p.id}>
                        <td><TextLink href={`/leads/${p.lead_id}?tab=pembayaran`}>{p.name}</TextLink></td>
                        <td>{p.label}</td>
                        <td className="bk-mono">{rupiah(p.amount)}</td>
                        <td>{fmtWhen(p.received_at)}</td>
                        <td>
                          <Badge tone={p.status === "dibatalkan" ? "grey" : p.late_days ? "amber" : "green"}>
                            {p.status === "dibatalkan" ? "Dibatalkan" : `${p.status === "manual" ? "Lunas manual" : "Lunas otomatis"}${p.late_days ? `, terlambat ${p.late_days} hari` : ""}`}
                          </Badge>
                        </td>
                        <td>{p.status !== "dibatalkan" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => window.confirm(`Batalkan validasi ${p.name}? Nasabah akan dikirimi pesan koreksi.`) && act({ action: "proof-reverse", id: p.id })}>Batalkan validasi</Button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card title="Perlu cek admin" sub="Hanya bukti yang tidak lolos yang sampai ke sini">
            {d.queue.length ? d.queue.map((p: any) => <Waiting key={p.id} p={p} />) : <Empty title="Tidak ada bukti yang menunggu" />}
          </Card>
          <Grid cols={2}>
            <Rules d={d} />
            <Card title="Pengaman">
              <ul className="bk-sub">
                <li>Bukti yang tidak lolos tidak pernah divalidasi otomatis</li>
                <li>Setiap validasi masuk audit agen dan bisa dibatalkan admin</li>
                <li>Pembatalan mengirim koreksi ke nasabah</li>
                <li>Hanya nomor WhatsApp milik nasabah yang diproses</li>
              </ul>
            </Card>
          </Grid>
        </>
      )}
    </Sheet>
  );
}
