"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Save, Check } from "lucide-react";
import { api, useRows } from "@/lib/v2/client";
import type { Criterion } from "@/lib/v2/contracts";
import { scoreRac } from "@/lib/v2/calculations";
import { Title, Status, Feedback, useAction, Empty } from "./common";
export function ScoringAdmin() {
  const q = useRows("scoring_versions"),
    template = useQuery({
      queryKey: ["v2", "rac-template"],
      queryFn: () => api({ resource: "rac-template" }),
    }),
    a = useAction();
  const [criteria, setCriteria] = useState<Criterion[]>([]),
    [name, setName] = useState("RAC draft"),
    [selected, setSelected] = useState(0),
    [simulation, setSimulation] = useState(""),
    [simResult, setSimResult] = useState<ReturnType<typeof scoreRac> | null>(
      null,
    );
  const c = criteria[selected];
  function patch(values: Partial<Criterion>) {
    setCriteria((rows) =>
      rows.map((v, i) => (i === selected ? { ...v, ...values } : v)),
    );
  }
  return (
    <>
      <Title
        title="RAC Scoring"
        description="Versi, bobot, dan aturan penilaian internal yang dapat ditinjau."
      >
        <button
          className="btn btn-primary"
          disabled={!template.data}
          onClick={() => {
            setCriteria(
              template.data.criteria.map((c: Criterion) => ({
                ...c,
                review_approved: false,
              })),
            );
            setName("RAC " + new Date().toLocaleDateString("id-ID"));
          }}
        >
          <Plus size={15} />
          Draft dari RAC.xlsx
        </button>
      </Title>
      <Feedback a={a} />
      <div className="v2-notice">
        Rumus yang belum tersedia tetap tidak aktif. Skor total tidak
        diterbitkan jika cakupan bobot belum 100%. Kriteria demografis dan proxy
        memerlukan review kepatuhan; hasil bukan keputusan persetujuan kredit.
      </div>
      {criteria.length > 0 && (
        <section className="v2-panel v2-pad">
          <div className="v2-section-head">
            <label>
              Nama versi
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <b>
              Total bobot{" "}
              {(criteria.reduce((s, c) => s + c.weight, 0) * 100).toFixed(1)}%
            </b>
          </div>
          <div className="v2-scoring-editor">
            <div>
              {criteria.map((c, i) => (
                <button
                  key={c.key}
                  className={selected === i ? "selected" : ""}
                  onClick={() => setSelected(i)}
                >
                  <span>{c.name}</span>
                  <b>{(c.weight * 100).toFixed(1)}%</b>
                </button>
              ))}
            </div>
            {c && (
              <div>
                <h3>{c.name}</h3>
                <p className="v2-small">Sumber: {c.source}</p>
                <div className="v2-form-grid">
                  <label>
                    Bobot (%)
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={c.weight * 100}
                      onChange={(e) =>
                        patch({ weight: Number(e.target.value) / 100 })
                      }
                    />
                  </label>
                  <label className="v2-check">
                    <input
                      type="checkbox"
                      checked={c.enabled}
                      onChange={(e) => patch({ enabled: e.target.checked })}
                    />
                    Aktifkan kriteria
                  </label>
                </div>
                {c.requires_review && (
                  <label className="v2-check">
                    <input
                      type="checkbox"
                      checked={c.review_approved}
                      onChange={(e) =>
                        patch({ review_approved: e.target.checked })
                      }
                    />
                    Review kepatuhan/fairness telah disetujui administrator
                  </label>
                )}
                <div className="v2-source-bands">
                  {Object.entries(c.bands || {}).map(([score, label]) => (
                    <p key={score}>
                      <b>{score}</b> {String(label ?? "Belum ditentukan")}
                    </p>
                  ))}
                </div>
                <h4>Aturan yang dikonfirmasi</h4>
                {c.rules.map((r, i) => (
                  <div className="v2-rule-row" key={i}>
                    <select
                      aria-label="Operator"
                      value={r.operator}
                      onChange={(e) =>
                        patch({
                          rules: c.rules.map((v, j) =>
                            j === i
                              ? {
                                  ...v,
                                  operator: e.target.value as typeof r.operator,
                                }
                              : v,
                          ),
                        })
                      }
                    >
                      {["eq", "lt", "lte", "gt", "gte", "between"].map((op) => (
                        <option key={op}>{op}</option>
                      ))}
                    </select>
                    <input
                      aria-label="Nilai ambang"
                      value={r.value}
                      onChange={(e) =>
                        patch({
                          rules: c.rules.map((v, j) =>
                            j === i
                              ? {
                                  ...v,
                                  value:
                                    r.operator === "eq"
                                      ? e.target.value
                                      : Number(e.target.value),
                                }
                              : v,
                          ),
                        })
                      }
                    />
                    {r.operator === "between" && (
                      <input
                        aria-label="Batas atas"
                        type="number"
                        value={r.max ?? ""}
                        onChange={(e) =>
                          patch({
                            rules: c.rules.map((v, j) =>
                              j === i
                                ? { ...v, max: Number(e.target.value) }
                                : v,
                            ),
                          })
                        }
                      />
                    )}
                    <input
                      aria-label="Skor aturan"
                      type="number"
                      min="0"
                      max="100"
                      value={r.score}
                      onChange={(e) =>
                        patch({
                          rules: c.rules.map((v, j) =>
                            j === i
                              ? { ...v, score: Number(e.target.value) }
                              : v,
                          ),
                        })
                      }
                    />
                    <button
                      onClick={() =>
                        patch({ rules: c.rules.filter((_, j) => i !== j) })
                      }
                    >
                      Hapus
                    </button>
                  </div>
                ))}
                <button
                  className="v2-link"
                  onClick={() =>
                    patch({
                      rules: [
                        ...c.rules,
                        { operator: "eq", value: "", score: 100 },
                      ],
                    })
                  }
                >
                  <Plus size={14} />
                  Tambah aturan
                </button>
              </div>
            )}
          </div>
          <div className="v2-button-row">
            <button
              className="btn btn-primary"
              disabled={a.busy}
              onClick={() =>
                a.run(
                  () =>
                    api(
                      { action: "scoring-save", name, criteria, bands: [] },
                      "POST",
                    ),
                  "Versi draft disimpan.",
                )
              }
            >
              <Save size={15} />
              Simpan versi draft
            </button>
            <span className="v2-small">
              Versi yang dipublikasikan tidak dapat ditimpa; buat versi baru
              untuk perubahan.
            </span>
          </div>
          <details>
            <summary>Simulasi sebelum publikasi</summary>
            <textarea
              aria-label="Input simulasi"
              placeholder={'{"age":30}'}
              value={simulation}
              onChange={(e) => setSimulation(e.target.value)}
            />
            <button
              className="btn btn-outline"
              onClick={() => {
                try {
                  setSimResult(scoreRac(criteria, JSON.parse(simulation)));
                } catch {
                  a.setError("Input simulasi harus JSON key/nilai yang valid.");
                }
              }}
            >
              Hitung simulasi
            </button>
            {simResult && (
              <p>
                Skor {simResult.score ?? "belum lengkap"} · kontribusi tersedia{" "}
                {simResult.partial_score} · cakupan {simResult.coverage}%
              </p>
            )}
          </details>
        </section>
      )}
      <section className="v2-panel v2-pad">
        <h3>Riwayat versi</h3>
        {q.data?.rows.map((v) => (
          <div className="v2-record" key={v.id}>
            <div>
              <strong>{v.name}</strong>
              <small>{new Date(v.created_at).toLocaleString("id-ID")}</small>
            </div>
            <Status value={v.status} />
            <button
              className="v2-link"
              onClick={() => {
                setCriteria(v.criteria);
                setName(v.name + " — revisi");
              }}
            >
              Salin ke draft
            </button>
            {v.status === "draft" && (
              <button
                className="btn btn-outline"
                disabled={a.busy}
                onClick={() =>
                  a.run(
                    () =>
                      api(
                        { action: "scoring-publish", version_id: v.id },
                        "POST",
                      ),
                    "Versi dipublikasikan.",
                  )
                }
              >
                <Check size={14} />
                Publikasikan
              </button>
            )}
          </div>
        ))}
        {!q.data?.rows.length && (
          <Empty text="Belum ada model scoring. Mulai dari referensi RAC." />
        )}
      </section>
    </>
  );
}
export function LeadScoring({ leadId }: { leadId: string }) {
  const q = useRows("scoring_results", leadId),
    versions = useRows("scoring_versions"),
    a = useAction(),
    [inputs, setInputs] = useState<Record<string, string>>({}),
    [evidence, setEvidence] = useState("");
  const version = versions.data?.rows.find((v) => v.status === "published");
  return (
    <>
      <div className="v2-section-head">
        <h2>RAC nasabah</h2>
        <Status value={version ? "published" : "incomplete"} />
      </div>
      <Feedback a={a} />
      {version ? (
        <section className="v2-panel v2-pad">
          <h3>{version.name}</h3>
          <div className="v2-form-grid">
            {version.criteria
              .filter((c: Criterion) => c.enabled)
              .map((c: Criterion) => (
                <label key={c.key}>
                  {c.name}
                  <input
                    value={inputs[c.key] || ""}
                    onChange={(e) =>
                      setInputs((p) => ({ ...p, [c.key]: e.target.value }))
                    }
                  />
                  <small>Kosong berarti data belum tersedia</small>
                </label>
              ))}
          </div>
          <label>
            Catatan bukti dan review
            <input
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
            />
          </label>
          <button
            className="btn btn-primary"
            disabled={a.busy || evidence.length < 5}
            onClick={() =>
              a.run(
                () =>
                  api(
                    {
                      action: "score",
                      lead_id: leadId,
                      inputs: Object.fromEntries(
                        Object.entries(inputs)
                          .filter(([, v]) => v !== "")
                          .map(([k, v]) => {
                            const c = version.criteria.find(
                              (c: Criterion) => c.key === k,
                            );
                            return [
                              k,
                              c.rules.some((r: any) => r.operator !== "eq")
                                ? Number(v)
                                : v,
                            ];
                          }),
                      ),
                      evidence_note: evidence,
                    },
                    "POST",
                  ),
                "Hasil penilaian tersimpan.",
              )
            }
          >
            Hitung ulang RAC
          </button>
        </section>
      ) : (
        <div className="v2-notice">
          Publikasikan aturan yang telah ditinjau melalui RAC Scoring terlebih
          dahulu.
        </div>
      )}
      {q.data?.rows.map((r) => (
        <section className="v2-panel v2-pad" key={r.id}>
          <div className="v2-section-head">
            <h3>{r.data.version_name}</h3>
            <Status value={r.status} />
          </div>
          <div className="v2-metrics">
            <div>
              <span>Skor total</span>
              <b>{r.data.score ?? "Belum lengkap"}</b>
            </div>
            <div>
              <span>Cakupan data & aturan</span>
              <b>{r.data.coverage}%</b>
            </div>
            <div>
              <span>Kontribusi yang tersedia</span>
              <b>{r.data.partial_score}</b>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Kriteria</th>
                <th>Skor</th>
                <th>Bobot</th>
                <th>Kontribusi</th>
                <th>Penjelasan</th>
              </tr>
            </thead>
            <tbody>
              {r.data.breakdown.map((d: any) => (
                <tr key={d.key}>
                  <td>{d.key}</td>
                  <td>{d.score ?? "—"}</td>
                  <td>{d.weight * 100}%</td>
                  <td>{d.contribution ?? "—"}</td>
                  <td>{d.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="v2-small">{r.data.evidence_note}</p>
        </section>
      ))}
    </>
  );
}
