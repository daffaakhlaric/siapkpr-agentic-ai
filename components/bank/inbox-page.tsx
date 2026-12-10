"use client";
// Inbox WhatsApp admin SiapKPR (seperti Qontak/Qiscus): semua percakapan di satu layar, balas langsung, lihat siapa yang
// menjawab (Agen AI atau Admin), dan beri label. Membalas = mengambil alih; agen aktif lagi 1 jam setelah pesan admin terakhir.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Search, Send, Tag, X } from "lucide-react";
import { agentApi } from "@/lib/v4/agent/client";
import type { InboxRow } from "@/lib/v4/agent/inbox";
import { openLeadFile } from "./wa-files";
import { Avatar, Badge, Button, Empty, Input, Notice, PageHeader, QueryState, Segmented, Select, TextLink, type Tone } from "./ui";

type Filter = "all" | "unread" | "admin" | "attention";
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
const who: Record<Message["author"], string> = { customer: "Nasabah", agent: "Agen AI", admin: "Admin" };

function handlerChip(r: Pick<InboxRow, "handler" | "resume_at" | "paused_reason">): [string, Tone] {
  if (r.handler === "agent") return ["Agen AI", "green"];
  if (r.handler === "admin") return [r.resume_at ? `Admin · agen aktif lagi ${clock(r.resume_at)}` : "Ditangani admin", "blue"];
  if (r.handler === "escalated") return ["Perlu admin", "amber"];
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
  const [label, setLabel] = useState("");
  const [term, setTerm] = useState("");
  const rows = list.data?.rows ?? [];
  const counts = useMemo(() => ({ unread: rows.filter((r) => r.unread).length, admin: rows.filter((r) => r.handler === "admin").length, attention: rows.filter((r) => r.handler === "escalated").length }), [rows]);
  const shown = rows.filter((r) =>
    (filter === "all" || (filter === "unread" && r.unread) || (filter === "admin" && r.handler === "admin") || (filter === "attention" && r.handler === "escalated")) &&
    (!label || r.labels.includes(label)) &&
    (!term.trim() || r.name.toLowerCase().includes(term.trim().toLowerCase())));
  // Membuka percakapan menandainya sudah dibaca.
  async function open(r: InboxRow) {
    setSelected(r.lead_id);
    if (r.unread && list.data?.migrated) {
      await agentApi({ action: "inbox-read", lead_id: r.lead_id }, "POST").catch(() => null);
      await qc.invalidateQueries({ queryKey: ["agent"] });
    }
  }

  return (
    <div className="bk-page">
      <PageHeader title="Inbox" desc="Semua percakapan WhatsApp nasabah di satu tempat. Balas langsung dari sini; membalas menjeda agen AI 1 jam untuk nasabah itu, lalu agen aktif lagi untuk pengingat dan follow-up." />
      {list.data && !list.data.migrated && <Notice tone="warn">Migrasi inbox (202612120001) belum dijalankan: label, status dibaca, dan aktif-lagi-otomatis setelah 1 jam belum tersedia. Percakapan dan balasan tetap bisa dipakai.</Notice>}
      {!list.data ? (
        <QueryState q={list} />
      ) : (
        <div className={"bk-inbox" + (selected ? " has-thread" : "")}>
          <section className="bk-inbox-list" aria-label="Daftar percakapan">
            <div className="bk-inbox-tools">
              <label className="bk-inbox-search">
                <Search size={16} aria-hidden="true" />
                <input aria-label="Cari nama nasabah" placeholder="Cari nama nasabah" value={term} onChange={(e) => setTerm(e.target.value)} />
              </label>
              <Segmented label="Saring percakapan" value={filter} onChange={setFilter} options={[["all", "Semua"], ["unread", `Belum dibaca ${counts.unread}`], ["admin", `Admin ${counts.admin}`], ["attention", `Perlu admin ${counts.attention}`]]} />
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
            {selected ? <Thread leadId={selected} labels={list.data.labels} migrated={list.data.migrated} onBack={() => setSelected(null)} /> : <div className="bk-inbox-empty"><Empty title="Pilih percakapan">Pilih nasabah di kiri untuk membaca dan membalas chat.</Empty></div>}
          </section>
        </div>
      )}
    </div>
  );
}

function Thread({ leadId, labels: known, migrated, onBack }: { leadId: string; labels: string[]; migrated: boolean; onBack: () => void }) {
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
          <TextLink href={`/leads/${leadId}?tab=percakapan`}>{name}</TextLink>
          <span className="bk-sub">{consent ? consent.phone : "Nomor belum ada"}{d.sharedWith > 0 ? ` · nomor juga dipakai ${d.sharedWith} nasabah lain` : ""}</span>
        </div>
        <div className="bk-inbox-control">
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
          <span className="bk-sub">Membalas menjeda agen AI untuk nasabah ini. Agen aktif lagi 1 jam setelah pesan admin terakhir.</span>
        </form>
      ) : (
        <div className="bk-inbox-compose"><span className="bk-sub">{consent?.opted_out_at ? "Nasabah sudah berhenti (STOP). Pesan tidak bisa dikirim." : "Nomor WhatsApp nasabah belum tercatat."}</span></div>
      )}
    </>
  );
}
