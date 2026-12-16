"use client";
// Kerangka aplikasi peran bank_admin (Bank BTN): sidebar dan area konten, terpisah dari kerangka lama SiapKPR.
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Bell, ChevronDown, ChevronLeft, ChevronRight, CircleDollarSign, Clock, LogOut, Menu, Plus, ListOrdered, Sparkles, Star, History, Upload, Users, Settings, LayoutDashboard, ListTodo, BarChart3, RefreshCw, Bot, MessageCircle, Receipt, Building2, Zap, Inbox, FileText, UserPlus } from "lucide-react";
import { mainMenu, masterMenu, moreMenu, ownMenuGroups, menuActive, type CountKey, type MenuIcon, type MenuItem } from "@/lib/v4/admin-menu";
import { agentApi } from "@/lib/v4/agent/client";
import { BRI_LEADS_LABEL, briMenuGroups, briMenuItems, isBriOrg } from "@/lib/v4/bri-ui";
import { BriContext } from "./bri-context";
import { isBtnDemoOrg } from "@/lib/v4/portal-bank";
import type { Portal } from "@/lib/v2/portal";
import { BrandLogo } from "@/components/brand-logo";
import { api } from "@/lib/v2/client";
import { Avatar, Count, Progress } from "./ui";

export type HistoryEntry = { lead_id: string; name: string; reference: string; at: string; value: number | null; official: boolean; coverage: number | null; delta: number | null; first: boolean; trigger: string; version: string };
export type BankAlert = { id: string; name: string; code: string; label: string; detail: string; severity: "hi" | "mid" | "info"; source: string; done: boolean };
export type BankQueueData = {
  rows: any[];
  summary: { total: number; drafts: number; needDocs: number; stages: { key: string; label: string; count: number }[]; risk: { assessed: number; lo: number; mid: number; hi: number; na: number }; tabs: { key: string; label: string; count: number }[] };
  alerts: number;
  alertList: BankAlert[];
  history: HistoryEntry[];
  employment: { permanent: number; contract: number; business: number; unknown: number };
  risk_provisional: boolean;
  risk_bands: { low: number; medium: number };
  token: { label: string; quota: number; balance: number; used: number } | null;
};
export function useBankQueue(enabled = true) {
  return useQuery({ queryKey: ["v2", "bank-queue"], queryFn: () => api<BankQueueData>({ resource: "bank-queue" }), enabled });
}

type Item = { href: string; label: string; icon: React.ComponentType<{ size?: number }>; count?: (d?: BankQueueData) => number | null };
const groups: [string, Item[]][] = [
  ["ANALISA", [
    { href: "/operations/history", label: "Riwayat scoring", icon: History },
    { href: "/operations/insights", label: "Insight AI", icon: Sparkles },
  ]],
  ["NASABAH VVIP", [
    { href: "/operations/vip", label: "Daftar VVIP", icon: Star },
    { href: "/operations/alerts", label: "Peringatan dini", icon: Bell, count: (d) => d?.alerts ?? null },
  ]],
  ["ADMIN", [
    { href: "/operations/tokens", label: "Token & pemakaian", icon: CircleDollarSign },
    { href: "/operations/audit", label: "Audit log", icon: Clock },
  ]],
];
/** Menu admin internal SiapKPR: susunan di lib/v4/admin-menu.ts; di sini hanya ikon dan hitungannya. */
type AgentNav = { waiting: number; proofs?: number; inbox?: number; docs?: number };
type OwnItem = MenuItem;
const menuIcons: Record<MenuIcon, Item["icon"]> = { inbox: Inbox, userplus: UserPlus, users: Users, filetext: FileText, bot: Bot, chart: BarChart3, building: Building2, message: MessageCircle, refresh: RefreshCw, tasks: ListTodo, history: History, sparkles: Sparkles, bell: Bell, clock: Clock, settings: Settings };
const ownGroupsAll = ownMenuGroups;
const ownMoreAll = moreMenu;
const ownCount = (key: CountKey | undefined, d?: BankQueueData, a?: AgentNav): number | null =>
  key === "inbox" ? a?.inbox ?? null : key === "leads" ? d?.summary.total ?? null : key === "documents" ? a?.docs ?? a?.proofs ?? null : key === "waiting" ? a?.waiting ?? null : key === "alerts" ? d?.alerts ?? null : null;
/** Submenu Nasabah: daftar pengajuan dan kelengkapan dokumen. */
const nasabah: Item[] = [
  { href: "/leads", label: "List", icon: ListOrdered, count: (d) => d?.summary.total ?? null },
  { href: "/operations/lengkapi", label: "Lengkapi dokumen", icon: Upload, count: (d) => d?.summary.needDocs ?? null },
];
const isActive = (path: string, href: string) => (href === "/leads" ? path === "/leads" || (path.startsWith("/leads/") && !path.startsWith("/leads/new")) : path.startsWith(href));

/** Breadcrumb topbar admin SiapKPR: hanya tautan ke halaman yang sudah ada di menu. */
function Crumbs({ path, bri }: { path: string; bri?: boolean }) {
  const items = [...ownGroupsAll.flatMap(([, i]) => i), ...ownMoreAll];
  const detail = path.startsWith("/leads/") && !path.startsWith("/leads/new");
  const hit = detail ? null : items.filter((i) => menuActive(path, i)).sort((a, b) => b.href.length - a.href.length)[0] ?? nasabah.find((i) => isActive(path, i.href));
  const trail: { href?: string; label: string }[] = detail ? [{ href: "/leads", label: bri ? BRI_LEADS_LABEL : "Nasabah" }, { label: path.startsWith("/leads/provider") ? "Dari SkorPintar" : "Detail" }] : hit ? [{ label: hit.label === "List" ? (bri ? BRI_LEADS_LABEL : "Nasabah") : hit.label }] : [];
  if (!trail.length) return null;
  return (
    <nav className="bk-crumbs" aria-label="Lokasi halaman">
      {trail.map((t, i) => (
        <span key={i} style={{ display: "contents" }}>
          {i > 0 && <span aria-hidden="true">/</span>}
          {t.href ? <Link href={t.href}>{t.label}</Link> : <span aria-current="page">{t.label}</span>}
        </span>
      ))}
    </nav>
  );
}

/** Kerangka bank: sidebar + konten. Dipakai V2Shell untuk Bank BTN (portal "btn") dan admin SiapKPR (portal "siapkpr"). */
export function BankFrame({ portal = "btn", orgName, email, onSignOut, children }: { portal?: Portal; orgName?: string | null; email: string; onSignOut: () => void; children: React.ReactNode }) {
  const path = usePathname() || "";
  const own = portal === "siapkpr";
  // Demo Bank BRI: tampilan dan fungsi sama dengan admin SiapKPR (organisasi sendiri), hanya mereknya berganti.
  // Demo Bank BTN (organisasi "Bank BTN Demo"): fungsi sama dengan BRI, hanya merek dan logonya BTN.
  const btnDemo = own && isBtnDemoOrg(orgName);
  const bri = own && (isBriOrg(orgName) || btnDemo);
  const bankLogo = btnDemo ? { src: "/brand/btn-logo.png", alt: "BTN", w: 46 } : { src: "/brand/bri-logo.jpg", alt: "BRI", w: 50 };
  const ownGroups = bri ? briMenuGroups(ownGroupsAll) : ownGroupsAll;
  const ownMore = bri ? briMenuItems(ownMoreAll) : ownMoreAll;
  const adminName = btnDemo ? "Admin Bank BTN" : bri ? "Admin Bank BRI" : "Admin SiapKPR";
  // Admin SiapKPR: bawaan berupa rel ikon (sesuai desain); BTN tetap melebar seperti semula.
  const storeKey = own ? "siapkpr-admin-rail" : "siapkpr-bank-collapsed";
  const [collapsed, setCollapsed] = useState(own),
    [open, setOpen] = useState(false);
  useEffect(() => {
    try { const s = localStorage.getItem(storeKey); setCollapsed(s === null ? own : s === "1"); } catch {}
  }, [storeKey, own]);
  const toggle = () =>
    setCollapsed((v) => {
      try { localStorage.setItem(storeKey, v ? "0" : "1"); } catch {}
      return !v;
    });
  const nasabahActive = nasabah.some((i) => isActive(path, i.href));
  const [nasabahOpen, setNasabahOpen] = useState(true);
  const q = useBankQueue();
  const agent = useQuery({ queryKey: ["agent", { resource: "nav" }], queryFn: () => agentApi<AgentNav>({ resource: "nav" }), enabled: own });
  const d = q.data,
    t = d?.token;
  const [moreOpen, setMoreOpen] = useState<boolean | null>(null);
  // Terbuka sendiri bila halaman yang sedang dibuka ada di dalamnya.
  const showMore = moreOpen ?? ownMore.some((i) => menuActive(path, i));
  const ownLink = (item: OwnItem) => {
    const { href, label, count } = item, Icon = menuIcons[item.icon];
    return (
    <Link key={href} href={href} className={menuActive(path, item) ? "active" : ""} title={collapsed ? label : undefined} onClick={() => setOpen(false)}>
      <Icon size={17} />
      {!collapsed && <><span>{label}</span><span className="bk-count-wrap" style={{ marginLeft: "auto" }}><Count n={ownCount(count, d, agent.data)} /></span></>}
    </Link>
    );
  };
  return (
    <div className={"bk-app" + (collapsed ? " collapsed" : "") + (own ? " portal-siapkpr" : "")}>
      {open && <button type="button" className="bk-scrim" aria-label="Tutup menu" onClick={() => setOpen(false)} />}
      <aside className={"bk-sidebar" + (collapsed ? " collapsed" : "") + (open ? " open" : "")} aria-label="Navigasi bank">
        <Link href="/leads" className="bk-brand" aria-label={own ? adminName : "SiapKPR untuk Bank BTN"} onClick={() => setOpen(false)}>
          <span className="bk-brand-box">
            {own && collapsed ? (bri ? <img className="bk-brand-bri-mark" src={bankLogo.src} alt={bankLogo.alt} /> : <span className="bk-brand-mark" aria-hidden="true">S</span>) : <BrandLogo />}
            {bri && !collapsed && (
              <>
                <span className="bk-brand-x">×</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="bk-brand-btn" src={bankLogo.src} alt={bankLogo.alt} width={bankLogo.w} height={26} />
              </>
            )}
            {!own && (
              <>
                <span className="bk-brand-x">×</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="bk-brand-btn" src="/brand/btn-logo.png" alt="BTN" width={46} height={26} />
              </>
            )}
          </span>
          <span className="bk-brand-sub">{own ? "Admin" : "CREDIT PROFILING"}</span>
        </Link>
        <nav className="bk-nav">
          {own ? (
            <>
              {ownGroups.map(([title, items]) => (
                <div key={title ?? "utama"}>
                  {title && !collapsed && <div className="bk-nav-label">{title}</div>}
                  {items.map(ownLink)}
                </div>
              ))}
              <div>
                {!collapsed && (
                  <button type="button" className="bk-nav-label" aria-expanded={showMore} onClick={() => setMoreOpen(!showMore)} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%", background: "none", border: 0, cursor: "pointer" }}>
                    <span className="bk-nav-text">LAINNYA</span> {showMore ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                )}
                {(showMore || collapsed) && ownMore.map(ownLink)}
              </div>
            </>
          ) : (
            <>
          <div>
            {!collapsed && <div className="bk-nav-label">PENGAJUAN</div>}
            <Link href="/leads/new" className={isActive(path, "/leads/new") ? "active" : ""} title={collapsed ? "Pengajuan baru" : undefined} onClick={() => setOpen(false)}><Plus size={17} />{!collapsed && <span>Pengajuan baru</span>}</Link>
          </div>
          <div>
            {collapsed ? (
              nasabah.map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} className={isActive(path, href) ? "active" : ""} title={label} onClick={() => setOpen(false)}><Icon size={17} /></Link>
              ))
            ) : (
              <>
                <button type="button" className={"bk-nav-parent" + (nasabahActive ? " has-active" : "")} aria-expanded={nasabahOpen} onClick={() => setNasabahOpen((v) => !v)}
                  style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", background: "none", border: 0, color: "inherit", font: "inherit", padding: "10px 14px", cursor: "pointer", textAlign: "left", borderRadius: 10 }}>
                  <Users size={17} /><span>Nasabah</span>
                  <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 8 }}>
                    {!nasabahOpen && <Count n={d?.summary.needDocs ?? null} />}
                    {nasabahOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </span>
                </button>
                {nasabahOpen && nasabah.map(({ href, label, icon: Icon, count }) => (
                  <Link key={href} href={href} className={isActive(path, href) ? "active" : ""} style={{ paddingLeft: 30 }} onClick={() => setOpen(false)}>
                    <Icon size={16} />
                    <span>{label}</span>
                    <span className="bk-count-wrap" style={{ marginLeft: "auto" }}><Count n={count?.(d)} /></span>
                  </Link>
                ))}
              </>
            )}
          </div>
          {groups.map(([title, items]) => (
            <div key={title}>
              {!collapsed && <div className="bk-nav-label">{title}</div>}
              {items.map(({ href, label, icon: Icon, count }) => (
                <Link key={href} href={href} className={isActive(path, href) ? "active" : ""} title={collapsed ? label : undefined} onClick={() => setOpen(false)}>
                  <Icon size={17} />
                  {!collapsed && <span>{label}</span>}
                  {!collapsed && <span className="bk-count-wrap" style={{ marginLeft: "auto" }}><Count n={count?.(d)} /></span>}
                </Link>
              ))}
            </div>
          ))}
            </>
          )}
        </nav>
        <div className="bk-side-foot">
          {t && (
            <Link href="/operations/tokens" className="bk-side-card" title="Saldo token">
              {collapsed ? (
                <CircleDollarSign size={18} />
              ) : (
                <>
                  <span className="bk-side-row"><small>SALDO TOKEN</small><span>{t.label}</span></span>
                  <span className="bk-side-balance"><b className="bk-mono">{t.balance.toLocaleString("id-ID")}</b><span>/ {t.quota.toLocaleString("id-ID")}</span></span>
                  <Progress value={t.quota ? (t.balance / t.quota) * 100 : 0} light />
                </>
              )}
            </Link>
          )}
          <div className="bk-side-card bk-side-user">
            <Avatar text={email.slice(0, 2).toUpperCase()} size="sm" white />
            {!collapsed && (
              <div>
                <b>{own ? adminName : "Analis kredit"}</b>
                <small>{email}</small>
              </div>
            )}
            {!collapsed && (
              <button aria-label="Keluar" title="Keluar" onClick={onSignOut}>
                <LogOut size={15} />
              </button>
            )}
          </div>
          <button className="bk-side-card" onClick={toggle} aria-label={collapsed ? "Buka menu" : "Ciutkan menu"} style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
            {!collapsed && <span style={{ fontSize: 13 }}>Ciutkan menu</span>}
          </button>
        </div>
      </aside>
      <div className="bk-main">
        <div className="bk-topbar">
          <button aria-label="Navigasi" onClick={() => setOpen(!open)}>
            <Menu size={20} />
          </button>
          <b className="bk-topbar-title">{own ? adminName : "SiapKPR × BTN"}</b>
          {own && <Crumbs path={path} bri={bri} />}
          {own && (
            <span className="bk-topbar-user">
              <span>{email}</span>
              <Avatar text={email.slice(0, 2).toUpperCase()} size="sm" />
            </span>
          )}
        </div>
        <main className="bk-content"><BriContext.Provider value={bri}>{children}</BriContext.Provider></main>
      </div>
    </div>
  );
}
