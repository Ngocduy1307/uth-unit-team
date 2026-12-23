# KAN DATA-AI work items: implementation and acceptance status

This document describes the implementation in this repository after the DATA-AI pipeline enhancement. Status is based on code in this repository, not Jira workflow status.

## Implemented in this repository

- Generic document-family suggestions for bank statements, payslips, employment certificates, identity documents and loan documents. Results are suggestions, not authenticity checks. V9.3.1 adds six generic profile entries; none is represented as bank-approved.
- Provisional label-based field extraction for a configurable set of 22 provisional fields (20 original fields plus two payroll-period date anchors). V9.3.1 adds confidence basis, syntactic validation, explicit `SUGGEST`/`ABSTAIN`, abstain reasons and extraction-rule version. Values retain page number and source bounding boxes where available.
- Generic CSV intake with header aliases, strict date/amount normalization, row-level source anchors, missing/invalid value findings and duplicate-transaction candidates. Blank/duplicate headers, ragged rows, contradictory credit/debit values and sign conflicts are explicitly rejected or flagged.
- Source Inventory records for generic OCR and generic CSV adapters. These are created with `PENDING_APPROVAL`, not falsely marked bank-approved.
- Data Quality Issue records for unknown document family, empty OCR, low OCR confidence, no extracted labeled fields, missing CSV columns, invalid transaction date/amount and duplicate candidates.
- Idempotent document pipeline run tracking using document ID, SHA-256 and pipeline version.
- Observed monthly salary-candidate ledger aggregation. `accepted_amount` is never populated by the pipeline; V26 records the source-set SHA-256 and invalidates stale Maker review when source rows change, even if the monthly total stays the same.
- Maker-controlled duplicate resolution: the reviewer selects the exact source transaction to exclude, both source documents are required, previous row status is retained for reversal, and the observed ledger is rebuilt in the same transaction. CSV classification is kept separate from duplicate-candidate state; repeated matches use a deterministic canonical active row.
- Exact-amount payroll-to-credit match suggestions within a five-day payment-date window. Suggestions remain `SUGGESTED` and are never accepted automatically.
- Read APIs for case quality issues, pipeline runs, Source Inventory and field mapping registry.

## Work-item traceability

| Jira | Implemented | Remaining acceptance conditions |
|---|---|---|
| KAN-157 | API visibility for quality and pipeline workbench data | Actual staff-facing UI and end-to-end user acceptance must be delivered by the frontend/Backend workstream |
| KAN-156 | Provisional field extraction, source anchors, validation and abstention decision | Confirm final extraction schema, calibrate against labeled documents and integrate human review workflow |
| KAN-155 | Generic classification, six provisional generic profile entries and a versioned 22-field candidate catalogue (20 original fields plus two payroll-period date anchors) | Six official bank layouts, exact final SRS field definitions and requiredness require PO/bank sign-off and labeled samples |
| KAN-154 | Generic document-family classification and Source Inventory bootstrap | Approved source inventory and production classifier thresholds require bank samples/sign-off |
| KAN-120 | OCR token storage, field suggestions and source anchors | Final mapping to approved field dictionary remains pending |
| KAN-109 | Row/document-level quality findings and duplicate transaction candidates | Fuzzy duplicate review policy, resolution workflow and calibrated quality thresholds remain |
| KAN-95 | Observed monthly salary-candidate totals and match suggestions | No accepted income, expense/debt consolidation, DSR or policy calculation is implemented by design |
| KAN-94 | Versioned, idempotent processing run and evidence/source metadata | Immutable object storage, full evidence review workflow and operational monitoring remain |
| KAN-93 | Existing dictionary/catalog plus source/mapping registry read APIs | Final approved data dictionary, populated mappings and full lineage UI remain |
| KAN-92 | Generic source types and transaction field extraction | Two official bank CSV schemas and source-specific mappings require bank sign-off |
| KAN-73 | Same shared pipeline foundation as KAN-94 | Confirm with project owner whether this is a duplicate/parent task or a distinct deliverable |



## Sprint 3 work-item traceability (Jira screenshot supplied 2026-12-18)

| Jira | Board state in supplied screenshot | Repository contribution | Acceptance still needed |
|---|---|---|---|
| KAN-322 | To Do | Synthetic Sprint 3 pack and Tester handoff instructions created | Tester execution, defect log and acceptance |
| KAN-321 | To Do | Strict reference-vs-actual comparator and templates created; malformed rows, duplicate headers/keys and non-finite values are rejected | Independently approved result sheet, tolerances and actual Engine output |
| KAN-320 | Done | Transaction `source_row` and `source_page` exposed in schema, provenance, API/handoff and export | Verify PDF statement parser populates page anchors on real approved layouts |
| KAN-319 | In Progress | Zero-income, missing-month and low-expense edge cases included; expense/liability declarations explicitly distinguish `NONE` from `HAS_ITEMS` | Tester and policy-owner acceptance; no imputation/floor calculation in DATA-AI |
| KAN-318 | In Progress | Eight synthetic scenarios cover standard/variable income, multiple debts and 6/36-month boundaries | Tester regression run and acceptance |
| KAN-222 | In Progress | OCR/extraction, hardened CSV normalization, source-hash-bound observed ledger, explicit duplicate-row exclusion/reversal, canonical duplicate candidate grouping, stale-review guard, page-scoped payroll idempotency and regression tests | PostgreSQL/Flyway rehearsal plus ClamAV, Backend/Camunda/Engine and bank-layout end-to-end verification |
| KAN-211 | In Progress (Highest) | Reference input pack, edge-case validator and comparison tool available | Approved independent expected outputs and integration comparison |

V26 adds `observed_updated_at`, `observed_source_hash` and the Maker-selected duplicate transaction reference. The immutable V1 Financial Engine input schema is preserved; the current emitted bundle is explicitly versioned as `DATA_AI_FINANCIAL_INPUT_V1_1` and requires Backend/Engine acceptance before rollout. Run `scripts/rebuild_observed_income_ledgers.py` after V26 (dry-run first, then `--apply` in a controlled window) to refresh legacy source fingerprints and require renewed Maker review. Automated regression is 330 passing tests and the eight-case, 48-observation Sprint 3 fixture validates. The current OCR registry exposes 22 provisional field candidates, not an approved bank schema. KAN-154/155 remain dependent on bank source/layout sign-off; KAN-120 still needs the final approved mapping. The historical V17/V8 append-only migration conflict remains an explicit DBA recovery gate; see `docs/V17_MIGRATION_PREFLIGHT.md`. DATA-AI `external_case_id` is already `VARCHAR(100) UNIQUE`; Backend-owned `external_transaction_id` and `workflow_instance_key` remain with the Backend schema/contract, not added here without a versioned agreement. See `docs/SPRINT3_TEST_HANDOFF.md` for execution steps and `docs/SPRINT3_REVIEW_AND_FIX_REPORT.md` for the source review disposition.

## Explicit non-goals and production blockers

- This pipeline does not authenticate a document, verify account ownership, approve a loan, decide eligible income, calculate DSR, consolidate debt or produce policy labels.
- The 22 provisional extraction fields and generic document families are provisional heuristics. They are not represented as the six approved bank layouts.
- Generic CSV aliases are a demo adapter, not either of the two approved bank CSV schemas.
- Malware scanning, process sandboxing, encrypted object storage, retention/deletion policy, backup, tenant isolation and production RBAC are not implemented here. Do not process real customer evidence in production until these controls are provided and tested by the owning platform/security workstreams.
- OCR/extraction accuracy and classifier performance have not been measured against an independent labeled dataset.
- All extracted values and transaction categories require authorized review. `is_income_eligible` remains false.

## API additions

- `GET /api/v1/cases/{case_id}/quality-issues`
- `GET /api/v1/cases/{case_id}/pipeline-runs`
- `GET /api/v1/admin/source-inventory`
- `GET /api/v1/admin/field-mappings`

All routes use the existing internal service-token dependency. Production deployment must additionally enforce network isolation, authentication, authorization and tenant scoping in the Backend/platform layer.


## Week 9 / Jira close-out additions (V27, 24 December 2026)

The current handoff includes `docs/WEEK9_JIRA_DATA_AI_CLOSEOUT_V27.md`, which maps the supplied KAN-469, KAN-468, KAN-467, KAN-466, KAN-437, KAN-423, KAN-422, KAN-420, KAN-419, KAN-385 and KAN-120 board snapshot to current source evidence and outstanding acceptance gates. V27 adds observed source-format telemetry and append-only Maker correction history.

- `POST/GET /api/v1/cases/{case_id}/fields/{field_id}/corrections` stores and retrieves Maker before/after values, reason, actor, time and hashes. OCR raw observations are not overwritten; dependent payroll evidence is reset for review and its match suggestions are rescored without automatic confirmation.
- `GET /api/v1/cases/{case_id}/shadow-quality` reports source-format/document-family counts, processing statuses, field-level suggestion/abstention/uncalibrated signals, token-confidence signals, correction burden and payroll-link states. It explicitly does not present engine confidence as measured accuracy.
- `scripts/evaluate_shadow_ocr.py` consumes independently adjudicated labels and reports document macro-F1, field exact accuracy/coverage, payroll-match precision/recall, per-field/per-format results, plus the required 200 + 200 case split. `scripts/evaluate_shadow_throughput.py` checks the Week 9 50-dossier (10 pages/300 rows each) five-minute and 60-minute thresholds. Templates are in `templates/`.
- Export can package source originals after rechecking SHA-256 and includes `source_lineage.json`, correction history and package-file hashes.
- The correction migration is additive V27 in the existing PostgreSQL schema. No second database was introduced and no `.env` was changed.

Regression on the authoring runtime: **360 passed**. Native PDF text extraction and scanned-PDF Tesseract OCR were both smoke-tested on generated one-page samples; both returned source anchors, and the scanned PDF was classified `PDF_SCANNED`. These are parser smoke tests, not bank-layout acceptance.

Still open: no independently labeled 400-case corpus or 50-case timing dataset was supplied; six bank layouts/two CSV schemas and the final 20-field mapping are not signed; PostgreSQL V27/Flyway triggers were not run against a live server; Camunda BPMN/DMN deployment was not present in the archive. Do not mark the corresponding Jira acceptance as complete until those artifacts are attached.
