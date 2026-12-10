"use client";
import { useState } from "react";
import Link from "next/link";
import { demoV42, v42Scenarios } from "@/lib/v4/demo-v42";
import { transition } from "@/lib/v4/engine";
import { CompletionWizard } from "./completion-wizard";
import { DeclarationPanel } from "./declaration-panel";
import { Journey } from "./journey";
export function DemoV42() {
  const [choice, setChoice] = useState("A"),
    [state, setState] = useState(() => demoV42("A")),
    [panel, setPanel] = useState("complete"),
    [revision, setRevision] = useState(0);
  async function act(action: string, data: any) {
    setState((s) =>
      transition(
        s,
        { action, data },
        "Petugas Demo",
        "organization_admin",
        new Date().toISOString(),
        crypto.randomUUID(),
      ),
    );
    setRevision((r) => r + 1);
  }
  return (
    <main className="v4-demo">
      <Link href="/leads">Kembali ke aplikasi</Link>
      <h1>Demo V4.2 · ruang kerja nasabah</h1>
      <p>
        Seluruh identitas, bukti, pembayaran dan konfirmasi adalah sintetis.
        Data hanya hidup dalam halaman ini; tidak ada panggilan provider atau
        penyimpanan ke Supabase.
      </p>
      <div className="v2-button-row">
        {v42Scenarios.map(([key, label]) => (
          <button
            key={key}
            className={
              "btn " + (key === choice ? "btn-primary" : "btn-outline")
            }
            onClick={() => {
              setChoice(key);
              setState(demoV42(key));
              setRevision((r) => r + 1);
            }}
          >
            {key} · {label}
          </button>
        ))}
      </div>
      {choice === "F" && (
        <p>
          RAC dihitung hanya untuk input terverifikasi yang tersedia. Skor final
          tetap kosong sampai rumus SLIK dan parameter organisasi disetujui;
          demo tidak mengarang kelayakan kredit.
        </p>
      )}
      <nav className="v2-tabs">
        {[
          ["complete", "Pelengkapan data"],
          ["declarations", "Deklarasi"],
          ["overview", "Ringkasan"],
          ["saving", "Save to Own"],
          ["debt", "Debt Recovery"],
          ["dbr", "DBR"],
          ["milestones", "Milestone"],
        ].map(([key, label]) => (
          <button
            key={key}
            className={panel === key ? "selected" : ""}
            onClick={() => setPanel(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      {panel === "complete" ? (
        <CompletionWizard
          key={choice}
          leadId={"demo-v42-" + choice}
          state={state}
          external={{
            borrower_name: "Nasabah Fiktif " + choice,
            bi_check_status: "completed",
            id_card_extract: { source: "Sintetis" },
          }}
          demo
          onDemoSave={act}
          done={() => setPanel("overview")}
        />
      ) : panel === "declarations" ? (
        <DeclarationPanel
          leadId={"demo-v42-" + choice}
          name={"Nasabah Fiktif " + choice}
          state={state}
          role="organization_admin"
          demo
          actDemo={act}
          reload={() => {}}
        />
      ) : (
        <Journey
          key={choice + "-" + revision + "-" + panel}
          leadId={"v42-" + choice + "-" + revision}
          seed={state}
          demo
          persistDemo={false}
          embedded
          initial={panel}
          onState={setState}
          onNavigate={setPanel}
        />
      )}
    </main>
  );
}
