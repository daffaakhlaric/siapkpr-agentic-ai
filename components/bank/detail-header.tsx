"use client";
// Kepala detail nasabah (admin SiapKPR) sesuai desain: jejak, nama, penanda tahap/SLIK/penanganan, dan dua tombol utama.
// Hanya tampilan: data tahap dan penanganan dari resource "customer-table"; tombol memakai tautan yang sama seperti sebelumnya.
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { agentApi } from "@/lib/v4/agent/client";
import type { CustomerTableRow } from "@/lib/v4/companion/customer-table";
import { StageTag } from "./inbox-page";
import { useBri } from "./bri-context";
import { BRI_LEADS_LABEL } from "@/lib/v4/bri-ui";
import { Avatar, Badge, Button, type Tone } from "./ui";

const handlerChip = (h?: CustomerTableRow["handler"]): [string, Tone] | null => (h === "agent" ? ["Jennie menangani", "green"] : h === "escalated" ? ["Perlu Anda", "amber"] : h === "admin" ? ["Admin menangani", "blue"] : null);

export function OwnLeadHeader({ id, name, initials, stageLabel, kolNow, pic, primary, converse, printing, onPrint, nik }: {
  id: string; name: string; initials: string; stageLabel: string; kolNow: number | null; pic: string | null;
  primary: { label: string; href: string } | null; converse: boolean; printing: boolean; onPrint: () => void; nik: string | null;
}) {
  const table = useQuery({ queryKey: ["agent", { resource: "customer-table" }], queryFn: () => agentApi<{ rows: CustomerTableRow[] }>({ resource: "customer-table" }), refetchInterval: 60_000 });
  const row = table.data?.rows.find((r) => r.lead_id === id);
  const chip = handlerChip(row?.handler);
  const bri = useBri();
  const analis = useSearchParams()?.get("view") === "analis";
  const qc = useQueryClient();
  const [approving, setApproving] = useState(false);
  const [approveErr, setApproveErr] = useState<string | null>(null);
  // Pengajuan KPR dari portal yang belum disetujui: admin bank bisa langsung menyetujui dan SP3K terkirim ke WhatsApp nasabah.
  const canApprove = row?.kpr?.stage === "dokumen" || row?.kpr?.stage === "persetujuan";
  const approve = async () => {
    if (!window.confirm("Setujui KPR ini dan kirim SP3K ke WhatsApp nasabah sekarang?")) return;
    setApproving(true); setApproveErr(null);
    try { await agentApi({ action: "portal-decision", lead_id: id, decision: "setuju" }, "POST"); await qc.invalidateQueries({ queryKey: ["agent"] }); }
    catch (e) { setApproveErr(e instanceof Error ? e.message : "Gagal menyetujui."); }
    finally { setApproving(false); }
  };
  return (
    <header className="bk-lh">
      <nav className="bk-lh-crumb" aria-label="Jejak halaman">{bri && analis ? <Link href="/operations/analis">Meja Analis</Link> : <Link href="/leads">{bri ? BRI_LEADS_LABEL : "Nasabah"}</Link>}<span aria-hidden="true">/</span><span>{name}</span></nav>
      <div className="bk-lh-main">
        <Avatar text={initials} />
        <div className="bk-lh-id">
          <h1>{name}</h1>
          <div className="bk-lh-tags">
            {row ? <StageTag stage={row.stage} /> : <span className="bk-stage-tag"><i aria-hidden="true" />{stageLabel}</span>}
            {kolNow !== null && <Badge tone={kolNow >= 3 ? "red" : kolNow === 2 ? "amber" : "green"}>SLIK Kol {kolNow}</Badge>}
            {chip && <Badge tone={chip[1]}>{chip[0]}</Badge>}
            {row?.kpr && <Badge tone="blue">Aplikasi {row.kpr.app_no}</Badge>}
            <small>{[row?.phone, nik ? `NIK ${nik}` : null, pic ? `PIC ${pic}` : "Belum ada PIC"].filter(Boolean).join(" · ")}</small>
          </div>
        </div>
        <div className="bk-lh-actions bk-noprint">
          {converse && <Button variant="secondary" href={`/leads/${id}?tab=percakapan`}>Buka percakapan</Button>}
          {canApprove && <Button disabled={approving} onClick={approve}>{approving ? "Mengirim SP3K…" : "Setujui KPR"}</Button>}
          {primary && <Button href={primary.href}>{primary.label}</Button>}
          <button type="button" className="bk-lh-print" disabled={printing} onClick={onPrint} aria-label={printing ? "Menyiapkan resume" : "Cetak resume"} title="Cetak resume"><Printer size={16} /></button>
        </div>
      </div>
      {approveErr && <p role="alert" className="bk-noprint" style={{ color: "#b42318", margin: "8px 0 0" }}>{approveErr}</p>}
    </header>
  );
}
