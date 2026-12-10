// Konfigurasi laporan terjadwal. Belum ada pengirim email di repo: konfigurasi disimpan, belum dikirim.
import { z } from "zod";
import { parseReportQuery, toSearchParams } from "./report-analytics";

export const scheduleSchema = z.object({
  frequency: z.enum(["mingguan", "bulanan"]),
  recipients: z.array(z.email("Alamat email tidak valid.")).min(1, "Isi minimal satu email penerima.").max(10, "Paling banyak 10 penerima."),
  /** query string filter laporan, dinormalkan */
  filter: z.string().max(600).transform((v) => toSearchParams({ ...parseReportQuery(new URLSearchParams(v)), page: 1 }).toString()),
});
export type ReportSchedule = z.infer<typeof scheduleSchema> & { updated_at?: string };
