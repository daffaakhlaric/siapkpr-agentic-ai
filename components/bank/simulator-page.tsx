"use client";
// Simulasi percakapan agen. Kanal "Di layar": kamu berperan sebagai nasabah sekaligus admin, tidak ada pesan sungguhan.
// Kanal "WhatsApp": agen mengirim pesan sungguhan (bertanda [SIMULASI]) ke nomor admin dan nasabah dibalas dari HP itu.
// Keduanya memakai nasabah karangan dan tidak menyimpan apa pun ke database.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { SimCommand, SimKind } from "@/lib/v4/agent/simulator";
import type { SimView } from "@/lib/v4/agent/simulator";
import { Badge, Button, Card, Empty, Grid, Input, Notice, PageHeader, Segmented, fmtDate, fmtRp, fmtWhen } from "./ui";

type Channel = "screen" | "whatsapp";
type View = SimView & { channel?: Channel; adminLast4?: string | null };
type Availability = { ok: boolean; reason?: string; adminLast4: string | null };

async function call(path: string, body?: unknown) {
  const { data } = await supabase!.auth.getSession();
  const response = await fetch("/api/agent/sim" + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${data.session?.access_token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!response.ok) throw new Error((await response.json()).error || "Simulasi gagal.");
  return response;
}

const quickReplies = ["Halo kak", "Kapan jatuh temponya?", "Sudah terkumpul berapa?", "Besok saya transfer ya", "Sudah saya transfer", "Mana surat yang harus saya ttd?", "Boleh minta keringanan?", "STOP"];
const declarationStatus: Record<string, string> = { draft: "Draf", generated: "PDF dibuat", awaiting_signature: "Menunggu tanda tangan", signed: "Ditandatangani, belum diverifikasi", verified: "Terverifikasi", rejected: "Ditolak", superseded: "Diganti" };
const row = { display: "flex", gap: 8, flexWrap: "wrap" } as const;

export function SimulatorPage() {
  const [view, setView] = useState<View | null>(null);
  const [kind, setKind] = useState<SimKind>("saving");
  const [channel, setChannel] = useState<Channel>("screen");
  const [wa, setWa] = useState<Availability | null>(null);
  const [ended, setEnded] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chat = useRef<HTMLDivElement>(null);
  const viaWa = channel === "whatsapp";
  // Kanal yang sedang dipilih: jawaban yang datang setelah kanal diganti diabaikan (tidak menimpa tampilan kanal lain).
  const current = useRef<Channel>("screen");
  current.current = channel;
  // Kanal WhatsApp sedang dimulai: halaman memantau sesi tanpa menunggu jawaban "Mulai" (worker masih mengirim pesan berjeda).
  const [starting, setStarting] = useState(false);

  async function load(path: string, body?: Record<string, unknown>) {
    const ch = current.current;
    setBusy(true);
    setError(null);
    try {
      const next = (await (await call(path, body && { ...body, ...(ch === "whatsapp" ? { channel: ch } : {}) })).json()).view as View | null;
      if (current.current !== ch) return;
      setView(next);
      setEnded(false);
    } catch (e) {
      if (current.current !== ch) return;
      const msg = e instanceof Error ? e.message : String(e);
      if (/sudah berakhir/.test(msg)) {
        setView(null);
        setEnded(true);
      } else setError(msg);
    } finally {
      setBusy(false);
    }
  }
  const waStatus = () => call("?channel=whatsapp").then((r) => r.json() as Promise<{ view: View | null; available?: Availability }>);
  // Saat dibuka: sesi WhatsApp yang masih berjalan dilanjutkan; bila tidak ada, tampilkan simulasi di layar milik akun ini.
  useEffect(() => {
    void waStatus()
      .then((d) => {
        setWa(d.available ?? null);
        if (d.view) {
          setChannel("whatsapp");
          setView(d.view);
        } else void load("");
      })
      .catch((e) => {
        setWa({ ok: false, reason: e instanceof Error ? e.message : String(e), adminLast4: null });
        void load("");
      });
  }, []);
  // Kanal WhatsApp: balasan datang dari HP admin, jadi percakapan diperbarui tiap 3 detik (juga selama sesi sedang dimulai).
  useEffect(() => {
    if (!viaWa || (!view && !starting)) return;
    const t = setInterval(() => {
      waStatus()
        .then((d) => {
          if (current.current !== "whatsapp") return;
          if (d.view) {
            setView(d.view);
            setStarting(false);
          } else if (!starting) {
            setEnded(true);
            setView(null);
          }
        })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(t);
  }, [viaWa, !!view, starting]);
  /** Mulai lewat WhatsApp: kirim perintah, lalu andalkan pemantauan; jawaban perintah yang lambat tidak menahan halaman. */
  async function startWa() {
    setStarting(true);
    setEnded(false);
    setError(null);
    setView(null);
    const giveUp = setTimeout(() => setStarting((s) => (s ? (setError("Simulasi belum terlihat setelah 60 detik. Muat ulang halaman."), false) : s)), 60_000);
    try {
      const next = (await (await call("", { action: "start", kind, channel: "whatsapp" })).json()).view as View | null;
      if (next && current.current === "whatsapp") setView(next);
      setStarting(false);
    } catch (e) {
      // Galat jaringan saat menunggu: sesi bisa saja sudah berjalan, pemantauan yang memastikan.
      const msg = e instanceof Error ? e.message : String(e);
      if (!/tidak berjalan|Failed to fetch|NetworkError|timeout/i.test(msg)) {
        setError(msg);
        setStarting(false);
      }
    } finally {
      clearTimeout(giveUp);
    }
  }
  useEffect(() => {
    chat.current?.scrollTo({ top: chat.current.scrollHeight });
  }, [view?.transcript.length]);

  const run = (command: SimCommand) => load("", { action: "run", command });
  const openPdf = async (id: string) => {
    try {
      window.open(URL.createObjectURL(await (await call("?pdf=" + encodeURIComponent(id))).blob()), "_blank");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const say = (message: string) => {
    if (!message.trim()) return;
    setText("");
    void run({ type: "say", text: message });
  };
  const switchChannel = (c: Channel) => {
    setChannel(c);
    setView(null);
    setEnded(false);
    setError(null);
    current.current = c;
    if (c === "screen") void load("");
    else
      void waStatus()
        .then((d) => {
          setWa(d.available ?? null);
          if (current.current === "whatsapp") setView(d.view);
        })
        .catch((e) => setWa({ ok: false, reason: e instanceof Error ? e.message : String(e), adminLast4: null }));
  };
  const waLabel = `Lewat WhatsApp ke nomor admin${wa?.adminLast4 ? ` (•••• ${wa.adminLast4})` : ""}`;
  const blocked = viaWa && wa && !wa.ok;
  const remaining = view?.docs?.remaining ?? [];

  return (
    <>
      <PageHeader title="Simulasi chat" desc="Coba alur agen dari awal sampai program selesai dengan nasabah contoh. Tidak ada data yang disimpan." />
      <div style={{ ...row, alignItems: "center", marginBottom: 16 }}>
        <Segmented label="Kanal simulasi" value={channel} onChange={switchChannel} options={[["screen", "Di layar"], ["whatsapp", waLabel]]} />
        <Segmented label="Jenis program" value={kind} onChange={setKind} options={[["saving", "Save to Own"], ["debt", "Pelunasan utang"]]} />
        <Button size="sm" disabled={busy || starting || !!blocked} onClick={() => (viaWa ? startWa() : load("", { action: "start", kind }))}>{starting ? "Memulai…" : view ? "Mulai ulang" : "Mulai simulasi"}</Button>
        {viaWa && view && <Button size="sm" variant="danger" disabled={busy} onClick={() => load("", { action: "stop" })}>Hentikan simulasi</Button>}
      </div>
      {blocked && <Notice tone="warn">{wa!.reason}</Notice>}
      {viaWa && !blocked && (
        <Notice tone="info">
          Agen mengirim pesan sungguhan ke WhatsApp nomor admin{wa?.adminLast4 ? ` (•••• ${wa.adminLast4})` : ""}, diawali <b>[SIMULASI]</b>. Balas dari HP itu sebagai nasabah: teks, foto, atau PDF berkas (beri keterangan, mis. "rek koran"). Mulai dari tahap minta berkas. Sesi berakhir setelah 2 jam tanpa aktivitas.
        </Notice>
      )}
      {ended && <Notice tone="warn">Sesi simulasi sudah berakhir. Tekan Mulai simulasi untuk mengulang.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {starting && !view && <Notice tone="info">Memulai simulasi dan mengirim pesan pertama ke WhatsApp… Percakapan muncul di sini begitu sesi siap.</Notice>}
      {!view ? (
        <Empty title="Belum ada simulasi">Pilih kanal dan jenis program lalu tekan Mulai simulasi.</Empty>
      ) : (
        <Grid cols="split">
          <Card title="Percakapan" sub={`${viaWa ? "Nomor admin sebagai nasabah" : "Budi Contoh"} · hari simulasi ${fmtDate(view.date)}`}>
            <div ref={chat} style={{ maxHeight: 460, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, padding: "4px 0" }}>
              {view.transcript.map((m) => (
                <div key={m.id} style={{ alignSelf: m.from === "nasabah" ? "flex-end" : "flex-start", maxWidth: "85%" }}>
                  <p className="bk-quote" style={{ margin: 0, whiteSpace: "pre-wrap", background: m.from === "nasabah" ? "#dcf5e7" : undefined }}>{m.body}</p>
                  <span className="bk-sub">{m.from === "nasabah" ? "Nasabah" : "Agen"} · {fmtWhen(m.at)}</span>
                </div>
              ))}
            </div>
            {viaWa ? (
              <p className="bk-sub" style={{ marginTop: 12 }}>Balas dari WhatsApp nomor admin. Percakapan di sini diperbarui otomatis.</p>
            ) : (
              <>
                <form style={{ display: "flex", gap: 8, marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); say(text); }}>
                  <Input aria-label="Balasan nasabah" placeholder="Ketik sebagai nasabah…" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
                  <Button size="sm" type="submit" disabled={busy}>Kirim</Button>
                </form>
                <div style={{ ...row, marginTop: 8 }}>
                  {quickReplies.map((q) => <Button key={q} size="sm" variant="ghost" disabled={busy} onClick={() => say(q)}>{q}</Button>)}
                </div>
                <div style={{ ...row, marginTop: 8 }}>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "send_proof", correct: true, caption: "bukti transfer" })}>Kirim bukti benar</Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "send_proof", correct: false, caption: "bukti transfer" })}>Kirim bukti salah nominal</Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "send_signed", format: "pdf" })}>Kirim surat ber-TTD (PDF)</Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "send_signed", format: "photo" })}>Kirim foto tanpa keterangan</Button>
                </div>
              </>
            )}
          </Card>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {view.stage === "onboarding" && (
              <Card title="Berkas pengajuan" sub="Tahap baru bergabung: program belum aktif">
                {view.docs.received.map((d) => <p key={d} className="bk-sub"><Badge tone="green">Diterima</Badge> {d}</p>)}
                {remaining.map((d) => <p key={d} className="bk-sub"><Badge tone="amber">Kurang</Badge> {d}</p>)}
                <div style={row}>
                  <Button size="sm" disabled={busy || remaining.length > 0} onClick={() => run({ type: "activate_program" })}>Aktifkan program</Button>
                </div>
                {remaining.length > 0 && <p className="bk-sub">Aktifkan program setelah semua berkas diterima.</p>}
              </Card>
            )}
            <Card title="Waktu">
              <div style={row}>
                <Button size="sm" disabled={busy} onClick={() => run({ type: "next_day", days: 1 })}>Maju 1 hari</Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "next_day", days: 3 })}>Maju 3 hari</Button>
                {view.stage !== "onboarding" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "next_due" })}>Ke jatuh tempo berikutnya</Button>}
              </div>
              {view.stage !== "onboarding" && (
                <p className="bk-sub">
                  Dibayar {view.progress.paid} dari {view.progress.total}
                  {view.progress.target ? ` · terkumpul ${fmtRp(view.progress.collected)} dari ${fmtRp(view.progress.target)}` : ""}
                  {view.complete ? " · program selesai" : view.progress.nextDue ? ` · jatuh tempo ${fmtDate(view.progress.nextDue)}` : ""}
                </p>
              )}
            </Card>
            <Card title="Langkah admin">
              <div style={row}>
                <Button size="sm" disabled={busy || view.stage === "onboarding"} onClick={() => run({ type: "admin_request_signature" })}>Minta tanda tangan</Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "admin_verify_signature" })}>Verifikasi surat</Button>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "admin_reject_signature" })}>Tolak surat</Button>
                {view.kind === "debt" && view.stage !== "onboarding" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "admin_close_facility" })}>Konfirmasi lunas kreditur</Button>}
                {view.paused && <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "release" })}>Kembalikan ke agen</Button>}
              </div>
              {view.paused && <Notice tone="warn">Percakapan diambil alih admin; agen berhenti mengirim.</Notice>}
              {view.declarations.map((d) => (
                <p key={d.id} className="bk-sub">
                  {d.title}: <Badge tone={d.status === "verified" ? "green" : "amber"}>{declarationStatus[d.status] ?? d.status}</Badge>{" "}
                  {!viaWa && ["awaiting_signature", "rejected"].includes(d.status) && <Button size="sm" variant="ghost" onClick={() => openPdf(d.id)}>Lihat salinan WA</Button>}
                </p>
              ))}
            </Card>
            <Card title={`Menunggu persetujuan (${view.approvals.length})`}>
              {!view.approvals.length && <p className="bk-sub">Tidak ada.</p>}
              {view.approvals.map((a) => (
                <div key={a.id} className="bk-proposal">
                  <span className="bk-sub">{a.trigger}{a.attachment ? " · dengan lampiran surat" : ""}</span>
                  <p className="bk-quote">{a.body}</p>
                  <div style={row}>
                    <Button size="sm" disabled={busy} onClick={() => run({ type: "approve", id: a.id })}>Setujui dan kirim</Button>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run({ type: "reject", id: a.id })}>Tolak</Button>
                  </div>
                </div>
              ))}
            </Card>
            <Card title="Antrean admin">
              {!view.escalations.length && !view.proofs.some((p) => p.status === "perlu_cek") && <p className="bk-sub">Tidak ada.</p>}
              {view.escalations.map((e) => <p key={e.id} className="bk-sub">{e.reason}</p>)}
              {view.proofs.filter((p) => p.status === "perlu_cek").map((p) => (
                <p key={p.id} className="bk-sub">
                  Bukti {fmtRp(p.amount)}: {p.reason} <Button size="sm" variant="secondary" disabled={busy} onClick={() => run({ type: "validate_proof", id: p.id })}>Validasi manual</Button>
                </p>
              ))}
            </Card>
          </div>
        </Grid>
      )}
    </>
  );
}
