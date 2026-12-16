// Kebijakan agen: kemampuan, tingkat otonomi, jam senyap, batas laju.
import type { Capability, Policy, Settings } from "./types";

export const capabilities: { kind: Capability; label: string; trigger: string; autonomy: Policy["autonomy"]; fixed?: string }[] = [
  { kind: "saving_reminder", label: "Pengingat setoran Save to Own", trigger: "H-3, H-1, hari H, H+1, H+3", autonomy: "otomatis" },
  { kind: "monthly_summary", label: "Resume bulanan", trigger: "Tanggal tetap tiap bulan, 09:00 WIB", autonomy: "otomatis" },
  { kind: "milestone_reminder", label: "Pengingat tugas milestone", trigger: "H-3 dan hari H, quote H-7 dan H-2", autonomy: "otomatis" },
  { kind: "program_update", label: "Kabar program", trigger: "Program mulai, surat diterima, program selesai", autonomy: "otomatis" },
  { kind: "signature_request", label: "Surat pernyataan: kirim dan minta tanda tangan", trigger: "Setelah admin klik Minta tanda tangan; diingatkan H+2 dan H+5", autonomy: "otomatis" },
  { kind: "payment_proof", label: "Validasi bukti bayar", trigger: "Foto bukti masuk; otomatis bila lolos 5 pemeriksaan", autonomy: "otomatis" },
  { kind: "rescore_news", label: "Kabar hasil rescore", trigger: "Setelah skor dihitung ulang", autonomy: "otomatis" },
  { kind: "consent_renewal", label: "Perpanjang persetujuan BI Checking", trigger: "Berlaku kurang dari 30 hari", autonomy: "otomatis" },
  { kind: "silent_followup", label: "Follow up nasabah diam", trigger: "Tanpa respons 14 hari", autonomy: "otomatis" },
  { kind: "answer_question", label: "Jawab pertanyaan umum", trigger: "Pesan masuk, bila yakin dan data ada", autonomy: "otomatis" },
  { kind: "relief_request", label: "Keringanan atau ubah jadwal", trigger: "Pesan masuk", autonomy: "usulan", fixed: "Selalu eskalasi" },
  { kind: "late_risk", label: "Deteksi risiko telat", trigger: "Dua kali atau lebih lewat jatuh tempo", autonomy: "usulan", fixed: "Tanda ke admin" },
  { kind: "admin_digest", label: "Ringkasan harian admin", trigger: "08:00 WIB", autonomy: "otomatis" },
  { kind: "daily_priority", label: "Prioritas harian admin", trigger: "Dihitung tiap halaman dibuka dan di ringkasan 08:00", autonomy: "otomatis" },
  { kind: "early_warning", label: "Peringatan dini berisiko putus", trigger: "Hanya penanda admin", autonomy: "otomatis" },
  { kind: "readiness_pack", label: "Ringkasan kesiapan diajukan", trigger: "Tab Rescore", autonomy: "usulan", fixed: "Untuk admin" },
  { kind: "score_explain", label: "Penjelasan perubahan skor", trigger: "Tab Rescore, setelah rescore", autonomy: "otomatis", fixed: "Untuk admin" },
];

export const defaultPolicies = Object.fromEntries(capabilities.map((c) => [c.kind, { kind: c.kind, active: true, autonomy: c.autonomy }])) as Record<Capability, Policy>;

export function resolvePolicies(rows: { kind: string; active: boolean; autonomy: string }[]): Record<Capability, Policy> {
  const out = { ...defaultPolicies };
  for (const c of capabilities) {
    const r = rows.find((x) => x.kind === c.kind);
    if (!r || c.fixed) continue; // keringanan dan risiko telat tidak bisa diubah: tidak pernah otomatis ke nasabah
    // Tanpa antrean persetujuan (keputusan 10 Des 2026): "usulan" yang tersimpan dibaca sebagai otomatis.
    out[c.kind] = { kind: c.kind, active: r.active, autonomy: r.autonomy === "mati" ? "mati" : "otomatis" };
  }
  return out;
}

export const defaultSettings: Settings = {
  enabled: false, // dinyalakan admin; database dipakai bersama lokal dan server
  transport: "mock",
  perMinute: 6,
  perDay: 300,
  coldPerDay: 20,
  jitterMin: 8,
  jitterMax: 25,
  quietStart: "20:00",
  quietEnd: "07:00",
  summaryDay: 1, proofThreshold: 90, docAuto: 90, docAsk: 60, docAi: false, docSlotsExtended: false, docWaveSec: 20, docReminder: { enabled: false, gapsDays: [1, 3, 7, 14], startHour: 9, endHour: 19, pauseDays: 3 }, convAi: false, openingApproved: false, prospectApproved: false, humanize: true, reliefPolicy: { enabled: false, maxDays: 7, oncePerProgram: true }, personaText: "", personaDraft: "", personaVersion: 0, graduated: [], slikNoticeApproved: false, slikPdfApproved: false, autoBi: { enabled: false, perDay: 10, perMonth: 300 }, personaExamples: [], personaExamplesDraft: null, waveSize: 20, riskMedium: 2, riskHigh: 4, manualMinutes: 5, mode: "normal", smartSend: true, payday: 0, holidays: [],
};

const wib = (now: Date) => new Date(now.getTime() + 7 * 3_600_000).toISOString();
export const wibDate = (now: Date) => wib(now).slice(0, 10);
export const wibTime = (now: Date) => wib(now).slice(11, 16);

export function isQuiet(s: Settings, now: Date) {
  const t = wibTime(now);
  return s.quietStart <= s.quietEnd ? t >= s.quietStart && t < s.quietEnd : t >= s.quietStart || t < s.quietEnd;
}

/** sent = pesan keluar hari-hari terakhir; cold = ke nomor yang belum pernah membalas. */
export function canSendNow(s: Settings, sent: { at: string; cold: boolean }[], now: Date, cold: boolean) {
  const today = wibDate(now);
  const todays = sent.filter((x) => wibDate(new Date(x.at)) === today);
  if (sent.filter((x) => now.getTime() - Date.parse(x.at) < 60_000).length >= s.perMinute) return false;
  if (todays.length >= s.perDay) return false;
  return !cold || todays.filter((x) => x.cold).length < s.coldPerDay;
}
