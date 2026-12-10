"use client";
import {UnrecognizedStatementRow} from "./unrecognized-statement-row";
import { DailyMutations } from "./daily-mutations";
import { useRef, useState } from "react";
import type { State } from "@/lib/v4/engine";
import {
  bankStatementAssessment,
  statementRows,
  statementReviewSchema,
  transactionCategories,
  type StatementTransaction,
} from "@/lib/v4/bank-statements";
import { jakartaDate } from "@/lib/v4/birth-date";
import { rupiah } from "@/lib/utils";

export function BankStatementScoring({
  state,
  act,
  role,
  demo = false,
}: {
  state: State;
  act: (a: string, d: any) => Promise<void>;
  role: string;
  demo?: boolean;
}) {
  const [owner, setOwner] = useState<"borrower" | "co_borrower">("borrower"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState("");
  const result = bankStatementAssessment(state, owner, jakartaDate());
  const [draft, setDraft] = useState(() =>
    statementReviewSchema.parse(
      state.statement_reviews?.filter((r) => r.owner === "borrower").at(-1) || {
        owner: "borrower",
      },
    ),
  );
  const ownerDrafts = useRef<Record<string, typeof draft>>({});
  const finance = ["finance", "organization_admin", "super_admin", "bank_admin"].includes(
    role,
  );
  async function run(action: string, data: any) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await act(action, data);
      setSuccess(
        "Hasil tersimpan. Data dan indikator yang belum terverifikasi tetap ditandai.",
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Gagal menyimpan. Input tetap tersedia; coba lagi.",
      );
    } finally {
      setBusy(false);
    }
  }
  const docs = (state.financial_documents || []).filter(
    (d) =>
      d.kind === "statement" && d.owner === owner && d.status !== "superseded",
  );
  return (
    <>
    <DailyMutations rows={statementRows(state, owner).map((r) => r.value)} />
    <section className="ws-panel" aria-label="Empat indikator rekening koran">
      <h3>Scoring Rekening Koran · 55% RAC</h3>
      <p>
        Konsistensi pendapatan 10% · Pola menabung 10% · Perilaku pembayaran 15%
        · DTI 20%. SLIK 20% tetap terpisah dari SkorPintar.
      </p>
      <label>
        Pemohon rekening koran
        <select
          value={owner}
          onChange={(e) => {
            const v = e.target.value as typeof owner;
            ownerDrafts.current[owner] = draft;
            setOwner(v);
            setDraft(
              ownerDrafts.current[v] ||
                statementReviewSchema.parse(
                  state.statement_reviews
                    ?.filter((r) => r.owner === v)
                    .at(-1) || { owner: v },
                ),
            );
          }}
        >
          <option value="borrower">Debitur</option>
          <option value="co_borrower">Pasangan</option>
        </select>
      </label>
      {busy && <p role="status">Memproses rekening koran…</p>}
      {error && (
        <p className="v2-error" role="alert">
          {error} Silakan coba aksi yang sama kembali.
        </p>
      )}
      {success && <p role="status">{success}</p>}
      <div className="ws-fields">
        {result.cards.map((card) => (
          <article className="ws-panel" key={card.key}>
            <h4>{card.label}</h4>
            <strong>
              {card.score === null
                ? "Belum dapat dihitung"
                : `${card.score.toFixed(2)} / 100`}
            </strong>
            <p>
              Bobot {card.weight}% · Kontribusi{" "}
              {card.contribution === null
                ? "—"
                : card.contribution.toFixed(2) + " poin"}
            </p>
            <span className="ws-source">{card.status}</span>
            <p>{card.reason}</p>
            <details>
              <summary>Penjelasan rumus & sumber</summary>
              <p>
                {
                  (
                    {
                      income_consistency:
                        "100 − CV × 50 + rata-rata pertumbuhan × 15 − deviasi pertumbuhan × 15 + prediktabilitas bonus × 20",
                      saving:
                        "40 × MSR/MSR_max + 20 × BSR/BSR_max + 40 × konsistensi/100",
                      payment:
                        "P_utang + P_non_utang − P_penggunaan_kartu − P_pembayaran_minimum",
                      dti: "DTI pendek dan panjang, bobot 60/40, penalti porsi pendek, normalisasi 0–100. Berbeda dari DBR.",
                    } as Record<string, string>
                  )[card.key]
                }
              </p>
              <p>
                Versi {card.version} · {result.rows.length} transaksi pada
                cakupan enam bulan.
              </p>
              {card.breakdown && <Breakdown value={card.breakdown} />}
              <details>
                <summary>Transaksi pendukung</summary>
                <ul>
                  {result.rows
                    .filter(
                      (r) =>
                        !r.value.excluded &&
                        (
                          {
                            income_consistency: ["income", "bonus"],
                            saving: [
                              "income",
                              "bonus",
                              "saving",
                              "bonus_saving",
                            ],
                            payment: [
                              "debt_payment",
                              "non_debt_payment",
                              "card_payment",
                              "card_expense",
                              "daily_expense",
                            ],
                            dti: [
                              "income",
                              "bonus",
                              "debt_payment",
                              "card_payment",
                            ],
                          }[card.key] as string[]
                        ).includes(r.value.category),
                    )
                    .map((r) => (
                      <li key={r.run.id + r.original.id}>
                        {r.value.date} � {r.value.description} �{" "}
                        {rupiah(r.value.amount)} � halaman {r.original.page},
                        baris {r.original.line}
                      </li>
                    ))}
                </ul>
              </details>
            </details>
          </article>
        ))}
      </div>
      <h4>Ekstraksi & tinjauan transaksi</h4>
      <p>
        Ekstraksi PDF teks menghasilkan data belum terverifikasi. Klasifikasi,
        tanggal jatuh tempo, dan minimum pembayaran kartu harus ditinjau dari
        bukti.
      </p>
      {!docs.length && (
        <p className="ws-notice">
          Unggah rekening koran terlebih dahulu. Enam bulan berturut-turut
          diperlukan untuk scoring.
        </p>
      )}
      {docs.map((doc) => {
        const extraction = state.statement_runs?.filter(
          (r) => r.document_id === doc.id,
        ).at(-1);
        return (
          <article className="ws-panel" key={doc.id}>
            <b>
              {(doc.periods || [doc.month]).join(', ')} · {doc.name}
            </b>
            {extraction ? (
              <>
                <p>
                  {extraction.original.length} transaksi · {extraction.warning}
                </p>
                {extraction.original.length === 0 && extraction.parser !== 'pdf-columns-idr-v4.9' && (
                  <button className="btn btn-outline" disabled={busy || role === 'auditor' || demo} onClick={() => void run('statement-extract', {document_id:doc.id})}>Ekstrak ulang dengan parser terbaru</button>
                )}
                {extraction.periods?.map(period => <p key={period.month}>{period.month}: {period.count} transaksi · {period.reconciled === true ? 'Saldo cocok' : period.reconciled === false ? 'Saldo belum cocok — perlu review' : 'Saldo sumber belum tersedia'}</p>)}
                {!!extraction.unrecognized?.length && <details open><summary>{extraction.unrecognized.length} baris belum dikenali</summary>{extraction.unrecognized.map((row,index)=><div key={index}><b>Halaman {row.page}, baris {row.line}</b><p>{row.reason}</p><pre className="ws-json">{row.text}</pre>{extraction.resolved_rows?.some(r=>r.transaction.page===row.page&&r.transaction.line===row.line)?<p>Sudah ditranskripsikan; tinjau pada daftar transaksi.</p>:<UnrecognizedStatementRow row={row} disabled={busy||role==='auditor'} save={value=>run('statement-resolve-row',{run_id:extraction.id,...value})}/>}</div>)}</details>}
                <details>
                  <summary>Teks sumber asli</summary>
                  {extraction.pages.map((p) => (
                    <pre
                      className="ws-json"
                      style={{
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                      }}
                      key={p.page}
                    >
                      Halaman {p.page}
                      {"\n"}
                      {p.text}
                    </pre>
                  ))}
                </details>
              </>
            ) : (
              <button
                disabled={busy || role === "auditor" || demo}
                className="btn btn-outline"
                onClick={() =>
                  void run("statement-extract", { document_id: doc.id })
                }
              >
                Ekstrak transaksi PDF
              </button>
            )}
            {demo && !extraction && (
              <p>
                Ekstraksi file privat diuji lewat parser server; demo ini tidak
                mengakses Supabase.
              </p>
            )}
          </article>
        );
      })}
      <details>
        <summary>Tinjau / koreksi {result.rows.length} transaksi</summary>
        {result.rows.map((row) => (
          <TransactionReview
            key={row.run.id + row.original.id + row.revisions.length}
            row={row}
            disabled={busy || role === "auditor"}
            save={(v) =>
              run("statement-correct", {
                run_id: row.run.id,
                transaction_id: row.original.id,
                ...v,
              })
            }
          />
        ))}
      </details>
      <details>
        <summary>Review keuangan bersama untuk empat indikator</summary>
        <fieldset disabled={busy || !finance}>
          <div className="ws-fields">
            <label>
              Keteraturan bonus
              <select
                value={draft.bonus || ""}
                onChange={(e) =>
                  setDraft({ ...draft, bonus: (e.target.value || null) as any })
                }
              >
                <option value="">Belum diverifikasi</option>
                <option value="regular">Teratur</option>
                <option value="irregular">Tidak teratur</option>
                <option value="none">Tidak ada bonus (terverifikasi)</option>
              </select>
            </label>
            {(
              [
                ["monthly_rate", "Rasio tabungan bulanan (desimal 0–1)"],
                ["bonus_rate", "Rasio tabungan bonus (desimal 0–1)"],
                ["annual_base", "Penghasilan pokok tahunan terverifikasi (Rp)"],
                ["annual_bonus", "Bonus tahunan terverifikasi (Rp)"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  min={0}
                  step={key.includes("rate") ? "0.001" : 1}
                  max={key.includes("rate") ? 1 : undefined}
                  value={draft[key] ?? ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      [key]:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
              </label>
            ))}
            <p>
              Rasio tabungan bulanan dan bonus dihitung dari transaksi
              berklasifikasi yang telah ditinjau.
            </p>
            <label>
              Bukti perhitungan rasio tabungan
              <input
                value={draft.savings_evidence}
                onChange={(e) =>
                  setDraft({ ...draft, savings_evidence: e.target.value })
                }
              />
            </label>
            <label>
              Referensi review cakupan & penghasilan
              <input
                value={draft.evidence}
                onChange={(e) =>
                  setDraft({ ...draft, evidence: e.target.value })
                }
              />
            </label>
          </div>
          {state.obligations
            .filter((o) => o.owner === owner && o.active && !o.closed)
            .map((o) => (
              <label key={o.id}>
                Klasifikasi tenor {o.lender} · cicilan{" "}
                {o.monthly === null ? "belum tersedia" : rupiah(o.monthly)}
                <select
                  value={
                    draft.debt_terms.find(
                      (t) => t.id === o.id && t.owner === owner,
                    )?.term || ""
                  }
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      debt_terms: [
                        ...draft.debt_terms.filter(
                          (t) => !(t.id === o.id && t.owner === owner),
                        ),
                        ...(e.target.value
                          ? [
                              {
                                id: o.id,
                                owner,
                                term: e.target.value as "short" | "long",
                              },
                            ]
                          : []),
                      ],
                    })
                  }
                >
                  <option value="">Belum diverifikasi</option>
                  <option value="short">Jangka pendek</option>
                  <option value="long">Jangka panjang</option>
                </select>
              </label>
            ))}
          <label>
            <input
              type="checkbox"
              checked={draft.coverage_confirmed}
              onChange={(e) =>
                setDraft({ ...draft, coverage_confirmed: e.target.checked })
              }
            />{" "}
            Saya telah meninjau seluruh transaksi, klasifikasi, bukti pendukung
            dan cakupan enam bulan.
          </label>
        </fieldset>
      </details>
      <button
        className="btn btn-primary"
        disabled={busy || !finance}
        onClick={() => void run("statement-score", { ...draft, owner })}
      >
        Tinjau & Simpan Hasil Scoring
      </button>
      {!finance && <p>Verifikasi hasil memerlukan Finance/Admin.</p>}
      <details>
        <summary>Riwayat snapshot scoring</summary>
        {state.statement_snapshots
          ?.filter((s) => s.owner === owner)
          .map((s) => (
            <p key={s.id}>
              {new Date(s.at).toLocaleString("id-ID", {
                timeZone: "Asia/Jakarta",
              })}{" "}
              · {s.cards.filter((c) => c.score !== null).length}/4 indikator ·{" "}
              {s.runs.length} dokumen sumber
            </p>
          ))}
      </details>
    </section>
    </>
  );
}

function TransactionReview({
  row,
  disabled,
  save,
}: {
  row: ReturnType<typeof bankStatementAssessment>["rows"][number];
  disabled: boolean;
  save: (v: any) => Promise<void>;
}) {
  const [value, setValue] = useState<StatementTransaction>(row.value),
    [reason, setReason] = useState("");
  return (
    <details className="ws-panel">
      <summary>
        {value.date} · {value.description} · {rupiah(value.amount)} ·{" "}
        {transactionCategories[value.category]}
      </summary>
      <p>
        Sumber halaman {row.original.page}, baris {row.original.line}.{" "}
        {row.revisions.length} koreksi tersimpan. Data asli tidak ditimpa.
      </p>
      <p>Keyakinan parser: {row.original.parsing_confidence == null ? 'Belum tersedia' : Math.round(row.original.parsing_confidence * 100) + '%'}. Tetap memerlukan review.</p>
      {row.original.original_text && <pre className="ws-json" style={{whiteSpace:'pre-wrap'}}>{row.original.original_text}</pre>}
      <fieldset disabled={disabled}>
        <div className="ws-fields">
          <label>
            Klasifikasi
            <select
              value={value.category}
              onChange={(e) =>
                setValue({ ...value, category: e.target.value as any })
              }
            >
              {Object.entries(transactionCategories).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label>
            Nominal (Rp)
            <input
              type="number"
              min={0}
              step={1}
              value={value.amount}
              onChange={(e) =>
                setValue({ ...value, amount: Number(e.target.value) })
              }
            />
          </label>
          <label>
            Tanggal transaksi
            <input
              type="date"
              value={value.date}
              onChange={(e) => setValue({ ...value, date: e.target.value })}
            />
          </label>
          <label>
            Arah transaksi
            <select
              value={value.direction}
              onChange={(e) =>
                setValue({ ...value, direction: e.target.value as any })
              }
            >
              <option value="credit">Masuk</option>
              <option value="debit">Keluar</option>
            </select>
          </label>
          <label>
            Referensi transaksi
            <input
              value={value.reference}
              onChange={(e) =>
                setValue({ ...value, reference: e.target.value })
              }
            />
          </label>
          <label>
            Jatuh tempo kontraktual
            <input
              type="date"
              value={value.due_date || ""}
              onChange={(e) =>
                setValue({ ...value, due_date: e.target.value || null })
              }
            />
          </label>
          <label>
            Pembayaran kartu minimum saja
            <select
              value={
                value.minimum_only === null ? "" : String(value.minimum_only)
              }
              onChange={(e) =>
                setValue({
                  ...value,
                  minimum_only:
                    e.target.value === "" ? null : e.target.value === "true",
                })
              }
            >
              <option value="">Belum diverifikasi / tidak berlaku</option>
              <option value="true">Ya, sesuai tagihan</option>
              <option value="false">Tidak, sesuai tagihan</option>
            </select>
          </label>
          <label>
            Bukti klasifikasi / kontrak / tagihan
            <input
              value={value.evidence}
              onChange={(e) => setValue({ ...value, evidence: e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.excluded}
              onChange={(e) =>
                setValue({ ...value, excluded: e.target.checked })
              }
            />{" "}
            Kecualikan duplikat (bukti wajib)
          </label>
          <label>
            Alasan koreksi
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        </div>
        <button
          className="btn btn-outline"
          disabled={reason.trim().length < 5}
          onClick={() => void save({ value, reason })}
        >
          Simpan koreksi
        </button>
      </fieldset>
    </details>
  );
}

function Breakdown({ value }: { value: Record<string, any> }) {
  const labels: Record<string, string> = {
    CV: "Koefisien variasi pendapatan",
    G_avg: "Rata-rata pertumbuhan",
    sigma_growth: "Deviasi pertumbuhan",
    B: "Prediktabilitas bonus",
    monthly_rate: "Rasio tabungan bulanan",
    bonus_rate: "Rasio tabungan bonus",
    consistency: "Konsistensi tabungan",
    debt_ontime: "Pembayaran utang tepat waktu",
    debt_total: "Total pembayaran utang",
    other_ontime: "Pembayaran non-utang tepat waktu",
    other_total: "Total pembayaran non-utang",
    card_expenses: "Belanja harian kartu kredit",
    expenses: "Total belanja harian",
    minimum_card: "Pembayaran kartu minimum saja",
    card_total: "Total pembayaran kartu",
    monthly_short: "Cicilan jangka pendek per bulan",
    monthly_income: "Penghasilan bulanan rata-rata",
    annual_long: "Cicilan jangka panjang setahun",
    annual_base: "Penghasilan pokok setahun",
    annual_bonus: "Bonus setahun",
    units: "Satuan perhitungan",
  };
  const money = new Set([
    "card_expenses",
    "expenses",
    "monthly_short",
    "monthly_income",
    "annual_long",
    "annual_base",
    "annual_bonus",
  ]);
  return (
    <div>
      {value.months && (
        <table className="v4-table">
          <thead>
            <tr>
              <th>Bulan</th>
              <th>{value.income ? "Penghasilan" : "Tabungan"}</th>
            </tr>
          </thead>
          <tbody>
            {value.months.map((m: string, i: number) => (
              <tr key={m}>
                <td>{m}</td>
                <td>{rupiah((value.income || value.savings)[i])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="ws-summary-list">
        {Object.entries(value)
          .filter(([k]) => labels[k])
          .map(([k, v]) => (
            <div key={k}>
              <dt>{labels[k]}</dt>
              <dd>
                {v === null
                  ? "Belum tersedia"
                  : money.has(k)
                    ? rupiah(v)
                    : typeof v === "number"
                      ? v.toLocaleString("id-ID", { maximumFractionDigits: 4 })
                      : String(v)}
              </dd>
            </div>
          ))}
      </dl>
    </div>
  );
}
