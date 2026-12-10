"use client";
import { useState } from "react";
import { api } from "@/lib/v2/client";
import { rupiah } from "@/lib/utils";
const resources: Record<string, string[]> = {
  saving: ["saving_plans", "saving_transactions", "saving_milestones"],
  debt: ["debt_recovery_plans", "debt_payments"],
  profile: ["lead_profiles"],
  rac: ["scoring_results"],
};
const labels: Record<string, string> = {
  saving_plans: "Rencana tabungan sebelumnya",
  saving_transactions: "Transaksi tabungan sebelumnya",
  saving_milestones: "Milestone sebelumnya",
  debt_recovery_plans: "Rencana utang sebelumnya",
  debt_payments: "Pembayaran utang sebelumnya",
  lead_profiles: "Profil sebelumnya",
  scoring_results: "Hasil scoring sebelumnya",
};
export function LegacyHistory({
  leadId,
  section,
}: {
  leadId: string;
  section: string;
}) {
  const [rows, setRows] = useState<any[] | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  if (!resources[section]) return null;
  async function load() {
    setBusy(true);
    try {
      const all = await Promise.all(
        resources[section].map(async (resource) => ({
          resource,
          ...(await api({ resource, lead_id: leadId, limit: "100" })),
        })),
      );
      setRows(
        all.flatMap((r) =>
          r.rows.map((row: any) => ({ ...row, resource: r.resource })),
        ),
      );
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="v4-card">
      <summary>Riwayat sebelum V4</summary>
      <p>
        Ketentuan historis tidak dihitung ulang atau digabung ke saldo V4.
        Pembentukan program baru menggunakan alur V4.
      </p>
      <button className="btn btn-outline" disabled={busy} onClick={load}>
        {busy ? "Memuat…" : "Muat riwayat sebelumnya"}
      </button>
      {error && <p role="alert">{error}</p>}
      {rows?.map((r) => (
        <article className="v4-card" key={r.id}>
          <b>{labels[r.resource]}</b>
          <p>
            {new Date(r.created_at).toLocaleDateString("id-ID")} · {r.status}
          </p>
          {Object.entries({
            Properti: r.data?.property,
            Kreditur: r.data?.lender,
            "Target DP": r.data?.target,
            "Nominal transaksi": r.data?.amount,
            "Saldo utang": r.data?.balance,
            Penghasilan: r.data?.income,
            "Skor internal": r.data?.score,
            "Versi scoring": r.data?.version_name,
          })
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => (
              <p key={k}>
                {k}:{" "}
                {typeof v === "number" && k !== "Skor internal"
                  ? rupiah(v)
                  : String(v)}
              </p>
            ))}
        </article>
      ))}
      {rows?.length === 0 && <p>Belum ada catatan sebelum V4.</p>}
    </details>
  );
}
