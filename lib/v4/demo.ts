import { emptyState, transition, State } from "./engine";
export function demoScenario(kind: string): State {
  let state = emptyState(),
    n = 0;
  const run = (action: string, data: any) => {
    state = transition(
      state,
      { action, data },
      "Demo Finance",
      "organization_admin",
      "2026-11-11T05:00:00.000Z",
      "demo-" + kind + "-" + ++n,
    );
  };
  if (kind !== "F") {
    for (const owner of kind === "B"
      ? ["borrower", "co_borrower"]
      : ["borrower"]) {
      run("profile-save", {
        owner,
        salary: owner === "borrower" ? 8000000 : 4000000,
        additional: 0,
        expenses: 3000000,
        dependents: 1,
        employer: "Perusahaan Fiktif",
        industry: "Demo",
        address: "Alamat fiktif",
        tenure: "5 tahun",
        employment: "Tetap",
        education: "S1",
        marital: kind === "B" ? "Menikah" : "Lajang",
        history: [8000000, 8000000, 8000000, 8000000, 8000000, 8000000],
        savings: [1000000, 1000000, 1000000, 1000000, 1000000, 1000000],
        bonuses: [0, 0, 0, 0, 0, 0],
        card_expenses: 0,
        card_minimum: 0,
        statements: Array.from(
          { length: 6 },
          (_, i) => "demo:statement-" + owner + "-" + i,
        ),
      });
      run("profile-verify", { owner });
    }
  }
  if (["B", "C"].includes(kind)) {
    run("obligation-save", {
      id: "demo-facility",
      owner: "borrower",
      lender: "Kreditur Fiktif " + kind,
      kol: kind === "C" ? 5 : 1,
      outstanding: 6000000,
      monthly: 500000,
      monthly_verified: false,
      active: true,
      joint_key: "",
      source: "Demo sintetis",
      evidence: "demo:monthly",
      closed: false,
      closure_evidence: "",
    });
    run("obligation-verify", { id: "demo-facility", owner: "borrower" });
  }
  if (kind === "C") {
    run("debt-save", {
      start: "2026-11-11",
      duration: 3,
      facilities: [
        {
          id: "demo-facility",
          owner: "borrower",
          settlement: 4500000,
          quote: "demo:quote",
          target: "2027-01-11",
        },
      ],
    });
    const program = state.programs[0].id;
    run("quote-verify", { program });
    run("activate", { program });
  } else if (kind !== "F") {
    run("saving-save", {
      property: "Rumah Contoh " + kind,
      price: 200000000,
      target: 20000000,
      initial: 2000000,
      initial_verified: true,
      initial_evidence: "demo:initial",
      duration: kind === "A" ? 12 : 6,
      fee_basis: "property",
      plafond: 0,
      plafond_verified: false,
      plafond_evidence: "",
      start: kind === "E" ? "2026-09-11" : "2026-11-11",
    });
    run("activate", { program: state.programs[0].id });
  }
  if (kind === "D") {
    run("payment-save", {
      program: state.programs[0].id,
      month: 1,
      date: "2026-11-11",
      amount: 500000,
      method: "Transfer bank",
      bank: "Bank Demo",
      sender: "Nasabah Fiktif D",
      reference: "DEMO-D-001",
      proof: "demo:proof",
      notes: "Pembayaran sebagian sintetis",
    });
    run("payment-submit", { id: state.payments[0].id });
  }
  if (kind !== "F") {
    run("coverage-confirm", {
      owner: "borrower",
      evidence: "BI sintetis lengkap",
    });
    if (kind === "B")
      run("coverage-confirm", {
        owner: "co_borrower",
        evidence: "BI pasangan sintetis lengkap",
      });
  }
  run("dbr-save", {
    joint: kind === "B",
    kpr: 1500000,
    settle: kind === "C" ? ["demo-facility"] : [],
    threshold: null,
  });
  run("refresh", {});
  return state;
}
