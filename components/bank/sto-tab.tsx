"use client";
// Tab "Save to Own" (admin SiapKPR): satu program untuk tabungan DP dan pelunasan utang SLIK yang berjalan bersamaan.
// Alur: susun rencana -> SP (buat, PDF, tinjau, tanda tangan, verifikasi) -> aktifkan -> pantau milestone per bulan.
// Angka dihitung lib/v4/sto-plan.ts; tampilan berjalan dari programView, sama dengan yang dibaca SP dan agen WhatsApp.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { State } from "@/lib/v4/engine";
import { initialEnrichment } from "@/lib/v4/enrichment";
import { programView, rowStatusLabels, type RowStatus } from "@/lib/v4/program-summary";
import { findProject } from "@/lib/v4/projects";
import { dpProgram, periodsFor } from "@/lib/v4/dp-program";
import { stoDebtNumbers } from "@/lib/v4/sto-sp";
import { STO_PERIODS, facilityKey, planSto, prioritizeDebts, slikDebtsToImport, stoBudget, type StoDebtInput, type StoPeriod, type StoRow, type StoTask } from "@/lib/v4/sto-plan";
import { agentApi } from "@/lib/v4/agent/client";
import { api, upload } from "@/lib/v2/client";
import { openLeadFile } from "./wa-files";
import { Badge, Button, Card, Check, Empty, Field, Fields, Grid, Input, MoneyInput, Notice, Progress, Segmented, Stat, fmtDate, fmtNum, fmtRp, type Tone } from "./ui";

type Act = (action: string, data: any) => Promise<unknown>;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
const rowTone: Record<RowStatus, Tone> = { paid: "green", pending: "amber", rejected: "red", overdue: "red", next: "blue", upcoming: "grey" };
/** Bulan setoran pertama: bulan ini bila tanggal setor belum lewat, selain itu bulan depan. */
function firstMonth(day: number, now = today()) {
  const [y, m, d] = now.split("-").map(Number);
  const next = Number(d) >= day ? new Date(Date.UTC(y, m, 1)) : new Date(Date.UTC(y, m - 1, 1));
  return next.toISOString().slice(0, 7);
}

export function StoTab({ id, state, act, canWrite }: { id: string; state: State; act: Act; canWrite: boolean }) {
  const now = today();
  const view = programView(state, "sto", now);
  const p = view?.program ?? null;
  const running = !!p && p.status !== "draft";
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {view && running ? (
        <Grid cols={3}>
          <Stat label="DP terkumpul" value={fmtRp(view.collected)} note={`${view.collectedPct}% dari target ${fmtRp(view.target)}`} />
          <Stat label="Utang lunas" value={`${view.settled} / ${view.facilities}`} note="dengan konfirmasi lunas kreditur" />
          <Stat label="Milestone" value={`${view.tasksDone} / ${view.tasksTotal}`} note={`bulan ${view.currentMonth} dari ${view.months.length}`} />
        </Grid>
      ) : (
        <Notice>
          Save to Own menggabungkan <b>tabungan DP</b> dan <b>pelunasan utang SLIK</b> dalam satu program 3, 6, atau 12 bulan. Rencana disusun otomatis, SP ditandatangani dulu, baru program berjalan. Rekening koran dan slip gaji boleh menyusul.
        </Notice>
      )}
      {!running && <Planner leadId={id} state={state} act={act} canWrite={canWrite} saved={p} />}
      {p && <SpCard id={id} state={state} programId={p.id} act={act} canWrite={canWrite} running={running} />}
      {p && !running && <ActivateCard state={state} programId={p.id} act={act} canWrite={canWrite} />}
      {view && running && <Months view={view} act={act} canWrite={canWrite} />}
    </div>
  );
}

/* ---------- 1. Susun rencana ---------- */
function Planner({ leadId, state, act, canWrite, saved }: { leadId: string; state: State; act: Act; canWrite: boolean; saved: { id: string; terms: any; schedule: unknown[] } | null }) {
  const e = useMemo(() => { try { return initialEnrichment(state); } catch { return null; } }, [state]);
  const projects = useQuery({ queryKey: ["agent", { resource: "projects" }], queryFn: () => agentApi<any>({ resource: "projects" }) });
  const project = findProject(state, projects.data?.projects ?? []) as any;
  const open = state.obligations.filter((o) => !o.closed && o.outstanding > 0);
  const t = saved?.terms;
  const [period, setPeriod] = useState<StoPeriod>(t?.period ?? 3);
  const [day, setDay] = useState<number>(t?.deposit_day ?? 5);
  const [month, setMonth] = useState<string>(t?.start?.slice(0, 7) ?? firstMonth(5));
  const [target, setTarget] = useState<number | null>(t?.target ?? e?.property?.target ?? null);
  const [initial, setInitial] = useState<number | null>(t?.initial ?? 0);
  const profile = state.profiles.find((x) => x.owner === "borrower") ?? (e?.borrower ? { salary: Number((e.borrower as any).salary) || 0, additional: Number((e.borrower as any).additional) || 0, expenses: Number((e.borrower as any).expenses) || 0 } : null);
  const installments = open.reduce((a, o) => a + (o.monthly || 0), 0);
  const [budget, setBudget] = useState<number | null>(stoBudget(profile, installments));
  const [bank, setBank] = useState<string>(t?.bank ?? "");
  const [developer, setDeveloper] = useState<string>(t?.developer ?? "");
  const all: StoDebtInput[] = open.map((o) => ({ owner: o.owner, id: o.id, lender: o.lender, kol: o.kol, outstanding: o.outstanding }));  // Draf tersimpan dipulihkan apa adanya (urutan, utang yang dikeluarkan, tugas tambahan/dihapus), supaya sama dengan isi SP.
  const savedRows = (saved?.schedule ?? []) as StoRow[];
  const savedKeys = saved ? [...stoDebtNumbers(saved as any).keys()] : [];
  const [editing, setEditing] = useState(!saved);
  const [order, setOrder] = useState<string[] | null>(saved ? [...savedKeys, ...all.map(facilityKey).filter((k) => !savedKeys.includes(k))] : null); // null = urutan prioritas otomatis
  const [skip, setSkip] = useState<string[]>(saved ? all.map(facilityKey).filter((k) => !savedKeys.includes(k)) : []);
  const [extra, setExtra] = useState<Record<number, string[]>>(saved ? Object.fromEntries(savedRows.map((r) => [r.month, r.tasks.filter((x) => x.kind === "custom").map((x) => x.label)])) : {});
  const [removed, setRemoved] = useState<string[]>(
    saved ? savedRows.flatMap((r) => [`m${r.month}-no_new_debt`, ...(r.month === 1 ? [`m${r.month}-account`] : [])].filter((id) => !r.tasks.some((x) => x.id === id))) : [],
  );
  const [draftTask, setDraftTask] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const bankName = bank || project?.bank_name || "";
  const developerName = developer || project?.developer || "";
  const ranked = order ? order.map((k) => all.find((d) => facilityKey(d) === k)!).filter(Boolean) : prioritizeDebts(all);
  const chosen = ranked.filter((d) => !skip.includes(facilityKey(d)));
  // Subsidi: menabung di bank, tidak ada fee SiapKPR di rencana.
  const feeBasis = project?.kind === "subsidy" ? 0 : Number(e?.property?.price) || 0;
  const plan = planSto({ period, deposit_day: day, start: `${month}-${String(day).padStart(2, "0")}`, target: target ?? 0, initial: initial ?? 0, fee_basis_amount: feeBasis, budget, bank: bankName, debts: chosen, keepOrder: !!order });
  const rows: StoRow[] = plan.rows.map((r) => ({
    ...r,
    tasks: [...r.tasks.filter((x) => !removed.includes(x.id)), ...(extra[r.month] ?? []).map((label, i): StoTask => ({ id: `m${r.month}-custom-${i + 1}`, kind: "custom", label }))],
  }));
  const move = (key: string, dir: -1 | 1) => {
    const keys = ranked.map(facilityKey);
    const i = keys.indexOf(key), j = i + dir;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    setOrder(keys);
  };
  // Utang dari SLIK (snapshot SkorPintar) yang belum tercatat sebagai kewajiban.
  const credits = useQuery({ queryKey: ["v2", "snapshot", leadId, "credits-borrower"], queryFn: () => api<any>({ resource: "snapshot", lead_id: leadId, kind: "credits-borrower" }) });
  const toImport = slikDebtsToImport(credits.data?.value?.credits ?? [], state.obligations, "borrower", today());
  async function importSlik() {
    setBusy(true);
    setMsg(null);
    try {
      for (const d of toImport) await act("obligation-save", d);
      setMsg({ tone: "success", text: `${toImport.length} utang dari SLIK masuk ke rencana.` });
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }
  const reset = () => { setOrder(null); setSkip([]); setExtra({}); setRemoved([]); setBudget(stoBudget(profile, installments)); setMsg(null); };
  async function save() {
    setMsg(null);
    if (!target) return setMsg({ tone: "error", text: "Isi target DP." });
    setBusy(true);
    try {
      const res = (await act("sto-save", { period, deposit_day: day, start: rows[0].due, target, initial: initial ?? 0, fee_basis: "property", fee_basis_amount: feeBasis, bank: bankName, developer: developerName, rows })) as { state?: State } | undefined;
      setMsg({ tone: "success", text: "Rencana tersimpan sebagai draf. Menyiapkan SP..." });
      setEditing(false);
      // Agen pendamping: SP disiapkan otomatis supaya admin tinggal memeriksa isinya. Gagal tidak membatalkan rencana.
      try {
        const programId = [...(res?.state?.programs ?? [])].reverse().find((x) => x.kind === "sto" && x.status === "draft")?.id;
        if (!programId) throw new Error("program belum terbaca");
        const created = (await act("declaration-auto-create", { type: "sto", program: programId, date: today() })) as { state?: State } | undefined;
        const sp = [...(created?.state?.declarations ?? [])].reverse().find((d) => d.type === ("sto" as any) && d.status === "draft");
        if (sp) await act("declaration-generate", { id: sp.id });
        setMsg({ tone: "success", text: "Rencana tersimpan dan SP siap diperiksa di bagian 2." });
      } catch (e2) {
        setMsg({ tone: "success", text: "Rencana tersimpan. SP belum bisa disiapkan otomatis (" + (e2 instanceof Error ? e2.message : String(e2)) + "); buat dari bagian 2." });
      }
    } catch (err) {
      setMsg({ tone: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  // Draf tersimpan ditampilkan apa adanya (sama dengan isi SP); dihitung ulang hanya setelah "Ubah rencana".
  if (saved && !editing) {
    const numbers = stoDebtNumbers(saved as any);
    const facilities = [...(saved.terms?.facilities ?? [])].sort((a: any, b: any) => (numbers.get(facilityKey(a)) ?? 99) - (numbers.get(facilityKey(b)) ?? 99));
    return (
      <Card title="1. Rencana tersimpan (draf)" sub={`${savedRows.length} bulan · setor tanggal ${saved.terms?.deposit_day} · target DP ${fmtRp(saved.terms?.target)} · ${saved.terms?.bank} · ${saved.terms?.developer}`} action={canWrite ? <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Ubah rencana</Button> : undefined}>
        {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
        {facilities.length > 0 && (
          <p className="bk-sub">Urutan pelunasan: {facilities.map((f: any, i: number) => `${i + 1}. ${f.lender} (KOL ${f.kol}, ${fmtRp(f.outstanding)})`).join(" · ")}</p>
        )}
        <MonthBlocks rows={savedRows} />
      </Card>
    );
  }

  return (
    <Card title="1. Susun rencana" sub="Setoran per bulan = target DP dibagi periode. Utang SLIK diurutkan: KOL terburuk dulu, lalu sisa utang terkecil." action={canWrite ? <Button size="sm" variant="secondary" onClick={reset}>Susun otomatis</Button> : undefined}>
      <Fields>
        <Field label="Periode program"><Segmented label="Periode program" value={String(period) as "3" | "6" | "12"} onChange={(v) => setPeriod(Number(v) as StoPeriod)} options={(project ? periodsFor(project.kind) : STO_PERIODS).map((n) => [String(n) as "3" | "6" | "12", `${n} bulan`])} /></Field>
        <Field label="Tanggal setor setiap bulan" help="1 sampai 28"><Input type="number" min={1} max={28} mono value={day} onChange={(ev) => setDay(Math.min(28, Math.max(1, Math.round(Number(ev.target.value) || 1))))} /></Field>
        <Field label="Bulan setoran pertama"><Input type="month" value={month} onChange={(ev) => ev.target.value && setMonth(ev.target.value)} /></Field>
        <Field label="Target DP (Rp)"><MoneyInput value={target} onChange={setTarget} /></Field>
        <Field label="Saldo awal terverifikasi (Rp)" help="Mengurangi kebutuhan setoran"><MoneyInput value={initial} onChange={setInitial} /></Field>
        <Field label="Sisa penghasilan per bulan (Rp)" help="Gaji + tambahan − biaya hidup − cicilan berjalan. Kosongkan bila belum diketahui."><MoneyInput value={budget} onChange={setBudget} /></Field>
        <Field label="Bank program" help={project?.bank_name ? "Dari master proyek" : "Isi nama bank, mis. NOBU"}><Input value={bankName} onChange={(ev) => setBank(ev.target.value)} /></Field>
        <Field label="Developer / perumahan" help={project?.developer ? "Dari master proyek" : undefined}><Input value={developerName} onChange={(ev) => setDeveloper(ev.target.value)} /></Field>
      </Fields>

      <h3 className="bk-h3">Utang yang dilunasi (urutan prioritas)</h3>
      {toImport.length > 0 && (
        <Notice tone="warn">
          SLIK mencatat {toImport.length} utang yang masih berjalan dan belum masuk rencana ({toImport.map((d) => `${d.lender} KOL ${d.kol}`).join(", ")}).{" "}
          {canWrite && <Button size="sm" disabled={busy} onClick={() => void importSlik()}>Ambil {toImport.length} utang dari SLIK</Button>}
        </Notice>
      )}
      {!all.length ? (toImport.length ? null : 
        <Empty title="Belum ada utang aktif dari SLIK">Ambil fasilitas dari SkorPintar di tab SLIK bila nasabah punya utang. Program tetap bisa berjalan sebagai tabungan saja.</Empty>
      ) : (
        <div className="bk-table-wrap">
          <table className="bk-table">
            <thead><tr><th>Ikut</th><th>Urutan</th><th>Kreditur</th><th>KOL</th><th>Baki debet</th><th>Lunas</th>{canWrite && <th aria-label="Ubah urutan" />}</tr></thead>
            <tbody>
              {ranked.map((d) => {
                const key = facilityKey(d), on = !skip.includes(key);
                const at = rows.find((r) => r.debts.some((x) => x.facility === key && x.final));
                return (
                  <tr key={key}>
                    <td><Check checked={on} disabled={!canWrite} onChange={(v) => setSkip((s) => (v ? s.filter((x) => x !== key) : [...s, key]))}><span className="sr-only">Ikutkan {d.lender}</span></Check></td>
                    <td className="bk-mono">{on ? chosen.indexOf(d) + 1 : "—"}</td>
                    <td>{d.lender}{d.owner === "co_borrower" ? " (pasangan)" : ""}</td>
                    <td><Badge tone={d.kol >= 3 ? "red" : "grey"}>KOL {d.kol}</Badge></td>
                    <td className="bk-mono">{fmtRp(d.outstanding)}</td>
                    <td>{on && at ? `Bulan ke-${at.month}` : "—"}</td>
                    {canWrite && <td style={{ whiteSpace: "nowrap" }}><Button size="sm" variant="secondary" onClick={() => move(key, -1)} aria-label={`Naikkan ${d.lender}`}>↑</Button> <Button size="sm" variant="secondary" onClick={() => move(key, 1)} aria-label={`Turunkan ${d.lender}`}>↓</Button></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {project && (feeBasis > 0 || project.kind === "subsidy") && <DpBreakdown price={Number(e?.property?.price) || feeBasis} period={period} kind={project.kind} onUseDp={canWrite ? setTarget : undefined} />}
      {plan.warnings.map((w) => <Notice key={w} tone="warn">{w}</Notice>)}
      {plan.suggestedPeriod && canWrite && (
        <div><Button size="sm" variant="secondary" onClick={() => setPeriod(plan.suggestedPeriod!)}>Pakai periode {plan.suggestedPeriod} bulan</Button></div>
      )}

      <h3 className="bk-h3">Milestone per bulan</h3>
      <div className="bk-sto-months">
        {rows.map((r) => (
          <section key={r.month} className="bk-sto-month" aria-label={`Bulan ke-${r.month}`}>
            <header>
              <b>Bulan ke-{r.month}</b>
              <span className="bk-sub">jatuh tempo {fmtDate(r.due)}</span>
              <b className="bk-mono">{fmtRp(r.total)}</b>
            </header>
            <p className="bk-sub">
              Setoran tabungan <span className="bk-mono">{fmtRp(r.saving)}</span>
              {r.fee ? <> · biaya program <span className="bk-mono">{fmtRp(r.fee)}</span></> : null}
              {r.debts.map((d) => <span key={d.facility}> · {d.final ? "lunasi" : "cicil"} {d.lender} <span className="bk-mono">{fmtRp(d.amount)}</span></span>)}
            </p>
            <ol>
              {r.tasks.map((x) => (
                <li key={x.id}>
                  <span>{x.label}</span>
                  {canWrite && (x.kind === "account" || x.kind === "no_new_debt" || x.kind === "custom") && (
                    <button type="button" className="bk-sto-remove" onClick={() => (x.kind === "custom" ? setExtra((s) => ({ ...s, [r.month]: (s[r.month] ?? []).filter((l) => l !== x.label) })) : setRemoved((s) => [...s, x.id]))} aria-label={`Hapus tugas ${x.label}`}>Hapus</button>
                  )}
                </li>
              ))}
            </ol>
            {canWrite && (
              <div className="bk-sto-add">
                <Input placeholder="Tambah tugas bulan ini" aria-label={`Tambah tugas bulan ${r.month}`} value={draftTask[r.month] ?? ""} onChange={(ev) => setDraftTask((s) => ({ ...s, [r.month]: ev.target.value }))} />
                <Button size="sm" variant="secondary" disabled={!(draftTask[r.month] ?? "").trim()} onClick={() => { setExtra((s) => ({ ...s, [r.month]: [...(s[r.month] ?? []), draftTask[r.month].trim()] })); setDraftTask((s) => ({ ...s, [r.month]: "" })); }}>+ Tugas</Button>
              </div>
            )}
          </section>
        ))}
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {canWrite && <div><Button disabled={busy || !target || !bankName.trim() || !developerName.trim()} onClick={() => void save()}>{busy ? "Menyimpan…" : saved ? "Simpan ulang draf" : "Simpan draf rencana"}</Button></div>}
      {saved && <p className="bk-sub">Menyimpan ulang membuat draf baru; SP untuk draf lama perlu dibuat ulang.</p>}
    </Card>
  );
}

/** Blok milestone per bulan, hanya baca (draf tersimpan). */
/** Rincian program DP (internal admin SiapKPR): DP 5% + fee 2%, pajak, dan net ke developer / SiapKPR. Nasabah hanya melihat cicilan bulanannya. */
function DpBreakdown({ price, period, kind, onUseDp }: { price: number; period: number; kind: "commercial" | "subsidy"; onUseDp?: (dp: number) => void }) {
  if (kind === "subsidy") return <Notice tone="info">Proyek subsidi: menabung di bank, kira-kira Rp 1,5 juta per bulan, tanpa fee SiapKPR. {onUseDp && <Button size="sm" variant="secondary" onClick={() => onUseDp(1_500_000 * period)}>Pakai Rp 1,5 juta × {period} bulan sebagai target</Button>}</Notice>;
  const r = dpProgram({ price, period, kind });
  return (
    <Card title="Rincian program DP (internal)" sub={`Harga Rp ${fmtNum(r.price)} · DP 5% = Rp ${fmtNum(r.dp)} · fee SiapKPR 2% = Rp ${fmtNum(r.fee)} · nasabah membayar Rp ${fmtNum(r.rows[0].customer)} per bulan`} action={onUseDp ? <Button size="sm" variant="secondary" onClick={() => onUseDp(r.dp)}>Pakai DP 5% sebagai target</Button> : undefined}>
      <div className="bk-table-wrap">
        <table className="bk-table">
          <thead><tr><th>Bulan</th><th>DP</th><th>PPN 11%</th><th>PPh final</th><th>Net DP (developer)</th><th>Fee 2%</th><th>PPh 23</th><th>Net fee (SiapKPR)</th><th>Dibayar nasabah</th></tr></thead>
          <tbody>
            {r.rows.map((x) => <tr key={x.month}><td>{x.month}</td><td className="bk-mono">{fmtNum(x.dp)}</td><td className="bk-mono">{fmtNum(x.ppn)}</td><td className="bk-mono">{fmtNum(x.pphFinal)}</td><td className="bk-mono">{fmtNum(x.netDp)}</td><td className="bk-mono">{fmtNum(x.fee)}</td><td className="bk-mono">{fmtNum(x.pph23)}</td><td className="bk-mono">{fmtNum(x.netFee)}</td><td className="bk-mono"><b>{fmtNum(x.customer)}</b></td></tr>)}
            <tr><td><b>Total</b></td><td className="bk-mono"><b>{fmtNum(r.dp)}</b></td><td className="bk-mono"><b>{fmtNum(r.ppn)}</b></td><td className="bk-mono"><b>{fmtNum(r.pphFinal)}</b></td><td className="bk-mono"><b>{fmtNum(r.netDp)}</b></td><td className="bk-mono"><b>{fmtNum(r.fee)}</b></td><td className="bk-mono"><b>{fmtNum(r.pph23)}</b></td><td className="bk-mono"><b>{fmtNum(r.netFee)}</b></td><td className="bk-mono"><b>{fmtNum(r.customerTotal)}</b></td></tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function MonthBlocks({ rows }: { rows: StoRow[] }) {
  return (
    <div className="bk-sto-months">
      {rows.map((r) => (
        <section key={r.month} className="bk-sto-month" aria-label={`Bulan ke-${r.month}`}>
          <header>
            <b>Bulan ke-{r.month}</b>
            <span className="bk-sub">jatuh tempo {fmtDate(r.due)}</span>
            <b className="bk-mono">{fmtRp(r.total)}</b>
          </header>
          <p className="bk-sub">
            Setoran tabungan <span className="bk-mono">{fmtRp(r.saving)}</span>
            {r.fee ? <> · biaya program <span className="bk-mono">{fmtRp(r.fee)}</span></> : null}
            {r.debts.map((d) => <span key={d.facility}> · {d.final ? "lunasi" : "cicil"} {d.lender} <span className="bk-mono">{fmtRp(d.amount)}</span></span>)}
          </p>
          <ol>{r.tasks.map((x) => <li key={x.id}>{x.label}</li>)}</ol>
        </section>
      ))}
    </div>
  );
}

/* ---------- 2. Surat pernyataan ---------- */
const spStatus: Record<string, [string, Tone]> = {
  draft: ["Draf, PDF belum dibuat", "grey"],
  generated: ["PDF dibuat", "blue"],
  awaiting_signature: ["Menunggu tanda tangan nasabah", "amber"],
  signed: ["Sudah ditandatangani, perlu verifikasi", "amber"],
  verified: ["Terverifikasi", "green"],
  rejected: ["Ditolak, perlu tanda tangan ulang", "red"],
};
function SpCard({ id, state, programId, act, canWrite, running }: { id: string; state: State; programId: string; act: Act; canWrite: boolean; running: boolean }) {
  const sp = [...(state.declarations ?? [])].reverse().find((d) => d.type === ("sto" as any) && d.program === programId && d.status !== "superseded");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [signer, setSigner] = useState("");
  const [signedDate, setSignedDate] = useState(today());
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  async function signed(file: File) {
    if (!sp) return;
    await run(async () => {
      const r = await upload(file, id, "declaration-signed");
      await act("declaration-signed", { id: sp.id, path: r.path, signer: signer.trim() || sp.fields.name, signed_date: signedDate });
    });
  }
  const [label, tone] = sp ? spStatus[sp.status] ?? [sp.status, "grey"] : ["Belum dibuat", "grey"];
  return (
    <Card title="2. Surat pernyataan (SP)" sub="SP memuat data nasabah, daftar utang, dan tabel milestone dari rencana ini. Wajib ditandatangani dan diverifikasi sebelum program aktif." action={<Badge tone={tone as Tone}>{label}</Badge>}>
      {sp?.fields.number && <p className="bk-sub bk-mono">Nomor: {sp.fields.number}</p>}
      {sp?.status === "rejected" && sp.rejection && <Notice tone="error">Alasan ditolak: {sp.rejection}</Notice>}
      {err && <Notice tone="error">{err}</Notice>}
      {sp?.status === "generated" && !sp.content_reviewed_by && <Notice tone="warn"><b>Periksa isi surat.</b> Buka PDF, pastikan data dan tabel milestone benar. "Setujui dan kirim" menandai isi sudah Anda tinjau, lalu agen WhatsApp mengirim salinan (NIK disamarkan, tanpa baki debet), mengingatkan H+2 dan H+5, dan menerima surat bertanda tangan.</Notice>}
      {canWrite && !running && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          {!sp && <Button disabled={busy} onClick={() => void run(() => act("declaration-auto-create", { type: "sto", program: programId, date: today() }))}>Buat SP</Button>}
          {sp?.status === "draft" && <Button disabled={busy} onClick={() => void run(() => act("declaration-generate", { id: sp.id }))}>Buat PDF</Button>}
          {sp?.generated_path && <Button variant="secondary" disabled={busy} onClick={() => void openLeadFile(id, sp.generated_path!)}>Lihat PDF</Button>}
          {sp?.status === "generated" && !sp.content_reviewed_by && <Button disabled={busy} onClick={() => void run(async () => { await act("declaration-review", { id: sp.id }); await act("declaration-request-signature", { id: sp.id }); })}>Setujui dan kirim</Button>}
          {sp?.status === "generated" && sp.content_reviewed_by && <Button disabled={busy} onClick={() => void run(() => act("declaration-request-signature", { id: sp.id }))}>Kirim ke nasabah untuk tanda tangan</Button>}
          {sp?.status === "signed" && <Button disabled={busy} onClick={() => void run(() => act("declaration-verify", { id: sp.id }))}>Verifikasi tanda tangan</Button>}
          {sp?.signed_path && <Button variant="secondary" disabled={busy} onClick={() => void openLeadFile(id, sp.signed_path!)}>Lihat SP bertanda tangan</Button>}
        </div>
      )}
      {canWrite && !running && sp && ["generated", "awaiting_signature", "rejected"].includes(sp.status) && sp.content_reviewed_by && (
        <Fields>
          <Field label="Nama penanda tangan"><Input placeholder={sp.fields.name} value={signer} onChange={(e) => setSigner(e.target.value)} /></Field>
          <Field label="Tanggal tanda tangan"><Input type="date" value={signedDate} onChange={(e) => setSignedDate(e.target.value)} /></Field>
          <Field label="Unggah SP bertanda tangan" help="PDF atau foto, bermaterai 10.000" full>
            <input type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void signed(f); }} />
          </Field>
        </Fields>
      )}
      {sp?.status === "awaiting_signature" && <p className="bk-sub">Agen WhatsApp mengirim salinan SP ke nasabah (NIK disamarkan, tanpa baki debet) dan mengingatkan sampai SP kembali.</p>}
    </Card>
  );
}

/* ---------- 3. Aktifkan ---------- */
function ActivateCard({ state, programId, act, canWrite }: { state: State; programId: string; act: Act; canWrite: boolean }) {
  const ok = (state.declarations ?? []).some((d) => d.type === ("sto" as any) && d.program === programId && d.status === "verified");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Card title="3. Aktifkan program" sub="Setelah aktif, setoran dan pelunasan dicatat di tab Pembayaran dan agen WhatsApp mulai mengingatkan nasabah.">
      {!ok && <Notice tone="warn">SP belum ditandatangani dan diverifikasi.</Notice>}
      {err && <Notice tone="error">{err}</Notice>}
      {canWrite && (
        <div>
          <Button disabled={!ok || busy} onClick={async () => { setBusy(true); setErr(null); try { await act("activate", { program: programId }); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } }}>Aktifkan program</Button>
        </div>
      )}
    </Card>
  );
}

/* ---------- 4. Berjalan ---------- */
function Months({ view, act, canWrite }: { view: NonNullable<ReturnType<typeof programView>>; act: Act; canWrite: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const toggle = async (task: string, done: boolean) => {
    setBusy(task);
    try { await act("sto-task", { program: view.program.id, task, done }); } finally { setBusy(null); }
  };
  return (
    <>
      <Card title="Progres DP">
        <div className="bk-meter"><span>DP terkumpul</span><Progress value={view.collectedPct} /><b>{view.collectedPct}%</b></div>
      </Card>
      <Notice>Rekening koran dan slip gaji boleh menyusul; tidak menghalangi program.</Notice>
      {view.rows.map((r) => {
        const line = (view.program.schedule as any[]).find((x) => x.month === r.month) as StoRow;
        return (
          <Card key={r.month} title={`Bulan ke-${r.month}`} sub={`Jatuh tempo ${fmtDate(r.due)} · total ${fmtRp(r.total)}`} action={<Badge tone={rowTone[r.status]}>{rowStatusLabels[r.status]}</Badge>}>
            <p className="bk-sub">
              Setoran tabungan {fmtRp(line.saving)}{line.fee ? ` · biaya program ${fmtRp(line.fee)}` : ""}
              {line.debts.length ? ` · pelunasan ${line.debts.map((d) => `${d.lender} ${fmtRp(d.amount)}`).join(", ")}` : ""}
            </p>
            <ul className="bk-todo">
              {r.tasks.map((t) => {
                const manual = t.kind === "account" || t.kind === "no_new_debt" || t.kind === "custom";
                return (
                  <li key={t.id ?? t.label} className={t.done ? "done" : ""}>
                    <i aria-hidden="true">{t.done ? "✓" : ""}</i>
                    <span>
                      {t.label}
                      <small>{manual ? (t.note || "dicentang admin") : t.kind === "deposit" ? "otomatis dari setoran terverifikasi" : "otomatis dari konfirmasi lunas kreditur"}</small>
                    </span>
                    {manual && canWrite && t.id && view.program.status === "active" ? (
                      <Button size="sm" variant="secondary" disabled={busy === t.id} onClick={() => void toggle(t.id!, !t.done)}>{t.done ? "Batal" : "Tandai selesai"}</Button>
                    ) : (
                      <span className="bk-sr">{t.done ? "selesai" : "belum"}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        );
      })}
    </>
  );
}
