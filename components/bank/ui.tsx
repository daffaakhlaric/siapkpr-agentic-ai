"use client";
// Komponen global design system Bank BTN. Semua halaman bank hanya memakai komponen di berkas ini
// (gaya di app/bank-ds.css, prefiks "bk-"). Jangan memakai komponen lama SiapKPR (v2-*, ws-*, ds-*) di halaman bank.
import Link from "next/link";
import { useId } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

type Children = { children?: React.ReactNode };
const cx = (...v: (string | false | null | undefined)[]) => v.filter(Boolean).join(" ");

/* ---------- Tata letak ---------- */
export function Page({ children }: Children) {
  return <div className="bk-page">{children}</div>;
}
/** Lembar putih besar seperti di mockup; satu halaman biasanya satu lembar. */
export function Sheet({ children, className }: Children & { className?: string }) {
  return <div className={cx("bk-sheet", className)}>{children}</div>;
}
export function PageHeader({ title, desc, actions }: { title: string; desc?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="bk-head">
      <div>
        <h1>{title}</h1>
        {desc && <p>{desc}</p>}
      </div>
      {actions && <div className="bk-head-actions">{actions}</div>}
    </header>
  );
}
export function Grid({ cols = 2, children, className }: Children & { cols?: 2 | 3 | 4 | 5 | "split"; className?: string }) {
  return <div className={cx("bk-grid", typeof cols === "number" ? "c" + cols : cols, className)}>{children}</div>;
}
export function Section({ title, sub, action, children }: Children & { title: string; sub?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="bk-section">
      <div className="bk-section-head">
        <div className="bk-card-head">
          <span className="bk-eyebrow">{title}</span>
          {action}
        </div>
        {sub && <p className="bk-sub">{sub}</p>}
      </div>
      {children}
    </section>
  );
}
export function Card({ title, sub, action, children, tone, flush, className, label }: Children & { title?: React.ReactNode; sub?: React.ReactNode; action?: React.ReactNode; tone?: "soft" | "tinted" | "selected" | "accent-red" | "accent-amber" | "accent-blue"; flush?: boolean; className?: string; label?: string }) {
  return (
    <section className={cx("bk-card", tone, flush && "flush", className)} aria-label={label || (typeof title === "string" ? title : undefined)}>
      {(title || action) && (
        <div className="bk-card-head">
          <div>
            {title && <h2 className="bk-h2">{title}</h2>}
            {sub && <p className="bk-sub">{sub}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function Stat({ label, value, note, tone }: { label: string; value: React.ReactNode; note?: React.ReactNode; tone?: "green" | "amber" | "red" | "ink" }) {
  return (
    <div className={cx("bk-stat", tone)}>
      <span className="bk-eyebrow">{label}</span>
      <b className="bk-mono">{value}</b>
      {note && <span>{note}</span>}
    </div>
  );
}

/* ---------- Tombol & tautan ---------- */
type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "light";
export function Button({ variant = "primary", size, href, children, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "sm"; href?: string }) {
  const cls = cx("bk-btn", variant, size, className);
  if (href)
    return rest.disabled ? (
      <span className={cls} aria-disabled="true">
        {children}
      </span>
    ) : (
      <Link className={cls} href={href}>
        {children}
      </Link>
    );
  return (
    <button className={cls} {...rest}>
      {children}
    </button>
  );
}
export function TextLink({ href, onClick, children }: Children & { href?: string; onClick?: () => void }) {
  return href ? (
    <Link className="bk-link" href={href}>
      {children}
    </Link>
  ) : (
    <button type="button" className="bk-link" onClick={onClick}>
      {children}
    </button>
  );
}
/** Baris tombol bawah form: kiri (Kembali, Simpan draf), kanan (aksi utama). */
export function ActionBar({ left, right }: { left?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="bk-actions">
      <div>{left}</div>
      <div>{right}</div>
    </div>
  );
}

/* ---------- Lencana ---------- */
export type Tone = "blue" | "green" | "amber" | "red" | "grey";
export function Badge({ tone = "blue", children, title }: Children & { tone?: Tone; title?: string }) {
  return (
    <span className={cx("bk-badge", tone)} title={title}>
      {children}
    </span>
  );
}
/** Penanda nilai sementara (wajib untuk setiap nilai yang belum ditetapkan BTN). */
export function Provisional({ title }: { title: string }) {
  return (
    <span className="bk-badge provisional" title={title}>
      sementara
    </span>
  );
}
export function Count({ n }: { n?: number | null }) {
  return typeof n === "number" && n > 0 ? <b className="bk-count">{n}</b> : null;
}
export function Avatar({ text, size, white }: { text: string; size?: "sm" | "lg"; white?: boolean }) {
  return <span className={cx("bk-avatar", size, white && "white")}>{text}</span>;
}

/* ---------- Isian ---------- */
export function Field({ label, hint, help, error, full, children }: Children & { label: string; hint?: string; help?: React.ReactNode; error?: string; full?: boolean }) {
  return (
    <div className={cx("bk-field", full && "full")}>
      <div className="bk-field-top">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </div>
      {children}
      {error ? <small className="error">{error}</small> : help ? <small>{help}</small> : null}
    </div>
  );
}
export function Fields({ children }: Children) {
  return <div className="bk-fields">{children}</div>;
}
export function Input({ className, mono, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { mono?: boolean }) {
  return <input className={cx("bk-input", mono && "mono", className)} {...rest} />;
}
/** Input rupiah: tampil "Rp 12.500.000" saat diketik, nilai yang disimpan tetap angka bulat. */
export function MoneyInput({ value, onChange, ...rest }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: number | null | undefined; onChange: (v: number | null) => void }) {
  return (
    <span className="bk-money">
      <span aria-hidden="true">Rp</span>
      <input className="bk-input mono" type="text" inputMode="numeric" autoComplete="off" value={value === null || value === undefined ? "" : value.toLocaleString("id-ID")}
        onChange={(e) => { const d = e.target.value.replace(/\D/g, "").slice(0, 13); if (d !== "" && Number(d) > 1_000_000_000_000) return; /* batas skema: Rp 1 triliun */ onChange(d === "" ? null : Number(d)); }} {...rest} />
    </span>
  );
}
export function Select({ value, onChange, options, placeholder = "Belum diisi", ...rest }: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & { value: string | undefined; onChange: (v: string) => void; options: [string, string][]; placeholder?: string | null }) {
  return (
    <select className="bk-input" value={value ?? ""} onChange={(e) => onChange(e.target.value)} {...rest}>
      {placeholder !== null && <option value="">{placeholder}</option>}
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}
export function Check({ checked, onChange, children, disabled }: Children & { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="bk-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}
export function Segmented<T extends string>({ value, onChange, options, block, label }: { value: T | undefined; onChange: (v: T) => void; options: [T, string][]; block?: boolean; label: string }) {
  return (
    <div className={cx("bk-segmented", block && "block")} role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
          {l}
        </button>
      ))}
    </div>
  );
}
/** Enam isian bulanan (bulan 1 = terlama). Kosong berarti belum tersedia, bukan nol. */
export function MonthInputs({ values, onChange, label }: { values: (number | null)[] | undefined; onChange: (v: (number | null)[]) => void; label: string }) {
  const v = Array.from({ length: 6 }, (_, i) => values?.[i] ?? null);
  return (
    <div className="bk-months" role="group" aria-label={label}>
      {v.map((x, i) => (
        <label key={i}>
          Bulan {i + 1}
          <input className="bk-input mono" type="text" inputMode="numeric" placeholder="—" value={x === null ? "" : x.toLocaleString("id-ID")} onChange={(e) => { const d = e.target.value.replace(/\D/g, "").slice(0, 15); const next = [...v]; next[i] = d === "" ? null : Number(d); onChange(next); }} />
        </label>
      ))}
    </div>
  );
}
export function Dropzone({ title, hint, accept, disabled, onFile, button = "Pilih file" }: { title: string; hint: string; accept: string; disabled?: boolean; onFile: (f: File) => void; button?: string }) {
  const id = useId();
  return (
    <div className={cx("bk-drop", disabled && "disabled")}>
      <b>{title}</b>
      <span>{hint}</span>
      <span className="bk-btn secondary sm" aria-hidden="true">
        {button}
      </span>
      <input id={id} type="file" aria-label={title} accept={accept} disabled={disabled} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
    </div>
  );
}

/* ---------- Navigasi ---------- */
export function Pills<T extends string>({ items, value, onChange }: { items: { key: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="bk-pills" role="tablist">
      {items.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} className={value === t.key ? "on" : ""} onClick={() => onChange(t.key)}>
          {t.label}
          {typeof t.count === "number" && <span>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}
export function Tabs<T extends string>({ items, value, onChange }: { items: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <nav className="bk-tabs" role="tablist">
      {items.map(([k, l]) => (
        <button key={k} role="tab" aria-selected={value === k} className={value === k ? "on" : ""} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </nav>
  );
}

/* ---------- Data visual ---------- */
export function Progress({ value, tone, light }: { value: number; tone?: "green" | "amber" | "red"; light?: boolean }) {
  return (
    <span className={cx("bk-progress", tone, light && "light")} aria-hidden="true">
      <i style={{ width: Math.max(0, Math.min(100, value)) + "%" }} />
    </span>
  );
}
export const toneFor = (pct: number): "green" | "amber" | "red" => (pct >= 80 ? "green" : pct >= 50 ? "amber" : "red");
/** Lima segmen posisi tahap (mockup antrean). */
export function StageBar({ step }: { step: number }) {
  return (
    <span className="bk-stage" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => (
        <i key={i} className={i <= step ? "on" : ""} />
      ))}
    </span>
  );
}
export function Dots({ values, labels }: { values: string[]; labels?: readonly string[] }) {
  const text = (v: string) => (v === "ok" ? "sesuai" : v === "review" ? "perlu telaah" : v === "red" ? "bermasalah" : "belum jalan");
  return (
    <span className="bk-dots" aria-label={labels ? values.map((v, i) => `${labels[i]}: ${text(v)}`).join(", ") : undefined}>
      {values.map((v, i) => (
        <i key={i} className={cx("bk-dot", v)} title={labels?.[i]} />
      ))}
    </span>
  );
}
export function Meter({ label, value, max = 100, right, tone }: { label: React.ReactNode; value: number | null; max?: number; right?: React.ReactNode; tone?: "green" | "amber" | "red" }) {
  const pct = value === null || !max ? 0 : (value / max) * 100;
  return (
    <div className="bk-meter">
      <span>{label}</span>
      <Progress value={pct} tone={tone} />
      <b>{right ?? (value === null ? "—" : value.toLocaleString("id-ID"))}</b>
    </div>
  );
}
/** Donat SVG untuk sebaran (kelas risiko). */
export function Donut({ segments, center, sub, format }: { segments: { label: string; value: number; color: string }[]; center: React.ReactNode; sub?: string; format?: (v: number) => React.ReactNode }) {
  const total = segments.reduce((a, s) => a + s.value, 0);
  const r = 52,
    c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="bk-donut">
      <svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label={segments.map((s) => `${s.label} ${s.value}`).join(", ")}>
        <circle cx="70" cy="70" r={r} fill="none" stroke="#e1ebff" strokeWidth="18" />
        {total > 0 &&
          segments.map((s) => {
            const len = (s.value / total) * c;
            const el = <circle key={s.label} cx="70" cy="70" r={r} fill="none" stroke={s.color} strokeWidth="18" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)" />;
            offset += len;
            return el;
          })}
        <text x="70" y="68" textAnchor="middle" fontSize="26" fontWeight="700" fill="#0b1f4b">{center}</text>
        {sub && <text x="70" y="88" textAnchor="middle" fontSize="11" fill="#5a6783">{sub}</text>}
      </svg>
      <ul className="bk-legend">
        {segments.map((s) => (
          <li key={s.label}>
            <i className="bk-dot sm" style={{ background: s.color }} />
            {s.label}
            <b>{format ? format(s.value) : s.value}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
export function KeyValue({ items }: { items: [React.ReactNode, React.ReactNode][] }) {
  return (
    <dl className="bk-kv">
      {items.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ---------- Umpan balik ---------- */
export function Notice({ tone = "info", children }: Children & { tone?: "info" | "warn" | "error" | "success" }) {
  const Icon = tone === "warn" ? AlertTriangle : tone === "error" ? XCircle : tone === "success" ? CheckCircle2 : Info;
  return (
    <div className={cx("bk-notice", tone)} role={tone === "error" ? "alert" : "status"}>
      <Icon size={17} />
      <div>{children}</div>
    </div>
  );
}
export function Empty({ title, children }: Children & { title: string }) {
  return (
    <div className="bk-empty" role="status">
      <b>{title}</b>
      {children && <span>{children}</span>}
    </div>
  );
}
export function Skeleton() {
  return <div className="bk-skeleton" aria-label="Memuat" />;
}
/** Status kueri: memuat atau galat. Kembalikan null bila data siap. */
export function QueryState({ q }: { q: { isLoading: boolean; error: unknown; refetch: () => unknown } }) {
  if (q.isLoading) return <Skeleton />;
  if (q.error)
    return (
      <Notice tone="error">
        {(q.error as Error).message}{" "}
        <button className="bk-link" onClick={() => q.refetch()}>
          Coba lagi
        </button>
      </Notice>
    );
  return null;
}

/* ---------- Format ---------- */
export const fmtNum = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n.toLocaleString("id-ID"));
export const fmtRp = (n: number | null | undefined) => (n === null || n === undefined ? "—" : "Rp " + Math.round(n).toLocaleString("id-ID"));
export const fmtJt = (n: number | null | undefined) => (n === null || n === undefined ? "—" : n >= 1e9 ? `Rp ${(n / 1e9).toLocaleString("id-ID", { maximumFractionDigits: 2 })} M` : n >= 1e6 ? `Rp ${(n / 1e6).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt` : fmtRp(n));
export const fmtWhen = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" }) : "—");
export const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" }) : "—");
export const riskTone: Record<string, Tone> = { lo: "green", mid: "amber", hi: "red", na: "grey", dr: "amber" };

/** Proses berjalan dengan langkah, pemutar, dan waktu berjalan (mis. unggah KTP lalu OCR). */
export function ProcessSteps({ title, steps, current, elapsed, note }: { title: string; steps: string[]; current: number; elapsed?: number; note?: string }) {
  return (
    <div className="bk-process" role="status" aria-live="polite" aria-busy="true">
      <div className="bk-process-head">
        <span className="bk-spinner" aria-hidden="true" />
        <b>{title}</b>
        {typeof elapsed === "number" && <span>{elapsed} detik</span>}
      </div>
      <div className="bk-indeterminate" aria-hidden="true"><i /></div>
      <ol>
        {steps.map((s, i) => (
          <li key={s} className={i < current ? "done" : i === current ? "on" : ""}>
            <i>{i < current ? "✓" : i === current ? <span className="bk-spinner sm" /> : ""}</i>
            {s}
          </li>
        ))}
      </ol>
      {note && <span className="bk-sub">{note}</span>}
    </div>
  );
}

/** Penanda proses berjalan: bilah tipis di atas layar dan label "Memproses". fixed = melayang di pojok layar. */
export function Busy({ on, label = "Memproses, mohon tunggu…", fixed }: { on: boolean; label?: string; fixed?: boolean }) {
  if (!on) return null;
  return (
    <div className={"bk-busy" + (fixed ? " fixed" : "")} role="status" aria-live="polite">
      <span className="bk-spinner" aria-hidden="true" />
      <span>{label}</span>
      {fixed && <span className="bk-busy-bar" aria-hidden="true" />}
    </div>
  );
}
