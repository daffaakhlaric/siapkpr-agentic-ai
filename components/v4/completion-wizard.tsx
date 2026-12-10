"use client";
import { useEffect, useRef, useState } from "react";
import { State } from "@/lib/v4/engine";
import {
  EnrichmentData,
  initialEnrichment,
  completeness,
} from "@/lib/v4/enrichment";
import { api, upload } from "@/lib/v2/client";
import { v4Request } from "./journey";
const steps = [
  "Identitas",
  "Pekerjaan & Penghasilan",
  "Pasangan",
  "Rekening Koran",
  "Properti",
  "Review",
];
const fields: [string, string, string?][] = [
  ["employment", "Status pekerjaan"],
  ["employer", "Perusahaan / usaha"],
  ["industry", "Industri"],
  ["address", "Alamat perusahaan"],
  ["tenure", "Masa kerja"],
  ["salary", "Gaji bulanan (Rp)", "number"],
  ["additional", "Penghasilan tambahan (Rp)", "number"],
  ["expenses", "Biaya hidup bulanan (Rp)", "number"],
  ["dependents", "Jumlah tanggungan", "number"],
  ["education", "Pendidikan"],
  ["marital", "Status perkawinan"],
  ["card_expenses", "Belanja kartu kredit (Rp)", "number"],
  ["card_minimum", "Pembayaran minimum kartu (Rp)", "number"],
];
export function CompletionWizard({
  leadId,
  state,
  external,
  done,
  demo = false,
  onDemoSave,
}: {
  leadId: string;
  state: State;
  external: any;
  done: () => void;
  demo?: boolean;
  onDemoSave?: (action: string, data: any) => Promise<void>;
}) {
  const [data, setData] = useState<EnrichmentData>(() =>
      initialEnrichment(state),
    ),
    [version, setVersion] = useState(state.version),
    [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [dirty, setDirty] = useState(false),
    [owner, setOwner] = useState<"borrower" | "co_borrower">("borrower"),
    [month, setMonth] = useState(""),
    [correction, setCorrection] = useState({
      field: "",
      original: "",
      proposed: "",
      reason: "",
    });
  const writing = useRef(false),
    failed = useRef(false),
    changes = useRef(0);
  const summary = completeness(data);
  async function save(submit = false) {
    if (writing.current) return;
    writing.current = true;
    const savedRevision = changes.current;
    setBusy(true);
    try {
      const action = submit ? "enrichment-submit" : "enrichment-save";
      if (demo) await onDemoSave?.(action, { data });
      else {
        const result = await v4Request(leadId, {
          lead_id: leadId,
          expected: version,
          id: crypto.randomUUID(),
          action,
          data: { data },
        });
        setVersion(result.state.version);
      }
      setDirty(changes.current !== savedRevision);
      failed.current = false;
      setMessage(
        submit
          ? "Data diajukan untuk review. Informasi belum otomatis terverifikasi."
          : "Draf tersimpan. Anda dapat melanjutkan nanti.",
      );
      if (submit && changes.current === savedRevision) done();
    } catch (e) {
      failed.current = true;
      setMessage(String(e) + "  -  klik Simpan draf untuk mencoba kembali.");
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!dirty || busy || failed.current) return;
    const id = setTimeout(() => void save(), 1500);
    return () => clearTimeout(id);
  }, [data, dirty, busy]);
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    const link = (e: MouseEvent) => {
      if (
        (e.target as Element)?.closest("a[href]") &&
        !window.confirm("Perubahan belum tersimpan. Tinggalkan halaman ini?")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", handler);
    document.addEventListener("click", link, true);
    return () => {
      window.removeEventListener("beforeunload", handler);
      document.removeEventListener("click", link, true);
    };
  }, [dirty]);
  function change(next: EnrichmentData) {
    failed.current = false;
    changes.current++;
    setData(next);
    setDirty(true);
  }
  function person(owner: "borrower" | "co_borrower") {
    return (
      <div className="sp-grid">
        {owner === "co_borrower" && (
          <label>
            Nama pasangan
            <input
              value={data.co_borrower.name || ""}
              onChange={(e) =>
                change({
                  ...data,
                  co_borrower: { ...data.co_borrower, name: e.target.value },
                })
              }
            />
          </label>
        )}
        {fields.map(([key, label, type]) => (
          <label key={key}>
            {label}
            <input
              type={type || "text"}
              min={type === "number" ? 0 : undefined}
              value={(data[owner] as any)[key] ?? ""}
              onChange={(e) =>
                change({
                  ...data,
                  [owner]: {
                    ...data[owner],
                    [key]:
                      type === "number"
                        ? e.target.value === ""
                          ? null
                          : Number(e.target.value)
                        : e.target.value,
                  },
                })
              }
            />
          </label>
        ))}
        <label>
          Keteraturan bonus
          <select
            value={data[owner].bonus_pattern || ""}
            onChange={(e) =>
              change({
                ...data,
                [owner]: {
                  ...data[owner],
                  bonus_pattern: e.target.value as any,
                },
              })
            }
          >
            <option value="">Belum tersedia</option>
            <option value="regular">Teratur</option>
            <option value="irregular">Tidak teratur</option>
            <option value="none">Tidak ada bonus</option>
          </select>
        </label>
      </div>
    );
  }
  async function addFile(file: File) {
    if (!month) {
      setMessage("Pilih bulan cakupan terlebih dahulu");
      return;
    }
    setBusy(true);
    try {
      if (
        !["application/pdf", "image/png", "image/jpeg"].includes(file.type) ||
        !file.size ||
        file.size > 10 * 1024 * 1024
      )
        throw new Error("Gunakan PDF/JPG/PNG maksimal 10 MB");
      const path = demo
        ? "demo:statement-" + owner + "-" + month
        : (await upload(file, leadId, "bank-statement")).path;
      change({
        ...data,
        statements: [
          ...data.statements.filter(
            (d) => !(d.owner === owner && d.month === month),
          ),
          { owner, month, path },
        ],
      });
      setMessage(
        "Berkas diunggah; verifikasi pendapatan masih menunggu review.",
      );
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  const identity = external?.value || external || {};
  const ktp = identity.id_card_extract || {};
  return (
    <section className="v4-journey completion-wizard">
      <header className="v4-heading">
        <div>
          <span className="v2-kicker">PELENGKAPAN DATA SIAPKPR</span>
          <h2>Lengkapi data nasabah</h2>
          <p>
            Data sumber SkorPintar dipertahankan. Informasi yang Anda isi diberi
            label pernyataan nasabah sampai diverifikasi.
          </p>
        </div>
        <strong>{summary.percent}% lengkap</strong>
      </header>
      <nav className="v2-tabs" aria-label="Langkah pelengkapan data">
        {steps.map((label, i) => (
          <button
            key={label}
            className={i === step ? "selected" : ""}
            onClick={() => setStep(i)}
          >
            {i + 1}. {label}
          </button>
        ))}
      </nav>
      {message && <p role="status">{message}</p>}
      {step === 0 && (
        <>
          <div className="v4-card">
            <h3>Identitas dari SkorPintar</h3>
            {[
              ["Nama", identity.borrower_name],
              ["Telepon", identity.phone],
              [
                "Status BI",
                identity.borrower_bi_state?.status || identity.bi_check_status,
              ],
              ["Tanggal lahir", ktp.date_of_birth || ktp.tanggal_lahir],
              ["Alamat", ktp.address || ktp.alamat],
              [
                "Status perkawinan",
                ktp.marital_status || ktp.status_perkawinan,
              ],
            ].map(([label, value]) => (
              <p key={label}>
                {label}:{" "}
                <b>{typeof value === "string" ? value : "Belum tersedia"}</b>{" "}
                <small>· Sumber SkorPintar, baca saja</small>
              </p>
            ))}
            <details>
              <summary>Informasi KTP yang tersedia</summary>
              <dl>
                {Object.entries(ktp).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>
                      {typeof v === "object"
                        ? JSON.stringify(v)
                        : String(v ?? "Belum tersedia")}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          </div>
          <details>
            <summary>Ajukan koreksi identitas</summary>
            <p>
              Permintaan dicatat untuk petugas. Tidak mengubah data provider
              secara otomatis.
            </p>
            <div className="sp-grid">
              {[
                ["field", "Kolom"],
                ["original", "Nilai sumber"],
                ["proposed", "Usulan koreksi"],
                ["reason", "Alasan"],
              ].map(([k, l]) => (
                <label key={k}>
                  {l}
                  <input
                    value={(correction as any)[k]}
                    onChange={(e) =>
                      setCorrection({ ...correction, [k]: e.target.value })
                    }
                  />
                </label>
              ))}
            </div>
            <button
              className="btn btn-outline"
              disabled={busy || dirty}
              onClick={async () => {
                setBusy(true);
                try {
                  if (demo)
                    await onDemoSave?.("identity-correction", correction);
                  else {
                    const r = await v4Request(leadId, {
                      lead_id: leadId,
                      expected: version,
                      id: crypto.randomUUID(),
                      action: "identity-correction",
                      data: correction,
                    });
                    setVersion(r.state.version);
                  }
                  setMessage("Permintaan koreksi tercatat.");
                } catch (e) {
                  setMessage(String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Kirim permintaan koreksi
            </button>
          </details>
        </>
      )}
      {step === 1 && (
        <>
          <h3>Pekerjaan & penghasilan debitur</h3>
          {person("borrower")}
        </>
      )}
      {step === 2 && (
        <>
          <label>
            Jenis pengajuan
            <select
              value={data.application}
              onChange={(e) =>
                change({ ...data, application: e.target.value as any })
              }
            >
              <option value="individual">Individual</option>
              <option value="joint">Bersama pasangan</option>
            </select>
          </label>
          {data.application === "joint" ? (
            <>
              <p>
                Akses riwayat kredit pasangan memerlukan persetujuan yang masih
                berlaku. Dokumen persetujuan tersedia pada panel Dokumen &
                Pernyataan.
              </p>
              {person("co_borrower")}
            </>
          ) : (
            <p>Data pasangan tidak digabung ke pengajuan individual.</p>
          )}
        </>
      )}
      {step === 3 && (
        <>
          <h3>Enam bulan rekening koran & riwayat</h3>
          <div className="sp-grid">
            <label>
              Pemilik
              <select
                value={owner}
                onChange={(e) => setOwner(e.target.value as any)}
              >
                <option value="borrower">Debitur</option>
                {data.application === "joint" && (
                  <option value="co_borrower">Pasangan</option>
                )}
              </select>
            </label>
            <label>
              Bulan cakupan
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </label>
            <label>
              Unggah dokumen
              <input
                type="file"
                disabled={busy || !month}
                accept=".pdf,.png,.jpg,.jpeg"
                onChange={(e) => {
                  if (e.target.files?.[0]) void addFile(e.target.files[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          {data.statements.map((d) => (
            <p key={d.owner + d.month}>
              {d.owner === "borrower" ? "Debitur" : "Pasangan"} · {d.month} ·
              Menunggu verifikasi{" "}
              <button
                className="v2-link"
                onClick={() =>
                  change({
                    ...data,
                    statements: data.statements.filter((x) => x !== d),
                  })
                }
              >
                Lepas dari draf
              </button>
            </p>
          ))}
          <p>
            Masukkan angka dari dokumen yang ditinjau, dari bulan terlama.
            Kosong berarti belum tersedia, bukan nol.
          </p>
          {(["history", "savings", "bonuses"] as const).map((key) => (
            <fieldset key={key}>
              <legend>
                {
                  {
                    history: "Penghasilan",
                    savings: "Tabungan",
                    bonuses: "Bonus",
                  }[key]
                }{" "}
                per bulan (Rp)
              </legend>
              <div className="completion-months">
                {Array.from({ length: 6 }, (_, i) => (
                  <label key={i}>
                    Bulan {i + 1}
                    <input
                      type="number"
                      min={0}
                      value={data[owner][key]?.[i] ?? ""}
                      onChange={(e) => {
                        const values = Array.from(
                          { length: 6 },
                          (_, j) => data[owner][key]?.[j] ?? null,
                        );
                        values[i] =
                          e.target.value === "" ? null : Number(e.target.value);
                        change({
                          ...data,
                          [owner]: { ...data[owner], [key]: values },
                        });
                      }}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <details>
            <summary>
              Input perilaku pembayaran (opsional, berdasarkan bukti)
            </summary>
            <div className="sp-grid">
              {[
                ["debt_ontime", "Pembayaran utang tepat waktu"],
                ["debt_total", "Total pembayaran utang"],
                ["other_ontime", "Non-utang tepat waktu"],
                ["other_total", "Total pembayaran non-utang"],
                ["card_expenses", "Belanja harian kartu"],
                ["expenses", "Total belanja harian"],
                ["minimum_card", "Pembayaran minimum kartu"],
                ["card_total", "Total pembayaran kartu"],
              ].map(([key, label]) => (
                <label key={key}>
                  {label}
                  <input
                    type="number"
                    min={0}
                    value={data.payment_inputs[key] ?? ""}
                    onChange={(e) =>
                      change({
                        ...data,
                        payment_inputs: {
                          ...data.payment_inputs,
                          [key]:
                            e.target.value === ""
                              ? null
                              : Number(e.target.value),
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </details>
        </>
      )}
      {step === 4 && (
        <div className="sp-grid">
          {[
            ["project", "Proyek"],
            ["name", "Properti"],
            ["price", "Harga properti (Rp)", "number"],
            ["target", "Target DP (Rp)", "number"],
            ["timeframe", "Rencana waktu pembelian"],
            ["kpr", "Cicilan KPR usulan (Rp), bila tersedia", "number"],
          ].map(([key, label, type]) => (
            <label key={key}>
              {label}
              <input
                type={type || "text"}
                min={0}
                value={(data.property as any)[key] ?? ""}
                onChange={(e) =>
                  change({
                    ...data,
                    property: {
                      ...data.property,
                      [key]:
                        type === "number"
                          ? e.target.value === ""
                            ? null
                            : Number(e.target.value)
                          : e.target.value,
                    },
                  })
                }
              />
            </label>
          ))}
        </div>
      )}
      {step === 5 && (
        <>
          <h3>Review data & sumber</h3>
          <p>
            Identitas: SkorPintar, tidak diubah. Keuangan dan properti:
            pernyataan nasabah. Dokumen: {data.statements.length} cakupan bulan,
            menunggu verifikasi.
          </p>
          <div className="v4-kpis">
            <article>
              <small>Pengajuan</small>
              <strong>
                {data.application === "joint"
                  ? "Bersama pasangan"
                  : "Individual"}
              </strong>
            </article>
            <article>
              <small>Properti</small>
              <strong>{data.property.name || "Belum diisi"}</strong>
            </article>
            <article>
              <small>Kelengkapan onboarding</small>
              <strong>{summary.percent}%</strong>
            </article>
          </div>
          {summary.missing.length ? (
            <ul>
              {summary.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          ) : (
            <p>
              Kolom wajib lengkap. Verifikasi dokumen dan perhitungan RAC tetap
              proses terpisah.
            </p>
          )}
          <button
            className="btn btn-primary"
            disabled={busy || summary.missing.length > 0}
            onClick={() => save(true)}
          >
            Ajukan untuk review
          </button>
        </>
      )}
      <footer className="v2-button-row">
        <button
          className="btn btn-outline"
          disabled={busy || step === 0}
          onClick={() => setStep((i) => i - 1)}
        >
          Sebelumnya
        </button>
        {step < 5 && (
          <button
            className="btn btn-primary"
            onClick={() => setStep((i) => i + 1)}
          >
            Berikutnya
          </button>
        )}
        <button
          className="btn btn-outline"
          disabled={busy}
          onClick={() => save()}
        >
          Simpan draf
        </button>
        <button className="v2-link" disabled={busy || dirty} onClick={done}>
          Lanjutkan nanti
        </button>
        <small>
          {busy
            ? "Menyimpan…"
            : dirty
              ? "Perubahan belum tersimpan"
              : "Draf tersimpan / belum berubah"}
        </small>
      </footer>
    </section>
  );
}
