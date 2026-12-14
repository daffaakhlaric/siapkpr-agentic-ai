// Navigasi dua tingkat detail nasabah (admin SiapKPR). Satu-satunya sumber grup dan sub-tab:
// menambah tab cukup menambah satu entri di sini. URL tetap ?tab=<sub-tab>; grup diturunkan darinya.
import type { State } from "./engine";
import { documentStatus } from "./financial-documents";
import { primaryKind, programView, type ProgramKind } from "./program-summary";

export type SubTab = { id: string; label: string; program?: ProgramKind; /** Program lama: tampil hanya bila nasabah punya program jenis ini. */ legacy?: boolean };
export type Group = { id: string; label: string; tabs: SubTab[] };

export const detailGroups: Group[] = [
  { id: "ringkasan", label: "Ringkasan", tabs: [{ id: "overview", label: "Ringkasan" }] },
  {
    id: "data",
    label: "Data nasabah",
    tabs: [
      { id: "verifikasi", label: "Verifikasi data" },
      { id: "documents", label: "Dokumen" },
      { id: "lokasi", label: "Lokasi" },
      { id: "bi", label: "SLIK" },
      { id: "financial", label: "Profil keuangan" },
    ],
  },
  {
    id: "penilaian",
    label: "Penilaian",
    tabs: [
      { id: "skor", label: "Skor" },
      { id: "rac", label: "RAC scoring" },
      { id: "simulasi", label: "Simulasi" },
      { id: "rescore", label: "Rescore" },
    ],
  },
  {
    id: "program",
    label: "Program",
    tabs: [
      { id: "sto", label: "Save to Own", program: "sto" },
      { id: "cicilan", label: "Pelunasan utang (lama)", program: "debt", legacy: true },
      { id: "menabung", label: "Save to Own (lama)", program: "saving", legacy: true },
      { id: "pembayaran", label: "Pembayaran" },
    ],
  },
  {
    id: "aktivitas",
    label: "Aktivitas",
    tabs: [
      { id: "percakapan", label: "Percakapan" },
      { id: "activity", label: "Riwayat" },
    ],
  },
];

/** Tab lama yang tidak lagi berdiri sendiri: dialihkan ke sub-tab penggantinya. */
export const movedTabs: Record<string, { tab: string; anchor: string }> = { milestone: { tab: "cicilan", anchor: "milestone" } };

export function resolveTab(tab: string, groups: Group[] = detailGroups): { group: Group; tab: string } {
  const id = movedTabs[tab]?.tab ?? tab;
  const group = groups.find((g) => g.tabs.some((t) => t.id === id));
  return group ? { group, tab: id } : { group: groups[0], tab: "overview" };
}

/** Program yang benar-benar aktif (bukan draf). */
export const activePrograms = (state: State | null): ProgramKind[] => [...new Set((state?.programs || []).filter((p) => p.status === "active").map((p) => p.kind as ProgramKind))];

export type NavTab = SubTab & { note: string | null; dim: boolean };
/** Sub-tab satu grup. Program aktif didahulukan; program lain redup sebagai alternatif. */
export function groupTabs(group: Group, state: State | null, current?: string): NavTab[] {
  const kinds = new Set((state?.programs || []).map((p) => p.kind));
  const active = activePrograms(state);
  const rank = (t: SubTab) => (t.program && active.includes(t.program) ? 0 : t.program ? 1 : 2);
  const shown = group.tabs.filter((t) => !t.legacy || (t.program && kinds.has(t.program)) || t.id === current);
  const tabs = group.id === "program" ? [...shown].sort((a, b) => rank(a) - rank(b)) : shown;
  return tabs.map((t) => {
    const on = !!t.program && active.includes(t.program);
    const other = !!t.program && !on && active.length > 0;
    return { ...t, note: on ? "program aktif" : other ? "alternatif" : null, dim: other };
  });
}

export type Badge = { n: number; tone: "amber" | "red"; text: string };
/**
 * Angka per grup, dari state yang sudah dimuat (tanpa permintaan tambahan).
 * Pesan WhatsApp belum dibaca tidak dihitung: sistem belum mencatat status baca oleh admin.
 */
export function groupBadges(state: State | null, today: string): Partial<Record<string, Badge>> {
  const docs = (state?.financial_documents || []).filter((d) => !["verified", "superseded"].includes(documentStatus(d, today))).length;
  const kind = primaryKind(state);
  const rows = kind ? programView(state, kind, today)?.rows ?? [] : [];
  const payments = rows.filter((r) => ["pending", "overdue", "rejected"].includes(r.status)).length;
  return {
    ...(docs ? { data: { n: docs, tone: "amber" as const, text: `${docs} dokumen perlu dicek` } } : {}),
    ...(payments ? { program: { n: payments, tone: "amber" as const, text: `${payments} pembayaran perlu dicek` } } : {}),
  };
}

/** Tujuan tombol panah pada tablist; null untuk tombol lain. */
export function nextIndex(key: string, at: number, count: number): number | null {
  if (key === "ArrowRight") return (at + 1) % count;
  if (key === "ArrowLeft") return (at - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
