# DATA-AI review, Jira traceability and DATA quality hardening (V26)

**Inputs reviewed:** `DATA_AI(7).zip`, the supplied `Workflow(2).drawio`, Jira board screenshot dated 2026-12-18, and `FixDatabase(6).docx`. The uploaded DATA_AI(7) archive contains the same substantive source files as the V25 handoff plus local runtime/cache content; this report reflects the additional V26 code changes in this handoff.

## 1. Scope boundary

DATA-AI owns evidence intake, document/OCR candidates, normalization, source anchors, data-quality findings, observed-ledger evidence and the immutable data handoff. Backend/SSO owns identity, authorization and authoritative consent; Camunda owns workflow orchestration; the Business/Financial Engine owns I/E/D treatment, expense floor, debt consolidation, repayment schedule, R/Q/DSR, stress values and policy decisions. No lending formula has been added to DATA-AI.

## 2. Jira status and what the repository now supplies

Board states below reproduce the supplied screenshot. Code completion does not change Jira workflow status; external acceptance remains outstanding where noted.

| Jira | Board state | DATA-AI repository deliverable | Still required to close |
|---|---|---|---|
| KAN-322 | To Do | Eight-case synthetic Sprint 3 pack, validator, test handoff and regression suite | Tester runs the integration build, records defects and accepts the evidence |
| KAN-321 | To Do | Reference/actual CSV templates and strict tolerance comparator; duplicate keys, malformed rows, non-finite numbers and empty templates are rejected | Approved independent reference values/tolerances and actual Financial Engine output from Hoài Quốc/Engine owner |
| KAN-320 | Done | `source_row`/`source_page` are represented in model, API, provenance/handoff and export | Bank PDF statement layout validation remains a data-source integration check |
| KAN-319 | In Progress | Zero income, missing month, low declared expense, explicit `NONE`/`HAS_ITEMS` declarations and NULL preservation are validated | Tester and policy owner confirm expected treatment; expense floor remains external |
| KAN-318 | In Progress | Eight synthetic profiles cover standard/variable income, multiple debts and 6/36-month boundaries (48 monthly income observations) | Tester regression execution and acceptance |
| KAN-222 | In Progress | OCR/CSV ingestion, normalized values, page-scoped payroll candidates, idempotent processing, monthly observed ledger and review freshness checks | PostgreSQL 16/Flyway rehearsal, ClamAV, Backend/Camunda/Engine integration and approved bank samples |
| KAN-211 | In Progress (Highest) | Reference input pack, explicit edge-case validator, result comparator and handoff instructions | Independent expected results and cross-engine comparison |
| KAN-155 | In Review | Six generic document profiles and 22 provisional OCR fields | Six approved bank layouts, final SRS field dictionary/requiredness and labeled documents |
| KAN-154 | In Review | Generic document-family classifier and Source Inventory bootstrap | Approved bank source inventory, supported formats and calibrated thresholds |
| KAN-120 | In Progress (High) | OCR fields retain source page and bounding-box/line anchors; schema and mappings remain versioned | Final approved field mapping and representative labeled bank statements/payslips |

## 3. Additional V26 fixes

- **CSV integrity:** missing/invalid transaction dates remain NULL with a data-quality issue instead of aborting the whole import; blank rows are skipped; duplicate/blank headers are rejected; extra/short rows are flagged; conflicting Credit+Debit values and sign conflicts are not silently assigned to a direction.
- **Money/date normalization:** VND/decimal parsing rejects malformed, non-finite, excessive-scale and `NUMERIC(24,6)` overflow values. Date parsing accepts only explicitly supported unambiguous forms.
- **Observed ledger freshness:** monthly ledger rows now store `observed_updated_at` and a SHA-256 of the exact contributing transaction set. A source-set change invalidates Maker review even when the sum is unchanged. Removed/reclassified sources clear stale observations to NULL; reviewer-owned accepted/excluded values are preserved.
- **Duplicate decision correctness:** `CONFIRMED_DUPLICATE` now requires the Maker to identify exactly one row in the candidate pair and cite both source documents. Only that row is excluded from observed totals; a later `NOT_DUPLICATE` / `NEEDS_MORE_EVIDENCE` restores its prior review state. The row exclusion and ledger rebuild occur in one database transaction; candidate and source rows are locked to serialize concurrent decisions. Legacy confirmations without a selected row are blocked for re-review.
- **Duplicate candidate topology:** CSV import preserves the classifier's semantic category (such as `salary_candidate`) and records duplicate status separately. Repeated rows in one file now form a deterministic candidate chain around the first active source row instead of an all-to-all pair explosion; already-excluded rows are not used as new match anchors.
- **Legacy backfill:** `scripts/rebuild_observed_income_ledgers.py` checks that V26 is applied and defaults to rollback-only dry-run. Use `--apply` only after backup and while DATA-AI write workers are paused. Existing Maker confirmations must be renewed for rebuilt source snapshots.
- **Payroll match:** explicit net salary `0` is treated as observed zero and is not replaced by gross salary.
- **PDF processing efficiency:** page text is grouped in one pass instead of rescanning every OCR word for each page.
- **Reference fixtures:** expense/liability inputs now explicitly distinguish `NONE` from `HAS_ITEMS`; validator checks declarations, numeric precision and non-empty expected DATA-AI flags.
- **KAN-321 comparator:** rejects duplicate/blank headers, malformed row lengths and output paths that would overwrite reference/actual source files.
- **Financial handoff contract:** the emitted bundle advances additively to `DATA_AI_FINANCIAL_INPUT_V1_1`; V1 remains preserved, while the V1.1 JSON schema declares ledger freshness fields and the Maker-selected duplicate transaction. Backend/Engine must accept V1.1 before integration rollout.

## 4. FixDatabase disposition through V26

V20 fixes the V18 RBAC seed collision, frozen-input guards and document INSERT scan state. V21 changes case-root delete cascades to RESTRICT. V22 pins trigger function `search_path`. V23 removes three redundant indexes. V24 adds transaction page lineage, date/money alignment and payroll page-scoped idempotency. V25 removes the remaining duplicate income-ledger index. V26 binds observed ledger snapshots to a source hash and timestamp.

V1–V25 remain unchanged. **V17's historical append-only backfill caveat is not automatically fixed by a later migration**: an existing database with qualifying legacy rows may fail V17 because the V8 append-only trigger blocks the UPDATE. A DBA recovery runbook and idempotent trigger-restore SQL are now included in `docs/V17_MIGRATION_PREFLIGHT.md` and `db/operations/restore_document_security_append_only.sql`; use them only in a backed-up maintenance window. V26 also records the exact transaction selected by a Maker for duplicate exclusion, retains the prior row status for reversals, and adds a same-case FK to the selected transaction.

The `KAN-239`/Backend alignment items were checked against this DATA-AI repository: `Case.external_case_id` is already `VARCHAR(100) UNIQUE` from V1, and V23 removes the redundant standalone index. `external_transaction_id` and `workflow_instance_key` are not DATA-AI-owned columns in this source package, so they were not added without the Backend contract/migrations. The project can keep one shared PostgreSQL database while retaining DATA_AI and Backend/Financial Engine ownership boundaries; Financial Engine calculation tables are not duplicated into the DATA_AI schema. B_h, expense allocation ratio and debt-before-disbursement semantics remain unimplemented until Backend/Engine approves field meaning, source, unit and ownership.

## 5. Verification

- `python -m compileall -q app tests scripts` — passed.
- `pytest -q` — **330 passed**.
- `python scripts/validate_sprint3_dataset.py` — **VALID**, 8 cases, 48 monthly observations, 8 scenarios.
- PostgreSQL dialect ORM DDL compilation and migration contract tests pass within the suite.
- No live PostgreSQL 16 server, Docker or Flyway CLI is available in the authoring runtime. V1–V26 have **not** been executed against a real PostgreSQL instance. Do not treat static tests as a successful Flyway rehearsal.

## 6. Completion estimate and remaining gates

**DATA-AI-owned code and test artefacts: approximately 92–94% complete.** The remaining percentage is principally bank-approved schema/layout mapping, independent labeled OCR validation, real PostgreSQL/Flyway execution and integrated service evidence. This is a code-scope estimate, not a Jira status change or production certification.

**Cross-service / acceptance readiness: approximately 78–82%.** This remains lower because KAN-321 needs the independently approved Engine result sheet, KAN-322 needs Tester acceptance, KAN-222 needs real infrastructure and service integration, and KAN-120/154/155 need approved bank layouts and labeled samples.

Before production or moving the focus fully to AI:

1. Apply V1–V26 using Flyway on a backed-up PostgreSQL 16 clone; inspect `docs/V17_MIGRATION_PREFLIGHT.md` before migrating any database where V17 is pending.
2. Run `python scripts/rebuild_observed_income_ledgers.py` (dry-run), review the scope, then `--apply` during a controlled maintenance window; repeat Maker review for any source-backed monthly ledger.
3. Run the 8-case pack against the actual integration build and capture Tester evidence.
4. Obtain the official bank CSV/PDF layouts and labeled OCR sample set; finalize KAN-120/154/155 mappings and thresholds.
5. Obtain approved Engine reference values/tolerances and run KAN-321 comparison against actual results.

Until those gates pass, this is a substantially hardened DATA-AI codebase, not a production-certified banking pipeline.

## 7. V26.1 final DATA close-out

The following source-only hardening was added after the V26 handoff; no existing Flyway migration was edited and no schema migration is required:

- **Concurrent upload limits:** `save_upload` now locks the parent case row before duplicate checks and per-case document-count checks, so simultaneous uploads cannot both pass a stale count and exceed the case cap.
- **Concurrent ledger rebuilds:** monthly observed-income ledger rebuilds lock the case row before reading transactions and writing snapshots, serializing rebuilds initiated by document processing or Maker duplicate decisions.
- **Payroll OCR ambiguity on legacy data:** readiness now checks all existing, page-anchored OCR values for the five payroll fields. Conflicting values on the same document/page/field create a `PAYROLL_SOURCE_FIELDS_AMBIGUOUS` blocker even when the document's old pipeline result is cached. Identical repeated values do not create a false blocker.
- **CSV reprocessing across parser versions:** identical source rows are reused, not reinserted. Changed parser output does not silently mutate historical or Maker-reviewed transactions; it emits a high-severity quality issue. Previously stored rows missing from a later parse are preserved and flagged.
- **Export safety:** untrusted text emitted to workflow evidence CSV is escaped against spreadsheet formula injection. XLSX export already applies the same protection through `_safe_cell`.

Verification after V26.1 additions:

- `python -m pytest -q` — **338 passed**.
- Targeted data/OCR hardening tests — **48 passed**.
- `python -m compileall -q app tests scripts` — passed.
- `python scripts/validate_sprint3_dataset.py` — VALID (8 cases, 48 monthly observations, 8 scenarios).

These changes are application-code hardening only. The external gates in Section 6 remain: real PostgreSQL 16/Flyway rehearsal, ClamAV integration, approved bank OCR samples/mappings, independent Financial Engine reference comparison and Tester acceptance. No production/DB execution is claimed.
