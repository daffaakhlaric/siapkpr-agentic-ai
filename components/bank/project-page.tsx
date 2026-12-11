"use client";
// Master proyek perumahan (admin SiapKPR).
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { agentApi } from "@/lib/v4/agent/client";
import { useAgent } from "./agent-pages";
import { MapPicker } from "./map-picker";
import { Badge, Button, Card, Check, Empty, Field, Fields, Input, Notice, PageHeader, QueryState, Sheet, fmtNum } from "./ui";

const emptyUnit = { type: "", price: "", land: "", building: "", bedrooms: "", bathrooms: "", spec: "" };
const emptyProject = { name: "", developer: "", kind: "commercial", location: "", bank_name: "", account_number: "", account_holder: "", active: true, units: [{ ...emptyUnit }] };
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const number = (v: string) => (v === "" ? null : Number(v));

function Editor({ project, done }: { project: any; done: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState<any>(() => ({ ...project, units: project.units.map((u: any) => Object.fromEntries(Object.keys(emptyUnit).map((k) => [k, text(u[k])]))) }));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const field = (key: string, label: string, props: Record<string, unknown> = {}) => (
    <Field label={label}><Input value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} {...props} /></Field>
  );
  const unit = (i: number, key: string, value: string) => setV({ ...v, units: v.units.map((u: any, n: number) => (n === i ? { ...u, [key]: value } : u)) });
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const units = v.units.filter((u: any) => u.type.trim() || u.price).map((u: any) => ({ type: u.type, price: Number(u.price), land: number(u.land), building: number(u.building), bedrooms: number(u.bedrooms), bathrooms: number(u.bathrooms), spec: u.spec }));
      await agentApi({ action: "project-save", project: { ...v, units } }, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
      done();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title={v.id ? `Ubah ${project.name}` : "Proyek baru"}>
      <Fields>
        {field("name", "Nama proyek")}
        {field("developer", "Developer")}
        <Field label="Jenis proyek" help="Komersil: cicil ke developer, program 6 atau 12 bulan. Subsidi: menabung di bank, program 3 atau 6 bulan.">
          <select className="bk-input" value={v.kind ?? "commercial"} onChange={(e) => setV({ ...v, kind: e.target.value })}>
            <option value="commercial">Komersil</option>
            <option value="subsidy">Subsidi</option>
          </select>
        </Field>
        {field("location", "Alamat / lokasi")}
        <Field label="Titik proyek di peta" help="Dipakai agen sebagai titik proyek semua nasabah proyek ini; nasabah tidak ditanya lokasi proyek." full>
          <MapPicker label="Titik proyek" value={v.point} query={v.location} onChange={(pt) => setV({ ...v, point: pt })} />
        </Field>
        {field("bank_name", "Bank rekening program")}
        {field("account_number", "Nomor rekening program", { inputMode: "numeric" })}
        {field("account_holder", "Atas nama")}
      </Fields>
      <p className="bk-sub">Rekening ini dipakai memvalidasi bukti transfer nasabah proyek ini.</p>
      {v.units.map((u: any, i: number) => (
        <div key={i} className="bk-proposal">
          <Fields>
            <Field label="Tipe unit"><Input placeholder="36/72" value={u.type} onChange={(e) => unit(i, "type", e.target.value)} /></Field>
            <Field label="Harga (Rp)"><Input type="number" min={0} value={u.price} onChange={(e) => unit(i, "price", e.target.value)} /></Field>
            <Field label="Luas tanah (m²)"><Input type="number" min={0} value={u.land} onChange={(e) => unit(i, "land", e.target.value)} /></Field>
            <Field label="Luas bangunan (m²)"><Input type="number" min={0} value={u.building} onChange={(e) => unit(i, "building", e.target.value)} /></Field>
            <Field label="Kamar tidur"><Input type="number" min={0} value={u.bedrooms} onChange={(e) => unit(i, "bedrooms", e.target.value)} /></Field>
            <Field label="Kamar mandi"><Input type="number" min={0} value={u.bathrooms} onChange={(e) => unit(i, "bathrooms", e.target.value)} /></Field>
            <Field label="Spesifikasi" full><Input placeholder="Material, listrik, air, sertifikat, dll." value={u.spec} onChange={(e) => unit(i, "spec", e.target.value)} /></Field>
          </Fields>
          <Button size="sm" variant="ghost" onClick={() => setV({ ...v, units: v.units.filter((_: unknown, n: number) => n !== i) })}>Hapus tipe</Button>
        </div>
      ))}
      <Button size="sm" variant="secondary" onClick={() => setV({ ...v, units: [...v.units, { ...emptyUnit }] })}>Tambah tipe unit</Button>
      <Check checked={v.active} onChange={(active) => setV({ ...v, active })}>Proyek aktif (bisa dipilih di formulir nasabah)</Check>
      {error && <Notice tone="error">{error}</Notice>}
      <div style={{ display: "flex", gap: 8 }}>
        <Button size="sm" disabled={busy || v.name.trim().length < 2} onClick={save}>Simpan</Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={done}>Batal</Button>
      </div>
    </Card>
  );
}

export function ProjectPage() {
  const q = useAgent({ resource: "projects" });
  const [edit, setEdit] = useState<any>(null);
  const d = q.data;
  return (
    <Sheet>
      <PageHeader title="Master proyek" desc="Data perumahan, rekening program, tipe unit, harga, dan spesifikasi. Dipakai di formulir nasabah dan validasi bukti bayar." actions={d?.migrated && !edit ? <Button onClick={() => setEdit(emptyProject)}>Tambah proyek</Button> : undefined} />
      <QueryState q={q} />
      {d && !d.migrated && <Notice tone="warn">{d.message}</Notice>}
      {edit && <Editor key={edit.id ?? "new"} project={edit} done={() => setEdit(null)} />}
      {d?.migrated && !d.projects.length && !edit && <Empty title="Belum ada proyek">Tambahkan proyek beserta rekening programnya.</Empty>}
      {d?.migrated &&
        d.projects.map((p: any) => (
          <Card key={p.id} title={p.name} sub={[p.developer, p.location].filter(Boolean).join(" · ") || undefined} action={<Button size="sm" variant="secondary" onClick={() => setEdit(p)}>Ubah</Button>}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <Badge tone={p.kind === "subsidy" ? "green" : "blue"}>{p.kind === "subsidy" ? "Subsidi · 3 atau 6 bulan" : "Komersil · 6 atau 12 bulan"}</Badge>
              {!p.active && <Badge tone="grey">Tidak aktif</Badge>}
              {p.account_number ? <span className="bk-sub">Rekening program: {p.bank_name} <b className="bk-mono">{p.account_number}</b> a.n. {p.account_holder || "—"}</span> : <Badge tone="amber">Rekening program belum diisi</Badge>}
              <span className="bk-sub">· {p.customers} nasabah</span>
            </div>
            {p.units.length > 0 && (
              <div className="bk-table-wrap">
                <table className="bk-table">
                  <thead><tr><th>Tipe</th><th>Harga</th><th>LT / LB</th><th>KT / KM</th><th>Spesifikasi</th></tr></thead>
                  <tbody>
                    {p.units.map((u: any, i: number) => (
                      <tr key={i}>
                        <td><b>{u.type}</b></td>
                        <td className="bk-mono">Rp {fmtNum(u.price)}</td>
                        <td>{u.land ?? "—"} / {u.building ?? "—"} m²</td>
                        <td>{u.bedrooms ?? "—"} / {u.bathrooms ?? "—"}</td>
                        <td>{u.spec || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        ))}
    </Sheet>
  );
}
