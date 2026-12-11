// Diagnosis per nasabah (Fase 3C): apa yang kurang, urutannya, dan langkah berikutnya beserta alasannya.
// Murni dan dihitung ulang dari data setiap kali, jadi yang sudah dilengkapi admin tidak pernah ditanyakan lagi.
import { completeness, initialEnrichment } from "../enrichment";
import { customerPhone } from "../agent/contacts";
import { nextSteps } from "../agent/next-steps";
import { documentList, missingDocuments } from "../agent/playbook-engine";
import type { Consent, Customer } from "../agent/types";
import { stageOf, type Stage } from "./lifecycle";
import { isPembukaan, WRONG_NUMBER } from "./opening";

export type GapKey = "nomor" | "identitas" | "persetujuan" | "slik" | "profil" | "dokumen" | "surat";
export type Gap = { key: GapKey; label: string; detail?: string };
export type NextStep = { who: "admin" | "agen" | "nasabah"; action: string; why: string };
export type Diagnosis = { stage: Stage; gaps: Gap[]; next: NextStep | null; /** alasan nasabah tidak dihubungi sama sekali */ blocked: string | null };
export type DiagnoseContext = {
  /** lulus sudah dikonfirmasi admin */
  graduated?: boolean;
  consent: Consent | null;
  /** umur hasil BI Checking terakhir dalam hari; null/undefined = tidak diketahui (tidak ditebak) */
  slikAgeDays?: number | null;
};

export const SLIK_MAX_AGE_DAYS = 90;
const DAY = 86_400_000;
const daysUntil = (iso: string, today: string) => Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(today)) / DAY);

export function diagnose(c: Customer, today: string, ctx: DiagnoseContext): Diagnosis {
  const consent = ctx.consent;
  const stopped = !!consent?.opted_out_at;
  const stage = stageOf(c, today, { stopped: stopped ? new Set([c.lead_id]) : undefined, graduated: ctx.graduated ? new Set([c.lead_id]) : undefined });
  if (stopped) return { stage, gaps: [], next: null, blocked: consent!.paused_reason === WRONG_NUMBER ? "Nomor salah: tidak dihubungi lagi." : "Nasabah berhenti atau meminta tidak dihubungi." };

  const data: any = (() => { try { return c.state ? initialEnrichment(c.state) : null; } catch { return null; } })();
  const gaps: Gap[] = [];
  let next: NextStep | null = null;
  const set = (n: NextStep) => { next ??= n; };

  if (!consent && !customerPhone(c)) {
    gaps.push({ key: "nomor", label: "Nomor WhatsApp belum ada" });
    set({ who: "admin", action: "Isi nomor WhatsApp nasabah", why: "Tanpa nomor agen tidak bisa menghubungi nasabah." });
  }

  // Menunggu konfirmasi identitas: tidak ada urusan data lain sebelum itu selesai.
  if (isPembukaan(consent)) {
    const dob = !!data?.borrower?.birth_date;
    return {
      stage,
      gaps: [{ key: "identitas", label: "Identitas belum dikonfirmasi", detail: dob ? "Agen meminta tanggal lahir lalu mencocokkannya dengan data" : "Tanggal lahir belum ada di data, konfirmasi harus manual oleh admin" }],
      next: dob
        ? { who: "agen", action: "Menunggu nasabah menyebut tanggal lahir", why: "Data pribadi baru boleh disebut setelah identitas cocok." }
        : { who: "admin", action: "Konfirmasi identitas nasabah secara manual", why: "Tanggal lahir belum ada di data, jadi agen tidak bisa mencocokkan." },
      blocked: null,
    };
  }

  if (c.bi_consent_expires) {
    const left = daysUntil(c.bi_consent_expires, today);
    if (left < 30) {
      gaps.push({ key: "persetujuan", label: "Persetujuan BI Checking", detail: left < 0 ? "Persetujuan sudah berakhir" : `Persetujuan berakhir ${left} hari lagi` });
      set({ who: "agen", action: "Minta perpanjangan persetujuan BI Checking", why: left < 0 ? "Tanpa persetujuan yang berlaku tidak boleh ada pemeriksaan baru." : "Persetujuan hampir habis." });
    }
  }

  if (typeof ctx.slikAgeDays === "number" && ctx.slikAgeDays > SLIK_MAX_AGE_DAYS) {
    gaps.push({ key: "slik", label: "Hasil SLIK sudah lama", detail: `Berumur ${ctx.slikAgeDays} hari (batas ${SLIK_MAX_AGE_DAYS})` });
    set({ who: "admin", action: "Tawarkan pemeriksaan SLIK ulang", why: "Pemeriksaan berbayar: perlu persetujuan nasabah yang masih berlaku dan melewati pagar biaya." });
  }

  // Deret pendapatan, tabungan, dan bonus enam bulan dipenuhi lewat dokumen, jadi tidak dihitung dua kali sebagai isian profil.
  const profile = data ? completeness(data, 6).missing.filter((m: string) => !/bulan/i.test(m)) : [];
  if (profile.length) {
    gaps.push({ key: "profil", label: "Isian profil belum lengkap", detail: `${profile.length} isian belum terisi` });
    set({ who: "admin", action: "Lengkapi isian profil nasabah", why: `${profile.length} isian wizard masih kosong; dibutuhkan skor dan surat.` });
  }

  const docs = missingDocuments(c, today, true);
  if (docs.length) {
    gaps.push({ key: "dokumen", label: "Dokumen kurang", detail: documentList(docs) });
    set({ who: "agen", action: `Tagih dokumen: ${documentList(docs)}`, why: "Dokumen wajib belum lengkap." });
  }

  const programs = c.state?.programs ?? [];
  const letters = ((c.state as any)?.declarations ?? []) as { status: string; type: string }[];
  const open = letters.filter((d) => ["saving", "recovery", "sto"].includes(d.type) && !["verified", "superseded"].includes(d.status));
  if (open.some((d) => d.status === "rejected")) {
    gaps.push({ key: "surat", label: "Surat pernyataan", detail: "SP ditolak dan perlu ditandatangani ulang" });
    set({ who: "agen", action: "Minta nasabah menandatangani ulang SP", why: "SP yang dikirim sebelumnya ditolak admin." });
  } else if (open.some((d) => d.status === "signed")) {
    gaps.push({ key: "surat", label: "Surat pernyataan", detail: "SP menunggu verifikasi admin" });
    set({ who: "admin", action: "Verifikasi SP yang sudah ditandatangani", why: "Program baru bisa aktif setelah SP terverifikasi." });
  } else if (open.length) {
    gaps.push({ key: "surat", label: "Surat pernyataan", detail: "SP menunggu tanda tangan nasabah" });
    set({ who: "nasabah", action: "Menunggu nasabah menandatangani SP", why: "Agen mengingatkan H+2 dan H+5." });
  } else if (programs.some((p) => p.status === "draft")) {
    gaps.push({ key: "surat", label: "Surat pernyataan", detail: "Program draf belum punya SP" });
    set({ who: "admin", action: "Buat SP dari tab Program", why: "SP harus ditandatangani sebelum program diaktifkan." });
  }

  // Program berjalan: siklus pembayaran adalah urusan utama; kekurangan lain tetap tampil di daftar.
  if (stage === "berjalan") {
    const step = nextSteps(c, today).find((s) => /pembayaran berikutnya/i.test(s));
    if (step) next = { who: "nasabah", action: step, why: "Jadwal program; agen mengingatkan H-3, H-1, dan hari H." };
  }
  return { stage, gaps, next, blocked: null };
}
