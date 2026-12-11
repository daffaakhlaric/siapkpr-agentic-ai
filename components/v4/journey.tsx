"use client";
import {eventName} from "./workspace-ui";
import {DebtSimulator} from "./debt-simulator";
import {SavingSimulator} from "./saving-simulator";
import { useEffect, useRef, useState } from "react";
import { LegacyHistory } from "./legacy-history";
import { supabase } from "@/lib/supabase";
import { api, upload } from "@/lib/v2/client";
import { OpenDocument } from "@/components/v2/common";
import {
  emptyState,
  transition,
  State,
  Program,
  totals,
  milestones,
  Payment,
} from "@/lib/v4/engine";
import { savingCalculation, SavingInput, targetDp } from "@/lib/v4/finance";
import { racWeights, slikDraft } from "@/lib/v4/rac";
import { RuleEditor, RacInputs } from "./rac-editor";
import { DbrForm } from "./dbr-form";
import { ProgressCharts } from "./charts";
import { rupiah } from "@/lib/utils";
export const sections = [
  ["overview", "Ringkasan"],
  ["profile", "Profil Finansial"],
  ["rac", "RAC Scoring"],
  ["saving", "Save to Own"],
  ["debt", "Debt Recovery"],
  ["dbr", "DBR Monitoring"],
  ["payments", "Pembayaran & Verifikasi"],
  ["milestones", "Milestone"],
  ["tasks", "Tugas & AI"],
  ["documents", "Dokumen"],
  ["history", "Aktivitas"],
  ["rules", "Aturan RAC"],
] as const;
type Field = [string, string, string?, string[]?];
function Form({
  fields,
  initial = {},
  onSubmit,
  label = "Simpan",
  busy = false,
  visible,
}: {
  visible?: (key:string, values:Record<string,any>)=>boolean;
  fields: Field[];
  initial?: Record<string, any>;
  onSubmit: (v: any) => void;
  label?: string;
  busy?: boolean;
}) {
  const [v, set] = useState<Record<string, any>>(initial);
  return (
    <form
      className="v4-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(v);
      }}
    >
      <div className="sp-grid">
        {fields.filter(([key])=>!visible||visible(key,v)).map(([key, name, type = "text", options]) => (
          <label key={key}>
            {name}
            {options ? (
              <select
                required
                value={v[key] ?? ""}
                onChange={(e) => set({ ...v, [key]: e.target.value })}
              >
                <option value="">Pilih…</option>
                {options.map((o) => (
                  <option key={o} value={o}>
                    {(
                      {
                        borrower: "Debitur",
                        co_borrower: "Pasangan",
                        property: "Harga properti",
                        plafond: "Plafond disetujui",
                        open: "Terbuka",
                        in_progress: "Dikerjakan",
                        completed: "Selesai",
                      } as Record<string, string>
                    )[o] || o}
                  </option>
                ))}
              </select>
            ) : type === "checkbox" ? (
              <input
                type="checkbox"
                checked={!!v[key]}
                onChange={(e) => set({ ...v, [key]: e.target.checked })}
              />
            ) : type === "textarea" ? (
              <textarea
                required
                rows={4}
                value={v[key] ?? ""}
                onChange={(e) => set({ ...v, [key]: e.target.value })}
              />
            ) : (
              <input
                required
                type={type}
                min={type === "number" ? 0 : undefined}
                step={type === "number" ? "any" : undefined}
                value={v[key] ?? ""}
                onChange={(e) =>
                  set({
                    ...v,
                    [key]:
                      type === "number"
                        ? e.target.value === ""
                          ? ""
                          : Number(e.target.value)
                        : e.target.value,
                  })
                }
              />
            )}
          </label>
        ))}
      </div>
      <button className="btn btn-primary" disabled={busy}>
        {label}
      </button>
    </form>
  );
}
import { v4Request } from "@/lib/v4/client";
export { v4Request };
const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
export function Journey({
  leadId,
  externalId,
  initial = "overview",
  demo = false,
  seed,
  embedded = false,
  onNavigate,
  onState,
  persistDemo = true,
  workspaceRole,
}: {
  workspaceRole?: string;
  leadId: string;
  externalId?: string | null;
  initial?: string;
  demo?: boolean;
  seed?: State;
  persistDemo?: boolean;
  embedded?: boolean;
  onNavigate?: (section: string) => void;
  onState?: (state: State) => void;
}) {
  const [s, set] = useState<State>(seed || emptyState()),
    [role, setRole] = useState(workspaceRole || (demo ? "organization_admin" : "")),
    [tab, setLocalTab] = useState(initial),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(!demo && !seed),
    [message, msg] = useState(""),
    [files, setFiles] = useState<{ name: string; path: string }[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [list, setList] = useState(true),
    [clock, setClock] = useState(today());
  const setTab = (value: string) => {
    setLocalTab(value);
    onNavigate?.(value);
  };
  useEffect(() => {
    setLocalTab(initial);
  }, [initial]);
  useEffect(() => { if (embedded && seed) set(seed); if(workspaceRole)setRole(workspaceRole); },[seed,embedded,workspaceRole]);
  const [obligationPrefill, setPrefill] = useState<any>({});
  const drawerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!selected) return;
    const previous = document.activeElement as HTMLElement | null;
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") setSelected(null);
      if (e.key === "Tab") {
        const els = drawerRef.current?.querySelectorAll<HTMLElement>(
          "button,a,input,select,textarea",
        );
        if (!els?.length) return;
        const first = els[0],
          last = els[els.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      previous?.focus();
    };
  }, [selected]);
  const retry = useRef<{ key: string; id: string } | null>(null);
  async function load() {
    setLoading(true);
    try {
      const r = await v4Request(leadId);
      const docs = await api({
        resource: "v2_documents",
        lead_id: leadId,
        limit: "100",
      });
      setFiles(
        (docs.rows || []).map((d: any) => ({ name: d.name, path: d.path })),
      );
      set(r.state);

      setRole(r.role);
      msg("");
    } catch (e) {
      msg(String(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (!demo && !(embedded && seed && workspaceRole)) void load();
    else if (persistDemo) {
      const stored = sessionStorage.getItem("siapkpr-v4-demo:" + leadId);
      if (stored)
        try {
          set(JSON.parse(stored));
        } catch {}
    }
  }, [leadId, demo]);
  async function act(action: string, data: any) {
    const confirmation: Record<string, string> = {
      activate:
        "Aktifkan ketentuan dan jadwal ini? Ketentuan aktif tidak dapat diedit langsung.",
      "payment-verify":
        "Konfirmasi: transfer sudah direkonsiliasi dan alokasi nominal telah diperiksa?",
      "creditor-confirm":
        "Konfirmasi: bukti resmi kreditur menyatakan fasilitas ini telah ditutup?",
      "rules-publish":
        "Terbitkan versi model yang telah ditinjau beserta review fairness-nya?",
    };
    if (confirmation[action] && !window.confirm(confirmation[action])) return;
    setBusy(true);
    msg("");
    try {
      const key = JSON.stringify({ action, data, version: s.version });
      if (retry.current?.key !== key)
        retry.current = { key, id: crypto.randomUUID() };
      const id = retry.current.id;
      const next = demo
        ? transition(
            s,
            { action, data },
            "Demo Finance",
            role,
            clock + "T05:00:00.000Z",
            id,
          )
        : (
            await v4Request(leadId, {
              lead_id: leadId,
              expected: s.version,
              id,
              action,
              data,
            })
          ).state;
      set(next);
      onState?.(next);
      if (demo && persistDemo)
        sessionStorage.setItem(
          "siapkpr-v4-demo:" + leadId,
          JSON.stringify(next),
        );
      retry.current = null;
      msg("Perubahan tersimpan.");
      // Agen pendamping: aktivasi program Save to Own lama atau pelunasan utang menyiapkan draf surat supaya admin tinggal memeriksa.
      if (!demo && action === "activate") {
        const prog = next.programs.find((p: { id: string; kind: string }) => p.id === data.program);
        if (prog && (prog.kind === "saving" || prog.kind === "debt")) {
          try {
            let st = (await v4Request(leadId, { lead_id: leadId, expected: next.version, id: crypto.randomUUID(), action: "declaration-auto-create", data: { type: prog.kind === "saving" ? "saving" : "recovery", program: prog.id, date: clock } })).state;
            const d = [...(st.declarations ?? [])].reverse().find((x) => x.program === prog.id && x.status === "draft");
            if (d) st = (await v4Request(leadId, { lead_id: leadId, expected: st.version, id: crypto.randomUUID(), action: "declaration-generate", data: { id: d.id } })).state;
            set(st);
            onState?.(st);
            msg("Program aktif. Draf surat siap diperiksa di Pernyataan & Persetujuan dan di Hari ini (Agen pendamping).");
          } catch (e2) {
            msg("Program aktif. Draf surat belum bisa disiapkan otomatis: " + (e2 instanceof Error ? e2.message : String(e2)));
          }
        }
      }
      return true;
    } catch (e) {
      msg(e instanceof Error ? e.message : "Gagal menyimpan");
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function addFile(file: File) {
    setBusy(true);
    try {
      if (
        !["application/pdf", "image/jpeg", "image/png"].includes(file.type) ||
        file.size > 10 * 1024 * 1024 ||
        !file.size
      )
        throw new Error("Gunakan PDF/JPG/PNG maksimum 10 MB");
      let path;
      if (demo) {
        path = "demo:" + crypto.randomUUID();
        const url = URL.createObjectURL(file);
        sessionStorage.setItem(path, url);
      } else path = (await upload(file, leadId, "v4-evidence")).path;
      setFiles((f) => [...f, { name: file.name, path }]);
      msg("Bukti tersedia. Pilih/salin referensinya ke formulir yang sesuai.");
    } catch (e) {
      msg(String(e));
    } finally {
      setBusy(false);
    }
  }
  const finance = ["organization_admin", "super_admin", "finance"].includes(
      role,
    ),
    admin = ["organization_admin", "super_admin"].includes(role),
    ms = milestones(s, clock),
    last = s.dbr_history.at(-1),
    score = s.scores.at(-1),
    modal = ms.find((m) => m.id === selected);
  const fileFields = files.map((f) => f.path);
  const documentPicker = (
    <div className="v4-upload">
      <label>
        Unggah bukti / rekening koran (PDF/JPG/PNG, maks. 10 MB)
        <input
          type="file"
          accept=".pdf,.jpg,.jpeg,.png"
          disabled={busy || role === "auditor"}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void addFile(f);
            e.target.value = "";
          }}
        />
      </label>
      {files.map((f) => (
        <div key={f.path}>
          <b>{f.name}</b>
          <code>{f.path}</code>
          <button
            className="v2-link"
            onClick={() => navigator.clipboard.writeText(f.path)}
          >
            Salin referensi
          </button>
          {!demo && <OpenDocument leadId={leadId} path={f.path} />}
        </div>
      ))}
    </div>
  );
  if (loading && !seed) return <div role="status" className="ws-notice">Memuat data program… <button className="btn btn-outline" onClick={load}>Coba lagi</button></div>;
  if (!demo && !role)
    return (
      <div role="alert">
        <p>{message || "Data belum dapat dimuat"}</p>
        <button className="btn btn-outline" onClick={load}>
          Coba lagi
        </button>
      </div>
    );
  const button = (
    label: string,
    action: string,
    data: any,
    disabled = false,
  ) => (
    <button
      className="btn btn-outline"
      disabled={busy || disabled || role === "auditor"}
      onClick={() => void act(action, data)}
    >
      {label}
    </button>
  );
  function timeline() {
    return (
      <>
        <header className="ds-section-heading"><div><h2>Milestone program</h2><p>Pantau jadwal dan pembayaran terverifikasi untuk setiap program nasabah.</p></div></header>
        <div className="ds-milestone-summary">
          <article><span>Tahapan selesai</span><strong>{ms.filter(m=>m.status==='completed').length} <small>/ {ms.length}</small></strong><progress aria-label="Tahapan selesai" max={ms.length||1} value={ms.filter(m=>m.status==='completed').length}/></article>
          <article><span>Perlu ditindaklanjuti</span><strong>{ms.filter(m=>m.status==='overdue').length}</strong><small>Jadwal melewati jatuh tempo</small></article>
          <article><span>Menunggu verifikasi</span><strong>{s.payments.filter(p=>p.status==='pending').length}</strong><small>Bukti belum menambah progres aktual</small></article>
        </div>
        <div className="v2-button-row">
          <button className="btn btn-outline" onClick={() => setList(!list)}>
            {list ? "Lihat timeline" : "Lihat daftar"}
          </button>
          {button("Perbarui status & tugas", "refresh", {})}
        </div>
        {(["saving", "debt"] as const).map((kind) => (
          <section className={"v4-track " + kind} key={kind}>
            <h3>
              {kind === "saving"
                ? "Save to Own — Tabungan DP"
                : "Debt Recovery — Pelunasan"}
            </h3>
            <div className={list ? "v4-milestone-list" : "v4-timeline"}>
              {ms
                .filter((m) => m.track === kind)
                .map((m) => (
                  <button
                    className={"v4-milestone " + m.status}
                    key={m.id}
                    onClick={() => setSelected(m.id)}
                  >
                    <span>
                      {m.status === "completed"
                        ? "✓"
                        : m.status === "overdue"
                          ? "!"
                          : m.status === "pending"
                            ? "▤"
                            : "○"}
                    </span>
                    <b>{m.title}</b>
                    <small>
                      {m.due} · {status(m.status)}
                    </small>
                    <small>
                      {rupiah(m.verified)} / {rupiah(m.scheduled)}
                    </small>
                  </button>
                ))}
            </div>
            {!ms.some((m) => m.track === kind) && (
              <p>Milestone muncul setelah program diaktifkan.</p>
            )}
          </section>
        ))}
      </>
    );
  }
  return (
    <div className="v4-journey">
      {!embedded && (
        <header className="v4-heading">
          <div>
            <span className="v2-kicker">
              {demo
                ? "DEMO SINTETIS • TANPA TRANSAKSI NYATA"
                : "SIAPKPR • CUSTOMER JOURNEY"}
            </span>
            <h2>Program & Kesiapan Nasabah</h2>
            <p>
              Tabungan DP, pemulihan utang, verifikasi dan tahapan dalam satu
              profil.
            </p>
          </div>
          {demo ? (
            <label>
              Tanggal simulasi
              <input
                type="date"
                value={clock}
                onChange={(e) => setClock(e.target.value)}
              />
            </label>
          ) : (
            <button className="btn btn-outline" disabled={busy} onClick={load}>
              Muat ulang
            </button>
          )}
        </header>
      )}
      {message && (
        <p className="v4-message" role="status">
          {message}
        </p>
      )}
      {!embedded && (
        <nav className="v2-tabs" aria-label="Modul perjalanan nasabah">
          {sections
            .filter(([k]) => k !== "rules" || admin)
            .map(([key, label]) => (
              <button
                key={key}
                className={tab === key ? "selected" : ""}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
        </nav>
      )}
      {tab === "overview" && (
        <>
          <div className="v4-kpis">
            {[
              [
                "Program aktif",
                s.programs.filter((p) => p.status === "active").length,
              ],
              [
                "Tabungan DP terverifikasi",
                rupiah(
                  s.programs
                    .filter((p) => p.kind === "saving")
                    .reduce(
                      (a, p) =>
                        a +
                        (p.status === "draft"
                          ? 0
                          : p.terms.calculation.initial) +
                        totals(s, p.id).saving,
                      0,
                    ),
                ),
              ],
              [
                "Pelunasan terverifikasi",
                rupiah(
                  s.programs
                    .filter((p) => p.kind === "debt")
                    .reduce((a, p) => a + totals(s, p.id).debt, 0),
                ),
              ],
              ["DBR saat ini", percent(last?.before)],
              ["DBR dengan KPR", percent(last?.with_kpr)],
              ["Proyeksi DBR", percent(last?.projected)],
              ["RAC", score?.score ?? "Belum lengkap"],
              [
                "Verifikasi tertunda",
                s.payments.filter((p) => p.status === "pending").length,
              ],
            ].map(([label, value]) => (
              <article key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
              </article>
            ))}
          </div>
          {timeline()}
          <ProgressCharts state={s} />
          <h3>Pembayaran terbaru</h3>
          <PaymentList s={s} />
          <h3>Rekomendasi tindakan</h3>
          {s.tasks
            .filter((t) => !["completed", "resolved"].includes(t.status))
            .slice(0, 6)
            .map((t) => (
              <p key={t.id}>• {t.title}</p>
            ))}
        </>
      )}
      {tab === "profile" && (
        <>
          {documentPicker}
          <h3>Profil individu — debitur dan pasangan terpisah</h3>
          <p>
            Pendapatan pasangan dihitung dalam DBR hanya setelah verifikasi.
            Riwayat diisi enam angka bulanan dipisahkan koma, dari bulan
            terlama.
          </p>
          <Form
            busy={busy}
            key={"profile" + s.version}
            fields={profileFields}
            initial={{
              owner: "borrower",
              additional: 0,
              expenses: 0,
              dependents: 0,
              card_expenses: 0,
              card_minimum: 0,
            }}
            onSubmit={(v) => {
              try {
                void act("profile-save", {
                  ...v,
                  history: numbers(v.history),
                  savings: numbers(v.savings),
                  bonuses: numbers(v.bonuses),
                  statements: String(v.statements)
                    .split("\n")
                    .map((x) => x.trim())
                    .filter(Boolean),
                });
              } catch (e) {
                msg(String(e));
              }
            }}
          />
          {s.profiles.map((p) => (
            <article className="v4-card" key={p.owner}>
              <h3>
                {p.owner === "borrower" ? "Debitur" : "Pasangan"} · {p.employer}
              </h3>
              <p>
                Pendapatan {rupiah(p.salary + p.additional)} ·{" "}
                {p.verified ? "Terverifikasi" : "Belum diverifikasi"} ·{" "}
                {p.statements.length}/6 rekening koran
              </p>
              <details>
                <summary>Tinjau data dan bukti pendapatan</summary>
                <p>
                  {p.employment} · {p.industry} · Masa kerja {p.tenure}
                </p>
                <p>Alamat kerja: {p.address}</p>
                <p>
                  Pendidikan: {p.education} · {p.marital} · Tanggungan{" "}
                  {p.dependents}
                </p>
                <p>
                  Gaji {rupiah(p.salary)} · Tambahan {rupiah(p.additional)} ·
                  Pengeluaran {rupiah(p.expenses)}
                </p>
                <p>
                  Keteraturan bonus:{" "}
                  {(
                    {
                      regular: "Teratur",
                      irregular: "Tidak teratur",
                      none: "Tidak ada bonus",
                    } as Record<string, string>
                  )[p.bonus_pattern || ""] || "Belum dicatat"}
                </p>
                <div className="v4-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Bulan</th>
                        <th>Penghasilan</th>
                        <th>Tabungan</th>
                        <th>Bonus</th>
                        <th>Bukti</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Array.from({ length: 6 }, (_, i) => (
                        <tr key={i}>
                          <td>{p.statement_months?.[i]?.month || i + 1}</td>
                          <td>
                            {p.history[i] === undefined
                              ? "Belum tersedia"
                              : rupiah(p.history[i])}
                          </td>
                          <td>
                            {p.savings[i] === undefined
                              ? "Belum tersedia"
                              : rupiah(p.savings[i])}
                          </td>
                          <td>
                            {p.bonuses[i] === undefined
                              ? "Belum tersedia"
                              : rupiah(p.bonuses[i])}
                          </td>
                          <td>
                            {p.statements[i] ? (
                              demo ? (
                                <a
                                  href="/demo/bukti-sintetis.pdf"
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Bukti sintetis
                                </a>
                              ) : (
                                <OpenDocument
                                  leadId={leadId}
                                  path={p.statements[i]}
                                />
                              )
                            ) : (
                              "Belum tersedia"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {p.payment_inputs && (
                  <dl>
                    {Object.entries(p.payment_inputs).map(([key, value]) => (
                      <div key={key}>
                        <dt>
                          {(
                            {
                              debt_ontime: "Pembayaran utang tepat waktu",
                              debt_total: "Total pembayaran utang",
                              other_ontime: "Non-utang tepat waktu",
                              other_total: "Total pembayaran non-utang",
                              card_expenses: "Belanja harian kartu",
                              expenses: "Total belanja harian",
                              minimum_card: "Pembayaran minimum kartu",
                              card_total: "Total pembayaran kartu",
                            } as Record<string, string>
                          )[key] || key}
                        </dt>
                        <dd>
                          {value === null
                            ? "Belum tersedia"
                            : value.toLocaleString("id-ID")}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </details>
              {button(
                "Verifikasi profil",
                "profile-verify",
                { owner: p.owner },
                !finance || p.verified,
              )}
            </article>
          ))}
        </>
      )}
      {tab === "saving" && (
        <>
          {documentPicker}
          <h3>Simulasi Save to Own</h3>
          <p>
            Khusus tabungan DP, durasi 6/12 bulan. Biaya flat 2% dihitung
            sekali; saldo awal hanya dihitung bila terverifikasi.
          </p>
          <SavingSimulator
            property={s.enrichment?.data.property}
            busy={busy}
            finance={finance}
            onSave={(v) => act("saving-save", v)}
          />
          <Programs
            s={s}
            kind="saving"
            finance={finance}
            button={button}
            onPayment={() => setTab("payments")}
          />
        </>
      )}
      {tab === "debt" && (
        <>
          {documentPicker}
          <details><summary>Sinkronkan fasilitas & verifikasi kewajiban</summary>
          <FacilityImport
            externalId={externalId}
            demo={demo}
            onSelect={(v) => {
              setObligationPrefill(v);
            }}
          />
          <ObligationEditor
            key={JSON.stringify(obligationPrefill)}
            initial={obligationPrefill}
            busy={busy}
            save={(v) => act("obligation-save", v)}
          />
          <h3>Kewajiban & verifikasi cicilan</h3>
          {s.obligations.map((o) => (
            <article className="v4-card" key={o.owner + o.id}>
              <b>
                {o.lender} · {o.owner} · Kol {o.kol}
              </b>
              <p>
                Saldo {rupiah(o.outstanding)} · cicilan{" "}
                {o.monthly === null ? "Belum tersedia" : rupiah(o.monthly)} ·{" "}
                {o.closed
                  ? "Ditutup dengan bukti"
                  : o.monthly_verified
                    ? "Cicilan terverifikasi"
                    : "Menunggu verifikasi"}
              </p>
              {button(
                "Verifikasi cicilan",
                "obligation-verify",
                { id: o.id, owner: o.owner },
                !finance || o.monthly_verified,
              )}
              {finance && !o.closed && (
                <Form
                  busy={busy}
                  fields={[
                    ["evidence", "Bukti penutupan kreditur"],
                    ["reference", "Nomor konfirmasi kreditur"],
                  ]}
                  label="Konfirmasi penutupan fasilitas"
                  onSubmit={(v) =>
                    act("creditor-confirm", { ...v, id: o.id, owner: o.owner })
                  }
                />
              )}
            </article>
          ))}
          </details>
          <DebtSimulator s={s} busy={busy} save={(v) => act("debt-save", v)} />
          <Programs
            s={s}
            kind="debt"
            finance={finance}
            button={button}
            onPayment={() => setTab("payments")}
          />
        </>
      )}
      {tab === "dbr" && (
        <>
          <h3>DBR berbasis cicilan bulanan</h3>
          <p>
            Kewajiban bersama memakai identitas gabungan yang sama untuk
            deduplikasi. KOL 5 memerlukan nominal cicilan terverifikasi. Pilihan
            pelunasan hanya memengaruhi proyeksi.
          </p>
          <div className="v2-button-row">
            {button(
              "Konfirmasi cakupan BI debitur",
              "coverage-confirm",
              { owner: "borrower", evidence: "BI sintetis lengkap" },
              !finance,
            )}
            {button(
              "Konfirmasi cakupan BI pasangan",
              "coverage-confirm",
              {
                owner: "co_borrower",
                evidence: "BI pasangan sintetis lengkap",
              },
              !finance,
            )}
          </div>
          <p>
            Cakupan debitur:{" "}
            {s.credit_coverage?.borrower
              ? "dikonfirmasi"
              : "belum dikonfirmasi"}{" "}
            � pasangan:{" "}
            {s.credit_coverage?.co_borrower
              ? "dikonfirmasi"
              : "belum dikonfirmasi"}
          </p>
          <DbrForm state={s} busy={busy} save={(v) => act("dbr-save", v)} />
          {last && (
            <>
              <div className="v4-kpis">
                {[
                  ["Sebelum KPR", last.before],
                  ["Dengan KPR", last.with_kpr],
                  ["Setelah rencana pelunasan", last.projected],
                ].map(([k, v]) => (
                  <article key={k}>
                    <small>{k}</small>
                    <strong>{percent(v)}</strong>
                    <progress max={100} value={v ?? 0} />
                  </article>
                ))}
              </div>
              {last.missing.map((m: string) => (
                <p key={m}>{m}</p>
              ))}
              <p>{last.assumption}</p>
            </>
          )}
          <h3>Riwayat DBR</h3>
          {s.dbr_history.map((h, i) => (
            <p key={i}>
              {h.at} · {percent(h.before)} → {percent(h.with_kpr)} → proyeksi{" "}
              {percent(h.projected)}
            </p>
          ))}
        </>
      )}
      {tab === "payments" && (
        <>
          {documentPicker}
          <h3>Update Pembayaran</h3>
          <PaymentForm s={s} busy={busy} save={(v) => act("payment-save", v)} />
          {s.payments.map((p) => (
            <article className="v4-card" key={p.id}>
              <h3>
                {p.reference} · {rupiah(p.amount)}
              </h3>
              <p>
                {p.date} · {p.bank} · {p.sender} · {status(p.status)}
              </p>
              {p.proof && demo && <DemoEvidence path={p.proof} />}
              {p.proof && !demo && (
                <OpenDocument leadId={leadId} path={p.proof} />
              )}
              <p>{p.notes}</p>
              {p.status === "draft" &&
                button("Ajukan verifikasi", "payment-submit", { id: p.id })}
              {p.status === "pending" && finance && (
                <>
                  <VerificationForm
                    p={p}
                    s={s}
                    busy={busy}
                    verify={(v) => act("payment-verify", { ...v, id: p.id })}
                  />
                  <Form
                    busy={busy}
                    fields={[["reason", "Alasan penolakan"]]}
                    label="Tolak pembayaran"
                    onSubmit={(v) => act("payment-reject", { ...v, id: p.id })}
                  />
                </>
              )}
              {p.status === "verified" && (
                <p>
                  DP {rupiah(p.allocation!.saving)} · fee{" "}
                  {rupiah(p.allocation!.fee)} · utang{" "}
                  {rupiah(p.allocation!.debt)} · belum dialokasikan{" "}
                  {rupiah(p.allocation!.unapplied)}
                  <br />
                  Rekonsiliasi {p.reconciliation} · {p.verified_at}
                </p>
              )}
              {p.reason && <p>{p.reason}</p>}
            </article>
          ))}
        </>
      )}
      {tab === "milestones" && timeline()}
      {tab === "tasks" && (
        <>
          <p>
            Agen berbasis aturan mendeteksi kekurangan data, keterlambatan,
            bukti pembayaran, dan kebutuhan konfirmasi kreditur. Tidak mengirim
            pesan atau melakukan transfer otomatis.
          </p>
          {button("Jalankan pemeriksaan agen", "refresh", {})}
          <Form
            busy={busy}
            fields={[
              ["title", "Tugas"],
              ["assignee", "Penanggung jawab"],
              ["due", "Tenggat", "date"],
            ]}
            onSubmit={(v) => act("task-create", v)}
          />
          {s.tasks.map((t) => (
            <article className="v4-card" key={t.id}>
              <h3>{t.title}</h3>
              <p>
                {t.due} · {status(t.status)}
              </p>
              <Form
                busy={busy}
                fields={[
                  ["assignee", "Penanggung jawab"],
                  [
                    "status",
                    "Status",
                    "text",
                    ["open", "in_progress", "completed"],
                  ],
                ]}
                initial={{ assignee: t.assignee, status: t.status }}
                onSubmit={(v) => act("task-update", { ...v, id: t.id })}
              />
            </article>
          ))}
        </>
      )}
      {tab === "rac" && (
        <>
          <div className="v4-kpis">
            <article>
              <small>RAC final</small>
              <strong>{score?.score ?? "Belum dapat diterbitkan"}</strong>
            </article>
            <article>
              <small>Cakupan bobot terhitung</small>
              <strong>{score?.coverage ?? 0}%</strong>
              <small>Kelengkapan input {score?.data_coverage ?? 0}%</small>
            </article>
            <article>
              <small>Versi model</small>
              <strong>
                {s.model_status === "published" ? "Diterbitkan" : "Draf"}
              </strong>
            </article>
          </div>
          <p>
            Isi input terstruktur dari data terverifikasi. Data kosong tidak
            menjadi nol. Formula SLIK tetap draf: {slikDraft.missing.join(", ")}
            .
          </p>
          <RacInputs
            state={s}
            busy={busy}
            save={(inputs, evidence) =>
              act("rac-calculate", { inputs, evidence })
            }
          />
          <div className="v4-kpis">
            {racWeights.map(([key, label, weight]) => {
              const d = score?.details.find((x: any) => x.key === key);
              return (
                <article key={key}>
                  <small>
                    {label} · {weight}%
                  </small>
                  <strong>{d?.score ?? "—"}</strong>
                  <progress max={100} value={d?.score ?? 0} />
                  <small>{d?.reason || "Belum dihitung"}</small>
                  <small>
                    Kontribusi {d?.contribution ?? "—"} ·{" "}
                    {d?.version || "4.0-draft"}
                  </small>
                </article>
              );
            })}
          </div>
          <h3>Riwayat snapshot</h3>
          {s.scores.map((x, i) => (
            <details key={i}>
              <summary>
                {x.calculated_at} · skor {x.score ?? "belum lengkap"} · cakupan{" "}
                {x.coverage}%
              </summary>
              <pre>{JSON.stringify(x, null, 2)}</pre>
            </details>
          ))}
        </>
      )}
      {tab === "rules" && admin && (
        <>
          <p>
            14 kriteria, bobot total 100%. Review formula dan fairness
            diperlukan. Versi terbit tersimpan dalam riwayat; mengedit membuat
            draf baru.
          </p>
          <RuleEditor
            key={s.version}
            rules={s.rules}
            busy={busy}
            save={(rules) => act("rules-save", { rules })}
          />
          {button("Terbitkan model setelah review", "rules-publish", {})}
          {button("Gunakan model organisasi terbit", "rules-load", {})}
          <p>SLIK: {slikDraft.formula}</p>
          <p>
            DTI share_denominator memerlukan pilihan eksplisit
            annual_debt_service; saving memerlukan msr_max/bsr_max;
            recent_credit memerlukan tiga parameter penalti/reward. Nilai tidak
            diisi otomatis.
          </p>
        </>
      )}
      {tab === "documents" && (
        <>
          {documentPicker}
          <p>
            Dokumen yang digunakan tersimpan privat dan hanya dibuka dengan
            tautan berumur terbatas.
          </p>
          {[
            ...new Set([
              ...s.profiles.flatMap((p) => p.statements),
              ...s.payments.map((p) => p.proof),
              ...s.obligations.flatMap((o) => [o.evidence, o.closure_evidence]),
            ]),
          ]
            .filter(Boolean)
            .map((path) => (
              <div className="v4-card" key={path}>
                <code>{path}</code>
                {!demo ? (
                  <OpenDocument leadId={leadId} path={path} />
                ) : (
                  <DemoEvidence path={path} />
                )}
              </div>
            ))}
        </>
      )}
      {tab === "history" && (
        <>
          <header className="ds-section-heading"><div><h2>Riwayat aktivitas</h2><p>Catatan perubahan, program, dan verifikasi nasabah.</p></div></header>
          {!s.events.length&&<p className="ws-empty">Belum ada aktivitas tercatat.</p>}
          {s.events
            .slice()
            .reverse()
            .map((e) => (
              <article className="ds-activity-row" key={e.id}><span className="ds-activity-dot"/><div><strong>{eventName(e.action)}</strong><small>{e.actor}</small></div><time dateTime={e.at}>{new Date(e.at).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short'})}</time></article>
            ))}
        </>
      )}
      {!demo && <LegacyHistory key={tab} leadId={leadId} section={tab} />}
      {modal && (
        <div className="v4-backdrop" onClick={() => setSelected(null)}>
          <section
            ref={drawerRef}
            className="v4-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Detail milestone"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              autoFocus
              className="btn btn-outline"
              onClick={() => setSelected(null)}
            >
              Tutup
            </button>
            <h2>{modal.title}</h2>
            <p>
              {status(modal.status)} · {modal.due}
            </p>
            <p>
              Jadwal {rupiah(modal.scheduled)}
              <br />
              Terverifikasi {rupiah(modal.verified)}
              <br />
              Sisa {rupiah(modal.outstanding)}
            </p>
            {modal.payments.map((p: Payment) => (
              <div key={p.id}>
                <p>
                  {p.reference} · {rupiah(p.amount)} · {status(p.status)}
                </p>
                {!demo && p.proof && (
                  <OpenDocument leadId={leadId} path={p.proof} />
                )}
              </div>
            ))}
            <button
              className="btn btn-primary"
              onClick={() => {
                setSelected(null);
                setTab("payments");
              }}
            >
              Update pembayaran
            </button>
            <h3>Dokumen pendukung program</h3>
            {(
              s.programs.find((p) => p.id === modal.program)?.terms
                .facilities || []
            ).map((f: any) => {
              const o = s.obligations.find(
                (o) => o.id === f.id && o.owner === f.owner,
              );
              return (
                <div key={f.owner + f.id}>
                  <p>{f.lender}</p>
                  {[f.quote, o?.closure_evidence]
                    .filter(Boolean)
                    .map((path: string) => (
                      <div key={path}>
                        {demo ? (
                          <DemoEvidence path={path} />
                        ) : (
                          <OpenDocument leadId={leadId} path={path} />
                        )}
                      </div>
                    ))}
                </div>
              );
            })}
            <h3>Aktivitas nasabah terbaru</h3>
            {s.events
              .slice(-5)
              .reverse()
              .map((e) => (
                <p key={e.id}>
                  {e.at} � {e.action}
                </p>
              ))}
          </section>
        </div>
      )}
    </div>
  );
  function setObligationPrefill(v: any) {
    setPrefill(v);
  }
}
// Field helpers keep financial values explicit; blank historical observations are never zero-filled.
function numbers(s: string) {
  const a = s.split(",").map((x) => x.trim());
  if (a.some((x) => !x || !Number.isFinite(Number(x))))
    throw new Error("Riwayat harus berupa angka dipisahkan koma");
  return a.map(Number);
}
const percent = (n: any) =>
  typeof n === "number" ? n.toFixed(1) + "%" : "Belum tersedia";
export function status(s: string) {
  return (
    (
      {
        draft: "Draf",
        active: "Aktif",
        completed: "Selesai",
        pending: "Menunggu verifikasi",
        verified: "Terverifikasi",
        reversed: "Dibatalkan",
        rejected: "Ditolak",
        overdue: "Terlambat",
        partial: "Sebagian selesai",
        due: "Jatuh tempo",
        upcoming: "Mendatang",
        blocked: "Menunggu prasyarat",
        open: "Terbuka",
        in_progress: "Dikerjakan",
        resolved: "Terselesaikan",
      } as Record<string, string>
    )[s] || s
  );
}
const profileFields: Field[] = [
  ["owner", "Pemilik profil", "text", ["borrower", "co_borrower"]],
  ["salary", "Gaji utama / bulan (Rp)", "number"],
  ["additional", "Pendapatan tambahan / bulan (Rp)", "number"],
  ["expenses", "Biaya hidup / bulan (Rp)", "number"],
  ["dependents", "Jumlah tanggungan", "number"],
  ["employer", "Perusahaan"],
  ["industry", "Industri"],
  ["address", "Alamat perusahaan"],
  ["tenure", "Masa kerja"],
  ["employment", "Status pekerjaan"],
  ["education", "Pendidikan"],
  ["marital", "Status perkawinan"],
  ["history", "Pendapatan 6 bulan, pisahkan koma"],
  ["savings", "Tabungan 6 bulan, pisahkan koma"],
  ["bonuses", "Bonus 6 bulan, pisahkan koma"],
  ["card_expenses", "Belanja kartu kredit (Rp)", "number"],
  ["card_minimum", "Pembayaran minimum kartu (Rp)", "number"],
  ["statements", "Referensi 6 rekening koran, satu per baris", "textarea"],
];
const racExample = {
  income_consistency: { history: [], bonus: "none" },
  saving: { history: [], monthly_rate: null, bonus_rate: null },
  dti: {
    monthly_short: null,
    monthly_income: null,
    annual_long: null,
    annual_base: null,
    annual_bonus: null,
  },
  payment: {
    debt_ontime: null,
    debt_total: null,
    other_ontime: null,
    other_total: null,
    card_expenses: null,
    expenses: null,
    minimum_card: null,
    card_total: null,
  },
  recent_credit: {
    unsecured: null,
    secured_rejected: null,
    secured_approved: null,
  },
};
function PaymentList({ s }: { s: State }) {
  return (
    <div className="v4-table">
      <table>
        <thead>
          <tr>
            <th>Tanggal</th>
            <th>Referensi</th>
            <th>Nominal</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {s.payments.slice(-8).map((p) => (
            <tr key={p.id}>
              <td>{p.date}</td>
              <td>{p.reference}</td>
              <td>{rupiah(p.amount)}</td>
              <td>{status(p.status)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!s.payments.length && <p>Belum ada pembayaran.</p>}
    </div>
  );
}
function SavingWizard({
  busy,
  finance,
  onSave,
}: {
  busy: boolean;
  finance: boolean;
  onSave: (v: any) => void;
}) {
  const [comparison, setComparison] = useState<any[]>([]),
    [input, setInput] = useState<any>(null),
    [error, setError] = useState("");
  return (
    <>
      <Form
        busy={busy}
        label="Bandingkan 6 & 12 bulan"
        visible={(key,v)=> !(['plafond','plafond_verified','plafond_evidence'].includes(key)&&v.fee_basis!=='plafond') && !(['initial_verified','initial_evidence'].includes(key)&&!Number(v.initial)) && !(key==='target'&&Number(v.dp_percent)>0)}
        initial={{
          fee_basis: "property",
          planned_monthly:0,
          dp_percent:0,
          target:0,
          initial: 0,
          initial_verified: false,
          plafond: 0,
          plafond_verified: false,
          start: today(),
          initial_evidence: "-",
          plafond_evidence: "-",
        }}
        fields={[
          ["property", "Properti"],
          ["price", "Harga properti (Rp)", "number"],
          ["planned_monthly", "Rencana kemampuan setoran bulanan (Rp; 0 bila belum diisi)", "number"],
          ["dp_percent", "Persentase DP (0 untuk memakai nominal)", "number"],
          ["target", "Target DP nominal (Rp)", "number"],
          ["initial", "Tabungan awal (Rp)", "number"],
          ["initial_verified", "Tabungan awal sudah diverifikasi", "checkbox"],
          [
            "initial_evidence",
            "Referensi bukti tabungan awal (- jika tidak ada)",
          ],
          [
            "fee_basis",
            "Dasar biaya platform",
            "text",
            ["property", "plafond"],
          ],
          ["plafond", "Plafond disetujui (Rp)", "number"],
          ["plafond_verified", "Plafond sudah diverifikasi bank", "checkbox"],
          ["plafond_evidence", "Bukti persetujuan plafond (- jika tidak ada)"],
          ["start", "Tanggal mulai / jatuh tempo pertama", "date"],
        ]}
        onSubmit={(v) => {
          try {
            if ((v.initial_verified || v.plafond_verified) && !finance)
              throw new Error("Verifikasi memerlukan Finance/Admin");
            const value = {
              ...v,
              target:Number(v.dp_percent)>0?targetDp(Number(v.price),Number(v.dp_percent)):v.target,
              initial_evidence:
                v.initial_evidence === "-" ? "" : v.initial_evidence,
              plafond_evidence:
                v.plafond_evidence === "-" ? "" : v.plafond_evidence,
            };
            setComparison(
              [6, 12].map((duration) => ({
                duration,
                ...savingCalculation({ ...value, duration } as SavingInput),
              })),
            );
            setInput(value);
            setError("");
          } catch (e) {
            setError(String(e));
          }
        }}
      />
      {error && <p role="alert">{error}</p>}
      <div className="v4-kpis">
        {comparison.map((c) => (
          <article key={c.duration}>
            <h3>{c.duration} bulan</h3>
            {Number(input?.planned_monthly)>0&&<p>{Number(input.planned_monthly)<Math.max(...c.schedule.map((r:any)=>r.total))?"Rencana setoran belum mencukupi jadwal ini.":"Rencana setoran mencukupi jadwal ini."}</p>}
            <strong>{rupiah(c.schedule[0].total)}/bulan</strong>
            <small>
              DP {rupiah(c.schedule[0].saving)} + fee{" "}
              {rupiah(c.schedule[0].fee)}
            </small>
            <small>
              Total fee flat {rupiah(c.fee)}; bulan akhir{" "}
              {rupiah(c.schedule.at(-1).total)}
            </small>
            <button
              disabled={busy}
              className="btn btn-primary"
              onClick={() => onSave({ ...input, duration: c.duration })}
            >
              Simpan simulasi {c.duration} bulan
            </button>
          </article>
        ))}
      </div>
    </>
  );
}
function Programs({
  s,
  kind,
  finance,
  button,
  onPayment,
}: {
  s: State;
  kind: string;
  finance: boolean;
  button: (
    label: string,
    action: string,
    data: any,
    disabled?: boolean,
  ) => React.ReactNode;
  onPayment: () => void;
}) {
  return (
    <>
      {s.programs
        .filter((p) => p.kind === kind)
        .map((p) => {
          const t = totals(s, p.id),
            target = p.schedule.reduce((a, r) => a + r.total, 0),
            verified = t.saving + t.fee + t.debt;
          return (
            <article className="v4-card" key={p.id}>
              <h3>
                {p.kind === "saving"
                  ? p.terms.property
                  : "Program Pemulihan Utang"}{" "}
                · {status(p.status)}
              </h3>
              <small>
                {p.id} · {p.version}
              </small>
              {p.kind === "saving" && (
                <div className="v4-kpis">
                  {[
                    ["Target DP", rupiah(p.terms.target)],
                    [
                      "Tabungan terverifikasi",
                      rupiah(
                        t.saving +
                          (p.status === "draft"
                            ? 0
                            : p.terms.calculation.initial),
                      ),
                    ],
                    [
                      "Sisa DP",
                      rupiah(
                        Math.max(
                          0,
                          p.terms.target -
                            t.saving -
                            (p.status === "draft"
                              ? 0
                              : p.terms.calculation.initial),
                        ),
                      ),
                    ],
                    ["Durasi", p.terms.duration + " bulan"],
                    ["Total fee platform", rupiah(p.terms.calculation.fee)],
                    ["Fee terverifikasi", rupiah(t.fee)],
                  ].map(([label, value]) => (
                    <article key={label}>
                      <small>{label}</small>
                      <strong>{value}</strong>
                    </article>
                  ))}
                </div>
              )}
              <small>
                Pemenuhan kewajiban terjadwal{" "}
                {target
                  ? Math.min(100, (verified / target) * 100).toFixed(1)
                  : 100}
                %
              </small>
              <progress
                aria-label="Pemenuhan kewajiban terjadwal"
                max={target || 1}
                value={verified}
              />
              <p>
                {rupiah(verified)} / {rupiah(target)} · Kredit belum
                dialokasikan {rupiah(t.unapplied)}
              </p>
              <p>
                Jatuh tempo berikutnya:{" "}
                {p.schedule.find((r) => {
                  const a = totals(s, p.id, r.month);
                  return a.saving + a.fee + a.debt < r.total;
                })?.due || "Semua kewajiban terjadwal terpenuhi"}
              </p>
              {p.kind === "debt" &&
                p.terms.facilities.map((f: any) => (
                  <p key={f.owner + f.id}>
                    {f.lender} · Quote {rupiah(f.settlement)} + biaya {rupiah(f.charges||0)} ·{" "}
                    {f.quote_verified
                      ? "Quote terverifikasi"
                      : "Quote belum diverifikasi"}{" "}
                    ·{" "}
                    {s.obligations.find(
                      (o) => o.id === f.id && o.owner === f.owner,
                    )?.closed
                      ? "Penutupan dikonfirmasi kreditur"
                      : "Penutupan belum dikonfirmasi"}
                  </p>
                ))}
              {p.status === "draft" && (
                <>
                  {p.kind === "debt" &&
                    button(
                      "Verifikasi quote kreditur",
                      "quote-verify",
                      { program: p.id },
                      !finance,
                    )}
                  {button(
                    "Aktifkan program & milestone",
                    "activate",
                    { program: p.id },
                    !finance,
                  )}
                </>
              )}
              <button
                className="btn btn-primary"
                onClick={onPayment}
                disabled={p.status !== "active"}
              >
                Update Pembayaran
              </button>
              <details>
                <summary>
                  {p.status === "draft"
                    ? "Pratinjau milestone simulasi"
                    : "Jadwal & ketentuan tersimpan"}
                </summary>
                {p.status === "draft" && (
                  <p>
                    Pratinjau dari simulasi tersimpan. Milestone operasional
                    berlaku setelah Finance/Admin mengaktifkan program.
                  </p>
                )}
                <div className="v4-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Periode</th>
                        <th>Tanggal</th>
                        <th>DP</th>
                        <th>Fee</th>
                        <th>Utang</th>
                        <th>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.schedule.map((r) => (
                        <tr key={r.month}>
                          <td>{r.month}</td>
                          <td>{r.due}</td>
                          <td>{rupiah(r.saving)}</td>
                          <td>{rupiah(r.fee)}</td>
                          <td>{rupiah(r.debt)}</td>
                          <td>{rupiah(r.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </article>
          );
        })}
    </>
  );
}
function ObligationEditor({
  initial,
  busy,
  save,
}: {
  initial: any;
  busy: boolean;
  save: (v: any) => void;
}) {
  return (
    <>
      <h3>Catat kewajiban bulanan dari fasilitas BI</h3>
      <Form
        key={JSON.stringify(initial)}
        busy={busy}
        initial={{
          owner: "borrower",
          kol: 1,
          active: true,
          joint_key: "-",
          ...initial,
        }}
        fields={[
          ["id", "ID fasilitas"],
          ["owner", "Pemilik", "text", ["borrower", "co_borrower"]],
          ["lender", "Kreditur"],
          ["kol", "KOL", "number"],
          ["outstanding", "Outstanding (Rp)", "number"],
          ["monthly", "Kewajiban bulanan terkonfirmasi (Rp)", "number"],
          ["active", "Masih menjadi kewajiban aktif", "checkbox"],
          ["joint_key", "ID gabungan jika utang bersama (- bila tidak ada)"],
          ["evidence", "Referensi bukti cicilan bulanan"],
        ]}
        onSubmit={(v) =>
          save({
            ...v,
            joint_key: v.joint_key === "-" ? "" : v.joint_key,
            source: "SkorPintar / ditinjau petugas",
            monthly_verified: false,
            closed: false,
            closure_evidence: "",
          })
        }
      />
    </>
  );
}
function FacilityImport({
  externalId,
  demo,
  onSelect,
}: {
  externalId?: string | null;
  demo: boolean;
  onSelect: (v: any) => void;
}) {
  const [rows, setRows] = useState<any[]>([]),
    [error, setError] = useState(""),
    [owner, setOwner] = useState("borrower");
  return (
    <>
      <label>
        Pemilik fasilitas
        <select
          value={owner}
          onChange={(e) => {
            setOwner(e.target.value);
            setRows([]);
          }}
        >
          <option value="borrower">Debitur</option>
          <option value="co_borrower">Pasangan</option>
        </select>
      </label>
      <button
        className="btn btn-outline"
        disabled={!demo && !externalId}
        onClick={async () => {
          try {
            setError("");
            if (demo) {
              setRows([
                {
                  credit_id: "demo-kol1",
                  organisasi: "Kreditur Demo",
                  kolektabilitas: 1,
                  baki_debit: 3000000,
                  estimasi_cicilan: 500000,
                },
                {
                  credit_id: "demo-kol5",
                  organisasi: "Kreditur Demo KOL5",
                  kolektabilitas: 5,
                  baki_debit: 6000000,
                  estimasi_cicilan: 200000,
                },
              ]);
              return;
            }
            const r = await api({
              resource: "provider-lead-detail",
              external_id: externalId!,
              subject_type: owner,
            });
            setRows(r.credits.credits);
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        Ambil fasilitas dari BI
      </button>
      {error && <p role="alert">{error}</p>}
      {rows.map((r, i) => (
        <button
          key={r.credit_id || i}
          className="v4-facility-pick"
          onClick={() =>
            onSelect({
              id: String(r.credit_id),
              owner,
              lender: r.organisasi,
              kol: Number(String(r.kolektabilitas).replace(/^kol\s*/i, "")),
              outstanding: Number(r.baki_debit),
              monthly:
                r.estimasi_cicilan == null ? "" : Number(r.estimasi_cicilan),
            })
          }
        >
          {r.organisasi} · Kol {r.kolektabilitas} · {r.credit_id}
        </button>
      ))}
    </>
  );
}
function DebtWizard({
  s,
  busy,
  save,
}: {
  s: State;
  busy: boolean;
  save: (v: any) => void;
}) {
  const [chosen, setChosen] = useState<
    Record<string, { settlement: number; quote: string; target: string;quote_date?:string;quote_expires?:string;charges?:number }>
  >({});
  return (
    <>
      <h3>Rencana pelunasan KOL 1 / KOL 5</h3><p>Pembayaran awal harus dicatat melalui Update Pembayaran dan diverifikasi Finance setelah aktivasi; tidak mengurangi saldo hanya dari input simulasi.</p>
      {s.obligations
        .filter((o) => !o.closed && [1, 5].includes(o.kol))
        .map((o) => {
          const key = o.owner + ":" + o.id;
          return (
            <div className="v4-card" key={key}>
              <label>
                <input
                  type="checkbox"
                  checked={!!chosen[key]}
                  onChange={(e) => {
                    const v = { ...chosen };
                    if (e.target.checked)
                      v[key] = { settlement: 0, quote: "", target: today() };
                    else delete v[key];
                    setChosen(v);
                  }}
                />
                {o.lender} · {o.owner}
              </label>
              {chosen[key] && (
                <div className="sp-grid">
                  <label>
                    Nominal quote pelunasan (Rp)
                    <input
                      type="number"
                      value={chosen[key].settlement}
                      onChange={(e) =>
                        setChosen({
                          ...chosen,
                          [key]: {
                            ...chosen[key],
                            settlement: Number(e.target.value),
                          },
                        })
                      }
                    />
                  </label>
                  <label>
                    Referensi dokumen quote
                    <input
                      value={chosen[key].quote}
                      onChange={(e) =>
                        setChosen({
                          ...chosen,
                          [key]: { ...chosen[key], quote: e.target.value },
                        })
                      }
                    />
                  </label>
                  {(['quote_date','quote_expires'] as const).map(key=><label key={key}>{key==='quote_date'?'Tanggal quote':'Quote berlaku sampai'}<input type="date" value={chosen[o.owner+':'+o.id]?.[key]||''} onChange={e=>setChosen({...chosen,[o.owner+':'+o.id]:{...chosen[o.owner+':'+o.id],[key]:e.target.value||undefined}})}/></label>)}
                  <label>Biaya tambahan dalam bukti quote (Rp)<input type="number" min={0} value={chosen[key].charges??0} onChange={e=>setChosen({...chosen,[key]:{...chosen[key],charges:Number(e.target.value)}})}/></label>
                  <label>
                    Target pelunasan
                    <input
                      type="date"
                      value={chosen[key].target}
                      onChange={(e) =>
                        setChosen({
                          ...chosen,
                          [key]: { ...chosen[key], target: e.target.value },
                        })
                      }
                    />
                  </label>
                </div>
              )}
            </div>
          );
        })}
      <Form
        busy={busy}
        initial={{ duration: 6, start: today(), planned_monthly:0 }}
        fields={[
          ["planned_monthly", "Rencana pembayaran bulanan (Rp; 0 bila belum diisi)", "number"],
          ["duration", "Jumlah bulan cicilan recovery", "number"],
          ["start", "Jatuh tempo pertama", "date"],
        ]}
        label="Simpan simulasi recovery"
        onSubmit={(v) =>
          save({
            ...v,
            facilities: s.obligations
              .filter((o) => chosen[o.owner + ":" + o.id])
              .map((o) => ({
                id: o.id,
                owner: o.owner,
                ...chosen[o.owner + ":" + o.id],
              })),
          })
        }
      />
    </>
  );
}
function PaymentForm({
  s,
  busy,
  save,
}: {
  s: State;
  busy: boolean;
  save: (v: any) => void;
}) {
  return (
    <Form
      busy={busy}
      fields={[
        [
          "program",
          "Program aktif",
          "text",
          s.programs.filter((p) => p.status === "active").map((p) => p.id),
        ],
        ["month", "Nomor periode pada jadwal", "number"],
        ["date", "Tanggal bayar", "date"],
        ["amount", "Nominal transfer (Rp)", "number"],
        [
          "method",
          "Metode pembayaran",
          "text",
          ["Transfer bank", "Setoran bank"],
        ],
        ["bank", "Bank pengirim"],
        ["sender", "Nama rekening pengirim"],
        ["reference", "Referensi transaksi unik"],
        ["proof", "Referensi bukti transfer"],
        ["notes", "Catatan"],
      ]}
      initial={{ date: today(), month: 1, notes: "-" }}
      label="Simpan draf pembayaran"
      onSubmit={save}
    />
  );
}
function VerificationForm({
  p,
  s,
  busy,
  verify,
}: {
  p: Payment;
  s: State;
  busy: boolean;
  verify: (v: any) => void;
}) {
  const row = s.programs
      .find((x) => x.id === p.program)!
      .schedule.find((x) => x.month === p.month)!,
    t = totals(s, p.program, p.month);
  let available = p.amount;
  const allocation = { saving: 0, fee: 0, debt: 0, unapplied: 0 };
  for (const k of ["saving", "fee", "debt"] as const) {
    allocation[k] = Math.min(available, row[k] - t[k]);
    available -= allocation[k];
  }
  allocation.unapplied = available;
  return (
    <Form
      busy={busy}
      initial={allocation}
      fields={[
        ["reconciliation", "Referensi rekonsiliasi bank"],
        ["saving", "Alokasi tabungan DP (Rp)", "number"],
        ["fee", "Alokasi biaya platform (Rp)", "number"],
        ["debt", "Alokasi pelunasan (Rp)", "number"],
        ["unapplied", "Kredit belum dialokasikan (Rp)", "number"],
      ]}
      label="Verifikasi setelah rekonsiliasi"
      onSubmit={({ reconciliation, ...allocation }) =>
        verify({ reconciliation, allocation })
      }
    />
  );
}

function DemoEvidence({ path }: { path: string }) {
  return (
    <a
      className="v2-link"
      href={
        typeof window !== "undefined"
          ? sessionStorage.getItem(path) || "/demo/bukti-sintetis.pdf"
          : "/demo/bukti-sintetis.pdf"
      }
      target="_blank"
      rel="noreferrer"
    >
      Buka bukti sintetis
    </a>
  );
}
