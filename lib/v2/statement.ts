import { z } from "zod";
const text = z.string().trim().min(1).max(500);
export const statementSchema = z
  .object({
    lead_id: z.uuid(),
    number: text,
    name: text,
    nik: z.string().regex(/^\d{16}$/, "NIK harus 16 digit"),
    address: text,
    income: z.number().nonnegative(),
    employer: text,
    employer_address: text,
    employment_period: text,
    employment_status: text,
    marital_status: text,
    program: text,
    bank: text,
    developer: text,
    duration: z.union([z.literal(3), z.literal(6), z.literal(12)]),
    start_date: z.iso.date(),
    deposit_day: z.number().int().min(1).max(28),
    monthly_saving: z.number().nonnegative(),
    target_dp: z.number().nonnegative(),
    initial_savings: z.number().nonnegative(),
    city: text,
    statement_date: z.iso.date(),
    facilities: z
      .array(
        z.object({
          reference: text,
          lender: text,
          status: text,
          balance: z.number().nonnegative(),
          installment: z.number().nonnegative(),
          settlement_month: z.number().int().min(1).max(12),
        }),
      )
      .max(50),
    milestones: z
      .array(
        z.object({
          month: z.number().int().min(1).max(12),
          description: z.string().trim().min(1).max(2000),
          notes: z.string().max(500).default(""),
        }),
      )
      .min(3)
      .max(12),
    clauses: z.string().trim().min(1).max(10000),
    reviewed: z.literal(true),
  })
  .superRefine((v, c) => {
    if (
      v.milestones.length !== v.duration ||
      v.milestones.some((m, i) => m.month !== i + 1)
    )
      c.addIssue({
        code: "custom",
        message: "Milestone harus berurutan sesuai durasi program.",
      });
    if (v.facilities.some((f) => f.settlement_month > v.duration))
      c.addIssue({
        code: "custom",
        message: "Bulan pelunasan melampaui program.",
      });
    if (
      new Set(v.facilities.map((f) => f.reference)).size !== v.facilities.length
    )
      c.addIssue({
        code: "custom",
        message: "Fasilitas tidak boleh duplikat.",
      });
  });
export type StatementInput = z.infer<typeof statementSchema>;
export function statementClauses(bank: string, developer: string) {
  return [
    "Saya berkewajiban melaksanakan dan memenuhi seluruh hal-hal di atas, sesuai jadwal yang ditentukan untuk dapat direkomendasikan ke tahap realisasi KPR.",
    "Saya dengan ini menyatakan, mengetahui, memahami dan menyetujui bahwa pemenuhan seluruh tahapan dan kewajiban sebagaimana diatur di atas merupakan syarat material dalam proses persiapan pengajuan KPR.",
    `Saya mengetahui dan menyetujui bahwa kegagalan memenuhi satu atau lebih tahapan maupun kewajiban tersebut dapat mengakibatkan permohonan KPR saya tidak memenuhi persyaratan ${bank}, sehingga ${bank} berhak untuk tidak memberikan persetujuan atas permohonan KPR dimaksud.`,
    "Atas kondisi tersebut, saya tidak akan mengajukan tuntutan, gugatan atau klaim dalam bentuk apapun kepada PT. Melayani Sepenuh Hati (SiapKPR) yang timbul semata-mata akibat tidak dipenuhinya tahapan atau kewajiban tersebut.",
    `Pilihan hunian atau rumah atau fasilitas KPR hanya terikat dengan perumahan ${developer} dan tidak diperkenankan pindah ke developer / pengembang lain.`,
    `Saya menyetujui, pada saat pengajuan KPR disetujui oleh ${bank}, saya harus melunasi uang Down Payment (uang muka) dan segala biaya administrasi yang timbul ke perumahan ${developer} sebelum menempati rumah.`,
    "Segala informasi, dokumen dan data yang saya berikan kepada PT. Melayani Sepenuh Hati (SiapKPR) adalah benar, sah, dan sesuai dengan keadaan yang sebenarnya. Apabila di kemudian hari ditemukan ketidakbenaran atau pemalsuan, saya bersedia menerima segala konsekuensi hukum serta sanksi yang berlaku sesuai ketentuan perundang-undangan.",
    "Saya memahami bahwa penundaan atau penolakan KPR yang semata-mata disebabkan pelanggaran kewajiban saya atau ketidakbenaran informasi yang diberikan oleh saya bukan merupakan kegagalan layanan SiapKPR.",
  ].join("\n\n");
}
export function isActiveFacility(status: unknown) {
  return (
    typeof status === "string" &&
    /^active(?: facilities)?$/i.test(status.trim())
  );
}
