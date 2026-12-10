// Penentu tampilan berdasarkan peran. "btn" = Bank BTN, "siapkpr" = admin internal SiapKPR (komponen bank, merek sendiri).
export type Portal = "btn" | "siapkpr" | "legacy";
export const portalOf = (role: string | null | undefined): Portal => (role === "bank_admin" ? "btn" : role === "organization_admin" ? "siapkpr" : "legacy");
export const usesBankUi = (role: string | null | undefined) => portalOf(role) !== "legacy";
/** Fitur khusus internal SiapKPR (simulasi menabung, bayar cicilan, milestone). */
export const isInternal = (role: string | null | undefined) => portalOf(role) === "siapkpr";

/** Alamat lama (program/milestones) diarahkan ke tab bank yang sesuai; admin SiapKPR punya tab program sendiri. */
export function bankTab(role: string, loc: { tab: string; section?: string }) {
  if (isInternal(role)) {
    // Milestone digabung ke Pelunasan utang; alamat lama (?tab=milestone) dialihkan di halaman detail.
    if (loc.tab === "milestones") return "milestone";
    if (loc.tab === "program") {
      const own = { saving: "menabung", debt: "cicilan", payments: "pembayaran" }[loc.section as "saving" | "debt" | "payments"];
      if (own) return own;
    }
  }
  return loc.tab === "program" || loc.tab === "milestones" ? "simulasi" : loc.tab;
}
/** Modul yang hanya ada di tampilan lama (editor aturan RAC, DBR, Rent to Own, simulasi KPR) tetap terjangkau admin SiapKPR. */
export const showsFullView = (role: string, section: string | undefined, view: string | null) => isInternal(role) && (view === "lama" || ["rules", "rent", "mortgage", "dbr"].includes(section || ""));
