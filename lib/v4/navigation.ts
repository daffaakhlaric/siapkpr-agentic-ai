export const leadTabs = [
  ["overview", "Ringkasan"],
  ["bi", "BI Checking"],
  ["financial", "Profil Keuangan"],
  ["rac", "RAC Scoring"],
  ["program", "Program"],
  ["milestones", "Milestone"],
  ["activity", "Riwayat Aktivitas"],
  ["documents", "Dokumen"],
] as const;
// Tab tambahan untuk tampilan Bank BTN (mockup BankDetail).
export const bankOnlyTabs = ["verifikasi", "lokasi", "skor", "simulasi", "sto", "menabung", "cicilan", "pembayaran", "rescore", "percakapan", "milestone"] as const;
const knownTab = (t: string) => leadTabs.some(([id]) => id === t) || (bankOnlyTabs as readonly string[]).includes(t);
export function sectionLocation(section: string) {
  if (["saving", "debt", "payments", "rent", "mortgage"].includes(section))
    return { tab: "program", section };
  if (["profile", "dbr","employment","spouse","income","statements","support","complete"].includes(section))
    return { tab: "financial", section };
  if (["declarations", "statement"].includes(section))
    return { tab: "overview", panel: section };
  if (section === "rules") return { tab: "rac", section: "rules" };
  if (section === "history") return { tab: "activity", section: "history" };
  if (section === "tasks") return { tab: "overview", section: "tasks" };
  return {
    tab: knownTab(section) ? section : "overview",
    section,
  };
}
export function leadLocation(query: Pick<URLSearchParams, "get">) {
  const tab = query.get("tab") || "overview",
    section = query.get("section") || "";
  if (tab === "v4") return sectionLocation(section || "overview");
  if (tab === "statement") return sectionLocation("statement");
  if (
    ["saving", "debt", "dbr", "profile", "payments", "documents"].includes(tab)
  )
    return sectionLocation(tab);
  return {
    tab: knownTab(tab) ? tab : "overview",
    section,
    panel: query.get("panel") || "",
  };
}
/** Wizard dibuka di langkah pertama yang belum ada datanya. Identitas yang sudah dicek tidak dikonfirmasi atau di-BI Checking ulang (mode rescore). */
export function wizardHref(id: string, intake: string | null | undefined) {
  const checked = intake === "bi_completed" || intake === "published";
  const step = checked || intake === "ocr_confirmed" ? 3 : intake === "ocr_uploaded" || intake === "ocr_review" ? 2 : 1;
  return `/leads/new?lead=${id}&step=${step}${checked ? "&mode=rescore" : ""}`;
}
export function leadHref(id: string, section: string) {
  const loc = sectionLocation(section),
    query = new URLSearchParams();
  for (const [k, v] of Object.entries(loc)) if (v) query.set(k, v);
  return "/leads/" + encodeURIComponent(id) + "?" + query.toString();
}
