# SIAPKPR V4.4 — simplified forms

The financial onboarding entry point now uses four sections: Data RAC Scoring, Dokumen Pendukung, Simulasi Program, and Hasil & Milestone. Essential category inputs persist through the existing encrypted enrichment aggregate. Advanced income verification, spouse, DBR and bank-history inputs remain available by progressive disclosure. Existing provider identity is read-only; age uses valid source date of birth. No database migration is needed.

Category previews follow supplied mappings and show weighted contributions. Occupation subindicators remain separate; no average is invented. The rule editor can explicitly select versioned `v44-category` mappings, retaining review/publication gates and existing model versions. Age 46 / distance 120 / other dependent compositions remain unknown unless configured. Approved financial formulas and weights are unchanged.

Employment certificate and NIB are private document types with existing upload/review/history flows. V4.4 salary profiles require employment evidence; business profiles require NIB. Bank statements and income evidence continue to gate financial verification. Metadata is entered/reviewed by staff, not automatically extracted.

STO hides irrelevant plafond/initial-savings proof fields and compares 6/12-month schedules using the existing 2% fee engine. Planned monthly budgets are recorded separately from calculated obligations. Recovery keeps facility selection, quote verification, schedule, activation and payment proof workflow. Draft simulation does not require unrelated declarations.

Validation: 58 tests covering mappings, boundaries, document kinds, formula-review gates and existing STO/DBR/ledger/integration contracts; production build. Live read-only smoke checks are recorded in task response. Browser interaction/screenshot QA remains blocked by the saved localhost browser policy; no screenshot verification is claimed.

The demographic category preview is not an approved final RAC result. Occupation combination and unresolved financial parameters still require approved model configuration. No live paid BI call or real-customer financial write was used for testing.
