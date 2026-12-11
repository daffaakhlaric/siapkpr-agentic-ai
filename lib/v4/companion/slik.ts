// SLIK berkala dan kelulusan (Fase 5). Bagian ini murni: tanpa I/O dan tanpa panggilan berbayar.
// Memeriksa ulang SLIK itu berbayar, jadi di sini hanya MENGUSULKAN kapan perlu; pemeriksaannya dijalankan manusia lewat Cek SLIK.
import { facilities } from "../bank-detail";
import { documentGaps } from "../financial-documents";
import { pendingDeclarations } from "../agent/journey";
import { tanggal } from "../agent/text";
import { getMilestoneStatus, getSavingsSummary, getStoStatus } from "../agent/tools";
import type { Customer } from "../agent/types";

export type SlikFacility = { id: string; active: boolean };
export type SlikSnapshot = { at: string; facilities: SlikFacility[] };
const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY);
const addDays = (d: string, n: number) => new Date(Date.parse(d.slice(0, 10)) + n * DAY).toISOString().slice(0, 10);

/** Snapshot SkorPintar (`credits-borrower`) menjadi daftar fasilitas tanpa nama kreditur, nominal, atau Kol. */
export function toSlikSnapshot(raw: unknown, at: string): SlikSnapshot {
  const credits = ((raw as { credits?: unknown[] } | null)?.credits ?? []) as unknown[];
  return { at, facilities: facilities(credits as never[], at.slice(0, 10)).map((f) => ({ id: f.id, active: f.active })) };
}

/** Fasilitas debitur yang ditargetkan lunas oleh program (id SLIK). */
export function targetFacilities(c: Customer): string[] {
  const ids = new Set<string>();
  for (const p of c.state?.programs ?? [])
    for (const f of ((p.terms?.facilities ?? []) as { owner: string; id: string }[])) if (f.owner === "borrower") ids.add(String(f.id));
  return [...ids];
}

export type SlikComparison = { checkedAt: string; targets: number; settled: number; pending: string[]; newFacilities: string[] };

/** Bandingkan SLIK terbaru dengan sebelumnya. Fasilitas baru = muncul sesudah pemeriksaan lama dan tidak dikenal program. */
export function compareSlik(prev: SlikSnapshot | null, latest: SlikSnapshot, c: Customer): SlikComparison {
  const targets = targetFacilities(c);
  const byId = new Map(latest.facilities.map((f) => [f.id, f]));
  // Tidak ada di SLIK terbaru berarti sudah hilang dari daftar aktif: dihitung lunas hanya bila memang tercatat tidak aktif.
  const settled = targets.filter((id) => byId.get(id) && !byId.get(id)!.active);
  const known = new Set([...(prev?.facilities.map((f) => f.id) ?? []), ...targets, ...(c.state?.obligations ?? []).filter((o) => o.owner === "borrower").map((o) => String(o.id))]);
  return { checkedAt: latest.at, targets: targets.length, settled: settled.length, pending: targets.filter((id) => !settled.includes(id)), newFacilities: latest.facilities.filter((f) => !known.has(f.id)).map((f) => f.id) };
}

/** Ringkasan untuk nasabah: tanpa nama kreditur, nominal, atau Kol. */
export const slikSummaryText = (cmp: SlikComparison) =>
  `${cmp.settled} dari ${cmp.targets} pinjaman yang perlu diselesaikan sudah tercatat lunas di SLIK per ${tanggal(cmp.checkedAt.slice(0, 10))}`;

export type RecheckInput = { today: string; lastCheckAt: string | null; payoffClaimAt: string | null };
export type Recheck = { due: boolean; trigger: "milestone" | "akhir_program" | "menuju_lulus" | null; reason: string; blockers: string[] };

/**
 * Kapan SLIK perlu diperiksa ulang: (1) setelah nasabah mengaku melunasi pinjaman dan belum ada pemeriksaan sesudahnya,
 * (2) bulan terakhir program, (3) sebelum menuju lulus. Syarat: persetujuan masih berlaku dan minimal 30 hari sejak pemeriksaan terakhir.
 */
export function biRecheck(c: Customer, input: RecheckInput): Recheck {
  const { today, lastCheckAt, payoffClaimAt } = input;
  const programs = c.state?.programs ?? [];
  const live = programs.filter((p) => p.status === "active" || p.status === "completed");
  if (!live.length) return { due: false, trigger: null, reason: "", blockers: [] };
  let trigger: Recheck["trigger"] = null, reason = "";
  if (payoffClaimAt && (!lastCheckAt || payoffClaimAt > lastCheckAt)) { trigger = "milestone"; reason = "Nasabah mengaku sudah melunasi pinjaman dan belum ada pemeriksaan SLIK sesudahnya."; }
  const lastDue = live.flatMap((p) => (p.schedule as { due: string }[]).map((r) => r.due)).sort().at(-1);
  if (!trigger && live.every((p) => p.status === "completed") && (!lastCheckAt || lastCheckAt < addDays(today, -30))) { trigger = "menuju_lulus"; reason = "Semua program selesai; SLIK akhir diperlukan sebelum kelulusan."; }
  if (!trigger && lastDue && today >= addDays(lastDue, -30) && (!lastCheckAt || lastCheckAt.slice(0, 10) < addDays(lastDue, -30))) { trigger = "akhir_program"; reason = "Memasuki bulan terakhir program."; }
  if (!trigger) return { due: false, trigger: null, reason: "", blockers: [] };
  const blockers: string[] = [];
  if (!c.bi_consent_expires || c.bi_consent_expires.slice(0, 10) < today) blockers.push("Persetujuan BI Checking tidak berlaku; perpanjang dulu lewat alur persetujuan.");
  if (lastCheckAt && days(lastCheckAt, today) < 30) blockers.push(`Kurang dari 30 hari sejak pemeriksaan terakhir; paling cepat ${tanggal(addDays(lastCheckAt, 30))}.`);
  return { due: true, trigger, reason, blockers };
}

export type GraduationItem = { key: "tugas" | "dp" | "slik_lunas" | "tanpa_baru" | "dokumen" | "skor"; label: string; met: boolean; evidence: string };
export type Graduation = { items: GraduationItem[]; ready: boolean };

/** Kriteria lulus; setiap butir punya status dan bukti. Admin tetap yang mengonfirmasi. */
export function graduation(c: Customer, today: string, slik: { cmp: SlikComparison | null; at: string | null }): Graduation {
  const sto = getStoStatus(c, today), saving = getSavingsSummary(c, today), debt = getMilestoneStatus(c, today);
  const items: GraduationItem[] = [];
  const rows = ((sto?.rows ?? debt?.rows ?? []) as { tasks?: { done: boolean }[] }[]).flatMap((r) => r.tasks ?? []);
  items.push({ key: "tugas", label: "Semua tugas milestone selesai", met: rows.length === 0 || rows.every((t) => t.done), evidence: `${rows.filter((t) => t.done).length} dari ${rows.length} tugas selesai` });
  const target = sto?.target ?? saving?.target ?? null, got = sto?.collected ?? saving?.collected ?? 0;
  items.push({ key: "dp", label: "Target DP tercapai", met: target === null || got >= target, evidence: target === null ? "Program tanpa target DP" : `${got} dari ${target}` });
  const cmp = slik.cmp;
  items.push({ key: "slik_lunas", label: "Pinjaman target tercatat lunas di SLIK terbaru", met: !!cmp && cmp.settled >= cmp.targets, evidence: cmp ? `${cmp.settled} dari ${cmp.targets} lunas per ${cmp.checkedAt.slice(0, 10)}` : "Belum ada SLIK terbaru" });
  items.push({ key: "tanpa_baru", label: "Tidak ada fasilitas baru", met: !!cmp && cmp.newFacilities.length === 0, evidence: cmp ? `${cmp.newFacilities.length} fasilitas baru` : "Belum ada SLIK terbaru" });
  const gaps = c.state ? documentGaps(c.state, "borrower", today, true) : ["data"];
  const letters = pendingDeclarations(c).length + (c.state?.declarations ?? []).filter((d) => ["draft", "generated", "signed"].includes(d.status)).length;
  items.push({ key: "dokumen", label: "Dokumen wajib terverifikasi", met: gaps.length === 0 && letters === 0, evidence: gaps.length || letters ? `${gaps.length} dokumen dan ${letters} surat belum beres` : "Lengkap" });
  const scoreAt = String((c.state?.scores?.at(-1) as { calculated_at?: string } | undefined)?.calculated_at ?? "");
  items.push({ key: "skor", label: "Skor dihitung ulang setelah SLIK terakhir", met: !!slik.at && !!scoreAt && scoreAt >= slik.at, evidence: scoreAt ? `Skor terakhir ${scoreAt.slice(0, 10)}` : "Belum ada skor" });
  return { items, ready: items.every((i) => i.met) };
}
