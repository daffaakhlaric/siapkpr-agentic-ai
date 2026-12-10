# SkorPintar reference and SiapKPR extension

Reviewed the authorized SkorPintar account through the application UI on 10–11 November 2026. No credentials or customer identities are recorded here. Read-only exploration covered the lead table, new-lead consent/upload dialog, existing lead credit summary, facility details, customer/OCR fields, and DBR controls. No KTP upload, paid check, or customer edit was performed in the reference application.

Reference layout: lead list shows status, current/worst collectibility, active loans, sales, checking user and last check. Detail groups history/documents, customer information and activity. Credit facilities expose institution, dates, status, principal, outstanding, installment estimate and collectibility. DBR uses recognized primary/spouse/additional income and current plus proposed KPR installments. Written-off balances remain separate from active installment calculations.

SiapKPR implementation:
- Original SiapKPR brand retained; provider detail now uses credit cards and internal DBR simulation rather than a raw JSON block.
- Explicit opening of scoring/planning imports the provider lead into the scoped local workspace after validating company/project access; existing mappings are reused.
- Existing RAC version/criteria remain configurable. No new weights or automatic approval rules were invented.
- Additional planning variables: monthly income, living expenses, current installments, monthly reserve, DP target, starting DP savings, monthly DP allocation and plan duration.
- Facilities are selected explicitly from borrower credit results; their settlement balances can be reviewed before creating the plan. No lender is automatically classified as pinjol without a verified category.
- Monthly allocations reserve routine installments first, allocate DP, then extra debt payments in selected order. Targets, deficit and unpaid balances remain visible. Routine installments are conservatively held constant; no assumed loan closure frees cash automatically.
- Saved plans are versioned proposed records in ai_tool_executions and can be reopened/adjusted. They are not verified payments, active task schedules, loan eligibility decisions or approved bank offers.

Validation: 18 tests passed including budget conservation, deficit handling and duplicate facility rejection. Browser visual QA of the new local UI remains pending. Full live OCR/paid BI and plan-save acceptance testing have not been performed against real customer data.
