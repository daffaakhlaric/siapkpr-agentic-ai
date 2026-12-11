// Master proyek perumahan (admin SiapKPR): rekening program dan tipe unit. Aman dipakai di klien.
import { z } from "zod";
import { initialEnrichment } from "./enrichment";
import type { State } from "./engine";

const short = z.string().trim().max(200).default("");
const size = z.number().min(0).max(100_000).nullable().default(null);
export const unitSchema = z.object({
  type: z.string().trim().min(1).max(80),
  price: z.number().int().positive().max(1_000_000_000_000),
  land: size,
  building: size,
  bedrooms: size,
  bathrooms: size,
  spec: z.string().trim().max(1000).default(""),
});
export const projectSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2).max(150),
  developer: short,
  location: z.string().trim().max(500).default(""),
  bank_name: short,
  account_number: z.string().transform((v) => v.replace(/[\s.-]/g, "")).pipe(z.string().regex(/^(\d{6,20})?$/, "Nomor rekening 6 sampai 20 angka")).default(""),
  account_holder: short,
  units: z.array(unitSchema).max(50).default([]),
  active: z.boolean().default(true),
  /** komersil (6 atau 12 bulan, cicil ke developer) atau subsidi (3 atau 6 bulan, menabung di bank); tanpa tag dianggap komersil */
  kind: z.enum(["commercial", "subsidy"]).default("commercial"),
  /** titik peta proyek; dipakai agen untuk titik proyek semua nasabah proyek ini */
  point: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), label: z.string().max(300).optional() }).nullable().optional(),
});
export type PropertyProject = z.infer<typeof projectSchema> & { id: string };

/** Proyek nasabah: pilihan dari master (id), atau nama proyek yang sama persis. */
export function findProject<T extends { id: string; name: string }>(state: State | null, projects: T[]): T | null {
  if (!state) return null;
  let property: any;
  try {
    property = initialEnrichment(state)?.property;
  } catch {
    return null;
  }
  const name = String(property?.project || "").trim().toLowerCase();
  return projects.find((p) => p.id === property?.master_id) ?? (name ? projects.find((p) => p.name.trim().toLowerCase() === name) : undefined) ?? null;
}
