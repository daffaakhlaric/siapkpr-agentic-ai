// SLIK berkala dan kelulusan (Fase 5). Bagian ini murni: tanpa I/O dan tanpa panggilan berbayar.
// Memeriksa ulang SLIK itu berbayar, jadi di sini hanya MENGUSULKAN kapan perlu; pemeriksaannya dijalankan manusia lewat Cek SLIK.
import { facilities } from "../bank-detail";
import { documentGaps } from "../financial-documents";
import { pendingDeclarations } from "../agent/journey";
import { tanggal } from "../agent/text";
import { getMilestoneStatus, getSavingsSummary, getStoStatus } from "../agent/tools";
import type { Customer } from "../agent/types";

export type SlikFacility = { id: string; active: boolean; /** Kol saat ini; hanya untuk admin, tidak pernah dikirim ke nasabah */ kol?: number | null };
export type SlikSnapshot = { at: string; facilities: SlikFacility[] };
const DAY = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY);
const addDays = (d: string, n: number) => new Date(Date.parse(d.slice(0, 10)) + n * DAY).toISOString().slice(0, 10);

/** Snapshot SkorPintar (`credits-borrower`) menjadi daftar fasilitas tanpa nama kreditur, nominal, atau Kol. */
export function toSlikSnapshot(raw: unknown, at: string): SlikSnapshot {
  const credits = ((raw as { credits?: unknown[] } | null)?.credits ?? []) as unknown[];
  return { at, facilities: facilities(credits as never[], at.slice(0, 10)).map((f) => ({ id: f.id, active: f.active, kol: f.kolNow })) };
}

/** Fasilitas debitur yang ditargetkan lunas oleh program (id SLIK). */
export function targetFacilities(c: Customer): string[] {
  const ids = new Set<string>();
  for (const p of c.state?.programs ?? [])
    for (const f of ((p.terms?.facilities ?? []) as { owner: string; id: string }[])) if (f.owner === "borrower") ids.add(String(f.id));
  return [...ids];
}

export type SlikComparison = { checkedAt: string; targets: number; settled: number; settledIds: string[]; pending: string[]; newFacilities: string[]; /** fasilitas yang Kol-nya naik (memburuk) atau turun (membaik) sejak pemeriksaan sebelumnya */ kolWorse: string[]; kolBetter: string[] };

const changed = (prev: SlikSnapshot | null, latest: SlikSnapshot, test: (before: number, now: number) => boolean) =>
  latest.facilities.filter((f) => { const o = prev?.facilities.find((x) => x.id === f.id); return !!o && typeof o.kol === "number" && typeof f.kol === "number" && f.active && test(o.kol, f.kol); }).map((f) => f.id);

/** Bandingkan SLIK terbaru dengan sebelumnya. Fasilitas baru = muncul sesudah pemeriksaan lama dan tidak dikenal program. */
export function compareSlik(prev: SlikSnapshot | null, latest: SlikSnapshot, c: Customer): SlikComparison {
  const targets = targetFacilities(c);
  const byId = new Map(latest.facilities.map((f) => [f.id, f]));
  // Tidak ada di SLIK terbaru berarti sudah hilang dari daftar aktif: dihitung lunas hanya bila memang tercatat tidak aktif.
  const settled = targets.filter((id) => byId.get(id) && !byId.get(id)!.active);
  const known = new Set([...(prev?.facilities.map((f) => f.id) ?? []), ...targets, ...(c.state?.obligations ?? []).filter((o) => o.owner === "borrower").map((o) => String(o.id))]);
  return { checkedAt: latest.at, targets: targets.length, settled: settled.length, settledIds: settled, pending: targets.filter((id) => !settled.includes(id)), kolWorse: changed(prev, latest, (a, b) => b > a), kolBetter: changed(prev, latest, (a, b) => b < a), newFacilities: latest.facilities.filter((f) => !known.has(f.id)).map((f) => f.id) };
}

/** Ringkasan untuk nasabah: tanpa nama kreditur, nominal, atau Kol. */
export const slikSummaryText = (cmp: SlikComparison) =>
  `${cmp.settled} dari ${cmp.targets} pinjaman yang perlu diselesaikan sudah tercatat lunas di SLIK per ${tanggal(cmp.checkedAt.slice(0, 10))}`;

/** Tanggal yang sama k bulan kemudian; dijepit ke akhir bulan (31 Jan + 1 bulan = 28 Feb). */
export function addMonths(date: string, k: number): string {
  const d = new Date(Date.parse(date.slice(0, 10)));
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + k);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

/** Lama program dalam bulan (jumlah baris jadwal terpanjang di program aktif atau selesai). */
export const programMonths = (c: Customer) => Math.max(0, ...(c.state?.programs ?? []).filter((p) => p.status === "active" || p.status === "completed").map((p) => (p.schedule as unknown[]).length));

export type RecheckInput = { today: string; /** waktu semua hasil BI Checking nasabah, terlama dulu */ checkTimes: string[]; payoffClaimAt: string | null };
export type Recheck = { due: boolean; trigger: "bulanan" | "milestone" | null; reason: string; blockers: string[]; /** pemeriksaan ulang ke-k dari N */ nth?: number; total?: number };

/**
 * Jadwal BI Checking selama program: program dimulai sejak BI Checking PERTAMA, dan nasabah diperiksa ulang sekali per bulan program
 * (program 3 bulan = 3 kali, di tanggal yang sama tiap bulan sejak pemeriksaan pertama). Jumlah total dibatasi sebanyak bulan program,
 * jadi biayanya pasti. Pemeriksaan lebih awal karena nasabah mengaku melunasi pinjaman memakai salah satu jatah itu.
 * Syarat: persetujuan masih berlaku dan jarak minimal 28 hari dari pemeriksaan sebelumnya (dua tanggal bulanan bisa hanya 28 hari, Februari).
 */
export function biRecheck(c: Customer, input: RecheckInput): Recheck {
  const { today, checkTimes, payoffClaimAt } = input;
  const total = programMonths(c);
  const none: Recheck = { due: false, trigger: null, reason: "", blockers: [] };
  if (!total || !checkTimes.length) return none; // tanpa pemeriksaan pertama tidak ada jangkar jadwal
  const done = checkTimes.length - 1;
  if (done >= total) return none;
  const nth = done + 1, last = checkTimes.at(-1)!;
  let trigger: Recheck["trigger"] = null, reason = "";
  const dueDate = addMonths(checkTimes[0], nth);
  if (today >= dueDate) { trigger = "bulanan"; reason = `Jadwal bulanan: pemeriksaan ulang ke-${nth} dari ${total} (jatuh tempo ${tanggal(dueDate)}).`; }
  else if (payoffClaimAt && payoffClaimAt > last) { trigger = "milestone"; reason = `Nasabah mengaku sudah melunasi pinjaman dan belum ada pemeriksaan sesudahnya (memakai jatah ke-${nth} dari ${total}).`; }
  if (!trigger) return none;
  const blockers: string[] = [];
  if (!c.bi_consent_expires || c.bi_consent_expires.slice(0, 10) < today) blockers.push("Persetujuan BI Checking tidak berlaku; perpanjang dulu lewat alur persetujuan.");
  if (days(last, today) < 28) blockers.push(`Kurang dari 28 hari sejak pemeriksaan terakhir; paling cepat ${tanggal(addDays(last, 28))}.`);
  return { due: true, trigger, reason, blockers, nth, total };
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
