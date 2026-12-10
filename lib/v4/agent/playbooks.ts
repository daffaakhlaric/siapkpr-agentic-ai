// Definisi playbook agen: pemicu, langkah, otonomi, dan aturan tambahan. Aman dipakai di klien.
// Playbook bawaan didefinisikan di sini; tabel `playbooks` hanya menyimpan perubahan admin dan playbook buatan sendiri.
// Tidak ada jenis langkah yang menyentuh uang: validasi bukti tetap lewat lima pemeriksaan (validation.ts), sisanya admin.
import { z } from "zod";
import type { Autonomy, Capability, Policy } from "./types";

export const stopEvents = { dokumen_lengkap: "dokumen sudah lengkap", pembayaran_masuk: "pembayaran atau bukti masuk", nasabah_membalas: "nasabah membalas" } as const;
export type StopEvent = keyof typeof stopEvents;
export const conditions = { opt_in: "Sudah opt-in WhatsApp", dokumen_lengkap: "Dokumen lengkap", persetujuan_bi: "Persetujuan BI Checking berlaku", masih_telat: "Masih ada setoran lewat jatuh tempo" } as const;
export type Condition = keyof typeof conditions;
export const stepTemplates = ["docs_request", "docs_followup", "onboarding_docs", "recovery_offer", "recovery_ask"] as const;

const text = z.string().trim().max(600);
export const stepSchema = z.discriminatedUnion("type", [
  // Teks bebas tidak boleh memuat angka: nominal dan tanggal hanya lewat variabel dari database.
  z.object({ type: z.literal("kirim_wa"), template: z.enum(stepTemplates).optional(), text: text.refine((v) => !/\d/.test(v.replace(/\{\w+\}/g, "")), "Pesan tidak boleh memuat angka. Pakai variabel seperti {nominal} atau {tanggal}.").optional() }),
  z.object({ type: z.literal("tunggu"), days: z.number().int().min(1).max(60), until: z.enum(Object.keys(stopEvents) as [StopEvent, ...StopEvent[]]).optional() }),
  z.object({ type: z.literal("cek_syarat"), condition: z.enum(Object.keys(conditions) as [Condition, ...Condition[]]), otherwise: z.enum(["berhenti", "tugas"]).default("berhenti") }),
  z.object({ type: z.literal("buat_tugas_admin"), title: text.min(3) }),
  z.object({ type: z.literal("ubah_status"), status: z.enum(["berisiko_putus", "siap_diajukan"]) }),
  z.object({ type: z.literal("minta_persetujuan"), title: text.min(3) }),
  z.object({ type: z.literal("susun_dokumen"), document: z.enum(["rencana_pemulihan", "paket_bank"]) }),
]);
export type Step = z.infer<typeof stepSchema>;

export const triggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("jadwal_setoran") }),
  z.object({ type: z.literal("bukti_masuk") }),
  z.object({ type: z.literal("tanggal"), day: z.number().int().min(1).max(28) }),
  z.object({ type: z.literal("dokumen_kurang"), days: z.number().int().min(0).max(30) }),
  z.object({ type: z.literal("pengajuan_baru") }),
  z.object({ type: z.literal("setoran_telat"), days: z.number().int().min(1).max(90) }),
  z.object({ type: z.literal("risiko_tinggi"), days: z.number().int().min(1).max(90) }),
  z.object({ type: z.literal("dp_100") }),
]);
export type Trigger = z.infer<typeof triggerSchema>;
/** Pemicu yang bisa dipilih untuk playbook buatan sendiri. */
export const customTriggers = ["tanggal", "dokumen_kurang", "pengajuan_baru", "setoran_telat", "risiko_tinggi", "dp_100"] as const;

export function triggerText(t: Trigger) {
  switch (t.type) {
    case "jadwal_setoran": return "H-3, H-1, hari H, telat 1 dan 3 hari, lalu tiap minggu sampai lunas";
    case "bukti_masuk": return "nasabah mengirim foto bukti";
    case "tanggal": return `tanggal ${t.day} tiap bulan, 09.00 WIB`;
    case "dokumen_kurang": return `dokumen belum lengkap setelah ${t.days} hari`;
    case "pengajuan_baru": return "pengajuan baru masuk";
    case "setoran_telat": return `setoran telat ${t.days} hari`;
    case "risiko_tinggi": return `skor risiko tinggi atau telat lebih dari ${t.days} hari`;
    case "dp_100": return "DP 100% terkumpul dan semua dokumen valid";
  }
}

export const ruleLabels = {
  lewati_libur: "Jangan kirim pada hari libur nasional",
  jeda_setelah_admin: "Jangan kirim bila admin baru menghubungi nasabah dalam 3 hari",
  wajib_persetujuan: "Setiap pesan harus disetujui admin dulu",
} as const;
export type Rule = keyof typeof ruleLabels;

export type Playbook = {
  code: string;
  name: string;
  trigger: Trigger;
  /** hentikan run kapan pun kejadian ini terjadi */
  stopOn: StopEvent | null;
  steps: Step[];
  autonomy: Autonomy;
  active: boolean;
  version: number;
  rules: Rule[];
  /** dikerjakan kemampuan agen yang sudah ada; toggle dan otonominya mengubah kebijakan agen */
  handledBy: Capability | null;
  builtin: boolean;
};

const base = { stopOn: null, steps: [] as Step[], version: 1, rules: [] as Rule[], handledBy: null, builtin: true, active: true };
export const builtinPlaybooks: Playbook[] = [
  { ...base, code: "pengingat_setoran", name: "Pengingat setoran Save to Own", trigger: { type: "jadwal_setoran" }, autonomy: "otomatis", handledBy: "saving_reminder" },
  { ...base, code: "validasi_bukti", name: "Validasi bukti bayar dari WhatsApp", trigger: { type: "bukti_masuk" }, autonomy: "otomatis", handledBy: "payment_proof" },
  {
    ...base, code: "tagih_dokumen", name: "Penagihan dokumen kurang", trigger: { type: "dokumen_kurang", days: 2 }, autonomy: "otomatis", stopOn: "dokumen_lengkap",
    steps: [
      { type: "cek_syarat", condition: "opt_in", otherwise: "tugas" },
      { type: "kirim_wa", template: "docs_request" },
      { type: "tunggu", days: 2 },
      { type: "kirim_wa", template: "docs_followup" },
      { type: "tunggu", days: 3 },
      { type: "buat_tugas_admin", title: "Dokumen belum lengkap setelah 7 hari. Hubungi nasabah." },
    ],
  },
  { ...base, code: "resume_bulanan", name: "Resume bulanan ke nasabah", trigger: { type: "tanggal", day: 1 }, autonomy: "otomatis", handledBy: "monthly_summary" },
  {
    ...base, code: "pemulihan", name: "Pemulihan nasabah berisiko putus", trigger: { type: "risiko_tinggi", days: 3 }, autonomy: "otomatis", stopOn: "pembayaran_masuk",
    steps: [
      { type: "cek_syarat", condition: "opt_in", otherwise: "tugas" },
      { type: "susun_dokumen", document: "rencana_pemulihan" },
      { type: "kirim_wa", template: "recovery_offer" },
      { type: "tunggu", days: 2 },
      { type: "kirim_wa", template: "recovery_ask" },
      { type: "tunggu", days: 5 },
      { type: "ubah_status", status: "berisiko_putus" },
      { type: "buat_tugas_admin", title: "Tidak ada pembayaran setelah dua pesan. Telepon nasabah." },
    ],
  },
  {
    ...base, code: "onboarding", name: "Onboarding lead baru", trigger: { type: "pengajuan_baru" }, autonomy: "otomatis",
    steps: [
      { type: "cek_syarat", condition: "opt_in", otherwise: "tugas" },
      { type: "kirim_wa", template: "onboarding_docs" },
      { type: "tunggu", days: 14, until: "dokumen_lengkap" },
      { type: "cek_syarat", condition: "dokumen_lengkap", otherwise: "berhenti" },
      { type: "cek_syarat", condition: "persetujuan_bi", otherwise: "tugas" },
      { type: "buat_tugas_admin", title: "Dokumen lengkap dan persetujuan ada. Jadwalkan BI Checking." },
    ],
  },
  {
    ...base, code: "paket_bank", name: "Paket pengajuan ke bank", trigger: { type: "dp_100" }, autonomy: "otomatis",
    steps: [
      { type: "susun_dokumen", document: "paket_bank" },
      { type: "minta_persetujuan", title: "Setujui paket pengajuan ke Bank BTN" },
      { type: "ubah_status", status: "siap_diajukan" },
      { type: "buat_tugas_admin", title: "Paket disetujui. Unduh resume PDF dan kirim ke Bank BTN." },
    ],
  },
];

/** Baris tabel `playbooks`: perubahan admin atas bawaan, atau playbook baru. */
export type PlaybookRow = { code: string; name: string; trigger: Trigger; stop_on: StopEvent | null; steps: Step[]; autonomy: Autonomy; active: boolean; version: number; rules: string[] };

export function resolvePlaybooks(rows: PlaybookRow[], policies?: Record<Capability, Policy>): Playbook[] {
  const fromRow = (r: PlaybookRow, b?: Playbook): Playbook => ({
    code: r.code,
    name: r.name,
    // Playbook yang dikerjakan kemampuan agen tidak punya langkah sendiri.
    trigger: b?.handledBy ? b.trigger : r.trigger,
    stopOn: r.stop_on,
    steps: b?.handledBy ? [] : r.steps,
    // Tanpa antrean persetujuan (keputusan 10 Des 2026): "usulan" lama dibaca otomatis.
    autonomy: r.autonomy === "mati" ? "mati" : "otomatis",
    active: r.active,
    version: r.version,
    rules: r.rules.filter((x): x is Rule => x in ruleLabels),
    handledBy: b?.handledBy ?? null,
    builtin: !!b,
  });
  const list = [
    ...builtinPlaybooks.map((b) => {
      const row = rows.find((r) => r.code === b.code);
      return row ? fromRow(row, b) : b;
    }),
    ...rows.filter((r) => !builtinPlaybooks.some((b) => b.code === r.code)).map((r) => fromRow(r)),
  ];
  // Toggle dan otonomi playbook bawaan agen mengikuti kebijakan agen (satu sumber, tidak ada dua pengirim).
  return list.map((p) => (p.handledBy && policies ? { ...p, active: policies[p.handledBy].active && policies[p.handledBy].autonomy !== "mati", autonomy: policies[p.handledBy].autonomy } : p));
}

/** Jadwal ulang mengubah nominal setoran: playbook yang memakainya tidak boleh otomatis. */
// Tanpa antrean persetujuan (keputusan 10 Des 2026): tidak ada langkah yang wajib disetujui admin. Dipertahankan untuk pemanggil lama.
export const needsApproval = (_steps: Step[]) => false;

export type RunStatus = "berjalan" | "menunggu" | "selesai" | "dihentikan" | "gagal";
export const activeRun = (status: RunStatus) => status === "berjalan" || status === "menunggu";
export type Run = {
  id: string;
  playbook: string;
  lead_id: string;
  /** kunci kejadian pemicu: satu kejadian hanya sekali dijalankan */
  key: string;
  status: RunStatus;
  step: number;
  next_at: string | null;
  result: string | null;
  data: { since?: string; waitUntil?: string; action?: string; flags?: string[]; attempts?: number; /** dibuat dalam mode simulasi atau bayangan */ sim?: boolean };
  created_at: string;
};
export type NewRun = Omit<Run, "id">;
