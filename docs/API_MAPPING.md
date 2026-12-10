# SkorPintar contract audit

Source: supplied Postman collection, repaired only by escaping two LF characters inside strings. No Postman scripts executed. 72 request definitions remain. Full endpoint inventory is generated from that source.

| Operation | Request | Verified contract |
|---|---|---|
| Draft | POST /api/v1/leads | `{intake:true,project_id,company_id}`; response `data.lead.lead_id`, draft lifecycle, pipeline.next_action=`upload_ktp` |
| Detail/resume | GET /api/v1/leads/{id} | `data.lead`, lifecycle_status, pipeline.next_action, confirmed_ocr, id_card_extract |
| Upload | POST /api/v1/leads/{id}/upload-ktp | multipart `file`, optional subject_type co_borrower; JPEG/PNG/WEBP max 5 MB; `data.ktp_detail.ocr_run_id` |
| OCR history | GET /api/v1/leads/{id}/ocr-runs | `data.ocr_runs[]`, id, scope borrower/co_borrower (legacy ktp/ktp_pasangan) |
| OCR retry | GET /api/v1/leads/{id}/ktp-detail?subject_type=borrower | **Mutates state / reruns GLAIR**. Explicit user action only, never polling |
| Confirm | POST /api/v1/leads/{id}/ocr-runs/{run}/confirm | **No request body documented**. Scope determined by run. Corrections cannot be transmitted without additional contract |
| BI | POST /api/v1/leads/{id}/bi-checking | `{}` borrower; `{subject_type:co_borrower}` spouse. Confirmed OCR required, 422 otherwise. Successful lifecycle bi_completed; explicit failure returns ocr_confirmed |
| Credits | GET /api/v1/leads/{id}/credits | data.lead_id, data.credits[], data.total_credits, optional bi_check_run_id; pagination.total/per_page. limit 10/25/50/100. Row field schema absent |
| DBR | GET /api/v1/leads/{id}/dbr-simulation | documented financial inputs and calculated_dbr_percent; income absence means unavailable, not zero |
| Finalize | POST /api/v1/leads/{id}/finalize | `{}`; data.lead.lifecycle_status=`published`. Provider allows ocr_confirmed or bi_completed; SiapKPR requires completed BI for requested workflow |
| Profile/token balance | GET /api/v1/users/me | data.company_id, project_ids, project_bi_tokens[].project_id,total_remaining_tokens,periods[].remaining_tokens,expires_at |
| Projects | GET /api/v1/projects | page/limit/search documented, response row schema not supplied |
| Lead sync | GET /api/v1/leads | data array, lead_id, borrower_bi_state/co_borrower_bi_state; page,limit,include_drafts=true |

Paid actions are not automatically retried after a timeout: outcome becomes uncertain and requires reconciliation from GET lead/credits before another request. No invented upstream idempotency header is sent. Local durable operation keys prevent repeated submissions. Credentials are backend-only and encrypted at rest. Stored identity/provider snapshots use AES-256-GCM and are excluded from logs.
