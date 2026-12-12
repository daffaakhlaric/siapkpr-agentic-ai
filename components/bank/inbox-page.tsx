"use client";
// Inbox WhatsApp admin SiapKPR (seperti Qontak/Qiscus): semua percakapan di satu layar, balas langsung, lihat siapa yang
// menjawab (Agen AI atau Admin), dan beri label. Membalas = mengambil alih; agen aktif lagi 1 jam setelah pesan admin terakhir.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, PanelRight, Search, Send, Tag, X } from "lucide-react";
import { agentApi } from "@/lib/v4/agent/client";
import type { InboxRow } from "@/lib/v4/agent/inbox";
import { INBOX_STAGES, inboxStageLabels, type InboxStage, type JourneyStep } from "@/lib/v4/companion/inbox-stage";
import { mappingLabel, openLeadFile } from "./wa-files";
import { Avatar, Badge, Button, Empty, Input, Notice, PageHeader, QueryState, Segmented, Select, TextLink, fmtWhen, type Tone } from "./ui";

type Filter = "all" | "unread" | "admin" | "attention" | "agent";
type InboxData = { migrated: boolean; rows: InboxRow[]; labels: string[] };
type Message = { id: string; direction: "in" | "out"; author: "customer" | "agent" | "admin"; body: string; status: string; at: string; file: string | null };
type Conversation = {
  migrated: boolean;
  name: string | null;
  enabled: boolean;
  consent: { phone: string; opted_in_at: string | null; opted_out_at: string | null; paused: boolean; paused_reason: string | null } | null;
  inbox: { labels: string[]; read_at: string | null; resume_at: string | null };
  sharedWith: number;
  messages: Message[];
};

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "N";
const time = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" }) === d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  return d.toLocaleString("id-ID", today ? { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" } : { day: "numeric", month: "short", timeZone: "Asia/Jakarta" });
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
const who: Record<Message["author"], string> = { customer: "Nasabah", agent: "Jennie", admin: "Admin" };
const stageText = (s: InboxStage | undefined) => (s ? inboxStageLabels[s] : "");
/** Penanda tahap: kotak kecil berwarna + nama tahap (warna tidak berdiri sendiri). */
function StageTag({ stage }: { stage?: InboxStage }) {
  if (!stage) return null;
  return <span className="bk-stage-tag" data-stage={stage}><i aria-hidden="true" />{inboxStageLabels[stage]}</span>;
}

function handlerChip(r: Pick<InboxRow, "handler" | "resume_at" | "paused_reason">): [string, Tone] {
  if (r.handler === "agent") return ["Jennie menangani", "green"];
  if (r.handler === "admin") return [r.resume_at ? `Admin · agen aktif lagi ${clock(r.resume_at)}` : "Ditangani admin", "blue"];
  if (r.handler === "escalated") return ["Perlu Anda", "amber"];
  if (r.handler === "stopped") return ["Berhenti (opt-out)", "grey"];
  return ["Belum ada kontak", "grey"];
}

export function InboxPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["agent", { resource: "inbox" }], queryFn: () => agentApi<InboxData>({ resource: "inbox" }), refetchInterval: 5000 });
  // ?lead=<id>: buka percakapan tertentu (tautan dari detail nasabah atau notifikasi).
  const params = useSearchParams();
  const [selected, setSelected] = useState<string | null>(params?.get("lead") ?? null);
  const [filter, setFilter] = useState<Filter>("all");
  const [stageFilter, setStageFilter] = useState<InboxStage | "">("");
  const [panel, setPanel] = useState(true);
  const [label, setLabel] = useState("");
  const [term, setTerm] = useState("");
  const rows = list.data?.rows ?? [];
  const counts = useMemo(() => ({ unread: rows.filter((r) => r.unread).length, admin: rows.filter((r) => r.handler === "admin").length, attention: rows.filter((r) => r.handler === "escalated").length, agent: rows.filter((r) => r.handler === "agent").length }), [rows]);
  const stageCounts = useMemo(() => Object.fromEntries(INBOX_STAGES.map((k) => [k, rows.filter((r) => r.stage === k).length])) as Record<InboxStage, number>, [rows]);
  const shown = rows.filter((r) =>
    (filter === "all" || (filter === "unread" && r.unread) || (filter === "admin" && r.handler === "admin") || (filter === "attention" && r.handler === "escalated") || (filter === "agent" && r.handler === "agent")) &&
    (!stageFilter || r.stage === stageFilter) &&
    (!label || r.labels.includes(label)) &&
    (!term.trim() || r.name.toLowerCase().includes(term.trim().toLowerCase())));
  const selectedRow = rows.find((r) => r.lead_id === selected) ?? null;
  // Membuka percakapan menandainya sudah dibaca.
  async function open(r: InboxRow) {
    setSelected(r.lead_id);
    if (r.unread && list.data?.migrated) {
      await agentApi({ action: "inbox-read", lead_id: r.lead_id }, "POST").catch(() => null);
      await qc.invalidateQueries({ queryKey: ["agent"] });
    }
  }

  const folders: [Filter, string, number | null][] = [["all", "Semua", rows.length], ["attention", "Perlu Anda", counts.attention], ["agent", "Ditangani Jennie", counts.agent], ["admin", "Ditangani admin", counts.admin], ["unread", "Belum dibaca", counts.unread]];
  return (
    <div className="bk-page">
      <PageHeader title="Inbox" desc="Semua percakapan WhatsApp nasabah di satu tempat, dikelompokkan menurut tahap prosesnya. Balas langsung dari sini; membalas menjeda Jennie 1 jam untuk nasabah itu, lalu Jennie aktif lagi untuk pengingat dan follow-up." />
      {list.data && !list.data.migrated && <Notice tone="warn">Migrasi inbox (202612120001) belum dijalankan: label, status dibaca, dan aktif-lagi-otomatis setelah 1 jam belum tersedia. Percakapan dan balasan tetap bisa dipakai.</Notice>}
      {!list.data ? (
        <QueryState q={list} />
      ) : (
        <div className={"bk-inbox hub" + (selected ? " has-thread" : "") + (panel ? " with-panel" : "")}>
          <nav className="bk-inbox-folders" aria-label="Folder dan tahap nasabah">
            {folders.map(([k, l, n]) => (
              <button key={k} type="button" className={"bk-folder" + (filter === k ? " on" : "")} aria-pressed={filter === k} onClick={() => setFilter(k)}>
                <span>{l}</span><span className={"bk-folder-n" + (k === "attention" && n ? " attention" : "")}>{n}</span>
              </button>
            ))}
            <div className="bk-folder-title">Tahap nasabah</div>
            {INBOX_STAGES.map((k) => (
              <button key={k} type="button" className={"bk-folder" + (stageFilter === k ? " on" : "")} aria-pressed={stageFilter === k} onClick={() => setStageFilter(stageFilter === k ? "" : k)}>
                <span className="bk-stage-tag" data-stage={k}><i aria-hidden="true" />{inboxStageLabels[k]}</span><span className="bk-folder-n">{stageCounts[k]}</span>
              </button>
            ))}
            <div className="bk-folder-title">Kanal</div>
            <div className="bk-folder static"><span>WhatsApp utama</span><span className="bk-folder-n">{rows.length}</span></div>
          </nav>
          <section className="bk-inbox-list" aria-label="Daftar percakapan">
            <div className="bk-inbox-tools">
              <label className="bk-inbox-search">
                <Search size={16} aria-hidden="true" />
                <input aria-label="Cari nama nasabah" placeholder="Cari nama nasabah" value={term} onChange={(e) => setTerm(e.target.value)} />
              </label>
              <div className="bk-inbox-compact">
                <Segmented label="Saring percakapan" value={filter === "agent" ? "all" : filter} onChange={setFilter} options={[["all", "Semua"], ["unread", `Belum dibaca ${counts.unread}`], ["admin", `Admin ${counts.admin}`], ["attention", `Perlu Anda ${counts.attention}`]]} />
                <Select aria-label="Saring tahap" value={stageFilter} onChange={(v) => setStageFilter(v as InboxStage | "")} placeholder="Semua tahap" options={INBOX_STAGES.map((k) => [k, `${inboxStageLabels[k]} (${stageCounts[k]})`] as [string, string])} />
              </div>
              {list.data.labels.length > 0 && (
                <Select aria-label="Saring label" value={label} onChange={setLabel} placeholder="Semua label" options={list.data.labels.map((l) => [l, l] as [string, string])} />
              )}
            </div>
            {!shown.length ? (
              <div style={{ padding: 16 }}><Empty title={rows.length ? "Tidak ada percakapan yang cocok" : "Belum ada percakapan"}>{rows.length ? "Ubah saringan atau pencarian." : "Percakapan muncul setelah nasabah opt-in atau mengirim pesan."}</Empty></div>
            ) : (
              <ul className="bk-inbox-rows">
                {shown.map((r) => {
                  const [chip, tone] = handlerChip(r);
                  return (
                    <li key={r.lead_id}>
                      <button type="button" className={"bk-inbox-row" + (r.lead_id === selected ? " on" : "") + (r.unread ? " unread" : "")} aria-current={r.lead_id === selected ? "true" : undefined} onClick={() => void open(r)}>
                        <Avatar text={initials(r.name)} />
                        <span className="bk-inbox-main">
                          <span className="bk-inbox-top">
                            <b>{r.name}</b>
                            <span className="bk-inbox-time">{r.last ? time(r.last.at) : ""}</span>
                          </span>
                          <span className="bk-inbox-preview">
                            {r.last ? <>{r.last.author !== "customer" && <em>{who[r.last.author as Message["author"]] ?? ""}: </em>}{r.last.body}</> : "Belum ada pesan"}
                          </span>
                          <span className="bk-inbox-tags">
                            <StageTag stage={r.stage} />
                            <Badge tone={tone}>{chip}</Badge>
                            {r.labels.map((l) => <span key={l} className="bk-inbox-label">{l}</span>)}
                          </span>
                        </span>
                        {r.unread && <span className="bk-inbox-dot" aria-label="Belum dibaca" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className="bk-inbox-thread" aria-label="Percakapan">
            {selected ? <Thread leadId={selected} stage={selectedRow?.stage} labels={list.data.labels} migrated={list.data.migrated} onBack={() => setSelected(null)} panelOpen={panel} onTogglePanel={() => setPanel((v) => !v)} /> : <div className="bk-inbox-empty"><Empty title="Pilih percakapan">Pilih nasabah di kiri untuk membaca dan membalas chat.</Empty></div>}
          </section>
          {panel && selected && <LeadPanel leadId={selected} name={selectedRow?.name ?? "Nasabah"} />}
        </div>
      )}
    </div>
  );
}

export function Thread({ leadId, stage, labels: known, migrated, onBack, panelOpen, onTogglePanel }: { leadId: string; stage?: InboxStage; labels: string[]; migrated: boolean; onBack: () => void; panelOpen: boolean; onTogglePanel: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["agent", { resource: "conversation", lead_id: leadId }], queryFn: () => agentApi<Conversation>({ resource: "conversation", lead_id: leadId }), refetchInterval: 4000 });
  const [text, setText] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const d = q.data;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [d?.messages.length, leadId]);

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
  if (!d) return <div style={{ padding: 24 }}><QueryState q={q} /></div>;
  const consent = d.consent;
  const optedIn = !!consent?.opted_in_at && !consent.opted_out_at;
  const handler = !consent ? "none" : !optedIn ? "stopped" : !consent.paused ? "agent" : consent.paused_reason === "Diambil alih admin." ? "admin" : "escalated";
  const [chip, tone] = handlerChip({ handler, resume_at: d.inbox.resume_at, paused_reason: consent?.paused_reason ?? null });
  const labels = d.inbox.labels;
  const saveLabels = (next: string[]) => act({ action: "labels", lead_id: leadId, labels: next });
  const name = d.name ?? "Nasabah";

  return (
    <>
      <header className="bk-inbox-head">
        <button type="button" className="bk-inbox-back" aria-label="Kembali ke daftar" onClick={onBack}><ArrowLeft size={18} /></button>
        <Avatar text={initials(name)} />
        <div className="bk-inbox-who">
          <span className="bk-inbox-nameline"><TextLink href={`/leads/${leadId}?tab=percakapan`}>{name}</TextLink><StageTag stage={stage} /></span>
          <span className="bk-sub">{consent ? consent.phone : "Nomor belum ada"}{d.sharedWith > 0 ? ` · nomor juga dipakai ${d.sharedWith} nasabah lain` : ""}</span>
        </div>
        <div className="bk-inbox-control">
          <button type="button" className="bk-inbox-panel-toggle" aria-pressed={panelOpen} aria-label={panelOpen ? "Sembunyikan panel nasabah" : "Tampilkan panel nasabah"} title="Panel nasabah" onClick={onTogglePanel}><PanelRight size={17} /></button>
          <Badge tone={tone} title={consent?.paused_reason ?? undefined}>{chip}</Badge>
          {optedIn && (consent!.paused
            ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => act({ action: "release", lead_id: leadId })}>Kembalikan ke agen</Button>
            : <Button size="sm" variant="secondary" disabled={busy} onClick={() => act({ action: "takeover", lead_id: leadId })}>Ambil alih</Button>)}
        </div>
      </header>
      {migrated && (
        <div className="bk-inbox-labels">
          <Tag size={15} aria-hidden="true" />
          {labels.map((l) => (
            <span key={l} className="bk-inbox-label">{l}<button type="button" aria-label={`Hapus label ${l}`} disabled={busy} onClick={() => void saveLabels(labels.filter((x) => x !== l))}><X size={12} /></button></span>
          ))}
          <form onSubmit={(e) => { e.preventDefault(); if (newLabel.trim()) void saveLabels([...labels, newLabel]).then((ok) => ok && setNewLabel("")); }}>
            <input aria-label="Tambah label" list={`inbox-labels-${leadId}`} placeholder={labels.length ? "Tambah label" : "Tambah label, mis. prioritas"} maxLength={30} value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
            <datalist id={`inbox-labels-${leadId}`}>{known.filter((l) => !labels.includes(l)).map((l) => <option key={l} value={l} />)}</datalist>
          </form>
        </div>
      )}
      {error && <div style={{ padding: "0 20px" }}><Notice tone="error">{error}</Notice></div>}
      <div className="bk-inbox-messages">
        {!d.messages.length ? (
          <Empty title="Belum ada pesan" />
        ) : (
          <ol className="bk-chat bk-inbox-chat">
            {d.messages.map((m) => (
              <li key={m.id} className={m.direction + " " + m.author}>
                <small className="bk-inbox-author">{who[m.author]}</small>
                <p>{m.body}</p>
                {m.file && <Button size="sm" variant="secondary" onClick={() => openLeadFile(leadId, m.file!).catch((e) => setError(e instanceof Error ? e.message : String(e)))}>Unduh berkas</Button>}
                <small>{time(m.at)}{m.direction === "out" ? ` · ${m.status}` : ""}</small>
              </li>
            ))}
          </ol>
        )}
        <div ref={end} />
      </div>
      {optedIn ? (
        <form className="bk-inbox-compose" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && (await act({ action: "send", lead_id: leadId, text }))) setText(""); }}>
          <Input aria-label="Balas sebagai admin" placeholder="Tulis balasan sebagai admin…" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          <Button disabled={busy || !text.trim()} type="submit"><Send size={15} /> Kirim</Button>
          <span className="bk-sub">Membalas menjeda Jennie untuk nasabah ini. Jennie aktif lagi 1 jam setelah pesan admin terakhir.</span>
        </form>
      ) : (
        <div className="bk-inbox-compose"><span className="bk-sub">{consent?.opted_out_at ? "Nasabah sudah berhenti (STOP). Pesan tidak bisa dikirim." : "Nomor WhatsApp nasabah belum tercatat."}</span></div>
      )}
    </>
  );
}

type Panel = {
  stage: InboxStage;
  stage_label: string;
  journey: JourneyStep[];
  facts: { phone: string | null; source: string | null; project: string | null; program: string | null; programs: number };
  files: { id: string; path: string; name: string; mime: string; category: string; created_at: string; mapped: { kind: string; month: string; periods?: string[] } | null }[];
  generated: { id: string; type: string; status: string; title: string }[];
  history: { id: string; at: string; text: string; status: string }[];
};
const declStatus: Record<string, [string, Tone]> = { draft: ["Draf", "grey"], generated: ["Siap", "blue"], awaiting_signature: ["Menunggu tanda tangan", "amber"], signed: ["Ditandatangani", "blue"], verified: ["Terverifikasi", "green"], rejected: ["Ditolak", "red"], superseded: ["Diganti", "grey"] };

/** Panel kanan Inbox: profil singkat, dokumen (kiriman nasabah dan buatan sistem), riwayat. Hanya membaca. */
export function LeadPanel({ leadId, name }: { leadId: string; name: string }) {
  const [tab, setTab] = useState<"profil" | "dokumen" | "riwayat">("profil");
  const [error, setError] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["agent", { resource: "lead-panel", lead_id: leadId }], queryFn: () => agentApi<Panel>({ resource: "lead-panel", lead_id: leadId }), refetchInterval: 15_000 });
  const d = q.data;
  return (
    <aside className="bk-inbox-panel" aria-label="Panel nasabah">
      <div className="bk-panel-head">
        <Avatar text={initials(name)} />
        <div><b>{name}</b><span className="bk-sub">{d?.facts.phone ?? "Nomor belum ada"}</span></div>
      </div>
      <nav className="bk-panel-tabs" role="tablist">
        {(["profil", "dokumen", "riwayat"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{k === "profil" ? "Profil" : k === "dokumen" ? "Dokumen" : "Riwayat"}</button>
        ))}
      </nav>
      {!d ? (
        <div style={{ padding: 16 }}><QueryState q={q} /></div>
      ) : tab === "profil" ? (
        <div className="bk-panel-body">
          <div className="bk-panel-sec">Perjalanan</div>
          <ol className="bk-journey">
            {d.journey.map((s) => (
              <li key={s.key} className={s.state}>
                <i aria-hidden="true" />
                <span><b>{s.label}</b>{s.at && <small>{fmtWhen(s.at)}</small>}{s.state === "current" && <small>Berikutnya</small>}</span>
              </li>
            ))}
          </ol>
          <div className="bk-panel-sec">Data singkat</div>
          <dl className="bk-panel-facts">
            <dt>Tahap</dt><dd><StageTag stage={d.stage} /></dd>
            <dt>Sumber</dt><dd>{d.facts.source ?? "—"}</dd>
            <dt>Proyek incaran</dt><dd>{d.facts.project ?? "Belum disebut"}</dd>
            <dt>Program</dt><dd>{d.facts.program ?? (d.facts.programs ? `${d.facts.programs} aktif` : "Belum ada")}</dd>
          </dl>
          <TextLink href={`/leads/${leadId}`}>Buka detail nasabah →</TextLink>
        </div>
      ) : tab === "dokumen" ? (
        <div className="bk-panel-body">
          {error && <Notice tone="error">{error}</Notice>}
          <div className="bk-panel-sec">Dikirim nasabah</div>
          {!d.files.length ? <span className="bk-sub">Belum ada berkas dari WhatsApp.</span> : (
            <ul className="bk-panel-docs">
              {d.files.map((f) => (
                <li key={f.id}>
                  <span><b>{f.name}</b><small>{fmtWhen(f.created_at)} · {f.mapped ? mappingLabel(f.mapped) : f.category === "payment_proof" ? "Bukti bayar" : "Belum dipetakan"}</small></span>
                  <span className="bk-panel-doc-actions">
                    <Button size="sm" variant="secondary" onClick={() => openLeadFile(leadId, f.path).catch((e) => setError(e instanceof Error ? e.message : String(e)))}>Buka</Button>
                    {!f.mapped && f.category !== "payment_proof" && <Button size="sm" variant="ghost" href={`/leads/${leadId}?tab=documents`}>Petakan</Button>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="bk-panel-sec">Dibuat sistem</div>
          <ul className="bk-panel-docs">
            {d.generated.map((g) => {
              const [label, tone] = declStatus[g.status] ?? [g.status, "grey" as Tone];
              return (
                <li key={g.id}>
                  <span><b>{g.title}</b><small>Surat pernyataan</small></span>
                  <span className="bk-panel-doc-actions"><Badge tone={tone}>{label}</Badge><Button size="sm" variant="ghost" href={`/leads/${leadId}?tab=sto`}>Buka</Button></span>
                </li>
              );
            })}
            <li><span><b>Hasil SLIK</b><small>Ringkasan dan hasil BI Checking</small></span><span className="bk-panel-doc-actions"><Button size="sm" variant="ghost" href={`/leads/${leadId}?tab=bi`}>Buka</Button></span></li>
            <li><span><b>Resume nasabah</b><small>Ringkasan profil dan penilaian</small></span><span className="bk-panel-doc-actions"><Button size="sm" variant="ghost" href={`/leads/${leadId}?tab=overview`}>Buka</Button></span></li>
          </ul>
        </div>
      ) : (
        <div className="bk-panel-body">
          {!d.history.length ? <span className="bk-sub">Belum ada aktivitas agen.</span> : (
            <ul className="bk-panel-docs">
              {d.history.map((h) => <li key={h.id}><span><b>{h.text}</b><small>{fmtWhen(h.at)} · {h.status}</small></span></li>)}
            </ul>
          )}
        </div>
      )}
    </aside>
  );
}
