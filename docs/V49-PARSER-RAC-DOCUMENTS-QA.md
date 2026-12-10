# V4.9 implementation and verification

Verified 20–23 November 2026. No new SkorPintar BI inquiry was run, no scoring model was approved, and no customer payment was verified.

## Bank statement: confirmed causes and results

The old parser required transaction lines ending in CR/DB. The supplied PDF instead has separate debit, credit and balance columns with dash placeholders. PDF text baselines also differ by about two points between descriptions and monetary cells; grouping by an exact rounded Y coordinate split a transaction into separate lines.

`extractStatementPdf` now retains positioned text and groups near baselines. `parseStatementPages` recognizes table columns, normalized Indonesian dates/IDR, explicit-direction legacy rows and a generic header-based fallback. Ambiguous amounts remain unrecognized. Empty missing cells are not converted to zero; an explicit dash in a monetary column represents an empty debit/credit cell.

Actual source: `C:/Users/Daffa Akhlaric/Downloads/SIAPKPR_Dummy_Rekening_Koran_6_Bulan.pdf`. Fixture: `tests/fixtures/pdf/six-month-statement.pdf`. Independent expected rows were extracted with pdfplumber, compared with PDF.js parser results, and all six rendered source pages were visually inspected.

| Period | Transactions | Opening IDR | Closing IDR | Reconciled |
|---|---:|---:|---:|---|
| 2026-05 | 14 | 8,500,000 | 9,660,000 | Yes |
| 2026-06 | 14 | 9,660,000 | 11,020,000 | Yes |
| 2026-07 | 14 | 11,020,000 | 12,280,000 | Yes |
| 2026-08 | 15 | 12,280,000 | 15,740,000 | Yes |
| 2026-09 | 14 | 15,740,000 | 17,100,000 | Yes |
| 2026-10 | 14 | 17,100,000 | 18,660,000 | Yes |

Total: **6 pages, 85 transactions, 0 failed rows**. All 85 date/description/direction/amount/balance/page records matched the independent expected data. Monthly totals and running balances reconciled.

Authenticated integration test downloaded the existing private uploaded statement, re-extracted it through `/api/v4`, persisted through the existing encrypted journey service, then read it back and compared all 85 records again. The earlier zero-row run remains in history, superseded rather than deleted. Duplicate extraction is rejected. The document remains uploaded, not verified.

Review now exposes source text/page, parser confidence, period reconciliation, corrections, and controlled manual transcription of failed rows. Manual transcription preserves the failed source row, records actor/reason/time, and rejects duplicate resolution. A new period outside the extracted period set is deliberately blocked pending source re-extraction. Metadata can be corrected without uploading the same file again; saving it returns the document to review.

Relevant files/functions:

- `lib/v4/statement-pdf.ts`: `extractStatementPdf`.
- `lib/v4/statement-parser.ts`: `parseStatementPages`, `parseIdr`, table adapter configuration.
- `lib/v4/bank-statements.ts`: `statementRows`, `bankStatementAssessment`, extraction/re-extraction/correction/manual-resolution transitions.
- `lib/v4/financial-documents.ts`: multi-period coverage and metadata revision history.
- `lib/v4/smart-onboarding.ts`: uploaded/verified month coverage.
- `components/v4/bank-statement-scoring.tsx`, `unrecognized-statement-row.tsx`, `document-metadata.tsx`, `financial-documents.tsx`: review controls.

## RAC: why 7% and 0/14 were correct restrictions, but poorly explained

Authenticated, organization-scoped audit of the affected lead found:

- Fourteen populated draft profile keys in enrichment, but **no submitted/verified financial profile**.
- Three uploaded documents with initially empty review metadata; no verified document record.
- Previous statement extraction: six pages, zero transactions.
- Fourteen enabled rules with version `4.0-draft`, all unreviewed and without configured parameters; sensitive indicators also lacked fairness review.
- Latest eligible scoring input was age from the stored SkorPintar identity snapshot.

The old display's 7% was `round(1 / 14 * 100)`: the percentage of indicator inputs with a value, **not** the percentage of saved form fields. All 14 results were unavailable because review requirements had not been met. There was no evidence of an RLS read failure in this lead's authenticated audit.

After actual API recalculation and persisted read-back, eligible coverage remains **7%**, calculated criteria **0/14**, model **Draft**, final score **null**. This is not presented as a completed RAC score. No draft inputs, missing values, or unavailable criteria were converted to zero or approved implicitly.

Changes:

- `lib/v4/rac.ts::scoreModel`: specific missing-input, formula-approval and fairness reasons; numerical formulas/weights unchanged.
- `lib/v4/rac-diagnostics.ts::racDiagnostics`: separates saved draft fields from eligible inputs and identifies source and blocking reasons for each of 14 criteria.
- `lib/v4/rac-dashboard.ts::racDashboard`: current diagnostics and stale snapshot warning.
- `components/v4/rac-dashboard.tsx`: “Lihat Data yang Kurang”, explicit snapshot-input label, current 1/14 explanation, recalculation warning.

An independently approved indicator can calculate while the overall model remains draft; the regression test confirms a synthetic approved age rule yields 100 and weighted contribution 2, while the final score stays unavailable. A complete real score still requires submitted/verified profile data, reviewed statements and classifications, required supporting documents, and explicitly reviewed/effective formulas including unresolved SLIK configuration. This work does not approve them.

## Smart documents

Added server-side persisted-data resolution and masked ordinary preview. Main UI selects document type, active program and date; absent contextual values are requested separately. Existing identity/income cannot be overwritten through contextual completion. The prior specialist form remains collapsed for legacy consent types.

Generated drafts retain source journey/program versions, variable snapshot, actor, lead, schedule and obligations, alongside the existing frozen template/program and private PDF path/hash. Template approval and individual content review are separate; requesting a signature requires both. Existing signed records are not rewritten.

Reference inspected: `SP SiapKPR Aziz.pdf` (three pages). The separately named `(2)` version was not available. Its identity/schedule/signature structure was used; its bank/developer-specific clauses were not copied.

Synthetic 12-month commitment PDF was rendered and visually inspected on all three pages, including the dynamic milestone table. Save to Own schedule rows contain DP/fee obligations, not recovery payments. Page/table headers repeat on overflow. A six-month schedule, missing data, multiple programs, draft-template restrictions and immutable source values have unit coverage.

Relevant files:

- `lib/v4/smart-document.ts`: `smartDocument`, `maskedDocumentPreview`.
- `app/api/v4/route.ts`: authenticated preview/auto-create and source snapshot persistence; existing private generation/storage reused.
- `components/v4/smart-document-generator.tsx`, `declaration-panel.tsx`: auto-fill/preview and review actions.
- `lib/v4/declarations.ts`, `declaration-pdf.ts`: frozen source metadata, legal/content gates, paginated schedules.
- `lib/v4/demo-v42.ts`: synthetic unapproved document remains generated, not awaiting signature.

Live read-only document preview returned HTTP 200 with masked identity; the affected lead lacks signing city and its financial profile is still unverified. No real customer document was generated or signed during this test. Full new auto-create → private upload → signed download testing with a complete synthetic tenant record remains outstanding; do not interpret the PDF unit test or preview smoke test as proof of that whole path. Dedicated application-level PDF page-navigation controls and the complete V4.9 fourteen-scenario matrix also remain outstanding; the current iframe uses the browser's PDF controls.

## Executed checks

- TypeScript: passed.
- Unit tests: **93 passed, 0 failed**.
- Browser tests: **19 passed, 0 failed**, including desktop 1440/mobile 390 document missing-data states and RAC diagnostics; no runtime page errors in those scenarios.
- Production build: passed on retry. The installed Next.js version emits a known-vulnerability advisory; no dependency upgrade was performed as part of these fixes.
- Real parser/storage/RAC persisted workflow: passed, recorded in `artifacts/v49/persistence-verification.json`.
- Real masked document preview: passed, recorded in `artifacts/v49/document-preview-verification.json`.

New regression files: `tests/statement-pdf-v49.test.ts`, `tests/rac-diagnostics.test.ts`, `tests/smart-document.test.ts`, `tests/e2e/v49-review.spec.ts`. Existing V42 lifecycle tests now explicitly use a synthetic approved template and individual content review.

Artifacts: `artifacts/v49/synthetic-commitment-12.pdf`, `commitment-table-1.png` through `-3.png`, `documents-1440.png`, `documents-390.png`, `rac-diagnostics-1440.png`, `rac-diagnostics-390.png`.

Limits: text-based statement extraction is verified against this original PDF and synthetic format regressions, not every bank layout. Image-only PDFs need OCR outside this parser. No end-to-end claim is made for untested bank formats, unavailable legal configurations, or the outstanding smart-document scenarios above.
