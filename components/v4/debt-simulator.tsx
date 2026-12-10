"use client";
import { useState } from "react";
import { State, transition } from "@/lib/v4/engine";
import { dbr } from "@/lib/v4/finance";
import { documentGaps } from "@/lib/v4/financial-documents";
import { jakartaDate } from "@/lib/v4/birth-date";
import { rupiah } from "@/lib/utils";
export function DebtSimulator({
  s,
  busy,
  save,
}: {
  s: State;
  busy: boolean;
  save: (v: any) => Promise<boolean | void>;
}) {
  const [chosen, setChosen] = useState<Record<string, any>>({}),
    [duration, setDuration] = useState(6),
    [start, setStart] = useState(jakartaDate()),
    [monthly, setMonthly] = useState<number | "">(""),
    [kpr, setKpr] = useState<number | "">(
      s.dbr_history.at(-1)?.input.kpr ?? "",
    ),
    [joint, setJoint] = useState(s.enrichment?.data.application === "joint"),
    [preview, setPreview] = useState<any>(null),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const facilities = s.obligations.filter(
    (o) => !o.closed && [1, 5].includes(o.kol),
  );
  const reset = () => {
    setPreview(null);
    setSaved(false);
    setError("");
  };
  const patch = (key: string, field: string, value: any) => {
    setChosen({ ...chosen, [key]: { ...chosen[key], [field]: value } });
    reset();
  };
  const income = (owner: string) => {
    const p = s.profiles.find((p) => p.owner === owner);
    return p && Number.isFinite(p.salary) && Number.isFinite(p.additional)
      ? p.salary + p.additional
      : null;
  };
  const verified = (owner: "borrower" | "co_borrower") => {
    const p = s.profiles.find((p) => p.owner === owner);
    return (
      !!p?.verified &&
      income(owner) !== null &&
      (!p.document_review_required ||
        !documentGaps(s, owner, jakartaDate()).length)
    );
  };
  function calculate() {
    try {
      const input = {
        duration,
        start,
        planned_monthly: monthly === "" ? undefined : monthly,
        facilities: facilities
          .filter((o) => chosen[o.owner + ":" + o.id])
          .map((o) => ({
            id: o.id,
            owner: o.owner,
            ...chosen[o.owner + ":" + o.id],
          })),
      };
      if (!input.facilities.length)
        throw Error("Pilih fasilitas KOL 1/KOL 5 terlebih dahulu");
      const next = transition(
        s,
        { action: "debt-save", data: input },
        "Pratinjau",
        "organization_admin",
        new Date().toISOString(),
        "preview-only",
      );
      const program = next.programs.at(-1)!;
      const ratios =
        kpr === ""
          ? null
          : dbr({
              joint,
              borrower: income("borrower") ?? 0,
              spouse: income("co_borrower") ?? 0,
              borrower_verified: verified("borrower"),
              spouse_verified: verified("co_borrower"),
              kpr,
              obligations: s.obligations,
              settle: input.facilities.map((f) => f.id),
              coverage_verified:
                !!s.credit_coverage?.borrower &&
                (!joint || !!s.credit_coverage?.co_borrower),
            });
      setPreview({ input, program, ratios });
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Input pelunasan tidak valid");
    }
  }
  return (
    <section className="ws-panel" aria-label="Form Debt Recovery">
      <h3>Simulasi Debt Recovery</h3>
      {!facilities.length && (
        <div role="status" className="ws-notice">
          Belum ada fasilitas KOL 1/KOL 5 yang tersedia. Gunakan Ambil Fasilitas
          dari SkorPintar di atas untuk membaca data kredit yang sudah ada.
          Tidak menjalankan BI checking baru.
        </div>
      )}
      <div className="ws-program-grid">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            calculate();
          }}
        >
          <fieldset disabled={busy}>
            {facilities.map((o) => {
              const key = o.owner + ":" + o.id;
              return (
                <article className="ws-panel" key={key}>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!chosen[key]}
                      onChange={(e) => {
                        const next = { ...chosen };
                        if (e.target.checked)
                          next[key] = {
                            settlement: "",
                            quote: "",
                            target: "",
                            charges: 0,
                          };
                        else delete next[key];
                        setChosen(next);
                        reset();
                      }}
                    />
                    {o.lender} · KOL {o.kol} ·{" "}
                    {o.owner === "borrower" ? "Debitur" : "Pasangan"}
                  </label>
                  <p>
                    Outstanding:{" "}
                    {o.outstanding == null
                      ? "Belum tersedia"
                      : rupiah(o.outstanding)}
                  </p>
                  <p>Cicilan per bulan: {o.monthly == null ? "Belum tersedia" : rupiah(o.monthly)}</p>
                  {chosen[key] && (
                    <div className="ws-fields">
                      {[
                        [
                          "settlement",
                          "Nominal pelunasan sesuai quote (Rp)",
                          "number",
                        ],
                        ["quote", "Referensi bukti quote", "text"],
                        ["target", "Target selesai", "date"],
                        ["quote_date", "Tanggal quote", "date"],
                        ["quote_expires", "Quote berlaku sampai", "date"],
                        [
                          "charges",
                          "Biaya tambahan sesuai bukti (Rp)",
                          "number",
                        ],
                      ].map(([k, label, type]) => (
                        <label key={k}>
                          {label}
                          <input
                            type={type}
                            min={type === "number" ? 0 : undefined}
                            step={type === "number" ? 1 : undefined}
                            value={chosen[key][k] ?? ""}
                            onChange={(e) =>
                              patch(
                                key,
                                k,
                                type === "number" && e.target.value !== ""
                                  ? Number(e.target.value)
                                  : e.target.value || undefined,
                              )
                            }
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
            <div className="ws-fields">
              <label>
                Target periode (bulan)
                <input
                  type="number"
                  min={1}
                  max={36}
                  value={duration}
                  onChange={(e) => {
                    setDuration(Number(e.target.value));
                    reset();
                  }}
                />
              </label>
              <label>
                Jatuh tempo pertama
                <input
                  type="date"
                  value={start}
                  onChange={(e) => {
                    setStart(e.target.value);
                    reset();
                  }}
                />
              </label>
              <label>
                Rencana pembayaran per bulan (Rp)
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={monthly}
                  onChange={(e) => {
                    setMonthly(
                      e.target.value === "" ? "" : Number(e.target.value),
                    );
                    reset();
                  }}
                />
              </label>
              <label>
                Estimasi cicilan KPR (Rp)
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={kpr}
                  onChange={(e) => {
                    setKpr(e.target.value === "" ? "" : Number(e.target.value));
                    reset();
                  }}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={joint}
                  onChange={(e) => {
                    setJoint(e.target.checked);
                    reset();
                  }}
                />
                Penghasilan gabungan
              </label>
              <label>
                Penghasilan debitur (profil)
                <input
                  readOnly
                  value={
                    income("borrower") === null
                      ? "Belum tersedia"
                      : rupiah(income("borrower")!)
                  }
                />
              </label>
              {joint && (
                <label>
                  Penghasilan pasangan (profil)
                  <input
                    readOnly
                    value={
                      income("co_borrower") === null
                        ? "Belum tersedia"
                        : rupiah(income("co_borrower")!)
                    }
                  />
                </label>
              )}
            </div>
            <p>
              Penghasilan dan cicilan harus diverifikasi sebelum DBR tersedia.
              Quote ditinjau Finance sebelum aktivasi.
            </p>
            <button className="btn btn-primary" disabled={!facilities.length}>
              Hitung Simulasi
            </button>
          </fieldset>
        </form>
        <aside className="ws-panel">
          <h3>Hasil rencana pelunasan</h3>
          {error && (
            <p role="alert" className="v2-error">
              {error}
            </p>
          )}
          {!preview ? (
            <p>
              Pilih fasilitas dan isi quote untuk melihat rencana pembayaran.
            </p>
          ) : (
            <>
              <dl className="ws-summary-list">
                <div>
                  <dt>Total target / sisa pelunasan draf</dt>
                  <dd>
                    {rupiah(
                      preview.program.schedule.reduce(
                        (n: number, r: any) => n + r.total,
                        0,
                      ),
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Cicilan hutang berjalan</dt>
                  <dd>
                    {preview.ratios?.before == null
                      ? "Belum tersedia / diverifikasi"
                      : rupiah(preview.ratios.monthly)}
                  </dd>
                </div>
                {[
                  ["before", "DBR saat ini"],
                  ["with_kpr", "DBR dengan KPR"],
                  ["projected", "Proyeksi DBR setelah pelunasan"],
                ].map(([key, label]) => (
                  <div key={key}>
                    <dt>{label}</dt>
                    <dd>
                      {preview.ratios?.[key] == null
                        ? "Belum tersedia"
                        : preview.ratios[key].toFixed(2) + "%"}
                    </dd>
                  </div>
                ))}
              </dl>
              {preview.ratios?.missing.map((m: string) => (
                <p key={m}>{m}</p>
              ))}
              {kpr === "" && (
                <p>
                  Isi cicilan KPR (0 bila tidak ada) agar proyeksi dapat
                  dihitung.
                </p>
              )}
              <p>Setoran diperlukan bulan pertama: {rupiah(preview.program.schedule.filter((r:any)=>r.installment_month===1).reduce((sum:number,r:any)=>sum+r.total,0))}.</p>
              {monthly!==''&&<p>{monthly<preview.program.schedule.filter((r:any)=>r.installment_month===duration).reduce((sum:number,r:any)=>sum+r.total,0)?'Rencana pembayaran bulanan belum mencukupi jadwal ini. Sesuaikan periode atau nominal.':'Rencana pembayaran bulanan mencukupi jadwal ini.'}</p>}
              <p>
                Progress draf belum ada pembayaran; status penutupan kreditur
                tidak berubah.
              </p>
              <button
                className="btn btn-primary"
                disabled={busy || saved}
                onClick={async () => {
                  const ok = await save(preview.input);
                  if (ok !== false) setSaved(true);
                }}
              >
                {saved ? "Rencana tersimpan" : "Simpan Rencana Pelunasan"}
              </button>
              <p>
                Aktifkan Program dari rencana tersimpan setelah quote dan
                persetujuan diverifikasi.
              </p>
            </>
          )}
        </aside>
      </div>
      {preview && (
        <div className="v4-table">
          <table>
            <thead>
              <tr>
                <th>Periode</th>
                <th>Fasilitas</th>
                <th>Jatuh tempo</th>
                <th>Pembayaran</th>
              </tr>
            </thead>
            <tbody>
              {preview.program.schedule.map((r: any) => (
                <tr key={r.month}>
                  <td>{r.installment_month}</td>
                  <td>
                    {
                      preview.program.terms.facilities.find(
                        (f: any) => f.owner + ":" + f.id === r.facility,
                      )?.lender
                    }
                  </td>
                  <td>{r.due}</td>
                  <td>{rupiah(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
