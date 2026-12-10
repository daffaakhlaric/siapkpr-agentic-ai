"use client";
// Alur satu playbook (penampil) dan penyunting langkahnya tanpa kode.
import { useEffect, useRef, useState } from "react";
import { conditions, customTriggers, stepTemplates, stopEvents, triggerText, type Playbook, type Step, type Trigger } from "@/lib/v4/agent/playbooks";
import { defaultTemplates } from "@/lib/v4/agent/text";
import { Button, Field, Input, Notice, Select } from "./ui";

const templateNames: Record<(typeof stepTemplates)[number], string> = { docs_request: "Minta dokumen kurang", docs_followup: "Ingatkan dokumen", onboarding_docs: "Daftar dokumen pengajuan", recovery_offer: "Usulan jadwal ulang", recovery_ask: "Tanya kendala" };
const statusNames = { berisiko_putus: "Tandai berisiko putus", siap_diajukan: "Tandai siap diajukan" } as const;
const documentNames = { rencana_pemulihan: "Rencana pemulihan", paket_bank: "Paket bank (resume PDF, checklist, risiko)" } as const;
const typeNames: Record<Step["type"], string> = { kirim_wa: "Kirim WhatsApp", tunggu: "Tunggu", cek_syarat: "Cek syarat", buat_tugas_admin: "Tugas admin", ubah_status: "Ubah status", minta_persetujuan: "Minta persetujuan", susun_dokumen: "Susun dokumen" };

export function stepText(s: Step) {
  switch (s.type) {
    case "kirim_wa": return s.text || (s.template ? templateNames[s.template] : "Pesan belum diisi");
    case "tunggu": return `${s.days} hari${s.until ? `, lanjut lebih cepat bila ${stopEvents[s.until]}` : ""}`;
    case "cek_syarat": return `${conditions[s.condition]}${s.otherwise === "tugas" ? "; bila tidak, tugas admin" : "; bila tidak, berhenti"}`;
    case "buat_tugas_admin": return s.title;
    case "ubah_status": return statusNames[s.status];
    case "minta_persetujuan": return s.title;
    case "susun_dokumen": return documentNames[s.document];
  }
}

export function Flow({ book }: { book: Playbook }) {
  const own: [string, string, string][] = book.handledBy === "payment_proof"
    ? [["Syarat", "Lima pemeriksaan lolos dan keyakinan baca 90% ke atas", ""], ["Aksi", "Catat pembayaran, kabari nasabah", "action"], ["Cadangan", "Tidak lolos: antrean admin. Admin bisa batalkan validasi", "alert"]]
    : book.handledBy
      ? [["Syarat", "Sudah opt-in, di luar jam tenang, belum dibayar", ""], ["Aksi", book.handledBy === "monthly_summary" ? "Kirim rangkuman program dari data" : "Kirim pengingat dengan nominal dan tanggal dari data", "action"]]
      : [];
  const steps: [string, string, string][] = book.handledBy ? own : book.steps.map((s) => [typeNames[s.type], stepText(s), s.type === "kirim_wa" ? "action" : s.type === "buat_tugas_admin" || s.type === "minta_persetujuan" ? "alert" : ""]);
  return (
    <ol className="bk-flow">
      <li className="trigger"><small>Pemicu</small>{triggerText(book.trigger)}</li>
      {steps.map(([label, text, tone], i) => <li key={i} className={tone}><small>{label}</small>{text}</li>)}
      {book.stopOn && <li><small>Berhenti kapan pun</small>Bila {stopEvents[book.stopOn]}</li>}
    </ol>
  );
}

const blank: Record<Step["type"], Step> = {
  kirim_wa: { type: "kirim_wa", template: "recovery_ask" },
  tunggu: { type: "tunggu", days: 2 },
  cek_syarat: { type: "cek_syarat", condition: "opt_in", otherwise: "berhenti" },
  buat_tugas_admin: { type: "buat_tugas_admin", title: "Tindak lanjuti nasabah" },
  ubah_status: { type: "ubah_status", status: "berisiko_putus" },
  minta_persetujuan: { type: "minta_persetujuan", title: "Setujui langkah berikutnya" },
  susun_dokumen: { type: "susun_dokumen", document: "rencana_pemulihan" },
};
const entries = <T extends string>(o: Record<T, string>) => Object.entries(o) as [string, string][];
const trigger = (type: string): Trigger => (type === "tanggal" ? { type, day: 1 } : type === "dokumen_kurang" ? { type, days: 2 } : type === "setoran_telat" || type === "risiko_tinggi" ? { type, days: 3 } : ({ type } as Trigger));
const triggerNames: Record<string, string> = { tanggal: "Tanggal tertentu", dokumen_kurang: "Dokumen kurang", pengajuan_baru: "Pengajuan baru", setoran_telat: "Setoran telat", risiko_tinggi: "Skor risiko tinggi", dp_100: "DP 100%" };

function StepFields({ step, change }: { step: Step; change: (s: Step) => void }) {
  if (step.type === "tunggu")
    return (
      <>
        <Input type="number" min={1} max={60} aria-label="Lama tunggu (hari)" value={step.days} onChange={(e) => change({ ...step, days: Number(e.target.value) })} />
        <Select aria-label="Lanjut lebih cepat bila" value={step.until ?? ""} placeholder="Tunggu penuh" onChange={(v) => change({ ...step, until: (v || undefined) as keyof typeof stopEvents | undefined })} options={entries(stopEvents)} />
      </>
    );
  if (step.type === "cek_syarat")
    return (
      <>
        <Select aria-label="Syarat" value={step.condition} placeholder={null} onChange={(v) => change({ ...step, condition: v as keyof typeof conditions })} options={entries(conditions)} />
        <Select aria-label="Bila tidak terpenuhi" value={step.otherwise} placeholder={null} onChange={(v) => change({ ...step, otherwise: v as "berhenti" | "tugas" })} options={[["berhenti", "Bila tidak: berhenti"], ["tugas", "Bila tidak: tugas admin"]]} />
      </>
    );
  if (step.type === "kirim_wa")
    return (
      <>
        <Select aria-label="Templat pesan" value={step.template ?? ""} placeholder="Tulis sendiri" onChange={(v) => change(v ? { type: "kirim_wa", template: v as (typeof stepTemplates)[number] } : { type: "kirim_wa", text: "Halo {nama}, " })} options={entries(templateNames)} />
        {step.template ? <small className="full">{defaultTemplates[step.template]}</small> : <textarea className="bk-input full" rows={3} aria-label="Isi pesan" value={step.text ?? ""} onChange={(e) => change({ type: "kirim_wa", text: e.target.value })} />}
      </>
    );
  if (step.type === "ubah_status") return <Select aria-label="Status" value={step.status} placeholder={null} onChange={(v) => change({ ...step, status: v as keyof typeof statusNames })} options={entries(statusNames)} />;
  if (step.type === "susun_dokumen") return <Select aria-label="Dokumen" value={step.document} placeholder={null} onChange={(v) => change({ ...step, document: v as keyof typeof documentNames })} options={entries(documentNames)} />;
  return <Input className="full" aria-label="Judul" value={step.title} onChange={(e) => change({ ...step, title: e.target.value })} />;
}

export function PlaybookEditor({ book, save, close }: { book: Playbook | null; save: (playbook: Record<string, unknown>) => Promise<string | null>; close: () => void }) {
  const [name, setName] = useState(book?.name ?? ""),
    [when, setWhen] = useState<Trigger>(book?.trigger ?? trigger("dokumen_kurang")),
    [stopOn, setStopOn] = useState(book?.stopOn ?? null),
    [autonomy, setAutonomy] = useState(book?.autonomy === "mati" ? "mati" : "otomatis"),
    [steps, setSteps] = useState<Step[]>(book?.steps ?? [blank.cek_syarat, blank.kirim_wa]),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  const set = (i: number, s: Step) => setSteps(steps.map((x, j) => (j === i ? s : x)));
  const move = (i: number, d: number) => {
    const next = [...steps];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setSteps(next);
  };
  async function submit() {
    setBusy(true);
    const failure = await save({ ...(book ? { code: book.code } : {}), name, trigger: when, stopOn, autonomy, steps });
    setBusy(false);
    if (failure) setError(failure);
    else close();
  }
  return (
    <dialog ref={ref} className="bk-rep-dialog bk-pb-dialog" onClose={close} aria-labelledby="playbook-editor-title">
      <h2 className="bk-h2" id="playbook-editor-title">{book ? "Ubah playbook" : "Playbook baru"}</h2>
      <Field label="Nama"><Input aria-label="Nama playbook" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="bk-pb-row">
        <Select aria-label="Pemicu" value={when.type} placeholder={null} onChange={(v) => setWhen(trigger(v))} options={customTriggers.map((t) => [t, triggerNames[t]])} />
        {"days" in when && <Input type="number" min={0} aria-label="Hari pemicu" value={when.days} onChange={(e) => setWhen({ ...when, days: Number(e.target.value) })} />}
        {"day" in when && <Input type="number" min={1} max={28} aria-label="Tanggal" value={when.day} onChange={(e) => setWhen({ ...when, day: Number(e.target.value) })} />}
        <Select aria-label="Berhenti kapan pun bila" value={stopOn ?? ""} placeholder="Tanpa penghenti" onChange={(v) => setStopOn((v || null) as typeof stopOn)} options={entries(stopEvents)} />
        <Select aria-label="Otonomi" value={autonomy} placeholder={null} onChange={(v) => setAutonomy(v as typeof autonomy)} options={[["otomatis", "Otomatis"], ["mati", "Mati"]]} />
      </div>
      <p className="bk-sub">Variabel pesan: {"{nama}, {dokumen}, {nominal}, {tanggal}"}. Angka tidak boleh diketik langsung.</p>
      <ol className="bk-pb-steps">
        {steps.map((s, i) => (
          <li key={i}>
            <div className="bk-pb-row">
              <b>{i + 1}.</b>
              <Select aria-label={`Jenis langkah ${i + 1}`} value={s.type} placeholder={null} onChange={(v) => set(i, blank[v as Step["type"]])} options={entries(typeNames)} />
              <Button variant="secondary" size="sm" aria-label={`Naikkan langkah ${i + 1}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</Button>
              <Button variant="secondary" size="sm" aria-label={`Turunkan langkah ${i + 1}`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}>↓</Button>
              <Button variant="secondary" size="sm" onClick={() => setSteps(steps.filter((_, j) => j !== i))}>Hapus</Button>
            </div>
            <div className="bk-pb-row"><StepFields step={s} change={(v) => set(i, v)} /></div>
          </li>
        ))}
      </ol>
      <Button variant="secondary" onClick={() => setSteps([...steps, blank.tunggu])}>+ Tambah langkah</Button>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="bk-rep-actions">
        <Button variant="secondary" onClick={close}>Batal</Button>
        <Button disabled={busy} onClick={submit}>Simpan</Button>
      </div>
    </dialog>
  );
}
