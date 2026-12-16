// Bentuk keluaran klasifikasi per berkas (dari model atau pembaca aturan). Keluaran yang tidak sesuai skema ditolak; pemanggil boleh mengulang sekali.
import { z } from "zod";

export const classificationSchema = z.object({
  jenis: z.enum(["ktp", "kk", "npwp", "buku_nikah", "slip_gaji", "rekening_koran", "surat_kerja", "slik", "lainnya", "tidak_terbaca"]),
  pemilik: z.object({ nama: z.string().max(120).nullable(), nik_tersamar: z.string().max(20).nullable().optional() }),
  periode: z.object({ mulai: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/), akhir: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/) }).nullable(),
  penerbit: z.string().max(120).nullable(),
  halaman: z.number().int().min(1),
  halaman_terbaca: z.number().int().min(0),
  kualitas: z.object({ buram: z.boolean(), terpotong: z.boolean(), miring: z.boolean(), screenshot_aplikasi: z.boolean() }),
  keyakinan: z.number().min(0).max(1),
  alasan_singkat: z.string().max(300),
});
export type Classification = z.infer<typeof classificationSchema>;

/** Membaca keluaran model (teks JSON). Tidak valid: null (pemanggil mengulang sekali, lalu menyerahkan ke antrean admin). */
export function parseClassification(raw: unknown): Classification | null {
  try {
    const value = typeof raw === "string" ? JSON.parse(raw.replace(/^```(?:json)?|```$/gim, "").trim()) : raw;
    const r = classificationSchema.safeParse(value);
    return r.success && r.data.halaman_terbaca <= r.data.halaman ? r.data : null;
  } catch {
    return null;
  }
}

/** Keluaran model dengan satu kali ulang bila tidak valid. */
export async function classifyWithRetry(call: () => Promise<unknown>): Promise<Classification | null> {
  for (let i = 0; i < 2; i++) {
    const r = parseClassification(await call().catch(() => null));
    if (r) return r;
  }
  return null;
}
