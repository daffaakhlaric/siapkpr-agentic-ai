# SiapKPR workspace design system

## Identity
Use the original public/brand/siapkpr-logo.png with its aspect ratio intact. SiapKPR remains the application name; SkorPintar labels identify the credit data source only.

## Tokens
Canonical brand colours live in app/brand.css. Workspace semantic tokens and component rules live in app/design-system.css, imported after legacy styles. Primary actions use deep teal; orange is restrained, red denotes risk/errors. Surface white; canvas #f3f7f6; text #172e2c; secondary text #5b706d; border #dce6e3. Inter typography. Spacing scale 4/8/12/16/24/32px. Controls minimum 44px. Card radius 14px, control radius 8px. Visible keyboard focus and reduced-motion support.

## Components and layout
- Dark teal sidebar, white topbar, bordered white customer cards.
- Underlined workspace tabs; compact pill sub-tabs.
- Desktop leads table: seven columns. Below 760px, individual customer cards replace the table. Detail actions navigate to a customer page.
- WorkflowSteps is the shared numbered navigation. Current step does not imply verified data or completion of prior steps.
- Financial completion: vertical steps beside content on desktop; horizontally scrollable steps on mobile. Existing saved identity/OCR values remain reused.
- KTP intake: Upload KTP → Review identitas → BI Checking → Simpan nasabah. Existing internal API stages, consent, confirmation and persistence remain unchanged. No automatic new credit check.

## Data states
Never substitute a missing RAC score with zero. Show explicit loading, empty, error and retry states. List filter counts apply to the loaded page and are labelled accordingly. Risk labels describe source KOL, not a new credit eligibility decision. Preserve draft forms and existing source-of-truth rules.

## Maintenance
Add reusable tokens/components here instead of page-specific colour overrides. Check desktop and mobile, keyboard focus, unavailable data, errors, long names, and form navigation after changes.

## Verification — 23 November 2026
- TypeScript and production build passed.
- 93 unit tests passed.
- 21 Playwright tests passed, including responsive forms at 1440/1280/768/390px, program draft retention, statement upload, RAC states, documents, list filtering, detail deep links, and KTP modal.
- Screenshots inspected: artifacts/design-leads-desktop.png, design-leads-mobile.png, design-detail.png, design-scoring-wizard.png, design-ktp-wizard.png.
- Browser scenarios used synthetic data and mocked workspace requests; no new external BI check or production financial mutation was performed.
- Existing Next.js build reports a security advisory. Build succeeds on retry; dependency upgrade remains separate from this UI refactor.

## Workspace completion — 24 November 2026
The shared system now covers BI credit table/details (mobile labelled cards), RAC panels/indicator navigation, Save to Own and Debt Recovery forms/results, milestone summary and default list, readable activity timeline, financial document upload/review, and declaration data preview. All use existing source values; missing data, review gates, financial formulas, and API contracts are preserved. Declaration preview is explicitly not a final document and retains identity masking.

Changed: app/design-system.css; components/v4/credit-analysis.tsx; components/v4/journey.tsx; components/v4/smart-document-generator.tsx; tests/e2e/workspace-design.spec.ts.

QA: 23 browser tests passed, including eight workspace surfaces at 1440px and 390px, no page overflow or runtime exceptions in those checks. Existing responsive simulation, draft retention, RAC, upload and declaration regression cases passed. Screenshots under artifacts/workspace-{bi,rac,saving,debt,milestones,activity,documents,declarations}-{1440,390}.png. Screenshots use synthetic customers; no paid BI requests or customer financial mutations. Visual review includes desktop analysis/program/documents and mobile contact sheet artifacts/workspace-mobile-review.png. Dependency security advisory from Next.js remains separate from these UI changes.
