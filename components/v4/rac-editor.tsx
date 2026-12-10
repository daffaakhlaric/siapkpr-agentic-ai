"use client";
import { useState } from "react";
import { Rule, racWeights, sensitive, slikDraft, categoryKeys } from "@/lib/v4/rac";
import { State } from "@/lib/v4/engine";
export function RuleEditor({
  rules,
  busy,
  save,
}: {
  rules: Rule[];
  busy: boolean;
  save: (rules: Rule[]) => void;
}) {
  const [draft, set] = useState(rules),
    [index, select] = useState(0);
  const r = draft[index];
  const patch = (values: Partial<Rule>) =>
    set(draft.map((r, i) => (i === index ? { ...r, ...values } : r)));
  return (
    <section className="v4-card">
      <h3>Editor aturan RAC</h3>
      <p>
        Total bobot: {draft.reduce((s, r) => s + r.weight, 0)}%. Aturan yang
        dikecualikan tetap ditampilkan; skor tidak dinormalisasi ulang secara
        diam-diam.
      </p>
      {categoryKeys.has(r.key)&&<button type="button" className="btn btn-outline" onClick={()=>patch({formula:'v44-category',version:'4.4-category',ranges:[],reviewed:false,fairness_reviewed:false})}>Gunakan pemetaan kategori V4.4 (perlu review)</button>}
      {r.formula==='v44-category'&&<p>Jarak manual 120 menit tetap belum berskor. Gunakan konfigurasi distance_120 bila batas telah disetujui. Usia mengikuti dokumen INDICATOR. Bobot tidak berubah.</p>}
      <div className="sp-grid">
        <label>
          Kriteria
          <select
            value={index}
            onChange={(e) => select(Number(e.target.value))}
          >
            {racWeights.map(([key, label], i) => (
              <option key={key} value={i}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Bobot (%)
          <input
            type="number"
            min={0}
            max={100}
            step="0.1"
            value={r.weight}
            onChange={(e) => patch({ weight: Number(e.target.value) })}
          />
        </label>
        {[
          ["source", "Sumber data"],
          ["formula", "Nama formula / referensi spesifikasi"],
          ["version", "Versi formula"],
          ["effective", "Tanggal efektif"],
        ].map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              type={key === "effective" ? "date" : "text"}
              value={String(r[key as keyof Rule])}
              onChange={(e) => patch({ [key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="v2-button-row">
        {[
          ["enabled", "Aktif"],
          ["mandatory", "Data wajib"],
          ["reviewed", "Formula telah ditinjau"],
          ["fairness_reviewed", "Review legal & fairness selesai"],
        ].map(([key, label]) => (
          <label key={key}>
            <input
              type="checkbox"
              checked={!!r[key as keyof Rule]}
              onChange={(e) => patch({ [key]: e.target.checked })}
            />
            {label}
          </label>
        ))}
      </div>
      {sensitive.has(r.key) && (
        <p>
          Kriteria ini memerlukan review fairness sebelum digunakan. Tidak untuk
          keputusan persetujuan/penolakan otomatis.
        </p>
      )}
      {r.key === "slik" ? (
        <p>SLIK tetap draf: {slikDraft.missing.join("; ")}.</p>
      ) : (
        <>
          <h4>Rentang skor yang disepakati</h4>
          {r.ranges.map((range, i) => (
            <div className="sp-grid" key={i}>
              {(["min", "max", "score"] as const).map((key) => (
                <label key={key}>
                  {key === "min"
                    ? "Batas bawah"
                    : key === "max"
                      ? "Batas atas"
                      : "Skor 0–100"}
                  <input
                    type="number"
                    value={range[key]}
                    onChange={(e) =>
                      patch({
                        ranges: r.ranges.map((v, j) =>
                          j === i ? { ...v, [key]: Number(e.target.value) } : v,
                        ),
                      })
                    }
                  />
                </label>
              ))}
              <button
                className="v2-link"
                onClick={() =>
                  patch({ ranges: r.ranges.filter((_, j) => j !== i) })
                }
              >
                Hapus rentang
              </button>
            </div>
          ))}
          <button
            className="btn btn-outline"
            onClick={() =>
              patch({ ranges: [...r.ranges, { min: 0, max: 0, score: 0 }] })
            }
          >
            Tambah rentang untuk ditinjau
          </button>
          <p>
            Kosongkan rentang untuk memakai formula matematis bawaan yang sesuai
            kriteria.
          </p>
          <div className="sp-grid">
            {r.key === "dti" && (
              <label>
                Penyebut porsi utang jangka pendek
                <select
                  value={r.config.share_denominator || ""}
                  onChange={(e) =>
                    patch({
                      config: {
                        ...r.config,
                        share_denominator: e.target.value,
                      },
                    })
                  }
                >
                  <option value="">Belum disepakati</option>
                  <option value="annual_debt_service">
                    Cicilan jangka pendek tahunan + cicilan jangka panjang
                    tahunan
                  </option>
                </select>
              </label>
            )}
            {(r.key === "saving"
              ? ["msr_max", "bsr_max"]
              : r.key === "recent_credit"
                ? ["unsecured_penalty", "rejection_penalty", "approval_reward"]
                : []
            ).map((key) => (
              <label key={key}>
                {key}
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={r.config[key] ?? ""}
                  onChange={(e) => {
                    const config = { ...r.config };
                    if (e.target.value === "") delete config[key];
                    else config[key] = Number(e.target.value);
                    patch({ config });
                  }}
                />
              </label>
            ))}
          </div>
        </>
      )}
      <button
        className="btn btn-primary"
        disabled={busy}
        onClick={() => save(draft)}
      >
        Simpan versi draf
      </button>
    </section>
  );
}
const fields: Record<string, [string, string, boolean?][]> = {
  income_consistency: [["history", "Pendapatan 6 bulan (koma)", true]],
  saving: [
    ["history", "Tabungan 6 bulan (koma)", true],
    ["monthly_rate", "Rasio tabungan bulanan (desimal)"],
    ["bonus_rate", "Rasio tabungan bonus (desimal)"],
  ],
  dti: [
    ["monthly_short", "Cicilan jangka pendek per bulan"],
    ["monthly_income", "Pendapatan per bulan"],
    ["annual_long", "Cicilan jangka panjang per tahun"],
    ["annual_base", "Pendapatan pokok tahunan"],
    ["annual_bonus", "Bonus tahunan"],
  ],
  payment: [
    ["debt_ontime", "Jumlah pembayaran utang tepat waktu"],
    ["debt_total", "Seluruh pembayaran utang"],
    ["other_ontime", "Pembayaran non-utang tepat waktu"],
    ["other_total", "Seluruh pembayaran non-utang"],
    ["card_expenses", "Belanja harian dengan kartu kredit"],
    ["expenses", "Seluruh belanja harian"],
    ["minimum_card", "Pembayaran minimum kartu kredit"],
    ["card_total", "Seluruh pembayaran kartu kredit"],
  ],
  recent_credit: [
    ["unsecured", "Pengajuan tanpa agunan 12 bulan terakhir"],
    ["secured_rejected", "Pengajuan beragunan ditolak"],
    ["secured_approved", "Pengajuan beragunan disetujui"],
  ],
};
export function RacInputs({
  state,
  busy,
  save,
}: {
  state: State;
  busy: boolean;
  save: (inputs: any, evidence: string) => void;
}) {
  const [input, set] = useState<Record<string, any>>({}),
    [evidence, setEvidence] = useState("");
  function prefill() {
    const p = state.profiles.find((p) => p.owner === "borrower" && p.verified);
    if (p)
      set({
        ...input,
        income_consistency: {
          ...input.income_consistency,
          history: p.history.join(","),
        },
        saving: { ...input.saving, history: p.savings.join(",") },
      });
  }
  function submit() {
    const parsed: Record<string, any> = {};
    for (const [key, value] of Object.entries(input)) {
      if (value && typeof value === "object") {
        parsed[key] = { ...value };
        if ("history" in value) {
          const parts = String(value.history).split(",");
          parsed[key].history = parts.every(
            (v) => v.trim() !== "" && Number.isFinite(Number(v)),
          )
            ? parts.map(Number)
            : [];
        }
      } else parsed[key] = value;
    }
    save(parsed, evidence);
  }
  return (
    <section className="v4-card">
      <h3>Input penilaian per kriteria</h3>
      <button className="btn btn-outline" onClick={prefill}>
        Isi riwayat dari profil terverifikasi
      </button>
      <p>
        Biarkan kosong bila belum tersedia. Angka 0 hanya digunakan bila sumber
        menyatakan nol. Rasio memakai desimal, misalnya 0,20 ditulis 0.20.
      </p>
      {racWeights.map(([key, label]) => (
        <details key={key}>
          <summary>{label}</summary>
          {key === "slik" ? (
            <p>
              Data BI menjadi referensi; perhitungan numerik menunggu definisi
              formula.
            </p>
          ) : fields[key] ? (
            <div className="sp-grid">
              {fields[key].map(([field, label, array]) => (
                <label key={field}>
                  {label}
                  <input
                    type={array ? "text" : "number"}
                    min={0}
                    step="any"
                    value={input[key]?.[field] ?? ""}
                    onChange={(e) =>
                      set({
                        ...input,
                        [key]: {
                          ...input[key],
                          [field]:
                            e.target.value === ""
                              ? undefined
                              : array
                                ? e.target.value
                                : Number(e.target.value),
                        },
                      })
                    }
                  />
                </label>
              ))}
              {key === "income_consistency" && (
                <label>
                  Keteraturan bonus
                  <select
                    value={input[key]?.bonus || ""}
                    onChange={(e) =>
                      set({
                        ...input,
                        [key]: { ...input[key], bonus: e.target.value },
                      })
                    }
                  >
                    <option value="">Belum tersedia</option>
                    <option value="regular">Teratur</option>
                    <option value="irregular">Tidak teratur</option>
                    <option value="none">Tidak ada bonus</option>
                  </select>
                </label>
              )}
            </div>
          ) : (
            <label>
              Nilai sumber sesuai rentang model
              <input
                type="number"
                value={input[key] ?? ""}
                onChange={(e) =>
                  set({
                    ...input,
                    [key]:
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value),
                  })
                }
              />
            </label>
          )}
        </details>
      ))}
      <label>
        Sumber / referensi data
        <input value={evidence} onChange={(e) => setEvidence(e.target.value)} />
      </label>
      <button
        className="btn btn-primary"
        disabled={busy || !evidence.trim()}
        onClick={submit}
      >
        Hitung & simpan snapshot
      </button>
    </section>
  );
}
