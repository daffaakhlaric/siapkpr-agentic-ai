import { emptyState, transition, State } from "./engine";
import { demoScenario } from "./demo";
import { initialEnrichment } from "./enrichment";
export const v42Scenarios = [
  ["A", "BI tersedia, profil belum diisi"],
  ["B", "KOL 1, penghasilan teratur"],
  ["C", "KOL 5, recovery"],
  ["D", "Pengajuan bersama pasangan"],
  ["E", "Dokumen keuangan belum lengkap"],
  ["F", "Profil, RAC parsial, deklarasi & tabungan selesai"],
  ["G", "Recovery lunas, konfirmasi kreditur & DBR"],
] as const;
export function demoV42(kind: string): State {
  let s =
      kind === "A"
        ? emptyState()
        : demoScenario(
            kind === "C" || kind === "G"
              ? "C"
              : kind === "B" || kind === "D"
                ? "B"
                : "A",
          ),
    n = 0;
  const run = (action: string, data: any) => {
    s = transition(
      s,
      { action, data },
      "Petugas Demo",
      "organization_admin",
      "2026-11-12T05:00:00.000Z",
      "v42-" + kind + "-" + ++n,
    );
  };
  Object.assign(s, { onboarding_complete: true });
  if (kind === "A") return s;
  if (kind === "B") {
    s.profiles = s.profiles.filter((p) => p.owner === "borrower");
    s.dbr_history = [];
    run("dbr-save", {
      joint: false,
      kpr: 1500000,
      settle: [],
      threshold: null,
    });
  }
  const data = initialEnrichment(s);
  data.application = kind === "D" ? "joint" : "individual";
  data.property = {
    project: "Proyek Fiktif",
    name: "Rumah Demo",
    price: 200000000,
    target: 20000000,
    timeframe: "12 bulan",
  };
  for (const owner of data.application === "joint"
    ? (["borrower", "co_borrower"] as const)
    : (["borrower"] as const)) {
    data[owner].bonus_pattern = "none";
    if (owner === "co_borrower") data[owner].name = "Pasangan Fiktif";
    data.statements.push(
      ...Array.from({ length: 6 }, (_, i) => ({
        owner,
        month: "2026-" + String(i + 5).padStart(2, "0"),
        path: "demo:statement-" + owner + "-" + i,
      })),
    );
  }
  if (kind === "E") {
    data.statements = data.statements.slice(0, 2);
    data.borrower.history = [8000000, null, null, null, null, null];
  }
  run("enrichment-save", { data });
  if (kind === "F") {
    run("enrichment-submit", { data });
    run("profile-verify", { owner: "borrower" });
    run("rac-from-profile", {});
    run("declaration-create", {
      type: "accuracy",
      fields: {
        name: "Nasabah Fiktif F",
        identity_reference: "IDENTITAS-SINTETIS-F",
        purpose: "Latihan alur internal",
        city: "Kota Demo",
        date: "2026-11-12",
      },
    });
    const id = s.declarations!.at(-1)!.id;
    run("declaration-generated", {
      id,
      path: "demo:declaration",
      hash: "b".repeat(64),
    });
    // Synthetic draft remains generated until its template has been reviewed.
  }
  if (kind === "F" || kind === "G") {
    const p = s.programs[0];
    for (const row of p.schedule) {
      run("payment-save", {
        program: p.id,
        month: row.month,
        date: row.due,
        amount: row.total,
        method: "Transfer demo",
        bank: "Bank Fiktif",
        sender: "Nasabah Fiktif",
        reference: `DEMO-${kind}-${row.month}`,
        proof: "demo:payment",
        notes: "Transaksi sintetis",
      });
      const id = s.payments.at(-1)!.id;
      run("payment-submit", { id });
      run("payment-verify", {
        id,
        reconciliation: `REKON-${kind}-${row.month}`,
        allocation: {
          saving: row.saving,
          fee: row.fee,
          debt: row.debt,
          unapplied: 0,
        },
      });
    }
    if (kind === "G")
      run("creditor-confirm", {
        id: "demo-facility",
        owner: "borrower",
        evidence: "demo:creditor",
        reference: "KONFIRMASI-SINTETIS",
      });
  }
  return s;
}
