// Daftar "langkah berikutnya" untuk nasabah, disusun dari data (bukan teks AI). Dipakai templat next_steps.
import { documentGaps } from "../financial-documents";
import { pendingDeclarations } from "./journey";
import { documentList } from "./playbook-engine";
import { rupiah, tanggal } from "./text";
import { nextPayment } from "./tools";
import type { Customer } from "./types";

export const programChoice = "tim kami akan menghubungi Anda untuk memilih program: Pelunasan utang (melunasi pinjaman bermasalah supaya riwayat kredit membaik) atau Save to Own (menabung DP rumah 6 atau 12 bulan)";

/** Butir kalimat tanpa nomor: dokumen kurang, surat menunggu tanda tangan, pembayaran berikutnya, pilihan program. */
export function nextSteps(c: Customer, today: string): string[] {
  const steps: string[] = [];
  // Berkas hanya ditagih sebelum ada program (sama dengan playbook tagih dokumen); pilihan program hanya bila belum pernah ada program.
  const noProgram = !(c.state?.programs ?? []).some((p: any) => p.status !== "draft");
  const gaps = noProgram && c.state ? documentGaps(c.state, "borrower", today, true) : [];
  if (gaps.length) steps.push(`kirim berkas yang masih kurang: ${documentList(gaps)}`);
  for (const d of pendingDeclarations(c)) steps.push(`tanda tangani "${d.template.title}" yang kami kirim, lalu kirim kembali foto atau PDF-nya`);
  const pay = nextPayment(c, today);
  if (pay?.next) steps.push(`pembayaran berikutnya ${rupiah(pay.next.total)} paling lambat ${tanggal(pay.next.due)}`);
  if (noProgram) steps.push(programChoice);
  return steps;
}

/** Kalimat nasabah yang membicarakan berkas pengajuan (bukan surat pernyataan). */
export const DOC_WORDS = /berkas|rekening|rek\.? ?koran|mutasi|slip|gaji|\bktp\b|npwp|keterangan kerja|dokumen/i;

/** Berkas pengajuan yang masih kurang; hanya ditagih sebelum ada program (sama dengan nextSteps). */
export function pendingDocuments(c: Customer, today: string): string[] {
  const noProgram = !(c.state?.programs ?? []).some((p: any) => p.status !== "draft");
  return noProgram && c.state ? documentGaps(c.state, "borrower", today, true) : [];
}

/** "(1) … (2) …" */
export const numbered = (steps: string[]) => steps.map((s, i) => `(${i + 1}) ${s}.`).join(" ");
