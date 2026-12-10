# Credit Application Score — internal simulation

24 November 2026. User authorized choosing initial weights. Defaults: unsecured penalty 10, secured rejected penalty 15, secured approved reward 5; clamp 0–100. Version cas-contract-proxy-draft-1. These are provisional internal weights, not an official provider model or approved RAC rule.

The BI card previously showed only source.score, including legitimate numeric zero. It now keeps that field under a separate provider disclosure and displays the approved saved recent_credit snapshot if available, otherwise the explicitly labelled contract-history simulation.

Source inspected read-only via existing authenticated SkorPintar detail API: last_bi_result.responseData.creditReport.contractsHistory.credit. grantedCredit has commonData.startDate/providerCodeDesc/cbcontractCode and collaterals.collateralsSummary.collateralsCounter. notGrantedCredit has notGrantedContract.contractRequestDate/contractPhaseDesc. Requested is not a rejection. No BI request was launched.

Proxy limitations: granted contract start date approximates application date; zero recorded collateral approximates unsecured. Only explicit refused/rejected/ditolak statuses count as rejected, and require collateral metadata. No inference from KOL, product name, lender brand or footprints. Window is (reference minus one calendar year, reference], Jakarta date. Invalid/future/missing dates, missing collateral, duplicate contract IDs, outside-period and pending rows are reported separately. No usable rows yields null, never a default 100. Partial coverage is labelled; incomplete data cannot become an approved RAC score. The simulation is not persisted into approved RAC snapshots and does not alter financial decisions.

Read-only live audit of one available history: 9 included unsecured proxies, 63 outside window, 1 Requested excluded, 0 unclassified, indicative score 10. Another sampled lead had no raw history and correctly yielded null. These samples are not assertions about the currently selected customer.

Validation: TypeScript and production build passed; 8 focused unit tests and 2 browser tests passed. Browser tests verify missing history, separate provider zero, a synthetic 10/100 result, history breakdown, and mobile page width. Screenshot artifacts/credit-application-calculated.png uses synthetic data. Existing Next.js security advisory remains outstanding.

Files: lib/v4/credit-application-simulation.ts; components/v4/bi-checking-score.tsx; components/v4/lead-workspace.tsx; components/v4/demo-v43.tsx; app/design-system.css; tests/credit-application-simulation.test.ts; tests/e2e/credit-application.spec.ts; scripts/inspect-credit-schema.ts (redacted read-only diagnostics).
