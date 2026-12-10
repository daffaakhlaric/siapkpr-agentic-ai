# V4.4 Step 3 / DOB fixes

Root cause: Step 3 mounted the full Journey with no seed/role, so it synchronously rendered only the oversized v2-skeleton and blocked the forms on another V4 read followed by an unrelated document query. The parent already had that state. The child also wrote read results back to its parent and used a state-version key, coupling reloads/remounts to parent updates. Logs showed repeated successful V4/document reads. This was a loading/lifecycle integration defect, not absent form markup or a CSS-hidden calculator. A browser console inspection could not be completed because browser origin approval is denied.

Fix: embedded Journey receives existing state/role immediately; its key is stable; read loads no longer feed state back to the parent. Both selected program forms remain mounted behind hidden panels while toggling. Loading is textual and failures are explicit; requests have a timeout and writes retain existing idempotency handling. Saved programs still use the original activation/approval/payment ledger paths.

Save to Own: real target-DP/monthly-budget modes, 6/12 months, integer IDR and separate 2% fee, verified initial savings/plafond, result/schedule and save. Debt: existing KOL1/5 source/import, explicit empty state, quote/date/charges, schedule preview using the same transition engine as save, verified-income/coverage DBR and existing approval/activation actions. Preview never writes financial records.

DOB: normalize explicit OCR fields (ISO, DD-MM-YYYY, DD/MM/YYYY), validate dates/future dates, Asia/Jakarta calendar day, birthday comparison including leap days, 46 remains unconfigured. Manual DOB is a separate unverified draft. No NIK derivation. Server scoring reloads the current identity snapshot for source age.

Changed files: components/v4/{lead-workspace,journey,simple-onboarding,saving-simulator,debt-simulator,demo-v43}.tsx; lib/v4/{finance,birth-date,enrichment,engine}.ts; app/api/v4/route.ts; app/v43.css; tests/program-render.test.ts.

QA: 63 automated tests passed, including actual React server rendering of both production seeded Journey branches and direct onboarding Step 3, empty credit state, 6/12-month and monthly-mode schedule totals, save transition, DOB boundaries, and existing RAC/documents. Production build passed. Desktop/mobile browser clicks, tab-switch interaction and browser console QA remain unverified: the browser tool still rejects http://127.0.0.1:3000 even after the user reported changing permission. No claim of browser end-to-end completion.

Direct synthetic route: /demo/v43?tab=financial&step=3. No live customer mutation or paid BI inquiry used for testing.
