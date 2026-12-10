# Save to Own Terpadu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One SiapKPR-admin-only "Save to Own" program (kind `sto`) that auto-plans concurrent DP savings and SLIK debt payoff as monthly milestones, prints a signed SP before activation, and is followed up by the WhatsApp agent.

**Architecture:**
- A pure planner (`lib/v4/sto-plan.ts`) turns obligations and profile into monthly rows (saving + fee + debts + tasks).
- The event-sourced engine (`lib/v4/engine.ts`) stores it as `Program{kind:"sto"}`. `program-summary.ts` derives the single view that the admin tab, the SP and the agent all read.
- The SP is a new declaration type `sto` with a milestone-table PDF.

**Tech Stack:** Next.js 16 (read `node_modules/next/dist/docs/` before Next-specific code), React, zod, pdf-lib, Supabase (Postgres RPC), `node:test` via `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-10-save-to-own-terpadu-design.md`

## Global Constraints

- Admin SiapKPR only:
  - engine rejects every `sto-*` action unless `role` is `"organization_admin"` or `"super_admin"`, with the message `"Program Save to Own hanya untuk admin SiapKPR"`;
  - UI renders only when `useInternal()` is true, never on the BTN portal.
- Period ∈ {3, 6, 12} months. Deposit day 1–28, default 5. Default period 3.
- Monthly saving = `allocate(target − initial_verified, period)` (existing `allocate`, integer IDR). Fee = existing 2% rule (`savingCalculation` fee, basis `property`|`plafond`) spread with `allocate(fee, period)`.
- Debt amount = SLIK `outstanding` of the obligation. No creditor quote required for `sto`.
- Debt priority: KOL descending (5 first), then outstanding ascending, then lender name (`localeCompare`, `"id"`).
- Numbers and dates are computed by code only. LLM output never sets amounts or dates.
- SP WhatsApp copy keeps the existing chat masking (`declarationPdf(..., { chat: true })`): NIK masked, no outstanding or KOL.
- Legacy `debt`/`saving` programs keep working unchanged.
- Regex in code: write it with the Edit/Write tools, never through bash heredocs (backslashes get mangled). Afterwards grep for `\x08`.
- Copy is Indonesian, matching existing UI tone. Design-system styles only (`app/siapkpr-ds.css` tokens, `components/bank/ui.tsx`).
- Verification gate for every task: `npx tsc --noEmit` clean and `npm test` all passing (baseline 441 tests).

## Review Focus

1. **Debt larger than one month's free budget.** It must be split across consecutive months, never dropped. Test in Task 1 (`splits a large debt across months`).
2. **Plan that does not fit the period.** Return `warnings` plus `suggestedPeriod` (next of 3→6→12, or `null` at 12). Never silently truncate. Test in Task 1 (`warns and suggests longer period`).
3. **Income unknown** (no profile or salary). Budget is `null`: the planner places one debt per month in priority order and emits the warning `"Penghasilan belum diketahui"`. Test in Task 1 (`places debts without income`).
4. **Partial payments across a month that has both saving and debts.** Verification must cap allocation per key, and a closed obligation marks the debt task done. Test in Task 3 (`sto row status from payments and closure`).
5. **Activating before the SP is verified, or a second active `sto`.** Both are rejected. Test in Task 2 (`activate requires verified sto SP`, `only one active sto`).

---

### Task 1: Planner (pure)

**Files:**
- Create: `lib/v4/sto-plan.ts`
- Test: `tests/sto-plan.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const STO_PERIODS = [3, 6, 12] as const;
  export type StoPeriod = (typeof STO_PERIODS)[number];
  export type StoDebtInput = { owner: "borrower" | "co_borrower"; id: string; lender: string; kol: number; outstanding: number };
  export type StoTask = { id: string; kind: "deposit" | "no_new_debt" | "debt" | "account" | "custom"; label: string; facility?: string };
  export type StoRow = { month: number; due: string; saving: number; fee: number; debt: number; total: number; debts: { facility: string; lender: string; amount: number; final: boolean }[]; tasks: StoTask[] };
  export type StoPlanInput = { period: StoPeriod; deposit_day: number; start: string /* yyyy-mm-dd, first due month */; target: number; initial: number; fee_basis_amount: number; budget: number | null; bank: string; debts: StoDebtInput[] };
  export type StoPlan = { rows: StoRow[]; order: string[] /* facility keys "owner:id" in priority order */; warnings: string[]; suggestedPeriod: StoPeriod | null };
  export function prioritizeDebts(debts: StoDebtInput[]): StoDebtInput[];
  export function planSto(input: StoPlanInput): StoPlan;
  export function stoBudget(profile: { salary: number; additional: number; expenses: number } | null, installments: number): number | null;
  ```

- [ ] **Step 1: Write failing tests** in `tests/sto-plan.test.ts`:
  - `prioritizes KOL 5 then smallest outstanding`: inputs `{kol:1,500k}`, `{kol:5,900k}`, `{kol:5,400k}` → order `[kol5-400k, kol5-900k, kol1-500k]`.
  - `aziz example`:
    - input: period 3, day 5, start `2026-10-05`, target 3_000_000, initial 0, fee_basis_amount 0, budget 2_000_000, bank `"NOBU"`;
    - debts: Kredivo kol5 509_500 and Neo kol5 496_736;
    - expect: `rows.length===3`; every `rows[i].saving===1_000_000`; Neo (smaller) in month 1, Kredivo in month 2; `rows[0].due==="2026-10-05"`, `rows[2].due==="2026-12-05"`;
    - expect: month 1 tasks include kinds `["deposit","no_new_debt","account","debt"]`; the deposit label equals `"Melakukan setoran tabungan program menabung NOBU tepat waktu setiap tanggal 5"`; the account label equals `"Membuka rekening NOBU untuk pendebetan setoran"`; the debt label equals `"Melunasi Bank Neo Commerce dan melampirkan bukti bayar atau bukti lunas"`.
  - `splits a large debt across months`: budget 1_500_000, saving 1_000_000/month, one debt 1_200_000 → amounts 500k/500k/200k over months 1–3; `final` is true only on month 3; total debt equals 1_200_000.
  - `warns and suggests longer period`: debt does not fit in 3 months → `warnings.length>0`, `suggestedPeriod===6`; at period 12 → `suggestedPeriod===null`.
  - `places debts without income`: `budget:null`, 2 debts → one per month in order, and `warnings` includes `"Penghasilan belum diketahui"`.
  - `row totals`: for every row, `total === saving + fee + debt` and `debt === sum(debts.amount)`; `sum(saving) === target − initial`.
- [ ] **Step 2:** Run `npx tsx --test tests/sto-plan.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `lib/v4/sto-plan.ts`.
  - Due dates via `monthDate(start, i)` from `lib/v2/calculations`; amounts via `allocate` from `lib/v4/finance`.
  - Fee = `Number((BigInt(fee_basis_amount)*2n+50n)/100n)`, as in `savingCalculation`.
  - Free budget per month = `budget − saving − fee` (infinite when `budget===null`, but then only one debt starts per month).
  - Placement, in priority order:
    - **Whole placement first.** A debt goes whole into the earliest month whose *remaining* free budget covers it.
    - **Split only when needed.** Only a debt larger than one full month's free budget is split. It starts in the earliest month with any remaining budget and continues through consecutive months.
    - This keeps the Aziz case as in the SP: Neo goes in month 1, and Kredivo goes whole in month 2 instead of 503k + 6k.
  - Task ids: `` `m${month}-${kind}` `` (debt: `` `m${month}-debt-${facility}` ``).
  - Debt task only in the month where `final` is true. `account` task only in month 1.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit: `git add lib/v4/sto-plan.ts tests/sto-plan.test.ts && git commit -m "feat(sto): planner for concurrent savings and debt payoff"`.

### Task 2: Engine — `sto` program kind

**Files:**
- Modify: `lib/v4/engine.ts` (Program kind union; `transition` branches next to `debt-save` ~line 646, `activate` ~line 717)
- Modify: `lib/v4/declarations.ts` (`requiredDeclarations` for kind `sto` — Task 4 adds the type; here use the string literal `"sto"`)
- Test: `tests/sto-engine.test.ts`

**Interfaces:**
- Consumes:
  - `StoRow`, `StoPeriod`, `STO_PERIODS` (Task 1);
  - existing `emptyState`, `transition(state, {action,data}, actor, role, at, eventId)`.
- Produces:
  - `Program.kind: "saving" | "debt" | "sto"`.
  - Action `sto-save`, data `{ period, deposit_day, start, target, initial, fee_basis: "property"|"plafond", fee_basis_amount, bank, developer, rows: StoRow[] }`. It creates a draft `Program{kind:"sto", terms:{period,deposit_day,start,target,initial,fee_basis,fee_basis_amount,bank,developer,facilities:[{owner,id,lender,kol,outstanding}], task_status:{}}, schedule: rows, version:"sto-terpadu-v1"}`. A previous `sto` draft is replaced (removed) when saving again.
  - Action `sto-task`, data `{ program, task, done: boolean, note?: string }`. Sets `terms.task_status[task] = {done, note, actor, at}`. Only for `kind` other than `deposit`/`debt` (those are derived).

- [ ] **Step 1: Write failing tests** in `tests/sto-engine.test.ts` (build state with `emptyState()` + `obligation-save` for two KOL5 facilities):
  - `sto-save requires SiapKPR admin`: role `"bank_admin"` → throws `"Program Save to Own hanya untuk admin SiapKPR"`.
  - `sto-save validates server-side`:
    - period 4 → throws;
    - a row facility not in open obligations → throws `"Fasilitas tidak ditemukan atau sudah ditutup"`;
    - `sum(saving) !== target − initial` → throws `"Rencana tidak sesuai target DP"`;
    - any row `total !== saving+fee+debt` → throws.
  - `sto-save stores draft with facilities from obligations` (lender/kol/outstanding copied from obligations, not from client input).
  - `activate requires verified sto SP`: activate without a declaration → throws `"Surat pernyataan Save to Own belum ditandatangani dan diverifikasi"`. After pushing a declaration `{type:"sto", program:id, status:"verified"}` into `state.declarations` → status `active`. No quote checks.
  - `only one active sto`: a second sto activation → throws `"Ada program aktif untuk target/fasilitas yang sama"`.
  - `payment-verify caps per key on sto row` (debt allocation above the row's debt throws the existing message).
  - `obligation-save locks facilities of active sto` (existing message `"Fasilitas pada program aktif tidak dapat diubah tanpa amandemen"`).
  - `sto-task toggles custom task; rejects deposit task id`.
- [ ] **Step 2:** Run `npx tsx --test tests/sto-engine.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Role gate at the top of `transition` for `action.startsWith("sto-")`.
  - `activate` for `sto`: require a declaration `type:"sto"`, `program===p.id`, `status==="verified"` (`legal_approved` is NOT required: the owner supplied this SP text). Skip the debt quote check.
  - The active-conflict rule treats `sto` like `saving` (one active `sto`) and also blocks overlap with active `debt` facilities.
  - Extend the obligation lock (`x.kind === "debt"`) to `"sto"`. For `payment-reverse`, a closed facility check applies when any `row.debts[].facility` is closed.
- [ ] **Step 4:** Run the test. Expected: PASS. Then `npm test`: all pass.
- [ ] **Step 5:** Commit `feat(sto): engine program kind, admin gate, activation by signed SP`.

### Task 3: Program view for `sto`

**Files:**
- Modify: `lib/v4/program-summary.ts` (`ProgramKind`, `programLabels`, `pickProgram`, `primaryKind`, `programView`, `programRow`)
- Modify: `lib/v4/detail-nav.ts` (`SubTab.program` type follows `ProgramKind`)
- Test: `tests/sto-view.test.ts`

**Interfaces:**
- Consumes: the Task 2 program shape.
- Produces:
  - `ProgramKind = "debt" | "saving" | "sto"`; `programLabels.sto = "Save to Own"`.
  - `primaryKind` prefers `sto` over legacy kinds at equal rank.
  - `programView(state,"sto",today)` returns the existing `ProgramView` fields plus `kind:"sto"`.
    - `rows[i].tasks` are built from `schedule[i].tasks`:
      - `deposit` is done when that month's verified `allocation.saving + fee ≥ row.saving + row.fee`;
      - `debt` is done when the obligation is `closed`;
      - `no_new_debt`, `account`, `custom` come from `terms.task_status[id].done`.
    - `target`, `collected`, `collectedPct`, `fee` are computed like `saving`; `facilityList`, `settled`, `outstanding` like `debt` (from `terms.facilities`).
  - `programRow` title for `sto`: `` `Bulan ${currentMonth} dari ${months.length}` ``; note: `` `DP terkumpul ${collectedPct}% · ${settled}/${facilities} utang lunas` ``.

- [ ] **Step 1: Write failing tests**:
  - `sto row status from payments and closure`: a month is `paid` only when saving+fee+debt are verified; the debt task stays not-done until `creditor-confirm` closes the obligation.
  - `sto collected excludes debt allocation`.
  - `primaryKind picks sto`.
  - `custom task done from task_status`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the `sto` branches. Legacy branches stay byte-identical in behavior.
- [ ] **Step 4:** Run the new test plus `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(sto): program view, tasks and progress`.

### Task 4: SP (declaration `sto`) and PDF

**Files:**
- Modify: `lib/v4/declarations.ts` (type list, title, template body, `requiredDeclarations`, `declaration-create` program check)
- Modify: `lib/v4/declaration-pdf.ts` (milestone table + debt list when `d.type==="sto"`)
- Create: `supabase/migrations/202612130001_sto_sp_number.sql`
- Modify: `app/api/v4/route.ts` (assign `fields.number` on `declaration-create` with `type:"sto"`)
- Create: `lib/v4/sto-sp.ts`
- Test: `tests/sto-sp.test.ts`

**Interfaces:**
- Consumes:
  - `StoRow`/`StoTask` (Task 1);
  - the `sto` program (Task 2);
  - project master `bank_name`, `developer` (`lib/v4/projects.ts`).
- Produces:
  - `declarationTypes` gains `"sto"`.
  - `declarationTitles.sto = "Surat Pernyataan Kesanggupan Mengikuti Program Menabung"` (the PDF heading appends `" " + fields.bank.toUpperCase()`).
  - `export function spNumber(seq: number, date: string): string` → `` `${String(seq).padStart(3,"0")}/SPKK/SiapKPR/${roman(month)}/${year}` ``, e.g. `spNumber(35,"2026-09-14") === "035/SPKK/SiapKPR/IX/2026"`.
  - `export function stoSpFields(state: State, program: Program, person: {name,identity_reference,address,salary,employer,employer_address,tenure,employment,marital}, date: string): Record<string,string>`, with keys `name, identity_reference, address, salary, employer, employer_address, tenure, employment, marital, debts (one line per debt "Pinjaman <lender>, baki debet Rp x"), program_name ("Program Menabung <BANK>"), period ("<n> Bulan"), bank, developer, purpose ("Program Save to Own SiapKPR"), city, date`.
  - SQL function `public.next_sp_number(p_org uuid, p_year int) returns int` (security definer, upsert counter row in `public.sto_sp_counter(organization_id, year, last)`, RLS on, revoke from anon/authenticated, grant execute to service_role only).

- [ ] **Step 1: Write failing tests**:
  - `spNumber formats roman month`: `(35,"2026-09-14")` → `"035/SPKK/SiapKPR/IX/2026"`; `(1,"2026-12-01")` → `"001/SPKK/SiapKPR/XII/2026"`.
  - `requiredDeclarations sto` returns `accuracy`, `processing`, `sto` (`joint` when joint).
  - `declaration-create sto needs sto program`.
  - `sto PDF contains milestone table text`: generate a PDF via `declarationPdf` for a fixture; assert the bytes are a PDF (`%PDF`). Extract text with `pdf-lib` page content decode or a `pdfjs-dist` text check if available. Otherwise assert the helper `stoMilestoneLines(program)` (exported from `declaration-pdf.ts`) yields `["Bulan ke-1", ...]` lines including the task labels.
  - `chat copy hides outstanding`: `stoMilestoneLines(program, { chat: true })` contains no `"baki debet"` amount.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The template body is the owner's sample SP clauses (spec §3): the opening statement with `{{bank}}` and `{{developer}}`, and the seven "Saya …" clauses verbatim from `SP SiapKPR Aziz.pdf` page 2–3, with "Bank NOBU" → `{{bank}}` and "Pesona Kahuripan" → `{{developer}}`.
  - The PDF draws, in order: heading and number, the identity block (fields), the debt list, program name and period, the body paragraph, the table (No | Tahapan / Milestone | Target Waktu | Status ☐ | Catatan) with numbered tasks per month and "Bulan ke-n", the clauses, and "Yang Menyatakan, / Materai 10.000 / Nama: / Tanggal:".
  - Wrap text with the existing `safe()` and line-wrap helpers.
  - Apply the migration with `npm run db:migrate` only after the user approves (it is a prod DB).
- [ ] **Step 4:** Run. Expected: PASS, and `npm test` passes.
- [ ] **Step 5:** Commit `feat(sto): SP declaration type, numbering, milestone PDF`.

### Task 5: Admin tab "Save to Own"

**Files:**
- Create: `components/bank/sto-tab.tsx`
- Modify: `lib/v4/detail-nav.ts` (program group: `{ id: "sto", label: "Save to Own", program: "sto" }` first; legacy `cicilan` → `"Pelunasan utang (lama)"`, `menabung` → `"Save to Own (lama)"`, shown only if the lead has a program of that kind)
- Modify: `components/bank/bank-detail.tsx` (route tab `sto` → `<StoTab/>`, only when `internal`)
- Modify: `app/siapkpr-ds.css` (only if a style is missing; reuse `.bk-table`, `.bk-todo`)
- Test: `tests/sto-tab-render.test.tsx` (pattern of `tests/bank-detail-render.test.tsx`)

**Interfaces:**
- Consumes:
  - `planSto`, `prioritizeDebts`, `stoBudget`, `STO_PERIODS` (Task 1);
  - actions `sto-save`, `sto-task`, `activate`, `declaration-*` through the existing `act(action, data)` prop;
  - `programView(state,"sto",today)` (Task 3);
  - `stoSpFields` (Task 4).
- Produces: `export function StoTab({ id, state, lead, act, canWrite }: { id: string; state: State; lead: any; act: (a: string, d: any) => Promise<unknown>; canWrite: boolean })`.

The UI has four sections in one tab:
1. **Susun rencana**:
   - Period `Segmented` with 3/6/12;
   - deposit day input (1–28);
   - start month;
   - target DP (`MoneyInput`, prefilled from `property.target`);
   - budget (prefilled from `stoBudget`, editable);
   - "Susun otomatis" button;
   - debt list in priority order with include checkboxes and up/down buttons;
   - milestone table with editable/removable task labels and an "+ Tugas" button;
   - warnings as `Notice tone="warning"` with a button "Pakai periode N bulan" when `suggestedPeriod`;
   - "Simpan draf".
2. **Surat pernyataan**: create (fields from `stoSpFields` + the project master), preview/generate, "Minta tanda tangan" (existing signature flow), status.
3. **Aktifkan**: button disabled until the SP is verified, with the reason text.
4. **Berjalan**: one card per month (due, setoran, utang lunas bulan ini, checklist with toggles for custom/no_new_debt/account, payment status). Missing documents are shown as a non-blocking `Notice`.

- [ ] **Step 1: Write failing render tests**:
  - `sto tab hidden on BTN portal` (the `bank_admin` role sees no "Save to Own" sub-tab id `sto`);
  - `auto plan renders priority list and milestone rows` (fixture with 2 KOL5 obligations → the text "Bulan ke-1" and both lenders appear in priority order);
  - `activate disabled until SP verified`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:**
  - Run the tests plus `npm test` and `npx tsc --noEmit`. Expected: PASS.
  - Screenshot check: `node tmp/ds-harness/run-ui-check.mjs <lead-prefix> 1440 detail-program`, with names/NIK masked; inspect visually.
- [ ] **Step 5:** Commit `feat(sto): admin Save to Own tab`.

### Task 6: Agent follow-up for `sto`

**Files:**
- Modify: `lib/v4/agent/tools.ts` (`getStoStatus`, `listDueActions` sto block, `late_risk` count)
- Modify: `lib/v4/agent/text.ts` (templates)
- Modify: `lib/v4/agent/next-steps.ts` (current-month sto tasks)
- Modify: `lib/v4/agent/journey.ts` (welcome/done label for `sto`)
- Test: `tests/agent-sto.test.ts`

**Interfaces:**
- Consumes: `programView(state,"sto",today)` (Task 3).
- Produces:
  - `export function getStoStatus(c: Customer, today: string): { programId: string; rows: ProgramView["rows"]; current: ProgramView["months"][number] | null; collected: number; target: number | null; percent: number } | null`.
  - Template codes:
    - `sto_deposit_h3`, `sto_deposit_h0` (vars `bulan, nominal, tanggal`);
    - `sto_debt_due` (vars `bulan, kreditur, tanggal`; asks for bukti lunas. The lender name is allowed here because the customer owns the debt; amounts are not included);
    - `sto_tasks_pending` (vars `bulan, tugas` = numbered pending task labels; sent 5 days before month end);
    - `sto_late` (vars `bulan, tanggal`), with the existing `lateStep` and escalation via the `late_risk` path.
  - Capabilities reuse `saving_reminder` (deposit) and `milestone_reminder` (debt/tasks).

- [ ] **Step 1: Write failing tests**:
  - `deposit reminder H-3 and H0`;
  - `debt due asks for proof in month with final debt`;
  - `pending tasks message lists only undone tasks`;
  - `no reminders for draft sto`;
  - `next steps mention current month sto tasks` (`nextSteps` output contains the deposit task label);
  - every new template has no "STOP" and fits the existing template-shape test in `tests/agent-core.test.ts`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Dedupe keys `` `sto:${programId}:${month}:${kind}:${diff}` ``.
- [ ] **Step 4:** Run the tests plus `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(sto): WhatsApp agent reminders and next steps`.

### Task 7: Docs, full verification, deploy

**Files:**
- Modify: `docs/AGEN-WA.md` (sto reminders section)
- Create: `docs/superpowers/plans/2026-12-10-save-to-own-terpadu.progress.md` (ledger)

- [ ] **Step 1:** `npx tsc --noEmit`, `npm test`, then stop the dev server and run `npm run build`. Expected: all clean.
- [ ] **Step 2:** Ask the user for approval, then:
  - `npm run db:migrate` (applies `202612130001_sto_sp_number.sql`; check the pending list read-only first);
  - `bash deploy/deploy.sh`;
  - verify login 200, the worker is active, and the tab renders in prod.
- [ ] **Step 3:** Commit, then `git push` (the `deploy/` folder stays ignored).
