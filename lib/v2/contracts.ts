import { z } from "zod";
export type Json = Record<string, unknown>;
export const partySchema = z.enum(["borrower", "co_borrower"]);
export type Party = z.infer<typeof partySchema>;
export const intakeSchema = z.object({
  project_id: z.string().uuid(),
  company_id: z.string().uuid(),
  name: z.string().min(1).max(150),
});
export const envelope = z
  .object({
    success: z.boolean().optional(),
    data: z.unknown(),
    pagination: z
      .object({
        total: z.number().int().nonnegative(),
        per_page: z.number().int().positive(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
export const leadEnvelope = envelope.extend({
  data: z.object({
    lead: z
      .object({
        lead_id: z.string().min(1),
        lifecycle_status: z.string().optional(),
        pipeline: z
          .object({ next_action: z.string().optional() })
          .passthrough()
          .optional(),
        borrower_name: z.string().optional(),
        sales_name: z.string().optional(),
        confirmed_ocr: z.unknown().optional(),
        id_card_extract: z.unknown().optional(),
        borrower_bi_state: z.unknown().optional(),
        co_borrower_bi_state: z.unknown().optional(),
      })
      .passthrough(),
  }),
});
export const creditsEnvelope = envelope.extend({
  data: z
    .object({
      lead_id: z.string(),
      credits: z.array(z.record(z.string(), z.unknown())),
      total_credits: z.number().int().nonnegative(),
      bi_check_run_id: z.string().optional(),
    })
    .passthrough(),
  pagination: z
    .object({
      total: z.number().int().nonnegative(),
      per_page: z.number().int().positive(),
    })
    .passthrough(),
});
export const ocrEnvelope = envelope.extend({
  data: z.object({
    ocr_runs: z.array(
      z.object({ id: z.string(), scope: z.string().optional() }).passthrough(),
    ),
  }),
});
export const consentSchema = z.object({
  subject_type: partySchema,
  identity: z.string().min(2).max(200),
  method: z.enum(["signed_document", "recorded_in_person"]),
  version: z.literal("siapkpr-consent-v1"),
  evidence_path: z.string().min(1),
  data_processing: z.literal(true),
  credit_check: z.literal(true),
  expires_at: z.iso.datetime(),
});
export type Lead = {
  id: string;
  organization_id: string;
  customer_id: string | null;
  external_id: string | null;
  name: string;
  project_id: string;
  company_id: string;
  assigned_sales: string | null;
  intake_status: string;
  program_status: string;
  journey_status: string;
  next_action: string | null;
  readiness: number | null;
  rac_score: number | null;
  last_checked_at: string | null;
  updated_at: string;
};
export type RecordRow = {
  id: string;
  organization_id: string;
  lead_id: string;
  status: string;
  data: Json;
  created_at: string;
  updated_at: string;
};
export const ruleSchema = z.object({
  operator: z.enum(["eq", "lt", "lte", "gt", "gte", "between"]),
  value: z.union([z.string(), z.number()]),
  max: z.number().optional(),
  score: z.number().min(0).max(100),
});
export const criterionSchema = z.object({
  key: z.string().min(1),
  name: z.string().min(1),
  weight: z.number().min(0).max(1),
  source: z.string().optional(),
  enabled: z.boolean(),
  requires_review: z.boolean(),
  review_approved: z.boolean().default(false),
  rules: z.array(ruleSchema),
  bands: z.record(z.string(), z.unknown()).optional(),
});
export const scoringSchema = z.object({
  name: z.string().min(1),
  criteria: z.array(criterionSchema).length(15),
  bands: z
    .array(
      z.object({ min: z.number().min(0).max(100), label: z.string().min(1) }),
    )
    .default([]),
});
export type Criterion = z.infer<typeof criterionSchema>;
export const financialSchema = z.object({
  income: z.number().nonnegative(),
  additional_income: z.number().nonnegative(),
  expenses: z.number().nonnegative(),
  installments: z.number().nonnegative(),
  dependents: z.number().int().nonnegative(),
  employment: z.string(),
  savings_reported: z.number().nonnegative(),
  commitments: z.number().nonnegative(),
});
export const mortgageSchema = z
  .object({
    price: z.number().positive(),
    down_payment: z.number().nonnegative(),
    annual_rate: z.number().min(0).max(100),
    months: z.number().int().min(1).max(480),
    income: z.number().nonnegative(),
    existing_installments: z.number().nonnegative(),
  })
  .refine(
    (v) => v.down_payment <= v.price,
    "DP tidak boleh melebihi harga properti",
  );
export const savingSchema = z.object({
  property: z.string().min(1),
  price: z.number().positive(),
  target: z.number().positive(),
  monthly: z.number().positive(),
  start_date: z.iso.date(),
});
export const rentSchema = z.object({
  property: z.string().min(1),
  contract_path: z.string().min(1),
  start_date: z.iso.date(),
  months: z.number().int().min(1).max(120),
  monthly_rent: z.number().positive(),
  credit_percent: z.number().min(0).max(100),
  conversion_price: z.number().positive(),
});
export const debtSchema = z.object({
  facility_reference: z.string().min(1),
  lender: z.string().min(1),
  balance: z.number().nonnegative(),
  monthly: z.number().positive(),
  priority: z.enum(["high", "medium", "low"]),
  due_date: z.iso.date(),
});
export const taskSchema = z.object({
  title: z.string().min(1).max(250),
  description: z.string().max(2000),
  assignee: z.string(),
  priority: z.enum(["high", "medium", "low"]),
  due_date: z.iso.date(),
  recurrence: z.enum(["none", "monthly"]),
  requires_evidence: z.boolean(),
  evidence_path: z.string().optional(),
  origin: z.enum(["manual", "AI"]).default("manual"),
});
export const paymentSchema = z.object({
  month: z.number().int().min(1).max(120).optional(),
  amount: z.number().positive(),
  paid_at: z.iso.date(),
  evidence_path: z.string().min(1),
  parent_id: z.string().uuid(),
});
export const journey = [
  "new_lead",
  "bi_completed",
  "financial_assessment",
  "credit_improvement",
  "saving_or_rent",
  "kpr_ready",
  "bank_submission",
  "bank_review",
  "approved",
  "rejected",
  "ownership_completed",
] as const;
