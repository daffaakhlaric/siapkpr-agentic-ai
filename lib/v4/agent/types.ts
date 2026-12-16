// Tipe agen AI follow up WhatsApp (admin SiapKPR). Skema database: supabase/migrations/202612090001_wa_agent.sql.
import type { State } from "../engine";

export type Capability =
  | "saving_reminder"
  | "monthly_summary"
  | "milestone_reminder"
  | "payment_proof"
  | "rescore_news"
  | "consent_renewal"
  | "silent_followup"
  | "answer_question"
  | "relief_request"
  | "late_risk"
  | "admin_digest"
  | "daily_priority"
  | "early_warning"
  | "readiness_pack"
  | "score_explain"
  | "program_update"
  | "signature_request";
export type ActionKind = Capability | "playbook" | "playbook_approval" | "escalation" | "escalation_reply" | "manual" | "test" | "doc_route" | "conversation" | "opening" | "ktp_notice" | "ktp_job" | "profile_ask";
export type Autonomy = "otomatis" | "usulan" | "mati";
/** "disetujui" = siap dikirim worker; "mengirim" = sedang dikirim; "ditahan" = menunggu admin. */
export type ActionStatus = "diusulkan" | "disetujui" | "mengirim" | "terkirim" | "ditahan" | "gagal" | "ditolak" | "dibatalkan" | "selesai";
export type TransportName = "mock" | "baileys" | "cloud-api";

export type Policy = { kind: Capability; active: boolean; autonomy: Autonomy };
export type Settings = {
  enabled: boolean;
  transport: TransportName;
  perMinute: number;
  perDay: number;
  coldPerDay: number;
  jitterMin: number;
  jitterMax: number;
  quietStart: string;
  quietEnd: string;
  summaryDay: number;
  /** ambang keyakinan baca untuk validasi otomatis, 0-100 */
  proofThreshold: number;
  /** pemetaan dokumen otomatis: keyakinan minimum untuk simpan tanpa bertanya (0-100) dan untuk bertanya ke nasabah; di bawahnya masuk antrean admin */
  docAuto: number;
  docAsk: number;
  /** boleh meminta model memilih jenis dokumen dari teks yang sudah disamarkan; bawaan mati sampai pemilik memutuskan soal model eksternal */
  docAi: boolean;
  /** daftar slot dokumen diperluas (KTP pasangan, KK, buku nikah, NPWP) ikut dihitung di "masih kurang" pada ringkasan WhatsApp; bawaan mati */
  docSlotsExtended: boolean;
  /** jendela tunggu gelombang berkas, detik (diperpanjang tiap berkas baru, batas atas 2 menit) */
  docWaveSec: number;
  /** pengingat dokumen yang masih kurang: bawaan mati. gapsDays = jarak tiap pengingat (hari), maksimum sebanyak isinya; jam kirim WIB */
  docReminder: { enabled: boolean; gapsDays: number[]; startHour: number; endHour: number; pauseDays: number };
  /** boleh memakai model (Claude, alat baca saja) untuk menyusun jawaban percakapan; bawaan mati sampai pemilik memutuskan soal model eksternal. Gagal atau mati: templat lama. */
  convAi: boolean;
  /** teks pembukaan nasabah eksisting sudah disetujui legal; selama false tidak ada gelombang yang bisa dilepas */
  openingApproved: boolean;
  /** teks pembukaan prospek (menyebut sumber nomor) sudah disetujui legal; selama false pembukaan prospek tidak dilepas */
  prospectApproved: boolean;
  /** pesan panjang dipecah jadi gelembung pendek dengan indikator mengetik, dan pembuka divariasikan */
  humanize: boolean;
  /** batas keringanan yang boleh ditawarkan Jennie: geser tanggal setor */
  reliefPolicy: { enabled: boolean; maxDays: number; oncePerProgram: boolean };
  /** gaya bicara Jennie yang berlaku (kosong = bawaan), draf yang menunggu persetujuan, dan nomor versinya */
  personaText: string;
  personaDraft: string;
  personaVersion: number;
  /** lead_id yang kelulusannya sudah dikonfirmasi admin; tahap `lulus`, pesan otomatis berhenti */
  graduated: string[];
  /** teks pemberitahuan SLIK/KTP sudah disetujui legal; mati = jalur KTP otomatis tidak berjalan sama sekali */
  /** PDF ringkasan SLIK lengkap (memuat nama kreditur dan nominal) boleh dikirim ke nasabah; persetujuan legal, bawaan mati */
  slikPdfApproved: boolean;
  slikNoticeApproved: boolean;
  /** BI Checking (berbayar) otomatis oleh agen. Mati = agen menyiapkan semuanya lalu menunggu satu klik admin. */
  autoBi: { enabled: boolean; perDay: number; perMonth: number };
  personaExamples: { customer: string; jennie: string }[];
  personaExamplesDraft: { customer: string; jennie: string }[] | null;
  /** jumlah pesan pembukaan yang boleh dilepas per hari */
  waveSize: number;
  /** poin minimum peringatan dini */
  riskMedium: number;
  riskHigh: number;
  /** menit kerja manual per tindakan otomatis, untuk perkiraan jam admin dihemat */
  manualMinutes: number;
  /** simulasi: dicatat tanpa dikirim; bayangan: berjalan di samping admin tanpa aksi apa pun */
  mode: "normal" | "simulasi" | "bayangan";
  /** jam dari kebiasaan membalas, hindari libur dan tanggal gajian */
  smartSend: boolean;
  /** tanggal gajian yang dihindari saat menagih; 0 = tidak dipakai */
  payday: number;
  /** hari libur nasional (YYYY-MM-DD), diisi admin */
  holidays: string[];
};
export type Actor = { id: string; role: string };
export type ProofChecks = { amount: boolean; account: boolean; date: boolean; unused: boolean; unedited: boolean };
export type ProofStatus = "otomatis" | "manual" | "perlu_cek" | "ulang" | "janggal" | "dibatalkan";
export type Proof = {
  id: string;
  lead_id: string;
  status: ProofStatus;
  image_hash: string;
  combo_hash: string | null;
  amount: number | null;
  date: string | null;
  account: string | null;
  sender: string | null;
  reference: string | null;
  confidence: number | null;
  path: string | null;
  checks: ProofChecks;
  late_days: number;
  month: number | null;
  program_id: string | null;
  payment_id: string | null;
  reason: string | null;
  received_at: string;
  decided_at: string | null;
  decided_by: string | null;
};
export type Consent = {
  lead_id: string;
  phone: string;
  phone_hash: string;
  opted_in_at: string | null;
  opted_out_at: string | null;
  source: string;
  paused: boolean;
  paused_reason: string | null;
};
/** Status percakapan inbox per nasabah (tabel wa_conversation). */
export type ConversationState = { lead_id: string; labels: string[]; read_at: string | null; resume_at: string | null };
export type AgentAction = {
  id: string;
  lead_id: string | null;
  kind: ActionKind;
  trigger: string;
  dedupe_key: string;
  status: ActionStatus;
  autonomy: Autonomy;
  reason: string | null;
  body: string | null;
  data: Record<string, unknown>;
  recipient: "customer" | "admin";
  /** balasan atas pesan masuk: tidak terkena aturan satu pesan per 24 jam */
  reply: boolean;
  attempts: number;
  next_attempt_at: string | null;
  /** tanggal WIB terakhir pesan masih relevan */
  not_after: string | null;
  created_at: string;
  sent_at: string | null;
};
export type NewAction = Omit<AgentAction, "id" | "created_at" | "sent_at" | "attempts" | "next_attempt_at">;
export type Message = {
  id: string;
  lead_id: string;
  direction: "in" | "out";
  author: "customer" | "agent" | "admin";
  body: string;
  status: "diterima" | "terkirim" | "dibaca" | "gagal";
  wa_id: string | null;
  action_id: string | null;
  at: string;
};
export type AuditEntry = { actor: string; lead_id: string | null; action_id: string | null; kind: string; body: string | null; reason: string | null; result: string };
export type Customer = { lead_id: string; name: string; state: State | null; /** berakhirnya persetujuan BI Checking terbaru */ bi_consent_expires: string | null; /** rekening program proyek nasabah */ accounts?: string[]; /** pengajuan masuk, untuk pemicu playbook */ created_at?: string };
