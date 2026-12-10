"use client";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { api } from "@/lib/v2/client";
import {
  statementSchema,
  statementClauses,
  isActiveFacility,
  StatementInput,
} from "@/lib/v2/statement";
import { OpenDocument } from "./common";
import { v4Request } from "@/components/v4/journey";

async function request(id: string, body?: StatementInput) {
  const { data } = await supabase!.auth.getSession();
  const r = await fetch("/api/v2/statement" + (body ? "" : "?lead_id=" + id), {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${data.session?.access_token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const result = await r.json();
  if (!r.ok) throw new Error(result.error || "SP gagal diproses");
  return result;
}
const fields: [string, string, string?][] = [
  ["number", "Nomor surat"],
  ["name", "Nama sesuai KTP"],
  ["nik", "NIK"],
  ["address", "Alamat KTP"],
  ["income", "Penghasilan bulanan (Rp)", "number"],
  ["employer", "Perusahaan / usaha"],
  ["employer_address", "Alamat perusahaan / usaha"],
  ["employment_period", "Periode bekerja"],
  ["employment_status", "Status pekerjaan"],
  ["marital_status", "Status perkawinan"],
  ["program", "Nama program"],
  ["bank", "Bank tujuan"],
  ["developer", "Perumahan / pengembang"],
  ["start_date", "Mulai program", "date"],
  ["deposit_day", "Tanggal setoran (1–28)", "number"],
  ["monthly_saving", "Setoran bulanan (Rp)", "number"],
  ["target_dp", "Target DP (Rp)", "number"],
  ["initial_savings", "Tabungan awal (Rp)", "number"],
  ["city", "Kota penandatanganan"],
  ["statement_date", "Tanggal surat", "date"],
];
export function StatementForm({
  leadId,
  name,
  externalId,
}: {
  leadId: string;
  name: string;
  externalId?: string | null;
}) {
  const [form, setForm] = useState<Record<string, any>>({
    lead_id: leadId,
    name,
    duration: 3,
    program: "Program Menabung SiapKPR",
    deposit_day: 25,
    start_date: new Date().toLocaleDateString("en-CA"),
    statement_date: new Date().toLocaleDateString("en-CA"),
    facilities: [],
    milestones: [],
    clauses: "",
    reviewed: false,
  });
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [path, setPath] = useState("");
  const saved = useQuery({
    queryKey: ["statement", leadId],
    queryFn: () => request(leadId),
  });
  const credit = useQuery({
    queryKey: ["statement-credits", externalId],
    enabled: !!externalId,
    queryFn: () =>
      api({
        resource: "provider-lead-detail",
        external_id: externalId!,
        subject_type: "borrower",
      }),
  });
  const journey = useQuery({
    queryKey: ["statement-profile", leadId],
    queryFn: () => v4Request(leadId),
  });
  function fillProfile() {
    const state = journey.data?.state,
      p = state?.profiles?.find((p: any) => p.owner === "borrower"),
      program = state?.programs?.filter((p: any) => p.kind === "saving").at(-1);
    setForm((f) => ({
      ...f,
      ...(p
        ? {
            income: p.salary + p.additional,
            employer: p.employer,
            employer_address: p.address,
            employment_period: p.tenure,
            employment_status: p.employment,
            marital_status: p.marital,
          }
        : {}),
      ...(program
        ? {
            duration: program.terms.duration,
            start_date: program.terms.start,
            target_dp: program.terms.target,
            initial_savings: program.terms.calculation.initial,
            monthly_saving: program.schedule[0].saving,
            developer: program.terms.property,
          }
        : {}),
      reviewed: false,
    }));
  }
  useEffect(() => {
    if (saved.data?.value) {
      setForm({ ...saved.data.value, reviewed: false });
      setPath(saved.data.value.document_path || "");
    }
  }, [saved.data]);
  const change = (key: string, value: unknown) =>
    setForm((f) => ({ ...f, [key]: value, reviewed: false }));
  const active = (credit.data?.credits?.credits || []).filter((c: any) =>
    isActiveFacility(c.status),
  );
  function milestones() {
    change(
      "milestones",
      Array.from({ length: form.duration }, (_, i) => ({
        month: i + 1,
        description: [
          i === 0
            ? `Membuka / memastikan rekening tabungan di ${form.bank || "[bank tujuan]"}.`
            : "",
          `Menabung Rp ${Number(form.monthly_saving || 0).toLocaleString("id-ID")} paling lambat tanggal ${form.deposit_day}.`,
          "Membayar cicilan berjalan tepat waktu dan tidak menambah utang baru.",
          ...form.facilities
            .filter((f: any) => f.settlement_month === i + 1)
            .map(
              (f: any) =>
                `Menyelesaikan kewajiban ${f.lender} sebesar Rp ${Number(f.balance || 0).toLocaleString("id-ID")} dan menyerahkan bukti pelunasan.`,
            ),
        ]
          .filter(Boolean)
          .join("\n"),
        notes: "",
      })),
    );
  }
  async function generate() {
    setBusy(true);
    setMessage("");
    try {
      const v = statementSchema.safeParse(form);
      if (!v.success)
        throw new Error(
          v.error.issues
            .map(
              (i) =>
                `${fields.find((f) => f[0] === i.path[0])?.[1] || i.path.join(".")}: ${i.message}`,
            )
            .join("; "),
        );
      const r = await request(leadId, v.data);
      setPath(r.path);
      setMessage("Draf PDF tersimpan. Buka dan tinjau sebelum ditandatangani.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Gagal membuat SP");
    } finally {
      setBusy(false);
    }
  }
  if (saved.isLoading) return <div className="v2-skeleton" />;
  if (saved.error)
    return (
      <p className="v2-error">
        {saved.error.message}{" "}
        <button onClick={() => saved.refetch()}>Coba lagi</button>
      </p>
    );
  return (
    <section className="sp-form">
      <header>
        <h2>Surat Pernyataan & Program Nasabah</h2>
        <p>
          Lengkapi variabel, pilih fasilitas aktif debitur utama, lalu susun
          milestone. PDF disimpan sebagai draf, tanpa tanda tangan atau status
          lunas otomatis.
        </p>
      </header>
      <button
        className="btn btn-outline"
        disabled={busy || !journey.data}
        onClick={fillProfile}
      >
        Isi variabel dari profil & program nasabah
      </button>
      <fieldset disabled={busy}>
        <legend>Identitas dan variabel program</legend>
        <div className="sp-grid">
          {fields.map(([key, label, type]) => (
            <label key={key}>
              {label}
              <input
                type={type || "text"}
                required
                value={form[key] ?? ""}
                min={type === "number" ? 0 : undefined}
                onChange={(e) =>
                  change(
                    key,
                    type === "number"
                      ? e.target.value === ""
                        ? ""
                        : Number(e.target.value)
                      : e.target.value,
                  )
                }
              />
            </label>
          ))}
          <label>
            Durasi program
            <select
              value={form.duration}
              onChange={(e) => change("duration", Number(e.target.value))}
            >
              {[3, 6, 12].map((n) => (
                <option key={n} value={n}>
                  {n} bulan
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Fasilitas kredit aktif untuk program</legend>
        <p>
          Saldo pelunasan dan cicilan dapat dikoreksi sesuai konfirmasi
          nasabah/kreditur. Saldo bukan otomatis jumlah pelunasan final.
        </p>
        {credit.isLoading && <p>Memuat fasilitas…</p>}
        {credit.error && (
          <p className="v2-error">
            {credit.error.message}{" "}
            <button onClick={() => credit.refetch()}>Muat ulang</button>
          </p>
        )}
        {!credit.isLoading && !credit.error && !active.length && (
          <p>
            Belum ada fasilitas aktif tersedia. SP tetap dapat dibuat untuk
            program menabung.
          </p>
        )}
        {active.map((c: any) => {
          const ref = String(c.credit_id),
            selected = form.facilities.some((f: any) => f.reference === ref);
          return (
            <label className="sp-check" key={ref}>
              <input
                type="checkbox"
                checked={selected}
                onChange={(e) =>
                  change(
                    "facilities",
                    e.target.checked
                      ? [
                          ...form.facilities,
                          {
                            reference: ref,
                            lender: String(c.organisasi),
                            status: String(c.status),
                            balance:
                              c.baki_debit == null ? "" : Number(c.baki_debit),
                            installment:
                              c.estimasi_cicilan == null
                                ? ""
                                : Number(c.estimasi_cicilan),
                            settlement_month: form.duration,
                          },
                        ]
                      : form.facilities.filter((f: any) => f.reference !== ref),
                  )
                }
              />
              {c.organisasi} · {ref} · {c.status}
            </label>
          );
        })}
        {form.facilities.map((f: any, i: number) => (
          <div className="sp-facility" key={f.reference}>
            <strong>{f.lender}</strong>
            <div className="sp-grid">
              {[
                ["balance", "Saldo pelunasan (Rp)"],
                ["installment", "Cicilan bulanan (Rp)"],
                ["settlement_month", "Target lunas bulan ke"],
              ].map(([k, label]) => (
                <label key={k}>
                  {label}
                  <input
                    type="number"
                    min={k === "settlement_month" ? 1 : 0}
                    max={k === "settlement_month" ? form.duration : undefined}
                    value={f[k]}
                    onChange={(e) =>
                      change(
                        "facilities",
                        form.facilities.map((item: any, j: number) =>
                          j === i
                            ? {
                                ...item,
                                [k]:
                                  e.target.value === ""
                                    ? ""
                                    : Number(e.target.value),
                              }
                            : item,
                        ),
                      )
                    }
                  />
                </label>
              ))}
            </div>
            <button
              className="v2-link"
              onClick={() =>
                change(
                  "facilities",
                  form.facilities.filter((_: any, j: number) => j !== i),
                )
              }
            >
              Hapus dari program
            </button>
          </div>
        ))}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Milestone {form.duration} bulan</legend>
        <p>
          Susun ulang setelah mengubah nominal, durasi, atau target pelunasan.
          Tombol ini mengganti isi milestone saat ini.
        </p>
        <button className="btn btn-outline" onClick={milestones}>
          Susun ulang milestone dari program
        </button>
        {form.milestones.map((m: any, i: number) => (
          <div className="sp-facility" key={m.month}>
            <label>
              Bulan ke-{m.month}
              <textarea
                rows={5}
                value={m.description}
                onChange={(e) =>
                  change(
                    "milestones",
                    form.milestones.map((item: any, j: number) =>
                      j === i ? { ...item, description: e.target.value } : item,
                    ),
                  )
                }
              />
            </label>
            <label>
              Catatan
              <input
                value={m.notes}
                onChange={(e) =>
                  change(
                    "milestones",
                    form.milestones.map((item: any, j: number) =>
                      j === i ? { ...item, notes: e.target.value } : item,
                    ),
                  )
                }
              />
            </label>
          </div>
        ))}
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Ketentuan surat</legend>
        <button
          className="btn btn-outline"
          disabled={!form.bank || !form.developer}
          onClick={() =>
            change("clauses", statementClauses(form.bank, form.developer))
          }
        >
          Isi ulang ketentuan sesuai contoh
        </button>
        <label>
          Ketentuan yang akan dicetak
          <textarea
            rows={12}
            value={form.clauses}
            onChange={(e) => change("clauses", e.target.value)}
          />
        </label>
        <label className="sp-check">
          <input
            type="checkbox"
            checked={form.reviewed}
            onChange={(e) =>
              setForm((f) => ({ ...f, reviewed: e.target.checked }))
            }
          />
          Saya telah meninjau identitas, nominal, milestone, dan ketentuan draf
          ini.
        </label>
      </fieldset>
      <div className="v2-button-row">
        <button
          className="btn btn-primary"
          disabled={busy || !form.reviewed}
          onClick={generate}
        >
          {busy ? "Membuat PDF…" : "Simpan & buat draf PDF"}
        </button>
        {path && <OpenDocument leadId={leadId} path={path} />}
      </div>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
