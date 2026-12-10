"use client";
// Paket pemeriksaan dan token untuk halaman bank (design system ./ui). Harga dan saldo dihitung server.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { packageCatalog, packageKeys, packageFieldInfo, chargeForPackage, companyLegalTypes, type CheckPackage, type PackageField, type PackageFields, type LedgerRow } from "@/lib/v4/check-packages";
import { Badge, Button, Card, Field, Fields, Input, Notice, Select, Provisional, TextLink, fmtNum, fmtWhen } from "./ui";

export type TokenData =
  | { metered: false }
  | { metered: true; label: string; quota: number; balance: number; usage: { byPackage: Record<CheckPackage, { tokens: number; applications: number }>; used: number; applications: number }; rows: (LedgerRow & { lead_name: string | null })[]; upgrade_provisional: boolean };
export type PackageData =
  | { metered: boolean; package: null }
  | { metered: true; package: CheckPackage; charged: boolean; balance: number; lead_tokens: number; ledger: LedgerRow[]; fields: PackageFields; required: PackageField[]; missing: PackageField[]; complete: boolean; upgrades: { to: CheckPackage; cost: number }[]; upgrade_provisional: boolean };

export function useTokenData(enabled = true) {
  return useQuery({ queryKey: ["v2", "tokens"], queryFn: () => api<TokenData>({ resource: "tokens" }), enabled });
}
export function usePackageData(leadId?: string) {
  return useQuery({ queryKey: ["v2", "package", leadId], queryFn: () => api<PackageData>({ resource: "package", lead_id: leadId! }), enabled: !!leadId });
}

/** Langkah 1: empat pilihan paket dengan efek ke isian dan total token (saldo sebelum dan sesudah). */
export function PackageChoice({ value, onChange, balance, disabled, hideTotal }: { value: CheckPackage | ""; onChange: (p: CheckPackage) => void; balance: number | null; disabled?: boolean; hideTotal?: boolean }) {
  const chosen = value ? chargeForPackage(balance ?? 0, value) : null;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="bk-options bk-options-4" role="radiogroup" aria-label="Paket pemeriksaan">
        {packageKeys.map((k) => {
          const p = packageCatalog[k];
          return (
            <button key={k} type="button" role="radio" aria-checked={value === k} className={"bk-option" + (value === k ? " on" : "")} disabled={disabled} onClick={() => onChange(k)}>
              <span className="bk-option-head">
                <b>{p.label}</b>
                <Badge tone="blue">{p.tokens} token</Badge>
              </span>
              <p>{p.description}</p>
              <em>Isian: {p.fieldsNote}</em>
            </button>
          );
        })}
      </div>
      {!hideTotal && <div className="bk-total" role="status" aria-live="polite">
        <span className="bk-eyebrow">Total token pengajuan ini</span>
        <div>
          <b className="bk-mono">{chosen ? `${chosen.cost} token` : "—"}</b>
          {chosen && balance !== null && (
            <p>
              <span className="bk-mono">{fmtNum(balance)}</span> → <b className="bk-mono" style={{ fontSize: 14 }}>{chosen.ok ? fmtNum(chosen.balance) : "tidak cukup"}</b> {chosen.ok ? "setelah dipotong" : `(kurang ${chosen.shortBy})`}
            </p>
          )}
        </div>
      </div>}
    </div>
  );
}

/** Isian tambahan paket, bisa dibatasi ke sebagian (KYB di langkah 4, titik lokasi di langkah 3, kontak lokasi di langkah 7). */
export function PackageFieldInputs({ leadId, only, title, canWrite = true, note }: { leadId: string; only: PackageField[]; title: string; canWrite?: boolean; note?: string }) {
  const q = usePackageData(leadId);
  const qc = useQueryClient();
  const [v, setV] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const d = q.data && q.data.package ? q.data : null;
  useEffect(() => {
    if (!d) return;
    const f = d.fields;
    setV({ company_name: f.company_name || "", company_established: f.company_established || "", company_legal_type: f.company_legal_type || "", company_address: f.company_address || "", nib: f.nib || "", akta_usaha: f.akta_usaha || "", npwp_badan: f.npwp_badan || "", lat: f.location_point ? String(f.location_point.lat) : "", lng: f.location_point ? String(f.location_point.lng) : "", contact_name: f.onsite_contact?.name || "", contact_phone: f.onsite_contact?.phone || "" });
  }, [d?.package, JSON.stringify(d?.fields)]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d) return null;
  const keys = only.filter((k) => d.required.includes(k));
  const pkg = packageCatalog[d.package];
  if (!keys.length)
    return (
      <Card tone="soft" title={title} sub={note || `Tidak termasuk paket ${pkg.label}. Ganti paket di langkah 1 bila perlu.`} />
    );
  const has = (k: PackageField) => keys.includes(k);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  async function save() {
    const fields: Record<string, unknown> = {};
    if (has("nib") && v.nib) fields.nib = v.nib;
    if (has("nib")) for (const k of ["company_name", "company_established", "company_legal_type", "company_address"]) if (v[k]) fields[k] = v[k];
    if (has("akta_usaha") && v.akta_usaha) fields.akta_usaha = v.akta_usaha;
    if (has("npwp_badan") && v.npwp_badan) fields.npwp_badan = v.npwp_badan;
    if (has("location_point") && (v.lat || v.lng)) fields.location_point = { lat: Number(v.lat), lng: Number(v.lng) };
    if (has("onsite_contact") && (v.contact_name || v.contact_phone)) fields.onsite_contact = { name: v.contact_name, phone: v.contact_phone };
    setBusy(true);
    setMsg(null);
    try {
      await api({ action: "package-fields", lead_id: leadId, fields }, "POST");
      await Promise.all([qc.invalidateQueries({ queryKey: ["v2", "package", leadId] }), qc.invalidateQueries({ queryKey: ["v2", "vendor-checks", leadId] })]);
      setMsg({ tone: "success", text: "Isian paket tersimpan." });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }
  const missing = d.missing.filter((k) => keys.includes(k));
  return (
    <Card tone="soft" title={title} sub={missing.length ? `Wajib sebelum pemeriksaan dijalankan: ${missing.map((k) => packageFieldInfo[k].label).join(", ")}.` : "Isian bagian ini sudah lengkap."} action={<Badge tone="blue">Paket {pkg.label}</Badge>}>
      <Fields>
        {has("nib") && <Field label={packageFieldInfo.nib.label} hint="KYB" help={packageFieldInfo.nib.hint}><Input inputMode="numeric" value={v.nib || ""} onChange={set("nib")} disabled={!canWrite} /></Field>}
        {has("akta_usaha") && <Field label={packageFieldInfo.akta_usaha.label} hint="KYB" help={packageFieldInfo.akta_usaha.hint}><Input value={v.akta_usaha || ""} onChange={set("akta_usaha")} maxLength={100} disabled={!canWrite} /></Field>}
        {has("npwp_badan") && <Field label={packageFieldInfo.npwp_badan.label} hint="KYB" help={packageFieldInfo.npwp_badan.hint}><Input inputMode="numeric" value={v.npwp_badan || ""} onChange={set("npwp_badan")} disabled={!canWrite} /></Field>}
        {has("nib") && <Field label={packageFieldInfo.company_name.label} hint="KYB" help={packageFieldInfo.company_name.hint}><Input value={v.company_name || ""} onChange={set("company_name")} maxLength={150} disabled={!canWrite} /></Field>}
        {has("nib") && <Field label={packageFieldInfo.company_established.label} hint="KYB" help={packageFieldInfo.company_established.hint}><Input type="date" value={v.company_established || ""} onChange={set("company_established")} disabled={!canWrite} /></Field>}
        {has("nib") && <Field label={packageFieldInfo.company_legal_type.label} hint="KYB" help={packageFieldInfo.company_legal_type.hint}><Select value={v.company_legal_type || ""} onChange={(x) => setV((s) => ({ ...s, company_legal_type: x }))} options={companyLegalTypes} disabled={!canWrite} /></Field>}
        {has("nib") && <Field label={packageFieldInfo.company_address.label} hint="KYB" help={packageFieldInfo.company_address.hint}><Input value={v.company_address || ""} onChange={set("company_address")} maxLength={200} disabled={!canWrite} /></Field>}
        {has("location_point") && <Field label="Lintang titik lokasi" hint="OTS" help="Contoh -6.2"><Input inputMode="decimal" mono value={v.lat || ""} onChange={set("lat")} disabled={!canWrite} /></Field>}
        {has("location_point") && <Field label="Bujur titik lokasi" hint="OTS" help="Contoh 106.8"><Input inputMode="decimal" mono value={v.lng || ""} onChange={set("lng")} disabled={!canWrite} /></Field>}
        {has("onsite_contact") && <Field label="Nama kontak di lokasi" hint="OTS"><Input value={v.contact_name || ""} onChange={set("contact_name")} maxLength={120} disabled={!canWrite} /></Field>}
        {has("onsite_contact") && <Field label="Nomor HP kontak di lokasi" hint="OTS" help="Nomor HP Indonesia"><Input inputMode="tel" value={v.contact_phone || ""} onChange={set("contact_phone")} disabled={!canWrite} /></Field>}
      </Fields>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {canWrite && (
        <div>
          <Button variant="secondary" size="sm" disabled={busy} onClick={save}>{busy ? "Menyimpan…" : "Simpan isian paket"}</Button>
        </div>
      )}
    </Card>
  );
}

/** Detail lead: paket terpilih, total token, naik paket dengan konfirmasi saldo sebelum/sesudah. */
export function LeadPackagePanel({ leadId, canWrite = true }: { leadId: string; canWrite?: boolean }) {
  const q = usePackageData(leadId);
  const qc = useQueryClient();
  const [ask, setAsk] = useState<{ to: CheckPackage; cost: number } | null>(null);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const d = q.data;
  if (!d || !d.metered) return null;
  if (!d.package) return <Card title="Paket dan token lead ini" sub="Lead ini dibuat sebelum paket pemeriksaan berlaku dan tidak memakai token." />;
  const p = packageCatalog[d.package];
  const charge = d.ledger.filter((r) => r.reason === "package").at(-1);
  async function confirm() {
    if (!ask) return;
    setBusy(true);
    setMsg(null);
    try {
      await api({ action: "package-upgrade", lead_id: leadId, to: ask.to, request_key: key }, "POST");
      await Promise.all([qc.invalidateQueries({ queryKey: ["v2", "package", leadId] }), qc.invalidateQueries({ queryKey: ["v2", "bank-queue"] }), qc.invalidateQueries({ queryKey: ["v2", "tokens"] })]);
      setMsg({ tone: "success", text: `Paket dinaikkan ke ${packageCatalog[ask.to].label}. Isian tambahan sudah dibuka.` });
      setAsk(null);
      setKey(crypto.randomUUID());
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Paket dan token lead ini" sub={d.charged ? "Paket dipilih di awal dan dipotong saat pemeriksaan dijalankan. Lead diproses sampai dokumen lengkap tanpa potongan tambahan. Naik paket hanya memotong selisihnya." : "Draf belum dijalankan, jadi belum ada token yang dipotong. Paket masih bisa diganti di langkah 1."} action={<div style={{ textAlign: "right", flex: "none", whiteSpace: "nowrap" }}><span className="bk-eyebrow">Total token lead ini</span><div className="bk-mono" style={{ fontSize: 22, fontWeight: 700 }}>{d.lead_tokens} token</div></div>}>
      <div className="bk-card selected" style={{ padding: 14 }}>
        <div className="bk-card-head">
          <div>
            <b>Paket {p.label}</b>
            <p className="bk-sub">{p.description}</p>
          </div>
          <Badge tone="blue">{p.tokens} token</Badge>
        </div>
        <span className="bk-sub">{d.charged ? `Dipotong saat dijalankan · ${fmtWhen(charge?.created_at)}` : "Belum dipotong"}</span>
      </div>
      {d.ledger.filter((r) => r.reason === "upgrade" || r.reason === "refund").map((r) => (
        <p key={r.id} className="bk-sub">
          {r.reason === "refund" ? `Token dikembalikan (+${r.amount}) · ${fmtWhen(r.created_at)}` : `Naik paket ${r.from_package ? packageCatalog[r.from_package].label : ""} → ${r.package ? packageCatalog[r.package].label : ""}: −${-r.amount} token · ${fmtWhen(r.created_at)}`}
        </p>
      ))}
      {d.upgrades.length > 0 && canWrite && (
        <>
          <span className="bk-eyebrow" style={{ display: "flex", gap: 8, alignItems: "center" }}>Naik paket <Provisional title="TODO: aturan selisih naik paket ditetapkan di penawaran BTN" /></span>
          <div className="bk-options">
            {d.upgrades.map((u) => (
              <div key={u.to} className="bk-option" style={{ cursor: "default" }}>
                <span className="bk-option-head"><b>{packageCatalog[u.to].label}</b><Badge tone="blue">+{u.cost} token</Badge></span>
                <p>{packageCatalog[u.to].description}</p>
                <div><Button variant="secondary" size="sm" disabled={busy} onClick={() => setAsk(u)}>Naik ke paket ini</Button></div>
              </div>
            ))}
          </div>
        </>
      )}
      {ask && (
        <div className="bk-confirm" role="alertdialog" aria-label="Konfirmasi naik paket">
          <p style={{ margin: 0, fontSize: 13.5 }}>
            Naik ke <b>{packageCatalog[ask.to].label}</b>, dipotong <b>{ask.cost} token</b> sekarang. Saldo <b className="bk-mono">{fmtNum(d.balance)}</b> → <b className="bk-mono">{d.balance >= ask.cost ? fmtNum(d.balance - ask.cost) : "tidak cukup"}</b>. Isian form tambahan untuk paket ini akan dibuka.
          </p>
          {d.balance < ask.cost && <Notice tone="error">Saldo token kurang {ask.cost - d.balance}. Minta tambah token ke admin SiapKPR.</Notice>}
          <div style={{ display: "flex", gap: 8 }}>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setAsk(null)}>Batal</Button>
            <Button size="sm" disabled={busy || d.balance < ask.cost} onClick={confirm}>{busy ? "Memproses…" : `Ya, pakai ${ask.cost} token`}</Button>
          </div>
        </div>
      )}
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <p className="bk-sub">
        Resume dan hasil scoring tidak memotong token. Saldo token bank: <b className="bk-mono">{fmtNum(d.balance)}</b>. Aturan selisih naik paket bersifat sementara. <TextLink href="/operations/tokens">Lihat semua pemakaian</TextLink>
      </p>
    </Card>
  );
}
