# Intake update — 10 November 2026

User-supplied updated contract supersedes the earlier missing OCR correction contract: POST OCR confirm sends `{}` or `{extracted_fields:{...}}`. Modified reviews merge the displayed extraction with edited values; encrypted audit stores the submitted correction and original detail snapshot.

The primary navigation now focuses on Nasabah & Leads; root and login lead to /leads. Other modules remain available in source and lead detail.

New lead entry starts with written-consent attestation and a KTP upload. Company and project access come from the server's /users/me call. With one project no IDs need to be entered. Multiple projects require a choice. Draft creation precedes private upload and provider OCR. Operator attestation is encrypted and valid for this checking session for 24 hours; it does not claim to be the original signed consent document. Failed uploads retain a resumable draft instead of encouraging a new paid submission.

OCR review displays the stored image and editable extraction. Confirm precedes the explicit BI action. Finalization performs PUT /leads/:id with entered contact fields, then POST /finalize; it does not invent approval status. Published lead and BI lists use the user-provided paginated endpoints (10 rows). Credit responses remain provider data without fabricated normalization. The trailing incomplete `&b` parameter in the user's credit URL is omitted.

Environment base URL accepts either origin or /api/v1 suffix, without duplicating the prefix. The configured production origin api.skorpintar.com was added to the server allowlist; JWT is never returned to the browser.

Verification: 15 tests passed, production build passed, subsequent typecheck passed. Real read-only checks of /users/me, published leads and BI history returned 200. Authenticated SiapKPR endpoints returned one project and 10 rows for each list. No real KTP upload, OCR confirmation, paid BI check or finalization was executed. Screenshot QA remains pending browser access.
