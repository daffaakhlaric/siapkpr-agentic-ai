// Tampilan demo Bank BRI: organisasi sendiri dengan admin yang sama seperti SiapKPR, tetapi tanpa menu dan tab khusus SiapKPR
// (program Save to Own, master proyek, jadwal rescore). Fungsi murni supaya bisa dites; susunan SiapKPR sendiri tidak diubah.
import type { MenuItem } from "./admin-menu";
import type { Group } from "./detail-nav";

/** Organisasi BRI dikenali dari namanya (sama seperti merek di sidebar). */
export const isBriOrg = (name: string | null | undefined) => /\bbri\b/i.test(name || "");

const BRI_HIDDEN_MENU = new Set(["/leads/new", "/operations/projects", "/operations/rescore", "/operations/tasks", "/operations/history", "/operations/insights", "/operations/alerts"]);
export const briMenuItems = (items: MenuItem[]) => items.filter((i) => !BRI_HIDDEN_MENU.has(i.href));
/** Meja Analis KPR: menu khusus BRI, tepat setelah Inbox. */
export const briAnalystItem: MenuItem = { href: "/operations/analis", label: "Meja Analis", icon: "tasks" };
export const briMenuGroups = (groups: [string | null, MenuItem[]][]) =>
  groups
    .map(([t, items]) => {
      const kept = briMenuItems(items), at = kept.findIndex((i) => i.href === "/operations/inbox");
      return [t, at >= 0 ? [...kept.slice(0, at + 1), briAnalystItem, ...kept.slice(at + 1)] : kept] as [string | null, MenuItem[]];
    })
    .filter(([, items]) => items.length);

const BRI_HIDDEN_GROUPS = new Set(["program"]);
const BRI_HIDDEN_TABS = new Set(["rescore"]);
/** Grup dan sub-tab detail nasabah untuk BRI: tanpa Program dan Rescore. */
export const briDetailGroups = (groups: Group[]): Group[] =>
  groups.filter((g) => !BRI_HIDDEN_GROUPS.has(g.id)).map((g) => ({ ...g, tabs: g.tabs.filter((t) => !BRI_HIDDEN_TABS.has(t.id)) }));
