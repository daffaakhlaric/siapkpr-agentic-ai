"use client";
import { useState } from "react";
import { State } from "@/lib/v4/engine";
import { rupiah } from "@/lib/utils";
export function DbrForm({
  state,
  busy,
  save,
}: {
  state: State;
  busy: boolean;
  save: (v: any) => void;
}) {
  const prior = state.dbr_history.at(-1)?.input;
  const [joint, setJoint] = useState(prior?.joint || false),
    [kpr, setKpr] = useState<number | "">(prior?.kpr ?? ""),
    [threshold, setThreshold] = useState<number | "">(prior?.threshold ?? ""),
    [settle, setSettle] = useState<string[]>(prior?.settle || []);
  return (
    <form
      className="v4-form"
      onSubmit={(e) => {
        e.preventDefault();
        save({
          joint,
          kpr,
          threshold: threshold === "" ? null : threshold,
          settle,
        });
      }}
    >
      <div className="sp-grid">
        <label>
          <input
            type="checkbox"
            checked={joint}
            onChange={(e) => setJoint(e.target.checked)}
          />
          Pengajuan bersama debitur dan pasangan
        </label>
        <label>
          Cicilan KPR usulan (Rp)
          <input
            required
            type="number"
            min={0}
            step={1}
            value={kpr}
            onChange={(e) =>
              setKpr(e.target.value === "" ? "" : Number(e.target.value))
            }
          />
        </label>
        <label>
          Ambang referensi internal (%) — opsional
          <input
            type="number"
            min={0}
            max={100}
            step="0.1"
            value={threshold}
            onChange={(e) =>
              setThreshold(e.target.value === "" ? "" : Number(e.target.value))
            }
          />
        </label>
      </div>
      <div className="v4-kpis">
        {(["borrower", "co_borrower"] as const).map((owner) => {
          const p = state.profiles.find((p) => p.owner === owner);
          return (
            <article key={owner}>
              <small>
                {owner === "borrower"
                  ? "Pendapatan debitur"
                  : "Pendapatan pasangan"}
              </small>
              <strong>
                {p ? rupiah(p.salary + p.additional) : "Belum tersedia"}
              </strong>
              <small>
                {p?.verified ? "Terverifikasi" : "Belum diverifikasi"}
                {owner === "co_borrower" && !joint ? " · tidak digabung" : ""}
              </small>
            </article>
          );
        })}
      </div>
      <h4>Fasilitas dan skenario pelunasan</h4>
      <div className="v4-table">
        <table>
          <thead>
            <tr>
              <th>Proyeksi lunas</th>
              <th>Kreditur / pemilik</th>
              <th>KOL</th>
              <th>Cicilan bulanan</th>
              <th>Verifikasi</th>
              <th>ID gabungan</th>
            </tr>
          </thead>
          <tbody>
            {state.obligations
              .filter((o) => joint || o.owner === "borrower")
              .map((o) => {
                const id = o.joint_key || o.id;
                return (
                  <tr key={o.owner + o.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={"Proyeksi lunas " + o.lender}
                        disabled={o.closed || !o.active}
                        checked={settle.includes(id)}
                        onChange={(e) =>
                          setSettle(
                            e.target.checked
                              ? [...new Set([...settle, id])]
                              : settle.filter((v) => v !== id),
                          )
                        }
                      />
                    </td>
                    <td>
                      {o.lender}
                      <br />
                      {o.owner === "borrower" ? "Debitur" : "Pasangan"}
                    </td>
                    <td>{o.kol}</td>
                    <td>
                      {o.monthly === null
                        ? "Belum tersedia"
                        : rupiah(o.monthly)}
                    </td>
                    <td>
                      {o.closed
                        ? "Ditutup kreditur"
                        : o.monthly_verified
                          ? "Terverifikasi"
                          : "Belum diverifikasi"}
                    </td>
                    <td>{o.joint_key || "—"}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
        {!state.obligations.length && (
          <p>
            Belum ada kewajiban tercatat. Ambil fasilitas BI melalui Debt
            Recovery sebelum menyatakan cakupan kredit lengkap.
          </p>
        )}
      </div>
      <p>Ambang adalah referensi internal, bukan jaminan persetujuan KPR.</p>
      <button className="btn btn-primary" disabled={busy}>
        Simpan snapshot DBR
      </button>
    </form>
  );
}
