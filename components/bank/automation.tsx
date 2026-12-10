"use client";
// Pusat otomasi admin SiapKPR (mockup "Admin: Pusat otomasi (baru)"). Semua angka dari log agen.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { isInternal } from "@/lib/v2/portal";
import { agentApi, openAttachment } from "@/lib/v4/agent/client";
import type { automationView } from "@/lib/v4/agent/automation-view";
import { correctionReasons } from "@/lib/v4/agent/corrections";
import { needsApproval, ruleLabels, type Playbook, type Rule } from "@/lib/v4/agent/playbooks";
import type { Settings } from "@/lib/v4/agent/types";
import { supabase } from "@/lib/supabase";
import { Flow, PlaybookEditor } from "./playbook-editor";
import { Badge, Button, Card, Empty, Field, Input, Notice, QueryState, Select, Sheet, Skeleton, TextLink, fmtNum, fmtWhen } from "./ui";

type QueueItem = { id: string; lead_id: string | null; name: string; label: string; title: string; trigger: string; body: string | null; recipient: "customer" | "admin"; created_at: string; package: boolean };
export type AutomationData = { agentReady: true; migrated: boolean; canEdit: boolean; settings: Settings; queue: QueueItem[] } & ReturnType<typeof automationView>;
type Send = (target: "agent" | "automation", body: Record<string, unknown>) => Promise<string | null>;

async function call(path: string, init: RequestInit = {}) {
  const { data } = await supabase!.auth.getSession();
  const response = await fetch(path, { ...init, cache: "no-store", headers: { Authorization: `Bearer ${data.session?.access_token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) } });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error || "Permintaan gagal.");
  return response;
}

async function openPackage(leadId: string) {
  const tab = window.open("", "_blank");
  const url = URL.createObjectURL(await (await call(`/api/automation?resource=package&lead_id=${leadId}`)).blob());
  if (tab) tab.location.href = url;
}

function Proposal({ a, send, canEdit }: { a: QueueItem; send: Send; canEdit: boolean }) {
  const [mode, setMode] = useState<"edit" | "reject" | null>(null),
    [body, setBody] = useState(a.body ?? ""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false);
  const run = async (input: Record<string, unknown>) => {
    setBusy(true);
    if (!(await send("agent", { ...input, id: a.id }))) setMode(null);
    setBusy(false);
  };
  const message = a.recipient === "customer";
  return (
    <li className="bk-auto-item">
      <div className="head">
        <span className="who">
          <Badge tone="blue">{a.label}</Badge>
          {a.lead_id ? <TextLink href={`/leads/${a.lead_id}?tab=percakapan`}>{a.name}</TextLink> : <b>{a.name}</b>}
          <span className="bk-sub">{fmtWhen(a.created_at)}</span>
        </span>
        {canEdit && (
          <span className="buttons">
            <Button size="sm" variant="secondary" disabled={busy} aria-expanded={mode === "reject"} onClick={() => setMode(mode === "reject" ? null : "reject")}>Tolak</Button>
            {message && <Button size="sm" variant="secondary" disabled={busy} aria-expanded={mode === "edit"} onClick={() => setMode(mode === "edit" ? null : "edit")}>Ubah</Button>}
            <Button size="sm" disabled={busy} onClick={() => run({ action: "approve" })}>Setujui</Button>
          </span>
        )}
      </div>
      <b>{a.title}</b>
      {a.body && mode !== "edit" && <p className="bk-sub body">{a.body}</p>}
      {a.package && a.lead_id && <button type="button" className="bk-link" onClick={() => void openPackage(a.lead_id!)}>Buka resume PDF</button>}
      {mode && (
        <div className="bk-auto-correct">
          {mode === "edit" && <textarea className="bk-input" rows={4} aria-label="Isi pesan" value={body} onChange={(e) => setBody(e.target.value)} />}
          <Field label="Alasan (dipelajari agen)">
            <Select aria-label="Alasan koreksi" value={reason} placeholder="Pilih alasan" onChange={setReason} options={Object.entries(correctionReasons)} />
          </Field>
          <Button size="sm" disabled={busy || !reason} onClick={() => run(mode === "edit" ? { action: "approve", body, correction: reason } : { action: "reject", correction: reason })}>
            {mode === "edit" ? "Simpan dan setujui" : "Tolak usulan"}
          </Button>
        </div>
      )}
    </li>
  );
}

function Guardrails({ data, send }: { data: AutomationData; send: Send }) {
  const s = data.settings;
  const [form, setForm] = useState({ perDay: String(s.perDay), quietStart: s.quietStart, quietEnd: s.quietEnd, manualMinutes: String(s.manualMinutes), payday: String(s.payday), holidays: s.holidays.join(", ") }),
    [confirm, setConfirm] = useState(false);
  const field = (key: keyof typeof form) => ({ value: form[key], disabled: !data.canEdit, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value }), "aria-label": key });
  const modes = [["normal", "Normal"], ["simulasi", "Simulasi"], ["bayangan", "Bayangan"]] as const;
  return (
    <Card title="Pagar pengaman" sub="Batas yang tidak bisa dilewati agen">
      <div className="bk-auto-mode">
        <span>Mode agen</span>
        <span role="group" aria-label="Mode agen">
          {modes.map(([key, label]) => (
            <button key={key} type="button" disabled={!data.canEdit} aria-pressed={s.mode === key} className={s.mode === key ? "on" : ""} onClick={() => void send("agent", { action: "settings", mode: key })}>{label}</button>
          ))}
        </span>
      </div>
      <p className="bk-sub">{s.mode === "simulasi" ? "Simulasi: semua dicatat seperti biasa, tidak ada yang dikirim." : s.mode === "bayangan" ? "Bayangan: agen hanya mencatat apa yang akan dilakukan; admin bekerja seperti biasa." : "Normal: pesan otomatis dikirim sesuai otonomi tiap playbook."}</p>
      <div className="bk-auto-form">
        <Field label="Batas pesan per hari"><Input type="number" min={1} max={2000} {...field("perDay")} /></Field>
        <Field label="Jam tenang mulai (WIB)"><Input type="time" {...field("quietStart")} /></Field>
        <Field label="Jam tenang selesai"><Input type="time" {...field("quietEnd")} /></Field>
        <Field label="Menit manual per tindakan" help="Untuk perkiraan jam dihemat"><Input type="number" min={1} max={120} {...field("manualMinutes")} /></Field>
        <Field label="Tanggal gajian dihindari" help="0 = tidak dipakai"><Input type="number" min={0} max={31} {...field("payday")} /></Field>
        <Field label="Hari libur nasional" help="Format 2026-12-25, pisahkan koma"><Input {...field("holidays")} /></Field>
      </div>
      <label className="bk-auto-check">
        <input type="checkbox" checked={s.smartSend} disabled={!data.canEdit} onChange={(e) => void send("agent", { action: "settings", smartSend: e.target.checked })} />
        Jam kirim cerdas (jam dari kebiasaan membalas, hindari libur dan gajian)
      </label>
      {data.canEdit && <Button variant="secondary" onClick={() => void send("agent", { action: "settings", perDay: Number(form.perDay), quietStart: form.quietStart, quietEnd: form.quietEnd, manualMinutes: Number(form.manualMinutes), payday: Number(form.payday), holidays: form.holidays.split(/[\s,;]+/).filter(Boolean) })}>Simpan batas</Button>}
      <dl className="bk-rep-list">
        <div><dt>Tindakan keuangan</dt><dd><b>Di luar lima cek, selalu admin</b></dd></div>
        <div><dt>Pesan tanpa opt-in</dt><dd><b>Diblokir</b></dd></div>
        <div><dt>Nomor dan nominal</dt><dd><b>Hanya dari database</b></dd></div>
      </dl>
      {data.canEdit &&
        (!s.enabled ? (
          <div className="bk-auto-stop">
            <Notice tone="warn">Semua agen sedang berhenti. Tidak ada pesan otomatis yang dikirim.</Notice>
            <Button onClick={() => void send("agent", { action: "settings", enabled: true })}>Nyalakan agen</Button>
          </div>
        ) : confirm ? (
          <div className="bk-rep-actions">
            <span className="bk-sub">Antrean ditahan dan run yang berjalan dihentikan.</span>
            <Button variant="secondary" onClick={() => setConfirm(false)}>Batal</Button>
            <button type="button" className="bk-auto-kill solid" onClick={() => { setConfirm(false); void send("automation", { action: "kill" }); }}>Ya, hentikan sekarang</button>
          </div>
        ) : (
          <button type="button" className="bk-auto-kill" onClick={() => setConfirm(true)}>Hentikan semua agen</button>
        ))}
    </Card>
  );
}

export function AutomationView({ data, send }: { data: AutomationData; send: Send }) {
  const [selected, setSelected] = useState("pemulihan"),
    [editing, setEditing] = useState<Playbook | "new" | null>(null);
  const k = data.cards;
  const book = data.books.find((b) => b.code === selected) ?? data.books[0];
  const editable = (b: (typeof data.books)[number]) => data.canEdit && (data.migrated || !!b.handledBy);
  const stats: [string, string, string, string?][] = [
    ["Playbook aktif", fmtNum(k.active), `${k.automatic} otomatis, ${k.proposal} butuh persetujuan, ${k.inactive} nonaktif`],
    ["Tindakan 30 hari", fmtNum(k.actions), k.success === null ? "Belum ada pesan otomatis" : `${k.success}% berhasil tanpa campur tangan`],
    ["Waktu admin dihemat", `${k.hoursSaved.toLocaleString("id-ID")} jam`, "perkiraan 30 hari dibanding manual", "green"],
  ];
  return (
    <Sheet className="bk-rep">
      <header className="bk-head">
        <div>
          <span className="bk-eyebrow">Operasional SiapKPR</span>
          <h1>Pusat otomasi</h1>
          <p>Atur alur yang dikerjakan agen sendiri (tanpa antrean persetujuan) dan pantau hasilnya.</p>
        </div>
        <div className="bk-head-actions">
          <Button variant="secondary" href="/operations/agent">Riwayat tindakan</Button>
          {data.canEdit && data.migrated && <Button onClick={() => setEditing("new")}>+ Playbook baru</Button>}
        </div>
      </header>
      {!data.migrated && <Notice tone="warn">Tabel playbook belum dibuat (migrasi 202612110001). Pengingat setoran, validasi bukti, dan resume bulanan tetap berjalan; empat playbook lain belum aktif.</Notice>}
      {!data.settings.enabled && <Notice tone="warn">Agen sedang mati. Playbook tidak berjalan sampai dinyalakan di Pagar pengaman.</Notice>}

      <div className="bk-auto-stats">
        {stats.map(([label, value, note, tone]) => (
          <div key={label} className="bk-card" role="group" aria-label={label}>
            <span className="bk-eyebrow">{label}</span>
            <b className={tone}>{value}</b>
            <span className="bk-sub">{note}</span>
          </div>
        ))}
      </div>

      <Card title="Playbook" sub="Pemicu, langkah, dan tingkat otonomi tiap alur. Klik nama untuk melihat alurnya. Hitungan 30 hari.">
        <div className="bk-rep-scroll" tabIndex={0} role="region" aria-label="Tabel playbook">
          <table className="bk-rep-table">
            <thead><tr><th scope="col">Playbook</th><th scope="col">Otonomi</th><th scope="col">Jalan</th><th scope="col">Hasil</th><th scope="col">Aktif</th></tr></thead>
            <tbody>
              {data.books.map((b) => (
                <tr key={b.code} className={"click" + (b.code === book?.code ? " selected" : "")} onClick={() => setSelected(b.code)}>
                  <th scope="row">
                    <button type="button" aria-pressed={b.code === book?.code} onClick={() => setSelected(b.code)}>{b.name}</button>
                    <small>Pemicu: {b.triggerText}</small>
                  </th>
                  <td onClick={(e) => e.stopPropagation()}>
                    <select className={"bk-auto-level " + b.autonomy} aria-label={`Otonomi ${b.name}`} value={b.autonomy} disabled={!editable(b)} onChange={(e) => void send("automation", { action: "autonomy", code: b.code, autonomy: e.target.value })}>
                      <option value="otomatis">Otomatis</option>
                      <option value="mati">Mati</option>
                    </select>
                  </td>
                  <td><b>{fmtNum(b.runs)}</b></td>
                  <td>{b.result}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    {(() => {
                      const on = b.active && b.autonomy !== "mati" && (data.migrated || !!b.handledBy);
                      return <button type="button" role="switch" aria-checked={on} aria-label={`Aktifkan ${b.name}`} className={"bk-switch" + (on ? " on" : "")} disabled={!editable(b)} onClick={() => void send("automation", { action: "toggle", code: b.code, active: !on })}><span>{on ? "Ya" : "Tidak"}</span></button>;
                    })()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {book && (
        <Card title={`Alur: ${book.name}`} sub={book.handledBy ? "Dikerjakan kemampuan agen yang sudah ada" : "Bisa diubah tanpa kode"} action={!book.handledBy && data.canEdit && data.migrated ? <Button size="sm" variant="secondary" onClick={() => setEditing(book)}>Ubah langkah</Button> : undefined}>
          <Flow book={book} />
          {book.rules.length > 0 && (
            <ul className="bk-auto-rules">
              {book.rules.map((r: Rule) => <li key={r}><span>Aturan: {ruleLabels[r]}</span>{data.canEdit && <button type="button" className="bk-link" onClick={() => void send("automation", { action: "rule", code: book.code, rule: r, on: false })}>Cabut</button>}</li>)}
            </ul>
          )}
        </Card>
      )}

      <div className="bk-rep-two">
        <Guardrails key={JSON.stringify(data.settings)} data={data} send={send} />
        <Card title="Agen belajar dari koreksi admin" sub="Koreksi Anda menjadi aturan baru setelah disetujui">
          <p className="bk-sub">{fmtNum(data.learning.corrections)} koreksi admin 7 hari terakhir</p>
          <b className="bk-auto-big">{data.learning.proposals.length} aturan diusulkan</b>
          {data.learning.proposals.length ? (
            <ul className="bk-auto-rules">
              {data.learning.proposals.map((p) => (
                <li key={p.code + p.rule}>
                  <span>{p.text} <small>({p.count} koreksi)</small></span>
                  {data.canEdit && data.migrated && <Button size="sm" variant="secondary" onClick={() => void send("automation", { action: "rule", code: p.code, rule: p.rule, on: true })}>Terapkan</Button>}
                </li>
              ))}
            </ul>
          ) : <p className="bk-sub">Aturan diusulkan setelah alasan yang sama muncul minimal dua kali.</p>}
        </Card>
      </div>
      {editing && <PlaybookEditor book={editing === "new" ? null : editing} close={() => setEditing(null)} save={(playbook) => send("automation", { action: "save", playbook })} />}
    </Sheet>
  );
}

function OwnAutomation() {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["automation"], queryFn: async () => (await call("/api/automation")).json() as Promise<AutomationData | { agentReady: false; message: string }> });
  const send: Send = async (target, body) => {
    setError(null);
    try {
      if (target === "agent") await agentApi(body, "POST");
      else await call("/api/automation", { method: "POST", body: JSON.stringify(body) });
      await Promise.all([qc.invalidateQueries({ queryKey: ["automation"] }), qc.invalidateQueries({ queryKey: ["agent"] })]);
      return null;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      return message;
    }
  };
  if (!q.data) return <Sheet><QueryState q={q} /></Sheet>;
  if (!q.data.agentReady) return <Sheet><Notice tone="warn">{q.data.message}</Notice></Sheet>;
  return (
    <>
      {error && <Notice tone="error">{error}</Notice>}
      <AutomationView data={q.data} send={send} />
    </>
  );
}

export function AutomationPage() {
  const w = useQuery({ queryKey: ["v2", "workspace"], queryFn: () => api({ resource: "workspace" }) });
  if (w.isLoading) return <Skeleton />;
  return isInternal(w.data?.role) ? <OwnAutomation /> : <Sheet><Notice tone="warn">Pusat otomasi hanya untuk admin SiapKPR.</Notice></Sheet>;
}
