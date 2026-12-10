"use client";
// Status layanan verifikasi (cek nomor HP, profil perusahaan pemberi kerja, verifikasi alamat).
// Nama vendor tidak ditampilkan. NIK dan nomor HP tidak dikirim ke browser.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import type { ServiceView } from "@/lib/v4/vendor/services";
import { Badge, Button, Card, Empty, Grid, Notice, Provisional, fmtWhen, type Tone } from "./ui";

export function useVendorChecks(leadId?: string) {
  return useQuery({ queryKey: ["v2", "vendor-checks", leadId], queryFn: () => api<{ services: ServiceView[]; mode: "dummy" | "live"; config?: VendorConfig }>({ resource: "vendor-checks", lead_id: leadId! }), enabled: !!leadId });
}
type VendorConfig = { mode_live: boolean; access_key_set: boolean; secret_key_set: boolean };
const statusInfo: Record<string, [string, Tone, string]> = {
  done: ["Selesai", "green", "ok"],
  no_record: ["Selesai, tanpa riwayat", "green", "ok"],
  running: ["Berjalan", "blue", "blue"],
  pending: ["Menunggu", "grey", ""],
  not_connected: ["Belum tersambung", "grey", ""],
  failed: ["Gagal", "red", "red"],
  uncertain: ["Belum pasti", "amber", "review"],
  local_only: ["Format dicek", "amber", "review"],
  not_in_package: ["Tidak termasuk paket", "grey", ""],
};

/** Daftar layanan dengan status nyata. Titik hijau hanya bila selesai dengan hasil. */
export function ServiceChecklist({ leadId, extra }: { leadId: string; extra?: [string, string, string][] }) {
  const q = useVendorChecks(leadId);
  const rows = q.data?.services || [];
  return (
    <div style={{ display: "grid", gap: 8 }}>
    {q.data && <ConnectionStatus mode={q.data.mode} config={q.data.config} />}
    <ul className="bk-list">
      {(extra || []).map(([t, d, tone]) => (
        <li key={t}><i className={"bk-dot sm " + tone} /><b className="grow" style={{ fontWeight: 600 }}>{t}</b><span className="end">{d}</span></li>
      ))}
      {rows.map((s) => {
        const [label, tone, dot] = statusInfo[s.status] || [s.status, "grey", ""];
        return (
          <li key={s.key}>
            <i className={"bk-dot sm " + dot} />
            <span className="grow"><b style={{ fontWeight: 600 }}>{s.label}</b><small>{s.detail}</small></span>
            {s.sample && <Badge tone="amber" title="Mode contoh: tidak memanggil layanan berbayar">data contoh</Badge>}
            <Badge tone={tone}>{label}</Badge>
          </li>
        );
      })}
      {q.isLoading && <li><span className="bk-spinner sm" /> <span className="grow bk-muted">Memuat status layanan…</span></li>}
    </ul>
    </div>
  );
}
/** Status koneksi layanan verifikasi (tanpa nama vendor). */
export function ConnectionStatus({ mode, config }: { mode: "dummy" | "live"; config?: VendorConfig }) {
  if (mode === "live")
    return <Notice tone="success"><b>Layanan verifikasi tersambung (live, berbayar).</b> Cek nomor HP dan verifikasi alamat memakai layanan nyata. Hasil yang masih bertanda “data contoh” dibuat sebelum mode live aktif: tekan Periksa ulang untuk menggantinya dengan hasil nyata.</Notice>;
  // Diagnosis tanpa nilai kunci: hanya syarat mana yang belum terpenuhi di server.
  const why = config ? [!config.mode_live && "mode live belum aktif di server", !config.access_key_set && "access key belum terbaca", !config.secret_key_set && "secret key belum terbaca"].filter(Boolean).join(", ") : "";
  return <Notice tone="warn"><b>Layanan verifikasi mode contoh.</b> {why ? `Penyebab: ${why}.` : "Kunci layanan belum lengkap atau mode live belum aktif."} Hasil memakai data contoh (tidak berbayar). Setelah diperbaiki dan server dimulai ulang, status berubah menjadi tersambung.</Notice>;
}

/** Tombol jalankan satu layanan saja. Hasil berbayar yang sudah ada hanya diulang setelah konfirmasi. */
export function VendorRunButton({ leadId, kind, label, hasResult, sample }: { leadId: string; kind: "phone" | "address" | "company"; label: string; hasResult: boolean; sample?: boolean }) {
  const qc = useQueryClient();
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  // Cek nomor HP memakai data pribadi nasabah: petugas menyatakan persetujuan sudah diperoleh, dicatat lalu pemeriksaan jalan.
  const needsConsent = kind === "phone";
  const [consent, setConsent] = useState(false);
  async function run(force: boolean) {
    setBusy(true); setMsg(null);
    try {
      if (needsConsent && consent) await api({ action: "consent-attestation", lead_id: leadId, confirmed: true, subject_type: "borrower" }, "POST");
      const r = await api<{ results: Record<string, { status: string; message?: string }> }>({ action: "vendor-run", lead_id: leadId, kinds: [kind], force, confirm_paid: force }, "POST");
      const m = r.results[kind];
      setMsg({ tone: m?.status === "failed" ? "error" : "info", text: m?.message || "Selesai." });
      setAsk(false);
      await qc.invalidateQueries({ queryKey: ["v2", "vendor-checks", leadId] });
    } catch (e) { setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) }); } finally { setBusy(false); }
  }
  // Hasil data contoh boleh dijalankan ulang tanpa paksa: server mengganti hasil contoh dengan hasil live bila mode live aktif.
  const rerunPaid = hasResult && !sample;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {msg && <Notice tone={msg.tone === "error" ? "error" : "info"}>{msg.text}</Notice>}
      {needsConsent && (
        <label className="bk-check" style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13.5 }}>
          <input type="checkbox" checked={consent} disabled={busy} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 3 }} />
          <span>Nasabah sudah memberi persetujuan tertulis untuk pengecekan nomor HP dan data pribadinya. Saya mencatatnya sebagai petugas.</span>
        </label>
      )}
      {ask ? (
        <Notice tone="warn">
          Periksa ulang memanggil layanan lagi dan <b>ditagih</b> bila berhasil. Hasil lama tetap tercatat.{" "}
          <span style={{ display: "inline-flex", gap: 8 }}><Button size="sm" disabled={busy} onClick={() => run(true)}>{busy ? "Menjalankan…" : "Ya, periksa ulang"}</Button><Button size="sm" variant="secondary" disabled={busy} onClick={() => setAsk(false)}>Batal</Button></span>
        </Notice>
      ) : (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}><Button variant="secondary" size="sm" disabled={busy || (needsConsent && !consent && !hasResult)} onClick={() => (rerunPaid ? setAsk(true) : run(false))}>{busy ? "Menjalankan…" : rerunPaid ? "Periksa ulang" : label}</Button><span className="bk-sub">Mode live: berbayar bila berhasil. Hasil tersimpan dipakai ulang tanpa biaya.</span></div>
      )}
    </div>
  );
}
