"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  House,
  ListTodo,
  BarChart3,
  Settings,
  Users,
  Building2,
  LogOut,
  Menu,
  ChevronRight,
  Search,
  Bell,
  FilePlus2,
  History,
  BellRing,
  Sparkles,
  Crown,
  Coins,
} from "lucide-react";
import { configured, supabase } from "@/lib/supabase";
import { api, V2Provider } from "@/lib/v2/client";
import { BankFrame } from "@/components/bank/bank-sidebar";
import { portalOf, usesBankUi } from "@/lib/v2/portal";
import { Notice, Skeleton } from "@/components/bank/ui";
const nav = [
  ["/operations/dashboard", "Dashboard", House],
  ["/leads", "Nasabah & Leads", Users],
  ["/operations/tasks", "Tugas & AI", ListTodo],
  ["/operations/reports", "Laporan & Analitik", BarChart3],
  ["/operations/settings", "Pengaturan", Settings],
] as const;
// Menu bank BTN: input, output scoring, dan analisa analis KPR. Menu Keputusan sengaja tidak ada.
// Label breadcrumb untuk halaman bank. Menu bank sendiri ada di components/bank/bank-sidebar.tsx.
const bankNav = [
  ["/leads/new", "Pengajuan baru", FilePlus2],
  ["/leads", "Antrean pengajuan", Users],
  ["/operations/lengkapi", "Lengkapi dokumen", FilePlus2],
  ["/operations/audit", "Audit log", History],
  ["/operations/dashboard", "Dashboard", House],
  ["/operations/history", "Riwayat scoring", History],
  ["/operations/insights", "Insight AI", Sparkles],
  ["/operations/vip", "Daftar VVIP", Crown],
  ["/operations/alerts", "Peringatan dini", BellRing],
  ["/operations/tokens", "Token & pemakaian", Coins],
  ["/operations/reports", "Laporan & analitik", BarChart3],
  ["/operations/settings", "Aturan & pengaturan", Settings],
] as const;
function Inner({ children }: { children: React.ReactNode }) {
  const path = usePathname(),
    router = useRouter(),
    qc = useQueryClient();
  const [ready, setReady] = useState(false),
    [sessionError, setSessionError] = useState(""),
    [email, setEmail] = useState(""),
    [menu, setMenu] = useState(false),
    [cachedRole, setCachedRole] = useState<string | null>(null);
  // Role terakhir disimpan per sesi tab, supaya tampilan bank tidak berkedip ke tampilan SiapKPR saat refresh.
  useEffect(() => {
    try { setCachedRole(sessionStorage.getItem("siapkpr-role")); } catch {}
  }, []);
  useEffect(() => {
    if (!supabase) return;
    let active = true, receivedEvent = false, redirected = false;
    const redirect = () => {
      if (!active || redirected) return;
      redirected = true;
      setReady(false);
      qc.clear();
      try { sessionStorage.removeItem("siapkpr-role"); } catch {}
      router.replace("/login");
    };
    const timer = setTimeout(() => {
      if (active) setSessionError("Pemeriksaan sesi terlalu lama. Buka halaman masuk untuk mencoba kembali.");
    }, 15000);
    const accept = (session: {user:{email?:string}} | null) => {
      if (!active) return;
      clearTimeout(timer);
      setSessionError("");
      if (!session) redirect();
      else { setEmail(session.user.email || ""); setReady(true); }
    };
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      receivedEvent = true;
      accept(session);
    });
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active || receivedEvent) return;
      if (error) { clearTimeout(timer); setSessionError("Sesi tidak dapat diperiksa. Silakan masuk kembali."); }
      else accept(data.session);
    }).catch(() => {
      if (!active || receivedEvent) return;
      clearTimeout(timer);
      setSessionError("Layanan sesi tidak dapat dihubungi. Silakan coba masuk kembali.");
    });
    return () => { active = false; clearTimeout(timer); data.subscription.unsubscribe(); };
  }, [router, qc]);
  const workspace = useQuery({
    queryKey: ["v2", "workspace"],
    queryFn: () => api({ resource: "workspace" }),
    enabled: ready,
  });
  useEffect(() => {
    const role = workspace.data?.role;
    if (!role) return;
    try { sessionStorage.setItem("siapkpr-role", role); } catch {}
    setCachedRole(role);
  }, [workspace.data?.role]);
  const role: string | null = workspace.data?.role ?? cachedRole;
  const isBank = usesBankUi(role);
  const menuItems: ReadonlyArray<readonly [string, string, React.ComponentType<{ size?: number }>]> = isBank ? bankNav : nav;
  if (!configured)
    return (
      <div className="v2-setup">
        <House size={38} />
        <h1>SiapKPR V2</h1>
        <p>Hubungkan proyek Supabase untuk membuka ruang kerja.</p>
        <p>
          Isi URL dan anon key pada <code>.env.local</code>, lalu restart
          aplikasi. Data produksi tidak digantikan dengan data demo.
        </p>
        <Link className="btn btn-outline" href="/demo">
          Buka demo V1 terpisah
        </Link>
      </div>
    );
  // Role belum diketahui (refresh pertama tanpa cache): jangan tampilkan menu SiapKPR sebagai bawaan.
  if (ready && !role && workspace.isLoading)
    return (
      <div className="v2-loading">
        <span className="v2-loader" />Memuat ruang kerja…
      </div>
    );
  if (!ready)
    return (
      <div className="v2-loading">
        {sessionError ? <div role="alert"><p>{sessionError}</p><Link className="btn btn-primary" href="/login">Buka halaman masuk</Link></div> : <><span className="v2-loader" />Memeriksa sesi…</>}
      </div>
    );
  // Peran Bank BTN memakai kerangka dan design system sendiri (components/bank).
  if (isBank)
    return (
      <BankFrame portal={portalOf(role)} orgName={workspace.data?.organization_name} email={email} onSignOut={() => supabase!.auth.signOut()}>
        {workspace.error ? <Notice tone="error">{workspace.error.message}</Notice> : workspace.isLoading ? <Skeleton /> : children}
      </BankFrame>
    );
  return (
    <div className="v2-shell">
      <aside className={menu ? "v2-sidebar open" : "v2-sidebar"}>
        <Link
          href="/leads"
          className="v2-logo"
          aria-label="SiapKPR — Nasabah & Leads"
        >
          <BrandLogo />
        </Link>
        <div className="v2-org">
          <Building2 size={18} />
          <div>
            {workspace.data?.organization_name || "Ruang kerja"}
            <small>{isBank ? "Penilaian kredit KPR" : "Saving to Mortgage"}</small>
          </div>
        </div>
        <div className="v2-nav-label">{isBank ? "ANALIS KPR" : "PUSAT OPERASIONAL"}</div>
        <nav>
          {menuItems.map(([url, label, Icon]) => (
            <Link
              key={url}
              href={url}
              onClick={() => setMenu(false)}
              className={path.startsWith(url) ? "selected" : ""}
            >
              <Icon size={17} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="v2-profile">
          <span>{email.slice(0, 2).toUpperCase()}</span>
          <div>
            <b>{email}</b>
            <small>{workspace.data?.role?.replaceAll("_", " ")}</small>
          </div>
          <button aria-label="Keluar" onClick={() => supabase!.auth.signOut()}>
            <LogOut size={16} />
          </button>
        </div>
      </aside>
      <div className="v2-main">
        <header className="v2-topbar">
          <button aria-label="Navigasi" onClick={() => setMenu(!menu)}>
            <Menu size={18} />
          </button>
          <Link href="/leads">Nasabah & Leads</Link>
          <ChevronRight size={13} />
          <b>
            {path.startsWith("/leads/")&&!path.startsWith("/leads/new")?"Detail Nasabah":menuItems.find(([url]) => path.startsWith(url))?.[1] ||
              "Nasabah & Leads"}
          </b>
          <div className="v2-live">
            <i />
            Data organisasi
          </div>
          <div className="v2-topbar-actions">
            <Link href="/leads" aria-label="Cari nasabah">
              <Search size={18} />
              <span>Cari nasabah</span>
            </Link>
            <Link href="/operations/tasks" aria-label="Notifikasi dan tugas internal"><Bell size={18}/></Link>
            <span className="v2-user-avatar" title={email}>
              {email.slice(0, 2).toUpperCase()}
            </span>
          </div>
        </header>
        <main className="v2-content">
          {workspace.error ? (
            <div className="v2-error">
              {workspace.error.message}
              <button onClick={() => workspace.refetch()}>Coba lagi</button>
            </div>
          ) : workspace.isLoading ? (
            <div className="v2-skeleton" />
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}
export function V2Shell({ children }: { children: React.ReactNode }) {
  return (
    <V2Provider>
      <Inner>{children}</Inner>
    </V2Provider>
  );
}
