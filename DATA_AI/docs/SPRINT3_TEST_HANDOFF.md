# DATA-AI Sprint 3 test handoff

## Package contents

- `sample_data/sprint3/reference_cases.json`: 8 synthetic cases, 6 monthly observations per case (48 records total), VND, terms from 6 to 36 months.
- `sample_data/sprint3/reference_results_template.csv`: template for independently approved reference outputs. It intentionally contains headers only.
- `sample_data/sprint3/actual_results_template.csv`: template for outputs produced by the target calculation service. It intentionally contains headers only.
- `scripts/validate_sprint3_dataset.py`: validates scenario coverage, unique case IDs, consecutive six-month periods, `NUMERIC(24,6)` bounds, explicit missing months, source-page anchors and explicit `NONE`/`HAS_ITEMS` declarations for expenses/liabilities.
- `scripts/compare_calculation_results.py`: compares reference and actual result CSVs using an explicit tolerance per metric; rejects duplicate headers/keys, malformed rows, non-finite values and empty templates. It does not calculate lending values or create reference values.

## Included scenarios

| Case | Scenario | Test purpose |
|---|---|---|
| S3-001 | STANDARD_PROFILE | Complete and stable six-month evidence |
| S3-002 | VARIABLE_INCOME | Uneven observed monthly income |
| S3-003 | ZERO_INCOME | Preserve observed zero; do not impute income |
| S3-004 | MISSING_SALARY_MONTH | Preserve missing month as `null`; do not infer zero/average |
| S3-005 | EXPENSE_BELOW_POLICY_FLOOR_REVIEW | Pass low declared expense to external policy review; DATA-AI does not apply a floor |
| S3-006 | MULTIPLE_DEBTS | Multiple customer-declared liabilities |
| S3-007 | MINIMUM_TERM_BOUNDARY | 6-month requested term boundary |
| S3-008 | MAXIMUM_TERM_BOUNDARY | 36-month requested term boundary |

All data is invented and marked `SYNTHETIC_ONLY`. Do not use it as real customer evidence or as an independently approved bank test oracle.

## Run

From the project root:

```bash
python scripts/validate_sprint3_dataset.py
pytest -q tests/test_sprint3_data_and_comparison.py tests/test_payroll_multi_period_pdf.py tests/test_v24_source_lineage_and_types.py tests/test_v25_index_cleanup.py
```

After the Business/Financial Engine owner supplies the approved reference spreadsheet, map only its approved output columns to `reference_results_template.csv`. Export target calculation outputs to `actual_results_template.csv` with matching `case_id` and `metric` keys. Keep metric names and units identical. Then run:

```bash
python scripts/compare_calculation_results.py \
  --reference path/to/reference_results.csv \
  --actual path/to/actual_results.csv \
  --output artifacts/sprint3_comparison.csv
```

Exit code is zero only when every metric has a matching reference and actual value and every numeric difference is within the reference tolerance. Empty/header-only files are rejected. The comparison output records `PASS`, `FAIL`, `MISSING_REFERENCE` or `MISSING_ACTUAL` per metric.

## Ownership and close conditions

- DATA-AI supplies evidence/field candidates, source anchors, normalized rows, data-quality signals and reproducible sample inputs.
- Hoài Quốc / Business or Financial Engine owner supplies the independent reference outputs and metric tolerances for KAN-321.
- Tester runs the sample pack against the agreed integration build and records actual outputs, defects and regression evidence for KAN-322.
- Backend/Camunda/Business Engine retain authoritative authentication, workflow routing and all I/E/D, schedule, DSR, stress and policy calculations.

The sample pack and comparator are ready for technical handoff, but KAN-321 cannot be closed from this repository alone: the independently approved spreadsheet/results have not been supplied. KAN-322 also needs Tester execution and acceptance. KAN-222 still requires a real PostgreSQL/Flyway rehearsal, ClamAV and Backend/Camunda/Engine integration, plus approved bank samples. The current generic OCR profiles and 22 candidate fields (the original 20 plus two payroll-period anchors) remain pending bank/PO sign-off.

V26 also binds each observed income-ledger month to `observed_updated_at` and `observed_source_hash`. After applying V26, run `python scripts/rebuild_observed_income_ledgers.py` first without options to inspect the dry-run. Only after backup and pausing DATA-AI writers should the DBA/operator run it with `--apply`. This will refresh source hashes and invalidate legacy Maker confirmations; those months must be reviewed again before handoff.

For duplicate candidates, the Maker must send `duplicate_transaction_id` only with `decision_code=CONFIRMED_DUPLICATE`, selecting exactly one transaction from the pair, and include both source document IDs in `evidence_refs`. The selected transaction is excluded from observed monthly income. `NOT_DUPLICATE` or `NEEDS_MORE_EVIDENCE` restores any row previously excluded by that same candidate. Repeated exact rows are represented as a deterministic candidate chain, not all-to-all pairs. Old confirmed decisions without a selected transaction remain blocked until reviewed again.

## V26.1 additional regression coverage

The final DATA close-out adds tests for concurrent case-level write locking, idempotent CSV reprocessing across parser versions, preservation/flagging of parser-output changes, legacy payroll OCR ambiguity blocking at readiness, and spreadsheet-formula escaping in workflow evidence CSV. The complete regression command is:

```bash
python -m compileall -q app tests scripts
python -m pytest -q
python scripts/validate_sprint3_dataset.py
```

Expected current source result: **335 tests pass** and dataset validator reports **8 cases / 48 monthly observations / 8 scenarios**. This is application-level verification only; it does not replace PostgreSQL 16/Flyway deployment rehearsal or integration acceptance.
