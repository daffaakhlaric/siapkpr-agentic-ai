"use client";
// Isian data yang masih kosong langsung di halaman detail nasabah (admin SiapKPR).
// Nilai yang sudah tercatat di SkorPintar atau hasil baca dokumen terisi otomatis; disimpan setelah tombol Simpan ditekan.
import { Fragment, useState } from "react";
import { DEFAULT_KPR_RATE, kprInstallment, withAutoInstallment } from "@/lib/v4/bank-detail";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import type { State } from "@/lib/v4/engine";
import { initialEnrichment, type EnrichmentData } from "@/lib/v4/enrichment";
import { ktpAddress, mergeFill, ocrFieldsFor, prefillEnrichment } from "@/lib/v4/prefill";
import { normalizePhone } from "@/lib/v4/vendor/multiplatform";
import { MapPicker } from "./map-picker";
import { Button, Card, Check, Field, Fields, Input, MoneyInput, Notice, Section, Select } from "./ui";

type Owner = "borrower" | "co_borrower" | "property";
type Act = (action: string, data: any) => Promise<unknown>;
export type FillProps = { leadId: string; state: State; source: any; act: Act };
const empty = (v: unknown) => v === undefined || v === null || v === "";

/** Isian di atas data tersimpan + isi otomatis. `missing` dihitung dari data tersimpan supaya kolom tidak hilang saat diketik. */
function useFill({ leadId, state, source, act }: FillProps, keys: [Owner, string][]) {
  const qc = useQueryClient();
  const ocr = useQuery({ queryKey: ["v2", "snapshot", leadId, "ocr"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "ocr" }) });
  const saved: any = initialEnrichment(state);
  const filled: any = prefillEnrichment(saved, { ocr: ocr.data?.value, source, documents: state.financial_documents }).data;
  const [edits, setEdits] = useState<Record<string, Record<string, unknown>>>({});
  const keyList = JSON.stringify(keys);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const value = (o: string, k: string): any => (edits[o] && k in edits[o] ? edits[o][k] : filled[o]?.[k]);
  const set = (o: Owner, patch: Record<string, unknown>) => setEdits((e) => ({ ...e, [o]: { ...e[o], ...patch } }));
  const missing = (o: Owner, k: string) => empty(saved[o]?.[k]);
  const fromRecord = (o: Owner, k: string) => (missing(o, k) && !empty(filled[o]?.[k]) && !(edits[o] && k in edits[o]) ? "Terisi dari data SkorPintar/dokumen, belum disimpan" : undefined);
  async function save() {
    setMsg(null);
    for (const o of ["borrower", "co_borrower"] as const) {
      const phone = value(o, "phone");
      if (missing(o, "phone") && !empty(phone) && !normalizePhone(phone)) return setMsg({ tone: "error", text: "Format nomor HP tidak valid. Contoh: 081234567890." });
    }
    // Hanya kolom yang tampil di kartu ini yang ditulis; isi otomatis lain (mis. gaji dari SkorPintar) tidak ikut tersimpan diam-diam.
    const data = mergeFill(saved, value, JSON.parse(keyList));
    setBusy(true);
    try {
      await act("enrichment-save", { data: data as EnrichmentData });
      setEdits({});
      setMsg({ tone: "success", text: "Tersimpan." });
      await qc.invalidateQueries({ queryKey: ["v2", "vendor-checks", leadId] });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }
  const footer = (
    <>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div>
        <Button disabled={busy} onClick={() => void save()}>{busy ? "Menyimpan…" : "Simpan"}</Button>
      </div>
    </>
  );
  return { saved, value, set, missing, fromRecord, footer, ocr: ocr.data?.value };
}

export function PhoneFill({ owner = "borrower", ...props }: FillProps & { owner?: "borrower" | "co_borrower" }) {
  const f = useFill(props, [[owner, "phone"]]);
  if (!f.missing(owner, "phone")) return null;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <Field label={owner === "borrower" ? "Nomor HP pemohon" : "Nomor HP pasangan"} help={f.fromRecord(owner, "phone")}>
        <Input inputMode="tel" placeholder="08xx xxxx xxxx" value={f.value(owner, "phone") ?? ""} onChange={(e) => f.set(owner, { phone: e.target.value })} />
      </Field>
      {f.footer}
    </div>
  );
}

const points = [
  { key: "home_point", address: "home_address", title: "Domisili (rumah saat ini)", label: "rumah" },
  { key: "office_point", address: "address", title: "Kantor atau tempat usaha", label: "kantor" },
  { key: "project_point", address: "project_address", title: "Proyek rumah yang dibeli", label: "proyek" },
] as const;

export function LocationFill({ projectName, ...props }: FillProps & { projectName?: string | null }) {
  const base = useFill(props, []);
  const todo = points.filter((p) => base.missing("borrower", p.key));
  const f = useFill(props, [["borrower", "domicile_same_as_ktp"], ...todo.flatMap((p): [Owner, string][] => [["borrower", p.key], ["borrower", p.address]])]);
  if (!todo.length) return null;
  const ktp = ktpAddress(ocrFieldsFor(f.ocr, "borrower"));
  return (
    <Card title="Lengkapi titik lokasi" sub={`${todo.length} dari 3 titik belum diisi. Isi alamat, tekan Cari, lalu pilih hasil atau klik peta. Boleh disimpan satu per satu.`}>
      {todo.map((p) => {
        const same = p.key === "home_point" && !!f.value("borrower", "domicile_same_as_ktp");
        return (
          <Section key={p.key} title={p.title}>
            {p.key === "home_point" && ktp && (
              <Check checked={same} onChange={(v) => f.set("borrower", { domicile_same_as_ktp: v, ...(v ? { home_address: ktp, home_point: null } : {}) })}>Alamat domisili sama dengan alamat KTP</Check>
            )}
            <Field label="Alamat" full>
              <Input disabled={same} value={f.value("borrower", p.address) ?? ""} onChange={(e) => f.set("borrower", { [p.address]: e.target.value })} />
            </Field>
            <MapPicker label={p.label} value={f.value("borrower", p.key)} onChange={(pt) => f.set("borrower", { [p.key]: pt })} query={f.value("borrower", p.address) || (p.key === "project_point" ? projectName || f.value("property", "project") : p.key === "office_point" ? f.value("borrower", "employer") : "") || ""} />
          </Section>
        );
      })}
      {f.footer}
    </Card>
  );
}

const jobText: Record<string, string> = { permanent: "Karyawan Tetap", contract: "Karyawan Kontrak", business: "Wiraswasta" };
type Kind = "text" | "money" | "date" | "number" | [string, string][];
const profileFields: [Owner, string, string, Kind][] = [
  ["borrower", "employee_type", "Status pekerjaan", [["permanent", "Karyawan tetap"], ["contract", "Karyawan kontrak"], ["business", "Pemilik usaha"]]],
  ["borrower", "employer", "Nama perusahaan / usaha", "text"],
  ["borrower", "employment_start", "Mulai bekerja", "date"],
  ["borrower", "salary", "Gaji per bulan", "money"],
  ["borrower", "additional", "Penghasilan tambahan", "money"],
  ["borrower", "expenses", "Biaya hidup per bulan", "money"],
  ["borrower", "marital", "Status pernikahan", [["single", "Belum menikah"], ["married", "Menikah"], ["widowed", "Cerai"]]],
  ["borrower", "education", "Pendidikan", [["bachelor", "S1"], ["postgraduate", "S2 / S3"], ["highschool", "SMA / SMK"], ["basic", "SD / SMP"]]],
  ["borrower", "dependent_category", "Tanggungan", [["none", "Tidak ada"], ["spouse1", "Pasangan + 1 anak"], ["spouse2", "Pasangan + 2 anak"], ["spouse3", "Pasangan + 3 anak"], ["other", "Komposisi lainnya"]]],
  ["property", "project", "Proyek", "text"],
  ["property", "name", "Unit / tipe", "text"],
  ["property", "price", "Harga properti", "money"],
  ["property", "target", "Target DP", "money"],
  ["property", "kpr", "Plafon KPR diajukan", "money"],
  ["property", "tenor_years", "Tenor (tahun)", "number"],
  ["property", "installment", "Estimasi cicilan KPR per bulan", "money"],
];

export function ProfileFill(props: FillProps & { projectKnown?: boolean }) {
  const base = useFill(props, []);
  // Proyek dan unit yang sudah dikenal dari master proyek atau SkorPintar tidak ditanyakan lagi.
  const todo = profileFields.filter(([o, k]) => base.missing(o, k) && !(props.projectKnown && o === "property" && (k === "project" || k === "name")));
  // Estimasi cicilan masih kosong: tampilkan bunga bank dan hitung cicilan otomatis dari plafon, tenor, dan bunga.
  const autoKpr = todo.some(([o, k]) => o === "property" && k === "installment");
  const f = useFill(props, [
    ...todo.map(([o, k]): [Owner, string] => [o, k]),
    ...(todo.some(([, k]) => k === "employee_type") ? ([["borrower", "employment"]] as [Owner, string][]) : []),
    ...(autoKpr ? ([["property", "rate_pct"]] as [Owner, string][]) : []),
  ]);
  if (!todo.length) return null;
  const terms = () => ({ kpr: f.value("property", "kpr"), tenor_years: f.value("property", "tenor_years"), rate_pct: f.value("property", "rate_pct"), installment: f.value("property", "installment") });
  const setProp = (k: string, x: unknown) => {
    if (autoKpr && (k === "kpr" || k === "tenor_years" || k === "rate_pct")) f.set("property", withAutoInstallment(terms(), { [k]: x } as any));
    else f.set("property", { [k]: x });
  };
  const rate = f.value("property", "rate_pct");
  const auto = autoKpr ? kprInstallment(terms()) : null;
  return (
    <Card title="Lengkapi data yang kosong" sub={`${todo.length} data pekerjaan, penghasilan, dan properti belum diisi. Isi yang diketahui saja.`}>
      <Fields>
        {todo.map(([o, k, label, kind]) => {
          const v = f.value(o, k);
          const put = (x: unknown) => (o === "property" ? setProp(k, x) : f.set(o, { [k]: x }));
          const help = k === "installment" && auto !== null ? `Terisi otomatis dari plafon, tenor, dan bunga ${rate ?? DEFAULT_KPR_RATE}%: Rp ${auto.toLocaleString("id-ID")}. Bisa diubah manual.` : f.fromRecord(o, k);
          return (
            <Fragment key={k}>
              {k === "installment" && (
                <Field label="Bunga bank (% per tahun)" help={`Kosong = bunga bawaan ${DEFAULT_KPR_RATE}%.`}>
                  <Input type="number" min={0} max={30} step={0.01} placeholder={String(DEFAULT_KPR_RATE)} value={rate ?? ""} onChange={(e) => setProp("rate_pct", e.target.value === "" ? null : Math.min(30, Math.max(0, Number(e.target.value))))} />
                </Field>
              )}
              <Field label={label} help={help}>
                {Array.isArray(kind) ? (
                  <Select value={v} options={kind} onChange={(x) => f.set(o, { [k]: x, ...(k === "employee_type" ? { employment: jobText[x] } : {}) })} />
                ) : kind === "money" ? (
                  <MoneyInput value={v} onChange={put} />
                ) : kind === "number" ? (
                  <Input type="number" min={1} max={40} value={v ?? ""} onChange={(e) => put(e.target.value === "" ? null : Math.min(40, Math.max(1, Math.round(Number(e.target.value)))))} />
                ) : (
                  <Input type={kind} value={v ?? ""} onChange={(e) => f.set(o, { [k]: e.target.value })} />
                )}
              </Field>
            </Fragment>
          );
        })}
      </Fields>
      {f.footer}
    </Card>
  );
}
