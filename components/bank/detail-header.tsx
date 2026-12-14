"use client";
// Kepala detail nasabah (admin SiapKPR) sesuai desain: jejak, nama, penanda tahap/SLIK/penanganan, dan dua tombol utama.
// Hanya tampilan: data tahap dan penanganan dari resource "customer-table"; tombol memakai tautan yang sama seperti sebelumnya.
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { agentApi } from "@/lib/v4/agent/client";
import type { CustomerTableRow } from "@/lib/v4/companion/customer-table";
import { StageTag } from "./inbox-page";
import { Avatar, Badge, Button, type Tone } from "./ui";

const handlerChip = (h?: CustomerTableRow["handler"]): [string, Tone] | null => (h === "agent" ? ["Jennie menangani", "green"] : h === "escalated" ? ["Perlu Anda", "amber"] : h === "admin" ? ["Admin menangani", "blue"] : null);

export function OwnLeadHeader({ id, name, initials, stageLabel, kolNow, pic, primary, converse, printing, onPrint, nik }: {
  id: string; name: string; initials: string; stageLabel: string; kolNow: number | null; pic: string | null;
  primary: { label: string; href: string } | null; converse: boolean; printing: boolean; onPrint: () => void; nik: string | null;
}) {
  const table = useQuery({ queryKey: ["agent", { resource: "customer-table" }], queryFn: () => agentApi<{ rows: CustomerTableRow[] }>({ resource: "customer-table" }), refetchInterval: 60_000 });
  const row = table.data?.rows.find((r) => r.lead_id === id);
  const chip = handlerChip(row?.handler);
  return (
    <header className="bk-lh">
      <nav className="bk-lh-crumb" aria-label="Jejak halaman"><Link href="/leads">Nasabah</Link><span aria-hidden="true">/</span><span>{name}</span></nav>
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
          {primary && <Button href={primary.href}>{primary.label}</Button>}
          <button type="button" className="bk-lh-print" disabled={printing} onClick={onPrint} aria-label={printing ? "Menyiapkan resume" : "Cetak resume"} title="Cetak resume"><Printer size={16} /></button>
        </div>
      </div>
    </header>
  );
}
