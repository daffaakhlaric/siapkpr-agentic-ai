// Posisi onboarding prospek, dihitung dari DATA (bukan dari riwayat percakapan). Fungsi murni + pemuat.
// Satu-satunya sumber untuk "apa yang diminta berikutnya": penyusun pesan menerima hasilnya sebagai fakta.
import { wibDate } from "../agent/policy";
import type { AgentStore } from "../agent/store";
import { missingDocuments } from "../agent/playbook-engine";
import type { AgentAction } from "../agent/types";

export type OnboardingSnapshot = {
  consented: boolean;
  noticeSent: boolean;
  /** foto/berkas KTP sudah diterima: ada pekerjaan KTP atau dokumen KTP di lead */
  ktpReceived: boolean;
  jobStep: string | null;
  slikDone: boolean;
  resultSent: boolean;
  profileDone: boolean;
  docGaps: number;
  programBuilt: boolean;
  declined: boolean;
};
export type Ask = "izin" | "ktp" | "konfirmasi_ktp" | "profil" | "dokumen" | "tidak_ada";
export type Onboarding = { stage: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; ask: Ask; /** kalimat status untuk tahap tanpa permintaan; "" bila tidak perlu */ status: string };

export function onboardingState(s: OnboardingSnapshot): Onboarding {
  if (s.declined) return { stage: 9, ask: "tidak_ada", status: "" };
  if (!s.consented) return { stage: 1, ask: "izin", status: "" };
  const ktpFailed = s.jobStep === "failed";
  if ((!s.ktpReceived || ktpFailed) && !s.slikDone) return { stage: 2, ask: "ktp", status: "" };
  if (s.jobStep === "awaiting_confirm") return { stage: 4, ask: "konfirmasi_ktp", status: "" };
  if (!s.slikDone) {
    if (s.jobStep === "confirmed" || s.jobStep === "ready_check" || s.jobStep === "uncertain") return { stage: 5, ask: "tidak_ada", status: "Riwayat kredit Kakak sedang saya periksa. Hasilnya saya kirim di sini begitu keluar." };
    return { stage: 3, ask: "tidak_ada", status: "KTP-nya sudah saya terima dan sedang saya baca datanya. Sebentar lagi saya kabari." };
  }
  if (!s.resultSent) return { stage: 6, ask: "tidak_ada", status: "Hasil pemeriksaannya sudah ada dan segera saya kirim di sini." };
  if (!s.profileDone) return { stage: 7, ask: "profil", status: "" };
  if (s.docGaps > 0) return { stage: 8, ask: "dokumen", status: "" };
  return { stage: 9, ask: "tidak_ada", status: s.programBuilt ? "Suratnya sudah disiapkan dan sedang diperiksa tim kami. Nanti saya kirim ke Kakak." : "Data dan dokumen Kakak sudah lengkap. Tim kami sedang menyusun rencananya, nanti saya kabari." };
}

/** Membangun potret dari store. Hanya membaca. */
export async function loadOnboarding(store: AgentStore, lead: string, now: Date): Promise<Onboarding & { snapshot: OnboardingSnapshot }> {
  const [prospects, customers, actions, consent] = await Promise.all([store.prospects(), store.customers(), store.actions(), store.consent(lead)]);
  const p = prospects.find((x) => x.lead_id === lead);
  const c = customers.find((x) => x.lead_id === lead);
  const mine = actions.filter((a) => a.lead_id === lead);
  const job = mine.find((a) => a.kind === ("ktp_job" as AgentAction["kind"]));
  const notice = mine.find((a) => a.dedupe_key === `ktp-notice:${lead}`);
  const hasKtpDoc = !!(c?.state?.financial_documents ?? []).some((d) => d.kind === ("ktp" as never) && d.status !== "superseded");
  const snapshot: OnboardingSnapshot = {
    consented: !!consent?.opted_in_at && !consent.opted_out_at,
    noticeSent: !!notice?.sent_at,
    ktpReceived: !!job || hasKtpDoc,
    jobStep: job ? String(job.data.step ?? "") || null : null,
    slikDone: (await store.slik(lead).catch(() => [])).length > 0 || !!p?.funnel.slik_at,
    resultSent: !!p?.funnel.slik_at,
    profileDone: !!p?.funnel.data_at,
    docGaps: c ? missingDocuments(c, wibDate(now), true).length : 0,
    programBuilt: !!p?.program?.built_at,
    declined: !!p?.declined_at || p?.status === "berhenti",
  };
  return { ...onboardingState(snapshot), snapshot };
}
