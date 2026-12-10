"use client";
// Paket pemeriksaan dan token (Bank BTN). Harga dan saldo selalu dihitung server; UI hanya menampilkan.
import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { Feedback, useAction } from "@/components/v2/common";
import {
  packageCatalog,
  packageKeys,
  packageFieldInfo,
  chargeForPackage,
  type CheckPackage,
  type PackageField,
  type PackageFields,
  type LedgerRow,
} from "@/lib/v4/check-packages";

type TokenData =
  | { metered: false }
  | {
      metered: true;
      label: string;
      quota: number;
      balance: number;
      usage: { byPackage: Record<CheckPackage, { tokens: number; applications: number }>; used: number; applications: number };
      rows: (LedgerRow & { lead_name: string | null })[];
      upgrade_provisional: boolean;
    };
type PackageData =
  | { metered: boolean; package: null }
  | {
      metered: true;
      package: CheckPackage;
      charged: boolean;
      balance: number;
      lead_tokens: number;
      ledger: LedgerRow[];
      fields: PackageFields;
      required: PackageField[];
      missing: PackageField[];
      complete: boolean;
      upgrades: { to: CheckPackage; cost: number }[];
      upgrade_provisional: boolean;
    };

export function useTokens(enabled = true) {
  return useQuery({ queryKey: ["v2", "tokens"], queryFn: () => api<TokenData>({ resource: "tokens" }), enabled });
}
export function usePackage(leadId?: string) {
  return useQuery({
    queryKey: ["v2", "package", leadId],
    queryFn: () => api<PackageData>({ resource: "package", lead_id: leadId! }),
    enabled: !!leadId,
  });
}

/** Penanda nilai sementara. Wajib tampil di setiap nilai yang belum ditetapkan BTN. */
export function ProvisionalBadge({ title }: { title: string }) {
  return (
    <span className="pkg-provisional" title={title}>
      sementara
    </span>
  );
}

const fmt = (n: number) => n.toLocaleString("id-ID");
const when = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

/** Langkah 1: empat pilihan paket. Menampilkan efek ke isian form dan total token sebelum/sesudah potongan. */
export function PackagePicker({ value, onChange, balance, disabled }: { value: CheckPackage | ""; onChange: (p: CheckPackage) => void; balance: number | null; disabled?: boolean }) {
  const chosen = value ? chargeForPackage(balance ?? 0, value) : null;
  return (
    <fieldset className="pkg-card" disabled={disabled}>
      <legend>Paket pemeriksaan</legend>
      <p className="v2-small">Pilih satu paket di awal, karena menentukan isian pada langkah berikutnya. Draf gratis; token dipotong sekali saat pemeriksaan dijalankan di langkah 8.</p>
      <div className="pkg-options">
        {packageKeys.map((k) => {
          const p = packageCatalog[k];
          return (
            <label key={k} className={value === k ? "pkg-option selected" : "pkg-option"}>
              <input type="radio" name="check_package" value={k} checked={value === k} onChange={() => onChange(k)} />
              <span className="pkg-option-head">
                <b>{p.label}</b>
                <span className="pkg-tokens">{p.tokens} token</span>
              </span>
              <span className="v2-small">{p.description}</span>
              <span className="pkg-fields-note">Isian: {p.fieldsNote}</span>
            </label>
          );
        })}
      </div>
      <div className="pkg-total" role="status" aria-live="polite">
        <span>Total token pengajuan ini</span>
        {chosen ? (
          <>
            <b>{chosen.cost} token</b>
            {balance !== null && (
              <span>
                Saldo {fmt(balance)} → {chosen.ok ? fmt(chosen.balance) : "tidak cukup"} {chosen.ok ? "setelah dipotong" : `(kurang ${chosen.shortBy} token)`}
              </span>
            )}
          </>
        ) : (
          <span>Pilih paket</span>
        )}
      </div>
    </fieldset>
  );
}

/** Langkah akhir: hanya menampilkan paket dan total. Tidak memotong token lagi. */
export function PackageSummary({ leadId }: { leadId: string }) {
  const q = usePackage(leadId);
  const d = q.data;
  if (!d || !d.package) return null;
  const p = packageCatalog[d.package];
  return (
    <section className="pkg-card" aria-label="Paket dan token">
      <h3>Paket dan token</h3>
      <p className="v2-small">Paket dipilih di langkah 1 karena menentukan isian form. Token dipotong sekali saat pemeriksaan dijalankan; resume dan langkah lain tidak memotong lagi.</p>
      <div className="pkg-option selected">
        <span className="pkg-option-head">
          <b>Paket {p.label}</b>
          <span className="pkg-tokens">{d.lead_tokens} token</span>
        </span>
        <span className="v2-small">{p.description}</span>
      </div>
      <p className="v2-small">Saldo token organisasi saat ini: {fmt(d.balance)}.</p>
    </section>
  );
}

/** Isian tambahan sesuai paket (KYB: data usaha, OTS: titik lokasi dan kontak). Divalidasi ulang di server. */
export function PackageFieldsForm({ leadId, canWrite = true, only, title }: { leadId: string; canWrite?: boolean; only?: PackageField[]; title?: string }) {
  const q = usePackage(leadId);
  const a = useAction();
  const d = q.data;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const initial = useMemo(() => {
    if (!d || !d.package) return {};
    const f = d.fields;
    return {
      nib: f.nib || "",
      akta_usaha: f.akta_usaha || "",
      npwp_badan: f.npwp_badan || "",
      lat: f.location_point ? String(f.location_point.lat) : "",
      lng: f.location_point ? String(f.location_point.lng) : "",
      contact_name: f.onsite_contact?.name || "",
      contact_phone: f.onsite_contact?.phone || "",
    } as Record<string, string>;
  }, [d]);
  if (!d || !d.package || !d.required.length) return null;
  const v = (k: string) => draft[k] ?? initial[k] ?? "";
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft((x) => ({ ...x, [k]: e.target.value }));
  const has = (k: PackageField) => d.required.includes(k) && (!only || only.includes(k));
  if (only && !only.some((k) => d.required.includes(k))) return null;
  const missing = d.missing.filter((k) => !only || only.includes(k));
  async function save() {
    const fields: Record<string, unknown> = {};
    if (has("nib") && v("nib")) fields.nib = v("nib");
    if (has("akta_usaha") && v("akta_usaha")) fields.akta_usaha = v("akta_usaha");
    if (has("npwp_badan") && v("npwp_badan")) fields.npwp_badan = v("npwp_badan");
    if (has("location_point") && (v("lat") || v("lng"))) fields.location_point = { lat: Number(v("lat")), lng: Number(v("lng")) };
    if (has("onsite_contact") && (v("contact_name") || v("contact_phone"))) fields.onsite_contact = { name: v("contact_name"), phone: v("contact_phone") };
    const r = await a.run(() => api({ action: "package-fields", lead_id: leadId, fields }, "POST"), "Isian paket tersimpan.");
    if (r) setDraft({});
  }
  return (
    <section className="pkg-card" aria-label="Isian paket">
      <h3>{title || `Isian paket ${packageCatalog[d.package].label}`}</h3>
      <p className="v2-small">
        {!missing.length ? "Isian wajib paket di bagian ini sudah lengkap." : `Belum lengkap: ${missing.map((k) => packageFieldInfo[k].label).join(", ")}. Wajib lengkap sebelum pemeriksaan dijalankan.`}
      </p>
      <Feedback a={a} />
      {(has("nib") || has("akta_usaha") || has("npwp_badan")) && (
        <div className="v2-form-grid">
          <h4 className="pkg-group">Data usaha (KYB)</h4>
          {has("nib") && <label>{packageFieldInfo.nib.label}<input inputMode="numeric" value={v("nib")} onChange={set("nib")} placeholder={packageFieldInfo.nib.hint} disabled={!canWrite} /></label>}
          {has("akta_usaha") && <label>{packageFieldInfo.akta_usaha.label}<input value={v("akta_usaha")} onChange={set("akta_usaha")} placeholder={packageFieldInfo.akta_usaha.hint} maxLength={100} disabled={!canWrite} /></label>}
          {has("npwp_badan") && <label>{packageFieldInfo.npwp_badan.label}<input inputMode="numeric" value={v("npwp_badan")} onChange={set("npwp_badan")} placeholder={packageFieldInfo.npwp_badan.hint} disabled={!canWrite} /></label>}
        </div>
      )}
      {(has("location_point") || has("onsite_contact")) && (
        <div className="v2-form-grid">
          <h4 className="pkg-group">Survei lapangan (OTS)</h4>
          {has("location_point") && <label>Lintang titik lokasi<input inputMode="decimal" value={v("lat")} onChange={set("lat")} placeholder="-6.2" disabled={!canWrite} /></label>}
          {has("location_point") && <label>Bujur titik lokasi<input inputMode="decimal" value={v("lng")} onChange={set("lng")} placeholder="106.8" disabled={!canWrite} /></label>}
          {has("onsite_contact") && <label>Nama kontak di lokasi<input value={v("contact_name")} onChange={set("contact_name")} maxLength={120} disabled={!canWrite} /></label>}
          {has("onsite_contact") && <label>Nomor HP kontak di lokasi<input inputMode="tel" value={v("contact_phone")} onChange={set("contact_phone")} placeholder="08xxxxxxxxxx" disabled={!canWrite} /></label>}
        </div>
      )}
      {canWrite && (
        <button className="btn btn-outline" disabled={a.busy} onClick={save}>
          {a.busy ? "Menyimpan…" : "Simpan isian paket"}
        </button>
      )}
    </section>
  );
}

/** Detail lead: paket terpilih, total token lead, dan opsi naik paket dengan konfirmasi saldo sebelum/sesudah. */
export function LeadPackageCard({ leadId, canWrite = true }: { leadId: string; canWrite?: boolean }) {
  const q = usePackage(leadId);
  const a = useAction();
  const [ask, setAsk] = useState<{ to: CheckPackage; cost: number } | null>(null);
  const [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const d = q.data;
  if (q.isLoading) return <div className="v2-skeleton" />;
  if (!d || !d.metered) return null;
  if (!d.package)
    return (
      <section className="pkg-card" aria-label="Paket dan token lead ini">
        <h3>Paket dan token lead ini</h3>
        <p className="v2-small">Lead ini dibuat sebelum paket pemeriksaan berlaku, jadi belum punya paket dan tidak memakai token.</p>
      </section>
    );
  const p = packageCatalog[d.package];
  const first = d.ledger.find((r) => r.reason === "package");
  async function confirm() {
    if (!ask) return;
    const r = await a.run(
      () => api({ action: "package-upgrade", lead_id: leadId, to: ask.to, request_key: requestKey }, "POST"),
      `Paket dinaikkan ke ${packageCatalog[ask.to].label}. Isian tambahan sudah dibuka.`,
    );
    if (r) {
      setAsk(null);
      setRequestKey(crypto.randomUUID());
    }
  }
  return (
    <section className="pkg-card" aria-label="Paket dan token lead ini">
      <header className="pkg-head">
        <h3>Paket dan token lead ini</h3>
        <span className="pkg-tokens">Total {d.lead_tokens} token</span>
      </header>
      <p className="v2-small">Paket dipilih di awal dan dipotong saat pemeriksaan dijalankan. Lead ini diproses sampai dokumen lengkap tanpa potongan tambahan. Naik paket hanya memotong selisihnya.</p>
      <Feedback a={a} />
      <div className="pkg-option selected">
        <span className="pkg-option-head">
          <b>Paket {p.label}</b>
          <span className="pkg-tokens">{p.tokens} token</span>
        </span>
        <span className="v2-small">{p.description}</span>
        {first && <span className="v2-small">Dipotong saat dijalankan · {when(first.created_at)}</span>}
      </div>
      {d.ledger
        .filter((r) => r.reason === "upgrade")
        .map((r) => (
          <p key={r.id} className="v2-small">
            Naik paket {r.from_package ? packageCatalog[r.from_package].label : ""} → {r.package ? packageCatalog[r.package].label : ""}: −{-r.amount} token · {when(r.created_at)}
          </p>
        ))}
      {d.upgrades.length > 0 && canWrite && (
        <>
          <h4>
            Naik paket <ProvisionalBadge title="TODO: aturan selisih naik paket belum ditetapkan dalam penawaran BTN" />
          </h4>
          <div className="pkg-options">
            {d.upgrades.map((u) => (
              <div key={u.to} className="pkg-option">
                <span className="pkg-option-head">
                  <b>{packageCatalog[u.to].label}</b>
                  <span className="pkg-tokens">+{u.cost} token</span>
                </span>
                <span className="v2-small">{packageCatalog[u.to].description}</span>
                <button className="btn btn-outline" disabled={a.busy} onClick={() => setAsk(u)}>
                  Naik ke paket ini
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {ask && (
        <div className="pkg-confirm" role="alertdialog" aria-label="Konfirmasi naik paket">
          <p>
            Naik ke <b>{packageCatalog[ask.to].label}</b>, dipotong <b>{ask.cost} token</b> sekarang. Saldo {fmt(d.balance)} → {d.balance >= ask.cost ? fmt(d.balance - ask.cost) : "tidak cukup"}. Isian form tambahan untuk paket ini akan dibuka.
          </p>
          {d.balance < ask.cost && <p className="v2-error">Saldo token kurang {ask.cost - d.balance}. Minta tambah token ke admin SiapKPR.</p>}
          <div className="v2-button-row">
            <button className="btn btn-outline" onClick={() => setAsk(null)} disabled={a.busy}>
              Batal
            </button>
            <button className="btn btn-primary" onClick={confirm} disabled={a.busy || d.balance < ask.cost}>
              {a.busy ? "Memproses…" : `Ya, pakai ${ask.cost} token`}
            </button>
          </div>
        </div>
      )}
      <p className="v2-small">
        Resume dan hasil scoring tidak memotong token. Saldo token bank: {fmt(d.balance)}. Aturan selisih naik paket bersifat sementara dan perlu dikonfirmasi BTN. <Link href="/operations/tokens">Lihat semua pemakaian</Link>
      </p>
    </section>
  );
}

/** Halaman Token dan pemakaian: saldo, tarif per paket, pemakaian per paket, rincian buku besar. */
export function TokenPage() {
  const q = useTokens();
  const [filter, setFilter] = useState<CheckPackage | "all">("all");
  if (q.isLoading) return <div className="v2-skeleton" />;
  if (q.error)
    return (
      <div className="v2-error" role="alert">
        <p>{q.error.message}</p>
        <button onClick={() => q.refetch()}>Coba lagi</button>
      </div>
    );
  const d = q.data;
  if (!d || !d.metered)
    return (
      <section className="ws-panel">
        <h2>Token dan pemakaian</h2>
        <p className="ws-muted">Organisasi ini tidak memakai token pemeriksaan.</p>
      </section>
    );
  const rows = d.rows.filter((r) => filter === "all" || r.package === filter);
  const pct = d.quota ? Math.round((d.usage.used / d.quota) * 1000) / 10 : null;
  return (
    <section className="ws-panel" aria-label="Token dan pemakaian">
      <h2>Token dan pemakaian</h2>
      <p className="ws-muted">Setiap pengajuan memilih satu paket, dan paket itu memakai token. Lihat saldo, tarif per paket, dan rincian pemakaian per debitur.</p>
      <div className="pkg-balance">
        <span>SALDO TOKEN</span>
        <b>{fmt(d.balance)}</b>
        <span>
          dari {fmt(d.quota)} · {d.label} · terpakai {fmt(d.usage.used)} token{pct !== null ? ` (${pct.toLocaleString("id-ID")}%)` : ""}
        </span>
        <span className="v2-small">Tambah token dilakukan admin SiapKPR.</span>
      </div>
      <h3>Tarif per paket</h3>
      <p className="ws-muted">Pilih satu paket di awal pengajuan. Draf gratis; dipotong sekali saat pemeriksaan dijalankan, lalu lead diproses sampai dokumen lengkap tanpa potongan tambahan. Bila pemeriksaan gagal, token dikembalikan otomatis.</p>
      <div className="v4-table">
        <table>
          <thead>
            <tr><th>Paket</th><th>Isi</th><th>Token</th></tr>
          </thead>
          <tbody>
            {packageKeys.map((k) => (
              <tr key={k}><td><b>{packageCatalog[k].label}</b></td><td>{packageCatalog[k].description}</td><td>{packageCatalog[k].tokens}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="v2-small">
        Naik paket sesudah pengajuan memotong selisih saja <ProvisionalBadge title="TODO: aturan selisih naik paket ditetapkan di penawaran BTN" />. Turun paket tidak bisa.
      </p>
      <h3>Pemakaian per paket</h3>
      <p className="ws-muted">Total {fmt(d.usage.used)} token terpakai dari {fmt(d.usage.applications)} pengajuan. Naik paket dihitung ke paket tujuan.</p>
      <div className="v4-table">
        <table>
          <thead>
            <tr><th>Paket</th><th>Token</th><th>Pengajuan</th></tr>
          </thead>
          <tbody>
            {packageKeys.map((k) => (
              <tr key={k}><td>{packageCatalog[k].label}</td><td>{fmt(d.usage.byPackage[k].tokens)}</td><td>{fmt(d.usage.byPackage[k].applications)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3>Rincian pemakaian</h3>
      <div className="mut-filters">
        <label>
          Paket
          <select value={filter} onChange={(e) => setFilter(e.target.value as CheckPackage | "all")}>
            <option value="all">Semua</option>
            {packageKeys.map((k) => <option key={k} value={k}>{packageCatalog[k].label}</option>)}
          </select>
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="ws-muted" role="status">Belum ada pemakaian.</p>
      ) : (
        <div className="v4-table">
          <table>
            <thead>
              <tr><th>Waktu</th><th>Debitur</th><th>Layanan</th><th>Token</th><th>Saldo</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.created_at)}</td>
                  <td>{r.lead_id ? <Link href={`/leads/${r.lead_id}`}>{r.lead_name || "Lead"}</Link> : "—"}</td>
                  <td>
                    {r.reason === "topup"
                      ? `Tambah saldo${r.note ? ` · ${r.note}` : ""}`
                      : r.reason === "upgrade"
                        ? `Naik paket ${r.from_package ? packageCatalog[r.from_package].label : ""} → ${r.package ? packageCatalog[r.package].label : ""}`
                        : `Paket ${r.package ? packageCatalog[r.package].label : ""}`}
                  </td>
                  <td>{r.amount > 0 ? `+${r.amount}` : `−${-r.amount}`}</td>
                  <td>{fmt(r.balance_after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="v2-small">Tidak ada potongan di akhir proses: resume dan hasil scoring hanya menampilkan token yang sudah terpakai. Rincian ini juga masuk ke audit log.</p>
    </section>
  );
}

/** Label paket singkat untuk tabel antrean. */
export function PackageTag({ value }: { value?: string | null }) {
  if (!value || !(value in packageCatalog)) return <span className="ws-muted">—</span>;
  const p = packageCatalog[value as CheckPackage];
  return <span className="pkg-tag">{p.label} · {p.tokens}</span>;
}
