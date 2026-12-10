# SIAPKPR V4.1 / V4.2

Incremental extension, 12 November 2026. Existing V4 ledger, formulas, stored journeys and provider contracts are retained.

## Lead workspace

- Five sidebar entries: Dashboard, Nasabah & Leads, Tugas & AI, Laporan & Analitik, Pengaturan.
- Seven URL-backed lead tabs: Ringkasan, BI Checking, Profil Keuangan, RAC Scoring, Program, Milestone, Riwayat Aktivitas.
- DBR belongs to Profil Keuangan. Save to Own, Debt Recovery, payments, and legacy mortgage/rent tools belong to Program. Documents/declarations/SP are contextual panels.
- Old `?tab=v4&section=...`, `?tab=dbr`, `?tab=statement` and module links carrying `lead_id` resolve into the workspace. Module routes without a lead retain a lead selector.
- Provider detail redirects to its existing local mapping. Unmapped provider leads can be imported from the detail page without re-running OCR or paid BI.
- The provider table displays current/worst KOL, sales, last check, internal completeness, RAC, program and next action. Search/KOL/completeness filters explicitly apply to the currently fetched provider page; global provider search is not assumed from an undocumented API contract.

## Persistence and source separation

`v42_import_lead` serializes imports by organization/external ID. Repeated imports preserve the same local lead and customer, maintain one mapping, and do not overwrite nonempty source columns with blanks. Provider snapshots remain encrypted and separate from internal enrichment. Identity corrections are requests in the audit history; no provider identity write occurs.

The six-step completion wizard persists encrypted drafts with optimistic concurrency and autosave. Missing amounts remain missing rather than zero. Submission requires complete work/income/property fields and six consecutive statement months for each applicant. Submitting changed financial data removes its verification; unchanged verified values are retained. Draft edits never feed verified RAC inputs. Profiles retain the submitted month metadata and payment-input snapshot for Finance review.

RAC onboarding completeness is distinct from RAC data/formula coverage. Fourteen V4 weights and the unpublished SLIK formula guard remain intact. No approval or final score is fabricated.

## Declarations

Six versioned draft template types: accuracy, processing, new credit inquiry, saving, recovery, joint application. PDFs contain the original logo, template version, variables, program snapshot/schedule, and blank signature areas. Private Storage plus document metadata records SHA-256. Manual signed-file uploads are hashed by the server, not trusted from client input.

Lifecycle: draft → generated → awaiting signature → signed → Finance/Admin verification, with rejection and supersession history. Template edits produce immutable versions. Organization template versions can be loaded into another lead. Template legal approval requires a review reference; default templates remain explicitly unapproved drafts.

An administrator can require verified, legally reviewed declarations before new program activation. This opt-in setting does not retroactively alter existing V4 programs. Production must decide and enable the appropriate policy after legal review. Merely typing a name or checking a box never creates a signature. No e-sign provider or external message sending is claimed.

Spouse credit reads require existing valid consent or a verified, legally approved, unexpired joint declaration explicitly covering credit access. Authorization for a *new paid inquiry* remains the existing separate consent flow.

## Reports and migration diagnosis

Reports page through all organization leads and journeys and filter by lead, project, program, program status, and transaction dates. CSV follows filters. Date filters affect payments; lifecycle and milestone status use the full source snapshot. Failed data queries show an error, never zero-balance KPIs.

The former generic “Migrasi V4 belum diterapkan” error incorrectly covered every database query failure. The API now distinguishes missing schema (42P01/PGRST205), permission denial (42501), and other connection/schema-cache errors. Authenticated live reads succeeded after migration.

Additive migration: `supabase/migrations/202611120003_v42_enrichment.sql`. It adds immutable template versions, stable import RPC, and declaration/template role checks to the existing atomic commit RPC. Existing V4 migrations `202611110001_v4_journey.sql` and `202611120001_v4_coverage_guard.sql` remain unchanged.

Safe runner: `npm run db:migrate`. It uses checksums, an advisory lock and transactions, skips applied files, and does not seed demo customers. The new V4.2 migration was applied to the configured Supabase project.

## Verification and limits

- `npm test`: 43 tests passed; financial, enrichment, declarations, legacy routes, reporting filters, synthetic scenarios, and PDF pagination.
- `npm run test:db`: PostgreSQL/PGlite migration replay, stable import/no blank overwrite, tenant isolation, role restrictions, immutable templates, atomic ledger and idempotency.
- `npm run build`: production compilation and route generation.
- `node scripts/v4-smoke.mjs`: anonymous denial and authenticated live report/detail reads.
- `node scripts/v42-smoke.mjs`: PASSED after the user updated the server token. Live provider list, internal completeness/RAC/program metadata and tenant-scoped mapping reads succeeded. The earlier upstream HTTP 401 is resolved. No paid inquiry or customer write was attempted.
- `artifacts/v42/declaration-synthetic.pdf`: two-page synthetic PDF, rendered and visually reviewed with no clipped text or signature area.
- Browser visual/interactivity checks and UI screenshots were not performed: the saved browser access permission denied the local application. No alternate browser was used to bypass that restriction. Responsive styles and keyboard focus are implemented but need interactive visual review.

Remaining production decisions: legal approval of template wording, consent retention/recipients, activation prerequisite policy, final SLIK/other unpublished scoring parameters, and an authorized e-sign or messaging provider if desired. Rule-based tasks remain internal; no external communication is sent automatically. Demo fixtures never enter Supabase.
