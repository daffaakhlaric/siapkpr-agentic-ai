"use client";
// Layar agen AI admin SiapKPR: Agen AI, Integrasi WhatsApp, dan tab Percakapan (mockup admin SiapKPR).
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { agentApi, openAttachment } from "@/lib/v4/agent/client";
import { claudeBaseUrl, isAnthropic, modelChoices } from "@/lib/llm";
import { openLeadFile } from "./wa-files";
import { Badge, Button, Card, Check, Empty, Field, Fields, Grid, Input, Notice, PageHeader, QueryState, Segmented, Select, Sheet, Stat, TextLink, fmtDate, fmtNum, fmtWhen, type Tone } from "./ui";

export const useAgent = <T = any,>(params: Record<string, string>, options: { enabled?: boolean; refetchInterval?: number | false } = {}) =>
  useQuery({ queryKey: ["agent", params], queryFn: () => agentApi<T>(params), ...options });

/** Menjalankan satu aksi POST lalu memuat ulang data agen. */
function useAct() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  async function act(input: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await agentApi(input, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { act, busy, error };
}

const statusLabel: Record<string, [string, Tone]> = {
  diusulkan: ["Menunggu persetujuan", "amber"],
  disetujui: ["Di antrean kirim", "blue"],
  mengirim: ["Mengirim", "blue"],
  terkirim: ["Terkirim", "green"],
  ditahan: ["Ditahan", "amber"],
  gagal: ["Gagal, perlu manual", "red"],
  ditolak: ["Ditolak", "grey"],
  dibatalkan: ["Dibatalkan", "grey"],
  selesai: ["Ditangani", "green"],
};
const kindLabel: Record<string, string> = {
  saving_reminder: "Pengingat setoran", monthly_summary: "Resume bulanan", milestone_reminder: "Pengingat tugas milestone", payment_proof: "Bukti bayar masuk", rescore_news: "Kabar hasil rescore",
  consent_renewal: "Perpanjang persetujuan", silent_followup: "Follow up nasabah diam", answer_question: "Jawab pertanyaan", late_risk: "Risiko telat", admin_digest: "Ringkasan harian",
  program_update: "Kabar program", signature_request: "Surat pernyataan", playbook: "Playbook", playbook_approval: "Persetujuan playbook",
  escalation: "Eskalasi", escalation_reply: "Balasan eskalasi", manual: "Pesan admin", test: "Pesan uji",
};
const Status = ({ value }: { value: string }) => <Badge tone={statusLabel[value]?.[1] ?? "grey"}>{statusLabel[value]?.[0] ?? value}</Badge>;
const NotMigrated = ({ message }: { message: string }) => <Notice tone="warn">{message} Setelah itu halaman ini aktif. Tidak ada pesan yang dikirim.</Notice>;

function Proposal({ a, showName = true }: { a: any; showName?: boolean }) {
  const { act, busy, error } = useAct();
  const [edit, setEdit] = useState<string | null>(null);
  return (
    <div className="bk-proposal">
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {showName && a.lead_id && <TextLink href={`/leads/${a.lead_id}?tab=percakapan`}>{a.name}</TextLink>}
        <span className="bk-sub">· {kindLabel[a.kind] ?? a.kind}</span>
        <Status value={a.status} />
      </div>
      {a.reason && <p className="bk-sub">{a.reason}</p>}
      {edit !== null ? (
        <textarea className="bk-input" rows={4} maxLength={1000} aria-label="Isi pesan" value={edit} onChange={(e) => setEdit(e.target.value)} style={{ padding: 12 }} />
      ) : (
        a.body && <p className="bk-quote">{a.body}</p>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {a.attachment && <Button size="sm" variant="secondary" onClick={() => openAttachment(a.id).catch((e) => alert(e.message))}>Lihat lampiran</Button>}
        {a.body && <Button size="sm" disabled={busy} onClick={() => act({ action: "approve", id: a.id, ...(edit !== null ? { body: edit } : {}) })}>Setujui dan kirim</Button>}
        {a.body && <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEdit(edit === null ? a.body : null)}>{edit === null ? "Edit" : "Batal edit"}</Button>}
        {a.recipient === "admin" ? (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => act({ action: "approve", id: a.id })}>Tandai ditangani</Button>
        ) : (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => act({ action: "reject", id: a.id })}>Tolak</Button>
        )}
      </div>
    </div>
  );
}

export function AgentPage() {
  const q = useAgent({ resource: "overview" }, { refetchInterval: 30_000 });
  const { act, busy, error } = useAct();
  const d = q.data;
  return (
    <Sheet>
      <PageHeader
        title="Agen AI follow up nasabah"
        desc="Agen mengingatkan setoran dan tugas milestone, mengirim resume bulanan lewat WhatsApp, dan menyerahkan ke admin bila perlu. Angka selalu diambil dari database."
        actions={
          <>
            <Button variant="secondary" href="/operations/simulator">Simulasi chat</Button>
            <Button variant="secondary" href="/operations/whatsapp">Integrasi WhatsApp</Button>
          </>
        }
      />
      <QueryState q={q} />
      {d && !d.migrated && <NotMigrated message={d.message} />}
      {d?.migrated && (
        <>
          <Notice tone={d.settings.enabled ? "success" : "warn"}>
            <b>{d.settings.enabled ? "Agen aktif." : "Agen mati."}</b> {d.settings.enabled ? "Pesan otomatis mengikuti kebijakan di bawah." : "Tidak ada pesan otomatis yang direncanakan atau dikirim."}{" "}
            <button className="bk-link" disabled={busy} onClick={() => act({ action: "settings", enabled: !d.settings.enabled })}>{d.settings.enabled ? "Matikan agen" : "Nyalakan agen"}</button>
          </Notice>
          {error && <Notice tone="error">{error}</Notice>}
          <Grid cols={4}>
            <Stat label="Pesan terkirim" value={fmtNum(d.stats.sent)} note="30 hari terakhir" />
            <Stat label="Dibalas nasabah" value={d.stats.replyRate === null ? "—" : d.stats.replyRate + "%"} note="dari nasabah yang dikirimi" />
            <Stat label="Bukti bayar divalidasi" value={fmtNum(d.stats.proofs)} note={`${d.stats.proofsWaiting} perlu dicek`} />
            <Stat label="Dieskalasi ke admin" value={fmtNum(d.stats.escalations)} note={`${d.stats.escalationsOpen} belum ditangani`} />
          </Grid>
          <AiCard />
          {(d.priorities || d.warnings) && (
            <Grid cols={2}>
              {d.priorities && (
                <Card title="Prioritas hari ini" sub="Lima nasabah paling perlu ditangani">
                  {d.priorities.length ? d.priorities.map((p: any) => (
                    <div key={p.lead_id} className="bk-proposal"><TextLink href={`/leads/${p.lead_id}`}>{p.name}</TextLink><p className="bk-sub">{p.reason}</p></div>
                  )) : <Empty title="Tidak ada yang mendesak" />}
                </Card>
              )}
              {d.warnings && (
                <Card title="Peringatan dini" sub="Berisiko putus; tidak pernah dikirim ke nasabah">
                  {d.warnings.length ? d.warnings.map((w: any) => (
                    <div key={w.lead_id} className="bk-proposal">
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}><TextLink href={`/leads/${w.lead_id}`}>{w.name}</TextLink><Badge tone={w.level === "Tinggi" ? "red" : "amber"}>{w.level}</Badge></div>
                      <p className="bk-sub">{w.reasons.join("; ")}</p>
                    </div>
                  )) : <Empty title="Tidak ada tanda risiko" />}
                </Card>
              )}
            </Grid>
          )}
          {d.escalations.length > 0 && (
            <Card title="Perlu ditangani admin" sub="Eskalasi dan tanda risiko">
              {d.escalations.map((a: any) => <Proposal key={a.id} a={a} />)}
            </Card>
          )}
          {/* Tanpa antrean persetujuan (keputusan 10 Des 2026): semua kemampuan berjalan otomatis, cukup dinyalakan atau dimatikan. */}
          <Card title="Kemampuan agen" sub="Semua berjalan otomatis tanpa antrean persetujuan. Matikan yang tidak dipakai. Alur bertahap diatur di Pusat otomasi.">
            <div className="bk-table-wrap">
              <table className="bk-table">
                <thead><tr><th>Kemampuan</th><th>Pemicu</th><th>Otonomi</th><th>Aktif</th></tr></thead>
                <tbody>
                  {d.capabilities.map((c: any) => (
                    <tr key={c.kind}>
                      <td><b>{c.label}</b></td>
                      <td>{c.trigger}</td>
                      <td style={{ minWidth: 150 }}>
                        {c.fixed ? <span className="bk-sub">{c.fixed}</span> : <Select aria-label={`Otonomi ${c.label}`} value={c.autonomy} placeholder={null as any} disabled={busy} onChange={(autonomy) => act({ action: "policy", kind: c.kind, active: c.active, autonomy })} options={[["otomatis", "Otomatis"], ["mati", "Mati"]]} />}
                      </td>
                      <td>{c.fixed ? "Selalu" : <Check checked={c.active} disabled={busy} onChange={(active) => act({ action: "policy", kind: c.kind, active, autonomy: c.autonomy })}><span className="bk-sr">{c.label}</span></Check>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Riwayat tindakan agen" sub="Tercatat di audit agen">
            {!d.history.length ? (
              <Empty title="Belum ada tindakan" />
            ) : (
              <div className="bk-table-wrap">
                <table className="bk-table">
                  <thead><tr><th>Waktu</th><th>Nasabah</th><th>Tindakan</th><th>Hasil</th></tr></thead>
                  <tbody>
                    {d.history.map((a: any) => (
                      <tr key={a.id}>
                        <td>{fmtWhen(a.sent_at || a.created_at)}</td>
                        <td>{a.name}</td>
                        <td>{kindLabel[a.kind] ?? a.kind}<small>{a.trigger}</small></td>
                        <td><Status value={a.status} />{a.reason && <small>{a.reason}</small>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </Sheet>
  );
}

function LinkPanel({ worker, transport }: { worker: any; transport: string }) {
  const { act, busy, error } = useAct();
  const [method, setMethod] = useState<"qr" | "pairing">("qr"),
    [phone, setPhone] = useState("");
  const st = worker.status;
  return (
    <Card title="Tautkan nomor" sub="Pakai nomor khusus, bukan nomor pribadi">
      <Segmented label="Cara menautkan" value={method} onChange={setMethod} options={[["qr", "Kode QR"], ["pairing", "Kode pairing"]]} />
      {method === "pairing" && (
        <Field label="Nomor WhatsApp yang ditautkan">
          <Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08xxxxxxxxxx" />
        </Field>
      )}
      <Button size="sm" disabled={busy || !worker.reachable || (method === "pairing" && !phone)} onClick={() => act({ action: "link", method, ...(method === "pairing" ? { phone } : {}) })}>{method === "qr" ? "Tampilkan kode QR" : "Minta kode pairing"}</Button>
      {error && <Notice tone="error">{error}</Notice>}
      {st?.qrImage && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={st.qrImage} alt="Kode QR WhatsApp" width={240} height={240} />
          <p className="bk-sub">Di ponsel: Perangkat tertaut, lalu Tautkan perangkat. Kode berganti berkala.</p>
        </>
      )}
      {st?.qr && !st.qrImage && <Notice tone="warn">Paket pembuat gambar QR belum terpasang di worker. Gunakan kode pairing.</Notice>}
      {st?.pairingCode && <p className="bk-sub">Kode pairing: <b className="bk-mono" style={{ fontSize: 24 }}>{st.pairingCode}</b></p>}
      <p className="bk-sub">Kode hanya tampil untuk admin yang sedang masuk dan tidak disimpan.{transport === "mock" ? " Transport mock tidak menghubungkan nomor mana pun." : ""}</p>
    </Card>
  );
}

/** Kunci API dan model untuk agen: dipakai langsung oleh worker di lokal maupun server, tanpa mengubah env. */
function AiCard() {
  const q = useAgent<any>({ resource: "ai" });
  const { act, busy, error } = useAct();
  const [v, setV] = useState<{ base_url: string; model: string; key: string } | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [note, setNote] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const d = q.data;
  const form = v ?? (d ? { base_url: d.base_url, model: d.model, key: "" } : null);
  if (!d || !form) return null;
  const set = (patch: Partial<typeof form>) => setV({ ...form, ...patch });
  async function run(fn: () => Promise<void>) {
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setNote({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    }
  }
  const save = () => run(async () => {
    if (await act({ action: "ai-save", base_url: form.base_url, model: form.model, ...(form.key ? { api_key: form.key } : {}) })) {
      setV(null);
      setNote({ tone: "success", text: "Tersimpan. Worker memakainya dalam sekitar satu menit." });
    }
  });
  const test = () => run(async () => {
    const r = await agentApi<{ ok: boolean; ms: number; error?: string }>({ resource: "ai-test" });
    setNote(r.ok ? { tone: "success", text: `Berhasil, penyedia menjawab dalam ${r.ms} ms.` } : { tone: "error", text: r.error || "Gagal." });
  });
  const load = () => run(async () => {
    const r = await agentApi<{ models: string[] }>({ resource: "ai-models" });
    setModels(r.models);
    setNote({ tone: "success", text: `${r.models.length} model tersedia. Pilih dari kolom Model.` });
  });
  return (
    <Card title="Model AI" sub="Claude dipakai agen untuk memahami balasan nasabah yang tidak dikenali aturan. Pesan yang dikirim tetap dari templat, dan angka serta data nasabah tidak pernah ditulis oleh model." action={<Badge tone={d.configured ? "green" : "amber"}>{d.configured ? (d.source === "env" ? "Kunci dari env server" : "Kunci tersimpan") : "Belum ada kunci"}</Badge>}>
      <div className="bk-options" role="radiogroup" aria-label="Model Claude yang disarankan">
        {modelChoices.map((m, i) => (
          <button key={m.id} type="button" role="radio" aria-checked={form.model === m.id} className={"bk-option" + (form.model === m.id ? " on" : "")} onClick={() => set({ model: m.id, base_url: claudeBaseUrl })}>
            <span className="bk-option-head"><b>{m.label}</b>{i === 0 && <Badge tone="green">Disarankan</Badge>}</span>
            <p>{m.note}</p>
          </button>
        ))}
      </div>
      <Fields>
        <Field label="Alamat penyedia" help="Bawaan: Claude (Anthropic). Penyedia lain yang kompatibel dengan OpenAI juga bisa dipakai."><Input value={form.base_url} onChange={(e) => set({ base_url: e.target.value })} /></Field>
        <Field label="Model" help="Ketik atau pilih setelah Muat daftar model">
          <Input list="ai-model-list" value={form.model} onChange={(e) => set({ model: e.target.value })} />
          <datalist id="ai-model-list">{models.map((m) => <option key={m} value={m} />)}</datalist>
        </Field>
        <Field label="Kunci API" help={d.last4 ? `Tersimpan berakhiran ${d.last4}. Kosongkan untuk tetap memakainya.` : "Disimpan terenkripsi, tidak ditampilkan lagi."} full>
          <Input type="password" autoComplete="off" spellCheck={false} placeholder={d.last4 ? "••••••••" : "Tempel kunci API"} value={form.key} onChange={(e) => set({ key: e.target.value })} />
        </Field>
      </Fields>
      {/* Model Claude tetapi alamat penyedia bukan Anthropic: kunci Claude akan ditolak (401) oleh penyedia lain. */}
      {/^claude/i.test(form.model.trim()) && !isAnthropic(form.base_url) && (
        <Notice tone="warn">
          Model Claude dipilih, tetapi alamat penyedia <b>{form.base_url || "(kosong)"}</b> bukan Anthropic. Kunci Claude akan ditolak di alamat itu.{" "}
          <Button variant="secondary" size="sm" onClick={() => set({ base_url: claudeBaseUrl })}>Pakai alamat Anthropic</Button>
        </Notice>
      )}
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button size="sm" disabled={busy} onClick={save}>Simpan</Button>
        <Button size="sm" variant="secondary" disabled={busy || !d.configured} title={d.configured ? undefined : "Simpan kunci dulu"} onClick={load}>Muat daftar model</Button>
        <Button size="sm" variant="secondary" disabled={busy || !d.configured} title={d.configured ? undefined : "Simpan kunci dulu"} onClick={test}>Uji koneksi</Button>
      </div>
    </Card>
  );
}

function LimitsForm({ settings }: { settings: any }) {
  const { act, busy, error } = useAct();
  const [v, setV] = useState({ perMinute: String(settings.perMinute), perDay: String(settings.perDay), coldPerDay: String(settings.coldPerDay), quietStart: settings.quietStart, quietEnd: settings.quietEnd, summaryDay: String(settings.summaryDay), riskMedium: String(settings.riskMedium), riskHigh: String(settings.riskHigh) });
  const field = (key: keyof typeof v, label: string, type = "number") => (
    <Field label={label}><Input type={type} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} /></Field>
  );
  return (
    <Card title="Batas laju dan keamanan" sub={`Jeda acak antar pesan ${settings.jitterMin} sampai ${settings.jitterMax} detik`}>
      <Fields>
        {field("perMinute", "Maks pesan per menit")}
        {field("perDay", "Maks pesan per hari")}
        {field("coldPerDay", "Maks per hari ke nomor yang belum pernah membalas")}
        {field("summaryDay", "Tanggal resume bulanan")}
        {field("quietStart", "Jam senyap mulai (WIB)", "time")}
        {field("quietEnd", "Jam senyap selesai (WIB)", "time")}
        {field("riskMedium", "Ambang risiko Sedang (poin)")}
        {field("riskHigh", "Ambang risiko Tinggi (poin)")}
      </Fields>
      {error && <Notice tone="error">{error}</Notice>}
      <Button size="sm" disabled={busy} onClick={() => act({ action: "settings", perMinute: Number(v.perMinute), perDay: Number(v.perDay), coldPerDay: Number(v.coldPerDay), summaryDay: Number(v.summaryDay), quietStart: v.quietStart, quietEnd: v.quietEnd, riskMedium: Number(v.riskMedium), riskHigh: Number(v.riskHigh) })}>Simpan batas</Button>
      <p className="bk-sub">Pesan hanya ke nasabah yang sudah opt-in. Balasan STOP mematikan semua pesan otomatis.</p>
    </Card>
  );
}

export function WhatsAppPage() {
  const q = useAgent({ resource: "whatsapp" }, { refetchInterval: 5000 });
  const { act, busy, error } = useAct();
  const d = q.data;
  const st = d?.worker?.status;
  return (
    <Sheet>
      <PageHeader title="Integrasi WhatsApp" desc="Tautkan satu nomor khusus untuk agen AI. Pesan hanya dikirim ke nasabah yang sudah opt-in, dengan batas laju dan jam senyap." />
      <Notice tone="warn"><b>Perhatian.</b> Baileys adalah pustaka tidak resmi untuk protokol WhatsApp Web. Nomor bisa dibatasi atau diblokir, dan pesan massal dapat melanggar ketentuan WhatsApp. Untuk produksi di bank, pertimbangkan WhatsApp Business Cloud API resmi.</Notice>
      <QueryState q={q} />
      {d && !d.migrated && <NotMigrated message={d.message} />}
      {d?.migrated && (
        <>
          {error && <Notice tone="error">{error}</Notice>}
          <Grid cols={2}>
            <Card title="Status sesi" action={<Badge tone={st?.state === "connected" ? "green" : st?.state === "connecting" ? "amber" : "grey"}>{st?.state === "connected" ? "Terhubung" : st?.state === "connecting" ? "Menghubungkan" : "Tidak terhubung"}</Badge>}>
              {!d.worker.reachable && <Notice tone="warn">{d.worker.error}</Notice>}
              {st?.error && <Notice tone="error">{st.error}</Notice>}
              <div className="bk-table-wrap"><table className="bk-table"><tbody>
                <tr><td className="bk-sub">Nomor</td><td>{st?.phone ?? "—"}</td></tr>
                <tr><td className="bk-sub">Terhubung sejak</td><td>{st?.since ? fmtWhen(st.since) : "—"}</td></tr>
                <tr><td className="bk-sub">Pesan hari ini</td><td>{d.sentToday} dari batas {d.settings.perDay}</td></tr>
                <tr><td className="bk-sub">Antrean</td><td>{d.queued} pesan</td></tr>
                <tr><td className="bk-sub">Nomor admin</td><td>{d.adminNumber ?? "belum diisi (WA_ADMIN_NUMBER)"}</td></tr>
              </tbody></table></div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button size="sm" variant="secondary" disabled={busy || !d.adminNumber} onClick={() => act({ action: "test" })}>Kirim uji ke admin</Button>
                <Button size="sm" variant="ghost" disabled={busy || !d.worker.reachable || st?.state === "disconnected"} onClick={() => act({ action: "unlink" })}>Putuskan</Button>
              </div>
            </Card>
            <LinkPanel worker={d.worker} transport={d.settings.transport} />
          </Grid>
          <Grid cols={2}>
            <Card title="Transport" sub="Lapisan pengiriman yang dipakai worker">
              <Segmented label="Transport" value={d.settings.transport} onChange={(transport) => act({ action: "settings", transport })} options={[["baileys", "Baileys"], ["cloud-api", "WhatsApp Cloud API"], ["mock", "Mock (uji)"]]} />
              <p className="bk-sub">Mengganti transport tidak mengubah kemampuan agen. Cloud API belum diimplementasikan. Worker hanya mengirim sungguhan bila env WA_TRANSPORT miliknya bukan mock; selama mock tidak ada pesan yang keluar.</p>
            </Card>
            <Card title="Cakupan opt-in" sub="Persetujuan tercatat dengan waktu dan sumbernya">
              <div><b className="bk-mono" style={{ fontSize: 30 }}>{d.coverage.optedIn} / {d.coverage.total}</b> <span className="bk-sub">nasabah sudah opt-in WhatsApp</span></div>
              <p className="bk-sub">{d.coverage.none} belum memberi persetujuan, {d.coverage.stopped} berhenti. Agen tidak mengirim ke nasabah ini. Nomor HP di data nasabah otomatis menjadi kontak.</p>
              {d.coverage.shared > 0 && <Notice tone="warn">{d.coverage.shared} nasabah memakai nomor yang sama dengan nasabah lain. Periksa datanya: pengingat mereka masuk ke satu nomor.</Notice>}
            </Card>
          </Grid>
          <LimitsForm settings={d.settings} />
          <Card title="Templat pesan" sub="Pratinjau dengan data contoh">
            {d.templates.map((t: any) => (
              <div key={t.code} className="bk-proposal">
                <span className="bk-sub bk-mono">{t.code}</span>
                <p className="bk-quote">{t.preview}</p>
              </div>
            ))}
          </Card>
        </>
      )}
    </Sheet>
  );
}

export function ConversationTab({ id, canWrite }: { id: string; canWrite: boolean }) {
  const q = useAgent({ resource: "conversation", lead_id: id }, { refetchInterval: 10_000 });
  const { act, busy, error } = useAct();
  const [text, setText] = useState(""),
    [phone, setPhone] = useState(""),
    [source, setSource] = useState(""),
    [agreed, setAgreed] = useState(false),
    [editing, setEditing] = useState(false),
    [newPhone, setNewPhone] = useState("");
  const d = q.data;
  if (!d) return <QueryState q={q} />;
  if (!d.migrated) return <NotMigrated message={d.message} />;
  const consent = d.consent;
  const optedIn = !!consent?.opted_in_at && !consent.opted_out_at;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {error && <Notice tone="error">{error}</Notice>}
      <Grid cols="split">
        <Card title="Percakapan WhatsApp" sub="Riwayat dua arah dengan nasabah">
          {!d.messages.length ? (
            <Empty title="Belum ada pesan" />
          ) : (
            <ol className="bk-chat">
              {d.messages.map((m: any) => (
                <li key={m.id} className={m.direction}>
                  <small>{m.author === "agent" ? "Agen SiapKPR" : m.author === "admin" ? "Admin" : "Nasabah"}</small>
                  <p>{m.body}</p>
                  {m.file && <Button size="sm" variant="secondary" onClick={() => openLeadFile(id, m.file).catch((e) => alert(e instanceof Error ? e.message : String(e)))}>Unduh berkas</Button>}
                  <small>{fmtWhen(m.at)}{m.direction === "out" ? ` · ${m.status}` : ""}</small>
                </li>
              ))}
            </ol>
          )}
          {canWrite && optedIn && (
            <div style={{ display: "flex", gap: 8 }}>
              <Input aria-label="Tulis pesan sebagai admin" placeholder="Tulis pesan sebagai admin (agen berhenti otomatis)" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
              <Button disabled={busy || !text.trim()} onClick={async () => (await act({ action: "send", lead_id: id, text })) && setText("")}>Kirim</Button>
            </div>
          )}
        </Card>
        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <Card title="Kendali agen">
            <div className="bk-table-wrap"><table className="bk-table"><tbody>
              <tr><td className="bk-sub">Mode</td><td>{!d.enabled ? "Agen dimatikan" : !optedIn ? "Tidak mengirim" : consent.paused ? "Diambil alih admin" : "Agen aktif"}</td></tr>
              <tr><td className="bk-sub">Opt-in WhatsApp</td><td>{!consent ? "Belum diberikan" : consent.opted_out_at ? `Berhenti ${fmtDate(consent.opted_out_at)}` : `Diberikan ${fmtDate(consent.opted_in_at)} · ${consent.source}`}{consent && <small>{consent.phone}</small>}</td></tr>
              <tr><td className="bk-sub">Pesan agen berikutnya</td><td>{d.next && optedIn && d.enabled ? `${fmtDate(d.next.date)} · ${d.next.trigger}` : "—"}</td></tr>
              {consent?.paused_reason && <tr><td className="bk-sub">Alasan</td><td>{consent.paused_reason}</td></tr>}
            </tbody></table></div>
            {d.sharedWith > 0 && (
              <Notice tone="warn">Nomor ini juga dipakai {d.sharedWith} nasabah lain. Agen tidak menjawab nomor bersama (datanya bisa milik orang lain). Ubah nomor di salah satu nasabah, lalu tekan Kembalikan ke agen.</Notice>
            )}
            {canWrite && optedIn && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => act({ action: consent.paused ? "release" : "takeover", lead_id: id })}>{consent.paused ? "Kembalikan ke agen" : "Ambil alih percakapan"}</Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEditing(!editing)}>Ubah nomor</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => act({ action: "optout", lead_id: id })}>Hentikan pesan (opt-out)</Button>
              </div>
            )}
            {canWrite && optedIn && editing && (
              <div className="bk-confirm">
                <Field label="Nomor WhatsApp baru" help="Hanya nomor kontak agen yang diubah; nomor di data nasabah (wizard langkah 3) tetap. Nomor yang diubah di sini tidak ditimpa sinkron otomatis.">
                  <Input inputMode="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="08xxxxxxxxxx" />
                </Field>
                <div style={{ display: "flex", gap: 8 }}>
                  <Button size="sm" disabled={busy || newPhone.replace(/\D/g, "").length < 9} onClick={async () => {
                    if (await act({ action: "optin", lead_id: id, phone: newPhone, source: "Nomor diubah admin" })) { setEditing(false); setNewPhone(""); }
                  }}>Simpan nomor</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>Batal</Button>
                </div>
              </div>
            )}
            <p className="bk-sub">Nasabah yang mengirim keluhan atau meminta keringanan otomatis diserahkan ke admin.</p>
          </Card>
          {canWrite && !optedIn && (
            <Card title={consent ? "Aktifkan lagi" : "Nomor belum ada"} sub={consent ? "Hanya bila nasabah sendiri meminta dihubungi lagi" : "Nomor HP di data nasabah otomatis dipakai; isi di sini bila belum ada"}>
              <Field label="Nomor WhatsApp"><Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08xxxxxxxxxx" /></Field>
              <Field label="Sumber persetujuan"><Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Formulir tanggal …" maxLength={200} /></Field>
              <Check checked={agreed} onChange={setAgreed}>Nasabah sudah menyetujui menerima pesan otomatis</Check>
              <Button size="sm" disabled={busy || !agreed || !phone || source.trim().length < 3} onClick={() => act({ action: "optin", lead_id: id, phone, source })}>Simpan opt-in</Button>
            </Card>
          )}
        </div>
      </Grid>
      {d.pending.length > 0 && (
        <Card title="Pesan agen yang menunggu" sub="Untuk nasabah ini">
          {d.pending.map((a: any) => (a.status === "disetujui" ? <p key={a.id} className="bk-sub">{kindLabel[a.kind] ?? a.kind}: di antrean kirim.</p> : <Proposal key={a.id} a={a} showName={false} />))}
        </Card>
      )}
    </div>
  );
}
