// Susunan menu samping admin SiapKPR (portal internal). Data murni supaya urutan dan status aktifnya bisa dites;
// ikon dan hitungan dipasang di components/bank/bank-sidebar.tsx. Menu bank BTN tidak memakai berkas ini.
export type MenuIcon = "inbox" | "userplus" | "users" | "filetext" | "bot" | "chart" | "building" | "message" | "refresh" | "tasks" | "history" | "sparkles" | "bell" | "clock" | "settings";
export type CountKey = "inbox" | "leads" | "documents" | "waiting" | "alerts";
export type MenuItem = {
  href: string;
  label: string;
  icon: MenuIcon;
  count?: CountKey;
  /** Rute lain yang tetap bisa dibuka dan menyalakan item ini (halaman lama yang digabung ke tab). */
  also?: string[];
};

export const mainMenu: MenuItem[] = [
  { href: "/operations/inbox", label: "Inbox", icon: "inbox", count: "inbox" },
  { href: "/leads/new", label: "Tambah nasabah", icon: "userplus" },
  { href: "/leads", label: "Nasabah", icon: "users", count: "leads" },
  { href: "/operations/documents", label: "Dokumen dari WhatsApp", icon: "filetext", count: "documents", also: ["/operations/proofs"] },
  { href: "/operations/companion", label: "Agentic AI", icon: "bot", count: "waiting", also: ["/operations/agent", "/operations/automation", "/operations/simulator"] },
  { href: "/operations/reports", label: "Laporan & analitik", icon: "chart", also: ["/operations/dashboard"] },
];
export const masterMenu: MenuItem[] = [
  { href: "/operations/projects", label: "Master proyek", icon: "building" },
  { href: "/operations/whatsapp", label: "WhatsApp", icon: "message" },
  { href: "/operations/rescore", label: "Jadwal rescore", icon: "refresh" },
];
export const moreMenu: MenuItem[] = [
  { href: "/operations/tasks", label: "Tugas & AI", icon: "tasks" },
  { href: "/operations/history", label: "Riwayat scoring", icon: "history" },
  { href: "/operations/insights", label: "Insight AI", icon: "sparkles" },
  { href: "/operations/alerts", label: "Peringatan dini", icon: "bell", count: "alerts" },
  { href: "/operations/audit", label: "Audit log", icon: "clock" },
  { href: "/operations/settings", label: "Pengaturan", icon: "settings" },
];
export const ownMenuGroups: [string | null, MenuItem[]][] = [
  [null, mainMenu],
  ["MASTER", masterMenu],
];

const under = (path: string, base: string) => path === base || path.startsWith(base + "/") || path.startsWith(base + "?");
/** Item menu menyala untuk rutenya sendiri dan rute lama yang digabung ke dalamnya. */
export function menuActive(path: string, item: MenuItem): boolean {
  if (item.href === "/leads") return path === "/leads" || (path.startsWith("/leads/") && !path.startsWith("/leads/new"));
  return under(path, item.href) || !!item.also?.some((a) => under(path, a));
}
