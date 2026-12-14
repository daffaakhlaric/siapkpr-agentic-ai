// Tampilan demo Bank BRI: organisasi sendiri dengan admin yang sama seperti SiapKPR, tetapi tanpa menu dan tab khusus SiapKPR
// (program Save to Own, master proyek, jadwal rescore). Fungsi murni supaya bisa dites; susunan SiapKPR sendiri tidak diubah.
import type { MenuItem } from "./admin-menu";
import type { Group } from "./detail-nav";

/** Organisasi BRI dikenali dari namanya (sama seperti merek di sidebar). */
export const isBriOrg = (name: string | null | undefined) => /\bbri\b/i.test(name || "");

const BRI_HIDDEN_MENU = new Set(["/leads/new", "/operations/projects", "/operations/rescore", "/operations/tasks", "/operations/history", "/operations/insights", "/operations/alerts"]);
export const briMenuItems = (items: MenuItem[]) => items.filter((i) => !BRI_HIDDEN_MENU.has(i.href));
/** Di BRI ada menu Meja Analis sendiri: antrian pengajuan portal yang belum disetujui. Setelah disetujui nasabah pindah ke menu Nasabah. */
export const BRI_ANALIS_LABEL = "Meja Analis";
export const BRI_ANALIS_HREF = "/operations/analis";
export const BRI_LEADS_LABEL = "Nasabah";
/** Tahap pengajuan portal yang masih di meja analis (belum disetujui). */
export const ANALIS_STAGES = ["berjalan", "penghasilan", "dokumen", "persetujuan"];
export const inAnalisQueue = (kpr: { stage?: string } | null | undefined) => !!kpr?.stage && ANALIS_STAGES.includes(kpr.stage);
export const briMenuGroups = (groups: [string | null, MenuItem[]][]) =>
  groups
    .map(([t, items]) => [t, briMenuItems(items).flatMap((i) => (i.href === "/leads" ? [{ href: BRI_ANALIS_HREF, label: BRI_ANALIS_LABEL, icon: "tasks" as const }, i] : [i]))] as [string | null, MenuItem[]])
    .filter(([, items]) => items.length);

const BRI_HIDDEN_GROUPS = new Set(["program"]);
const BRI_HIDDEN_TABS = new Set(["rescore"]);
/** Grup dan sub-tab detail nasabah untuk BRI: tanpa Program dan Rescore. */
export const briDetailGroups = (groups: Group[]): Group[] =>
  groups.filter((g) => !BRI_HIDDEN_GROUPS.has(g.id)).map((g) => ({ ...g, tabs: g.tabs.filter((t) => !BRI_HIDDEN_TABS.has(t.id)) }));
