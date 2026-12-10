"use client";
import { useEffect, useState } from "react";
import { savingPreview, targetDp } from "@/lib/v4/finance";
import { jakartaDate } from "@/lib/v4/birth-date";
import { rupiah } from "@/lib/utils";
export function SavingSimulator({
  busy,
  finance,
  onSave,
  property,
}: {
  property?: { name?: string; price?: number | null; target?: number | null };
  busy: boolean;
  finance: boolean;
  onSave: (v: any) => Promise<boolean | void>;
}) {
  const [v, set] = useState<any>({
      property: property?.name || "",
      price: property?.price ?? "",
      target: property?.target ?? "",
      dp_percent: "",
      target_mode: property?.target != null ? "nominal" : "percent",
      planned_monthly: "",
      duration: 6,
      mode: "target",
      initial: 0,
      initial_verified: false,
      initial_evidence: "",
      fee_basis: "property",
      plafond: "",
      plafond_verified: false,
      plafond_evidence: "",
      start: jakartaDate(),
    }),
    [result, setResult] = useState<ReturnType<typeof savingPreview> | null>(
      null,
    ),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const patch = (k: string, value: any) => {
    set({ ...v, [k]: value });
    setResult(null);
    setSaved(false);
    setError("");
  };
  const field = (key: string, label: string, type = "number") => (
    <label key={key}>
      {label}
      <input
        type={type}
        min={type === "number" ? 0 : undefined}
        step={
          type === "number" ? (key === "dp_percent" ? ".01" : 1) : undefined
        }
        value={v[key]}
        onChange={(e) =>
          patch(
            key,
            type === "number" && e.target.value !== ""
              ? Number(e.target.value)
              : e.target.value,
          )
        }
      />
    </label>
  );
  function calculate() {
    try {
      if (v.price === "") throw Error("Harga properti wajib diisi");
      if (
        (v.target_mode === "percent" && v.dp_percent === "") ||
        (v.target_mode === "nominal" && v.target === "")
      )
        throw Error("Target DP wajib diisi");
      if ((v.initial_verified || v.plafond_verified) && !finance)
        throw Error("Verifikasi memerlukan Finance/Admin");
      const target =
        v.target_mode === "percent"
          ? targetDp(v.price, v.dp_percent)
          : v.target;
      setResult(
        savingPreview({
          ...v,
          initial:v.initial===""?0:v.initial,
          property: v.property.trim() || "Rencana properti nasabah",
          target,
          planned_monthly:
            v.planned_monthly === "" ? undefined : v.planned_monthly,
          plafond: v.fee_basis === "property" ? 0 : v.plafond,
        }),
      );
      setError("");
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : "Input simulasi tidak valid");
    }
  }
  useEffect(() => { calculate(); }, [v, finance]);
  return (
    <section className="ws-panel" aria-label="Form Save to Own">
      <div className="ws-program-grid">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            calculate();
          }}
        >
          <fieldset disabled={busy}>
            <div className="ws-fields">
              <label>
                Mode perhitungan
                <select
                  value={v.mode}
                  onChange={(e) => patch("mode", e.target.value)}
                >
                  <option value="target">Berdasarkan target DP</option>
                  <option value="monthly">Berdasarkan setoran bulanan</option>
                </select>
              </label>
              {field("price", "Harga Properti (Rp)")}
              <label>
                Target DP
                <select
                  value={v.target_mode}
                  onChange={(e) => patch("target_mode", e.target.value)}
                >
                  <option value="percent">Persentase (%)</option>
                  <option value="nominal">Nominal (Rp)</option>
                </select>
              </label>
              {v.target_mode === "percent"
                ? field("dp_percent", "Target DP (%)")
                : field("target", "Target DP (Rp)")}
              {v.mode === "monthly" && field("planned_monthly", "Cicilan / Setoran Per Bulan (Rp)")}
              <label>
                Program
                <select
                  value={v.duration}
                  onChange={(e) => patch("duration", Number(e.target.value))}
                >
                  <option value={6}>6 bulan</option>
                  <option value={12}>12 bulan</option>
                </select>
              </label>
              {field("initial", "Tabungan Awal (Rp), opsional")}
              <label>
                Dasar Platform Fee
                <select
                  value={v.fee_basis}
                  onChange={(e) => patch("fee_basis", e.target.value)}
                >
                  <option value="property">Harga Properti</option>
                  <option
                    value="plafond"
                    disabled={
                      !v.plafond_verified || !v.plafond || !v.plafond_evidence
                    }
                  >
                    Plafon Disetujui
                  </option>
                </select>
              </label>
              {field("start", "Jatuh tempo pertama", "date")}
            </div>
            <details>
              <summary>Bukti saldo awal / persetujuan plafon</summary>
              {field("plafond", "Plafon disetujui (Rp)")}
              {field("plafond_evidence", "Referensi persetujuan bank", "text")}
              <label>
                <input
                  type="checkbox"
                  disabled={!finance}
                  checked={v.plafond_verified}
                  onChange={(e) => patch("plafond_verified", e.target.checked)}
                />
                Plafon dan bukti sudah diperiksa Finance/Admin
              </label>
              {field(
                "initial_evidence",
                "Referensi bukti tabungan awal",
                "text",
              )}
              <label>
                <input
                  type="checkbox"
                  disabled={!finance}
                  checked={v.initial_verified}
                  onChange={(e) => patch("initial_verified", e.target.checked)}
                />
                Tabungan awal sudah diverifikasi
              </label>
            </details>
            <p>
              Tabungan awal belum terverifikasi tidak mengurangi kewajiban DP.
              Fee flat 2%, terpisah dari tabungan nasabah.
            </p>
            <p className="ws-muted">Hasil diperbarui otomatis saat input berubah.</p>
          </fieldset>
        </form>
        <aside className="ws-panel">
          <h3>Hasil simulasi</h3>
          {error && (
            <p className="v2-error" role="alert">
              {error}
            </p>
          )}
          {!result ? (
            <p>
              Isi harga properti dan target DP untuk melihat hasil otomatis. Tidak ada
              data keuangan yang diasumsikan.
            </p>
          ) : (
            <>
              <dl className="ws-summary-list">
                {[
                  ["Harga Properti", v.price],
                  ["Target DP", result.goal],
                  ["Total Platform Fee", result.calculation.fee],
                  [
                    "Tabungan DP bulan pertama",
                    result.calculation.schedule[0].saving,
                  ],
                  [
                    "Alokasi Fee bulan pertama",
                    result.calculation.schedule[0].fee,
                  ],
                  [
                    "Total Setoran bulan pertama",
                    result.calculation.schedule[0].total,
                  ],
                  ["Akumulasi DP rencana", result.accumulated],
                  ["Sisa Target DP", result.remainingGoal],
                  [
                    "DP yang perlu disetor sesuai jadwal",
                    result.calculation.remaining,
                  ],
                ].map(([k, n]) => (
                  <div key={k as string}>
                    <dt>{k}</dt>
                    <dd>{rupiah(n as number)}</dd>
                  </div>
                ))}
              </dl>
              <p>
                Ini proyeksi. Progress aktual hanya berubah melalui pembayaran
                terverifikasi.
              </p>
              <button
                className="btn btn-primary"
                disabled={busy || saved}
                onClick={async () => {
                  try {
                    const ok = await onSave(result.input);
                    if (ok !== false) setSaved(true);
                  } catch {
                    setError(
                      "Gagal menyimpan. Input tetap tersedia; silakan coba lagi.",
                    );
                  }
                }}
              >
                {saved ? "Simulasi tersimpan" : "Simpan Simulasi"}
              </button>
              <p>
                Aktifkan Program tersedia pada simulasi tersimpan setelah
                persetujuan yang diperlukan.
              </p>
            </>
          )}
        </aside>
      </div>
      {result && (
        <div className="v4-table">
          <table>
            <thead>
              <tr>
                <th>Bulan</th>
                <th>Jatuh tempo</th>
                <th>DP</th>
                <th>Fee</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {result.calculation.schedule.map((r) => (
                <tr key={r.month}>
                  <td>{r.month}</td>
                  <td>{r.due}</td>
                  <td>{rupiah(r.saving)}</td>
                  <td>{rupiah(r.fee)}</td>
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
