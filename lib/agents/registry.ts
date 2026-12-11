// Registri agen SiapKPR: siapa boleh membaca apa dan menulis apa. Satu tempat, bukan tersebar di kode agen.
// Menggantikan Fase E di docs/PROMPT-AGEN-ANALIS-KREDIT.md. Lihat docs/PROMPT-AGEN-PENDAMPING-NASABAH.md (Fase 1).

/** Semua alat baca yang ada atau direncanakan. Alat baru wajib didaftarkan di sini sebelum dipakai agen. */
export const KNOWN_TOOLS: ReadonlySet<string> = new Set([
  "program_nasabah", "tabungan", "jadwal_pembayaran", "tugas_milestone", "dokumen_kurang", "status_surat", "slik_ringkas", "persetujuan_bi",
  "riwayat_pesan", "basis_pengetahuan", "baca_dokumen", "master_proyek", "geokode", "slik_detail", "skor_rac", "laporan_keuangan",
  // Alat percakapan Jennie (Fase 3); implementasinya di lib/v4/companion/conversation-tools.ts.
  "status_program", "jadwal_berikutnya", "progres_tabungan", "tugas_milestone", "status_surat", "status_pembayaran", "status_slik_ringkas", "cari_pengetahuan", "catat_janji_bayar", "minta_admin", "jawab",
  // Alat pengisi profil lewat obrolan (lib/v4/companion/wizard-chat.ts).
  "status_isian", "simpan_isian", "simpan_program", "minta_lokasi", "geokode_alamat", "kirim_pesan",
]);

/** Semua aksi tulis yang pernah boleh dilakukan agen. Aksi yang menyangkut uang, program, atau verifikasi sengaja tidak ada di sini. */
export const KNOWN_WRITES: ReadonlySet<string> = new Set([
  "antrean_pesan", "tugas_admin", "simpan_berkas_masuk", "bukti_bayar_lima_cek", "terima_surat_bertanda_tangan", "catatan_nasabah",
  "buat_draf_nasabah", "simpan_isian_profil", "simpan_titik_lokasi", "bi_check_berbayar", "simpan_dokumen_terbaca", "catatan_analisa",
]);

export type AgentStatus = "aktif" | "belum_aktif";
export type AgentSpec = {
  id: string;
  label: string;
  /** Nama yang dilihat nasabah, bila ada. */
  displayName?: string;
  status: AgentStatus;
  /** Fase prompt yang membuatnya aktif. */
  phase: string;
  tools: readonly string[];
  writes: readonly string[];
  /** Titik manusia: apa yang selalu diputuskan admin untuk agen ini. */
  human_checkpoint: string;
  model: string;
  effort: "low" | "medium" | "high";
  data_policy: {
    /** Data yang tidak pernah dikirim ke model, apa pun pengaturannya. */
    never_to_model: readonly string[];
    /** Bawaan mati; diaktifkan per organisasi lewat ai_external_allowed. */
    external_ai_default: boolean;
  };
  /** Batas biaya model. Wajib untuk agen yang menulis paling banyak (prospek). */
  budget?: { perDayTokens: number; perProspectTokens: number };
};

const NEVER = ["nama_lengkap", "nik", "nomor_hp", "nomor_rekening", "alamat", "nama_kreditur", "kolektabilitas"] as const;

export const AGENTS: readonly AgentSpec[] = [
  {
    id: "pendamping_nasabah",
    label: "Agen pendamping nasabah",
    displayName: "Jennie",
    status: "aktif",
    phase: "1",
    tools: ["status_program", "jadwal_berikutnya", "progres_tabungan", "tugas_milestone", "dokumen_kurang", "status_surat", "status_pembayaran", "status_slik_ringkas", "cari_pengetahuan", "catat_janji_bayar", "minta_admin", "jawab"],
    writes: ["antrean_pesan", "tugas_admin", "simpan_berkas_masuk", "bukti_bayar_lima_cek", "terima_surat_bertanda_tangan", "catatan_nasabah"],
    human_checkpoint: "Admin memverifikasi dokumen, surat, dan pembayaran di luar lima pemeriksaan; mengaktifkan program; menangani keluhan dan keringanan.",
    model: "claude-sonnet-5-5",
    effort: "medium",
    data_policy: { never_to_model: NEVER, external_ai_default: false },
  },
  {
    id: "pembaca_dokumen",
    label: "Pembaca dan pemeta dokumen",
    status: "aktif",
    phase: "2",
    tools: ["baca_dokumen", "dokumen_kurang", "program_nasabah"],
    writes: ["simpan_berkas_masuk", "simpan_dokumen_terbaca", "tugas_admin", "antrean_pesan"],
    human_checkpoint: "Admin memverifikasi setiap dokumen (status tetap uploaded); dugaan di bawah ambang masuk antrean Dokumen masuk. Model hanya melihat teks tersamar dan hanya bila diizinkan.",
    model: "claude-haiku-5-5",
    effort: "low",
    data_policy: { never_to_model: NEVER, external_ai_default: false },
  },
  {
    id: "onboarding_prospek",
    label: "Onboarding prospek",
    displayName: "Jennie",
    status: "belum_aktif",
    phase: "3B",
    tools: ["program_nasabah", "dokumen_kurang", "slik_ringkas", "persetujuan_bi", "riwayat_pesan", "basis_pengetahuan", "master_proyek", "geokode", "baca_dokumen", "status_isian", "simpan_isian", "simpan_program", "minta_lokasi", "geokode_alamat", "kirim_pesan", "minta_admin"],
    writes: ["antrean_pesan", "tugas_admin", "simpan_berkas_masuk", "catatan_nasabah", "buat_draf_nasabah", "simpan_isian_profil", "simpan_titik_lokasi", "bi_check_berbayar"],
    human_checkpoint: "BI Checking berbayar hanya lewat pagar biaya (bawaan satu klik admin); surat dan aktivasi program selalu admin.",
    model: "claude-sonnet-5-5",
    effort: "medium",
    data_policy: { never_to_model: NEVER, external_ai_default: false },
    budget: { perDayTokens: 2_000_000, perProspectTokens: 60_000 },
  },
  {
    id: "analis_kredit",
    label: "Analis kredit",
    status: "belum_aktif",
    phase: "prompt analis kredit",
    tools: ["slik_detail", "skor_rac", "laporan_keuangan", "program_nasabah"],
    writes: ["catatan_analisa", "tugas_admin"],
    human_checkpoint: "Rekomendasi hanya masukan untuk admin dan bank; keputusan kredit tetap di bank.",
    model: "claude-opus-5-5",
    effort: "high",
    data_policy: { never_to_model: ["nik", "nomor_hp", "nomor_rekening", "alamat"], external_ai_default: false },
  },
];

export const agentById = (id: string): AgentSpec | null => AGENTS.find((a) => a.id === id) ?? null;
export const activeAgents = (): AgentSpec[] => AGENTS.filter((a) => a.status === "aktif");

/** Agen yang belum aktif tidak boleh memakai alat maupun menulis apa pun. */
export const canUse = (agent: string, tool: string): boolean => {
  const a = agentById(agent);
  return !!a && a.status === "aktif" && a.tools.includes(tool);
};
export const canWrite = (agent: string, action: string): boolean => {
  const a = agentById(agent);
  return !!a && a.status === "aktif" && a.writes.includes(action);
};

/** Daftar masalah pada registri; kosong bila konsisten. Dites supaya penambahan agen tidak melonggarkan batas diam-diam. */
export function validateRegistry(list: readonly AgentSpec[] = AGENTS): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const a of list) {
    if (seen.has(a.id)) errors.push(`${a.id}: id ganda`);
    seen.add(a.id);
    for (const t of a.tools) if (!KNOWN_TOOLS.has(t)) errors.push(`${a.id}: alat tidak dikenal ${t}`);
    for (const w of a.writes) if (!KNOWN_WRITES.has(w)) errors.push(`${a.id}: aksi tulis tidak dikenal ${w}`);
    if (a.id === "onboarding_prospek" && !a.budget) errors.push(`${a.id}: wajib ada batas biaya`);
    if (!a.human_checkpoint.trim()) errors.push(`${a.id}: titik periksa manusia kosong`);
  }
  return errors;
}
