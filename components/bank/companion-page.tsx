"use client";
// Agen pendamping (Jennie): satu halaman pengganti Agen AI dan Pusat otomasi.
// Tab: Hari ini, Nasabah dalam program (papan per tahap siklus), Dokumen masuk, Aturan, Kinerja, Pengaturan.
// Siklus: lib/v4/companion/lifecycle.ts. Rancangan: docs/PROMPT-AGEN-PENDAMPING-NASABAH.md.
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/v2/client";
import { isInternal } from "@/lib/v2/portal";
import { AutomationGate, AutomationRules, Guardrails, useAutomation } from "./automation";
import { agentApi } from "@/lib/v4/agent/client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { AgentCapabilities, AgentHistory, AgentSwitch, AgentToday, AiCard, useAgent } from "./agent-pages";
import { DocQueue } from "./doc-queue";
import { KnowledgeCard } from "./knowledge-card";
import { LevelsCard, PersonaCard, ReliefPolicyCard } from "./jennie-cards";
import { NumbersTab } from "./numbers-tab";
import { ProspectsTab } from "./prospects-tab";
import { InsightTab } from "./jennie-insight";
import { CorrectionsCard, JennieKpi, PerformanceCards } from "./performance-cards";
import { Badge, Button, Card, Empty, Field, Fields, Grid, Input, Notice, PageHeader, Pills, QueryState, Sheet, Skeleton, Stat, TextLink, fmtNum } from "./ui";

export const companionTabs = [
  ["insight", "Insight"],
  ["hari-ini", "Hari ini"],
  ["nasabah", "Nasabah dalam program"],
  ["dokumen", "Dokumen masuk"],
  ["prospek", "Prospek"],
  ["nomor", "Nomor nasabah"],
  ["aturan", "Aturan"],
  ["kinerja", "Kinerja & otonomi"],
  ["pengaturan", "Pengaturan"],
] as const;
export type CompanionTab = (typeof companionTabs)[number][0];
const isTab = (v: string | null): v is CompanionTab => companionTabs.some(([k]) => k === v);

const templateLabel = (code: string) => code.replace(/_/g, " ");

function BiWaiting({ rows }: { rows: any[] }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null);
  async function run(r: any) {
    if (!window.confirm("Jalankan BI Checking berbayar untuk nasabah ini? Token proyek akan terpotong.")) return;
    setBusy(r.lead_id);
    setError(null);
    try {
      await agentApi({ action: "bi-run", lead_id: r.lead_id, recheck: r.kind === "recheck" }, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <Card title="BI Checking menunggu klik Anda" sub="Berbayar (memotong token). Agen sudah menyiapkan semuanya; satu klik menjalankannya. Pagar 30 hari, persetujuan nasabah, dan saldo token tetap diperiksa.">
      {error && <Notice tone="error">{error}</Notice>}
      <div className="bk-table-wrap">
        <table className="bk-table">
          <thead><tr><th>Nasabah</th><th>Jenis</th><th>Keterangan</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.lead_id + r.kind}>
                <td><TextLink href={`/leads/${r.lead_id}`}>{r.name}</TextLink></td>
                <td>{r.kind === "ktp" ? "Pemeriksaan pertama (KTP sudah dikonfirmasi)" : "Pemeriksaan ulang"}</td>
                <td>{r.why}</td>
                <td><Button size="sm" disabled={busy === r.lead_id} onClick={() => void run(r)}>Jalankan BI Checking</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Dua sakelar mati bawaan: tanpa keduanya jalur KTP dan BI Checking otomatis tidak berjalan. */
function SlikAutoCard({ settings }: { settings: { slikNoticeApproved: boolean; slikPdfApproved?: boolean; autoBi: { enabled: boolean; perDay: number; perMonth: number } } }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ pdf: !!settings.slikPdfApproved, approved: settings.slikNoticeApproved, enabled: settings.autoBi.enabled, perDay: String(settings.autoBi.perDay), perMonth: String(settings.autoBi.perMonth) });
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await agentApi({ action: "settings", slikNoticeApproved: v.approved, slikPdfApproved: v.pdf, autoBi: { enabled: v.enabled, perDay: Number(v.perDay), perMonth: Number(v.perMonth) } }, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
      setMsg({ tone: "success", text: "Tersimpan." });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="KTP dan BI Checking otomatis" sub="Jennie meminta KTP, memproses OCR, meminta nasabah mengonfirmasi nama dan tanggal lahir, lalu menjalankan BI Checking. Keduanya mati bawaan.">
      <label className="bk-auto-check">
        <input type="checkbox" checked={v.approved} onChange={(e) => setV({ ...v, approved: e.target.checked })} />
        Teks pemberitahuan SLIK sudah disetujui legal (tanpa ini jalur KTP tidak berjalan sama sekali). Teks bawaan masih sementara; periksa di Templat sebelum menyalakan.
      </label>
      <label className="bk-auto-check">
        <input type="checkbox" checked={v.enabled} onChange={(e) => setV({ ...v, enabled: e.target.checked })} />
        Jalankan BI Checking (berbayar) otomatis setelah KTP dikonfirmasi nasabah. Mati: agen menunggu satu klik Anda di Hari ini.
      </label>
      <label className="bk-auto-check">
        <input type="checkbox" checked={v.pdf} onChange={(e) => setV({ ...v, pdf: e.target.checked })} />
        PDF ringkasan SLIK lengkap ke nasabah: terkirim otomatis setelah resume teks, dan admin juga bisa mengirim lewat tombol "Kirim PDF ke nasabah" di tab BI Checking. PDF ini memuat nama kreditur dan nominal, jadi nyalakan hanya setelah disetujui legal. Mati bawaan. Resume teks tanpa nama kreditur, nominal, atau Kol tetap terkirim apa pun pilihan ini.
      </label>
      <Fields>
        <Field label="Batas per hari"><Input type="number" min={0} max={200} value={v.perDay} onChange={(e) => setV({ ...v, perDay: e.target.value })} /></Field>
        <Field label="Batas per bulan"><Input type="number" min={0} max={5000} value={v.perMonth} onChange={(e) => setV({ ...v, perMonth: e.target.value })} /></Field>
      </Fields>
      <Notice>Pagar tetap berlaku: persetujuan nasabah, satu pemeriksaan per nasabah per 30 hari, saldo token, dan hasil yang belum pasti tidak pernah diulang otomatis. Batas dihitung dari seluruh BI Checking organisasi.</Notice>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div><Button size="sm" disabled={busy} onClick={() => void save()}>Simpan</Button></div>
    </Card>
  );
}

function GraduationCard({ rows }: { rows: any[] }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null);
  async function confirm(id: string) {
    setBusy(id);
    setError(null);
    try {
      await agentApi({ action: "graduate", lead_id: id }, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }
  return (
    <Card title="Menuju lulus" sub="Semua program selesai. Lulus dikonfirmasi admin setelah semua kriteria terpenuhi; nasabah dikabari tanpa janji persetujuan KPR, lalu pesan otomatis berhenti.">
      {error && <Notice tone="error">{error}</Notice>}
      {rows.map((r) => (
        <div key={r.lead_id} style={{ marginBottom: 16 }}>
          <p><TextLink href={`/leads/${r.lead_id}`}>{r.name}</TextLink> {r.graduation.ready ? <Badge tone="green">Siap lulus</Badge> : <Badge tone="amber">Belum lengkap</Badge>}</p>
          <ul className="bk-rules">
            {r.graduation.items.map((i: any) => <li key={i.key}>{i.met ? "✓" : "✗"} {i.label}: {i.evidence}</li>)}
          </ul>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <Button size="sm" disabled={!r.graduation.ready || busy === r.lead_id} onClick={() => void confirm(r.lead_id)}>Konfirmasi lulus</Button>
            <TextLink href={`/api/automation?resource=package&lead_id=${r.lead_id}`}>Paket kesiapan (PDF)</TextLink>
            <TextLink href={`/api/automation?resource=resume&lead_id=${r.lead_id}`}>Resume akhir (PDF)</TextLink>
          </div>
        </div>
      ))}
    </Card>
  );
}

function LettersToDo({ rows }: { rows: any[] }) {
  return (
    <Card title="Surat menunggu Anda" sub="Agen menyiapkan surat dan menindaklanjuti nasabah. Dua keputusan ini tetap di tangan admin.">
      <div className="bk-table-wrap">
        <table className="bk-table">
          <thead><tr><th>Nasabah</th><th>Surat</th><th>Tugas</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.declaration_id}>
                <td><TextLink href={r.type === "sto" ? `/leads/${r.lead_id}?tab=sto` : `/leads/${r.lead_id}`}>{r.name}</TextLink></td>
                <td>{r.title}</td>
                <td>{r.step === "periksa" ? <Badge tone="amber">Periksa isi surat</Badge> : <Badge tone="blue">Verifikasi tanda tangan</Badge>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Planned({ rows }: { rows: any[] }) {
  return (
    <Card title="Pesan terjadwal hari ini" sub="Dikirim bila nasabah sudah opt-in dan di luar jam senyap. Alasan dari jadwal program.">
      {!rows.length ? (
        <Empty title="Tidak ada pesan terjadwal hari ini" />
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table">
            <thead><tr><th>Nasabah</th><th>Pesan</th><th>Alasan</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.lead_id + r.template + r.why}>
                  <td><TextLink href={`/leads/${r.lead_id}?tab=percakapan`}>{r.name}</TextLink></td>
                  <td className="bk-mono">{templateLabel(r.template)}</td>
                  <td>{r.why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Board({ board }: { board: any }) {
  const shown = board.columns.filter((c: any) => c.cards.length || !["prospek", "lulus"].includes(c.stage));
  return (
    <>
      <p className="bk-sub">{fmtNum(board.total)} nasabah. Klik nama untuk membuka percakapan dan linimasa agen nasabah itu.</p>
      <div className="bk-companion-board" role="list" aria-label="Papan nasabah per tahap">
        {shown.map((col: any) => (
          <section key={col.stage} className="bk-companion-col" role="listitem" aria-label={col.label}>
            <header>
              <b>{col.label}</b>
              <span className="bk-sub">{col.cards.length}</span>
            </header>
            <p className="bk-sub">{col.work}</p>
            <ul>
              {col.cards.length === 0 && <li className="bk-companion-empty">Kosong</li>}
              {col.cards.map((c: any) => (
                <li key={c.lead_id} className="bk-companion-card">
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <TextLink href={`/leads/${c.lead_id}?tab=percakapan`}>{c.name}</TextLink>
                    {c.risk && <Badge tone={c.risk === "Tinggi" ? "red" : "amber"}>Risiko {c.risk.toLowerCase()}</Badge>}
                    {c.today > 0 && <Badge tone="blue">{c.today} pesan hari ini</Badge>}
                  </div>
                  {c.next && <p className="bk-sub">Berikutnya: {c.next}</p>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function Registry({ agents }: { agents: any[] }) {
  return (
    <Card title="Agen terdaftar" sub="Daftar putih alat dan aksi tulis ada di lib/agents/registry.ts. Agen yang belum aktif tidak bisa memakai alat apa pun.">
      <div className="bk-table-wrap">
        <table className="bk-table">
          <thead><tr><th>Agen</th><th>Status</th><th>Titik periksa manusia</th></tr></thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.id}>
                <td><b>{a.label}</b>{a.displayName && <small>Nama untuk nasabah: {a.displayName}</small>}</td>
                <td><Badge tone={a.status === "aktif" ? "green" : "grey"}>{a.status === "aktif" ? "Aktif" : `Belum aktif (fase ${a.phase})`}</Badge></td>
                <td style={{ whiteSpace: "normal", minWidth: 280 }}>{a.human_checkpoint}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Ambang pemetaan dokumen otomatis (0-100). Di bawah ambang simpan: bertanya ke nasabah; di bawah ambang bertanya: antrean admin. */
function DocThresholds({ settings }: { settings: { docAuto: number; docAsk: number; docAi: boolean } }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ docAuto: String(settings.docAuto), docAsk: String(settings.docAsk), docAi: settings.docAi });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      await agentApi({ action: "settings", docAuto: Number(v.docAuto), docAsk: Number(v.docAsk), docAi: v.docAi }, "POST");
      await qc.invalidateQueries({ queryKey: ["agent"] });
      setMsg({ tone: "success", text: "Tersimpan." });
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Pemetaan dokumen otomatis" sub="Seberapa yakin agen harus membaca isi berkas sebelum menyimpannya sendiri ke tab Dokumen. Dokumen tetap diverifikasi petugas.">
      <Fields>
        <Field label="Simpan otomatis bila keyakinan ≥ (%)" help="Bawaan 90"><Input type="number" min={50} max={100} value={v.docAuto} onChange={(e) => setV({ ...v, docAuto: e.target.value })} /></Field>
        <Field label="Tanya nasabah bila keyakinan ≥ (%)" help="Bawaan 60. Di bawahnya masuk Dokumen masuk."><Input type="number" min={30} max={95} value={v.docAsk} onChange={(e) => setV({ ...v, docAsk: e.target.value })} /></Field>
      </Fields>
      <label className="bk-auto-check">
        <input type="checkbox" checked={v.docAi} onChange={(e) => setV({ ...v, docAi: e.target.checked })} />
        Boleh meminta model memilih jenis berkas yang tidak dikenali aturan (hanya teks yang sudah disamarkan: tanpa nama, NIK, nomor rekening, HP). Dugaan model tidak pernah disimpan otomatis.
      </label>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div><Button size="sm" disabled={busy} onClick={() => void save()}>Simpan</Button></div>
    </Card>
  );
}

/** Percakapan Jennie dengan model. Bawaan mati; hanya Claude (alat baca saja); gagal atau mati berarti templat lama. */
function ConversationAi({ settings }: { settings: { convAi: boolean } }) {
  const qc = useQueryClient();
  const [on, setOn] = useState(settings.convAi);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      await agentApi({ action: "settings", convAi: next }, "POST");
      setOn(next);
      await qc.invalidateQueries({ queryKey: ["agent"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title="Percakapan dengan model" sub="Jennie menjawab pertanyaan nasabah dengan model bahasa yang memakai alat baca ke database. Angka dan tanggal selalu dari data; setiap jawaban divalidasi sebelum dikirim.">
      <label className="bk-auto-check">
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => void save(e.target.checked)} />
        Aktifkan jawaban dengan model (bawaan mati)
      </label>
      <ul className="bk-rules">
        <li>Hanya Claude (alamat Anthropic) yang bisa memakai alat; penyedia lain otomatis memakai templat lama.</li>
        <li>Model melihat pesan dan riwayat dengan nama, NIK, nomor HP, dan rekening disamarkan. Nama pemberi pinjaman dan Kol tidak pernah diberikan.</li>
        <li>Keluhan, keringanan, STOP, dan nomor bersama tidak pernah sampai ke model. Gagal validasi dua kali: templat lama.</li>
        <li>Mode bayangan: jawaban model hanya dicatat di Jejak agen, berdampingan dengan jawaban templat.</li>
      </ul>
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}

function Body({ tab }: { tab: CompanionTab }) {
  const overview = useAgent({ resource: "overview" }, { refetchInterval: 30_000, enabled: ["hari-ini", "aturan", "kinerja", "pengaturan"].includes(tab) });
  const companion = useAgent({ resource: "companion" }, { refetchInterval: 60_000, enabled: ["hari-ini", "nasabah", "aturan"].includes(tab) });
  const automation = useAutomation();
  const o = overview.data;
  const c = companion.data;

  if (tab === "insight") return <InsightTab />;
  if (tab === "nasabah") return <><QueryState q={companion} />{c?.columns && <Board board={c} />}</>;
  if (tab === "dokumen") return <DocQueue />;
  if (tab === "prospek") return <ProspectsTab />;
  if (tab === "nomor") return <NumbersTab />;

  return (
    <>
      <QueryState q={overview} />
      {o && !o.migrated && <Notice tone="warn">{o.message} Setelah itu halaman ini aktif. Tidak ada pesan yang dikirim.</Notice>}
      {o?.migrated && tab === "hari-ini" && (
        <>
          <AgentSwitch d={o} />
          {c?.docsPending > 0 && <Notice tone="warn"><b>{c.docsPending} berkas WhatsApp menunggu dipetakan.</b> <TextLink href="/operations/companion?tab=dokumen">Buka Dokumen masuk</TextLink></Notice>}
          <AgentToday d={o} />
          {c?.letters?.length > 0 && <LettersToDo rows={c.letters} />}
          {c?.biWaiting?.length > 0 && <BiWaiting rows={c.biWaiting} />}
          {c?.graduation?.length > 0 && <GraduationCard rows={c.graduation} />}
          {c?.planned && <Planned rows={c.planned} />}
          <AgentHistory d={o} />
        </>
      )}
      {o?.migrated && tab === "aturan" && (
        <>
          <DocThresholds settings={o.settings} />
          <KnowledgeCard />
          <PersonaCard />
          <ReliefPolicyCard key={JSON.stringify(o.settings.reliefPolicy)} policy={o.settings.reliefPolicy ?? { enabled: false, maxDays: 7, oncePerProgram: true }} />
          <AgentCapabilities d={o} />
          <AutomationGate state={automation}>{(data, send) => <AutomationRules data={data} send={send} />}</AutomationGate>
          {c?.agents && <Registry agents={c.agents} />}
        </>
      )}
      {o?.migrated && tab === "kinerja" && (
        <>
          <JennieKpi />
          <Grid cols={4}>
            <Stat label="Pesan terkirim" value={fmtNum(o.stats.sent)} note="30 hari terakhir" />
            <Stat label="Dibalas nasabah" value={o.stats.replyRate === null ? "—" : o.stats.replyRate + "%"} note="dari nasabah yang dikirimi" />
            <Stat label="Bukti bayar divalidasi" value={fmtNum(o.stats.proofs)} note={`${o.stats.proofsWaiting} perlu dicek`} />
            <Stat label="Dieskalasi ke admin" value={fmtNum(o.stats.escalations)} note={`${o.stats.escalationsOpen} belum ditangani`} />
          </Grid>
          <AutomationGate state={automation}>
            {(data) => (
              <Grid cols={3}>
                <Stat label="Tindakan 30 hari" value={fmtNum(data.cards.actions)} note={data.cards.success === null ? "Belum ada pesan otomatis" : `${data.cards.success}% berhasil tanpa campur tangan`} />
                <Stat label="Waktu admin dihemat" value={`${data.cards.hoursSaved.toLocaleString("id-ID")} jam`} note="perkiraan 30 hari dibanding manual" tone="green" />
                <Stat label="Aturan tambahan aktif" value={fmtNum(data.cards.active)} note={`${data.cards.automatic} otomatis`} />
              </Grid>
            )}
          </AutomationGate>
          <LevelsCard />
          <CorrectionsCard />
          <PerformanceCards />
        </>
      )}
      {o?.migrated && tab === "pengaturan" && (
        <>
          <AgentSwitch d={o} />
          <AiCard />
          <ConversationAi settings={o.settings} />
          <SlikAutoCard key={JSON.stringify([o.settings.slikNoticeApproved, o.settings.slikPdfApproved, o.settings.autoBi])} settings={o.settings} />
          <AutomationGate state={automation}>{(data, send) => <Guardrails key={JSON.stringify(data.settings)} data={data} send={send} />}</AutomationGate>
        </>
      )}
    </>
  );
}

export function CompanionPage() {
  const w = useQuery({ queryKey: ["v2", "workspace"], queryFn: () => api({ resource: "workspace" }) });
  const router = useRouter();
  const params = useSearchParams();
  const tab: CompanionTab = isTab(params.get("tab")) ? (params.get("tab") as CompanionTab) : "insight";
  const pending: number = useAgent({ resource: "companion" }, { refetchInterval: 60_000 }).data?.docsPending ?? 0;
  if (w.isLoading) return <Skeleton />;
  if (!isInternal(w.data?.role)) return <Sheet><Notice tone="warn">Agen pendamping hanya untuk admin SiapKPR.</Notice></Sheet>;
  return (
    <Sheet>
      <PageHeader
        title="Agen pendamping"
        desc="Jennie mendampingi nasabah dari dokumen sampai program selesai lewat WhatsApp. Angka, tanggal, dan keputusan uang selalu dari database; Jennie hanya menyampaikannya."
        actions={
          <>
            <Button variant="secondary" href="/operations/simulator">Simulasi chat</Button>
            <Button variant="secondary" href="/operations/whatsapp">Koneksi WhatsApp</Button>
          </>
        }
      />
      <Pills items={companionTabs.map(([key, label]) => ({ key, label, ...(key === "dokumen" && pending ? { count: pending } : {}) }))} value={tab} onChange={(key) => router.replace(`/operations/companion?tab=${key}`)} />
      <Body tab={tab} />
    </Sheet>
  );
}
