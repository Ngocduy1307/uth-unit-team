# DATA-AI Week 9 and Jira close-out review (V27)

**Review basis:** current DATA_AI source archive, supplied Jira board snapshot, `Nội dung cuộc họp tuần 9.docx` (meeting 22/12/2026), `UNIT_Vietnam_Income_and_Affordability_Analysis_Assistant_RFP.pdf`, and `Workflow(1).drawio`.

**Scope guard:** DATA-AI remains an evidence, OCR, classification, normalization, provenance and review-support service. It does not approve/reject credit, decide eligible income, calculate DSR or replace the Financial Engine. Existing shared PostgreSQL database/schema and Flyway remain the only data-store/migration path. No second Backend/Affordability database was added, and no existing `.env` was replaced.

## 1. Jira status against this source tree

| Jira | Board status in supplied image | V27 source result | Remaining acceptance / dependency |
|---|---|---|---|
| KAN-469 | To Do | **Implemented in source, requires real Shadow verification.** Low-confidence and uncalibrated OCR fields generate Maker-facing quality findings with field/page/bounding-box/source-line references. No raw value is copied into the ordinary issue details. | Check warnings against real faint scans and determine an approved threshold after labels. OCR engine confidence is not calibrated probability. |
| KAN-468 | To Do | **Implemented at observed-format level.** Documents persist `source_format` (`PDF_DIGITAL`, `PDF_SCANNED`, `PDF_MIXED`, `IMAGE_SCANNED`, `CSV`, `UNKNOWN`); Shadow endpoint groups OCR field and token signals by format. | This does not yet distinguish every bank layout or prove blur quality. Six approved layouts and bank-specific CSV schemas still need signed samples and mappings. |
| KAN-467 | To Do | **Implemented.** Maker correction API stores original and corrected raw/normalized values, hashes, actor, time and mandatory reason in an append-only table. OCR `raw_value` remains the original OCR result. Corrections invalidate payroll evidence review and refresh dependent match suggestions. | Frontend needs to display old/new values and reason/history. Tester must exercise same-field repeat correction, frozen case denial and downstream re-review. |
| KAN-466 | To Do | **Implemented monitoring foundation.** Shadow endpoint reports field counts/abstentions/low-confidence/uncalibrated/manual corrections by field and source format, payroll match states, and correction burden. Separate evaluator calculates metrics from independent labels. | Actual 20-field and payroll-link accuracy/precision/recall cannot be reported until the independent 400-case corpus is labeled and run. |
| KAN-437 | Idea | **Implemented monitoring foundation.** The pipeline persists extraction and token-quality findings; `/shadow-quality` aggregates results, and pipeline runs retain processing summaries. | Execute on Shadow data and have Tester validate issue triage and non-disclosure in ordinary logs. |
| KAN-423 | Done | Existing OCR/Data Processing package and controlled import workflow remain in place; V27 extends their monitoring and export lineage without replacing the pipeline. | Board Done is not a deployed Shadow acceptance. Runtime, scanner, storage and Camunda integration still need staging verification. |
| KAN-422 | Done | Added reproducible independent-label evaluator for document macro-F1, field exact accuracy/coverage, matching precision/recall, field/source-format cuts and 200/200 case split. | No independent labels were included in the supplied source. No measured G2 result is claimed from unit tests. |
| KAN-420 | Done | Preserves Vietnamese Unicode and leading zeros in identifiers; date-only output is aligned to `Asia/Ho_Chi_Minh`; exact Decimal remains the calculation type. | Confirm with representative bank source samples and round-trip Excel/CSV/JSON from the actual FE contract. |
| KAN-419 | Done | Existing normalized JSON/CSV/source anchors and confidence remain; export now verifies and embeds original files plus `source_lineage.json` and package SHA-256 manifest when the package route supplies originals. | Run reconstruction/export against actual PostgreSQL documents and compare every original hash and anchor. |
| KAN-385 | To Do | **Implemented substantially in source.** Export manifest now includes package hashes, source-file inventory, original files and correction/source-lineage history. | Full independent reconstruction, role-based export checks, large-file behavior and retention permissions require staging tests. |
| KAN-120 | In Progress | **Partially implemented.** Catalog has 20 critical-field candidates plus two payroll-period anchors; field mapping, normalization, abstention and source anchors exist. | Not complete until PO/bank signs the final 20 field definitions, requiredness, six printed layouts, two CSV schemas and their mappings. Current 22 labels remain provisional. |

## 2. Week 9 requirements translated to implementation

| Meeting requirement | Current implementation in V27 | Status |
|---|---|---|
| Twenty important information fields + source anchors | `app/document_intelligence.py` exposes 20 critical candidates and two pay-period anchor fields. OCR output retains raw, normalized, confidence basis, decision, abstain reason, page, bounding box, coordinate space, method, rule version and source line. | Code foundation done; PO/bank field contract pending. |
| Seven incoming credit types | `app/classifier.py` suggests `salary_candidate`, `variable_pay`, `reimbursement`, `transfer`, `borrowing`, `reversal`, `unknown`; all categories leave `is_income_eligible=False`. Non-credit rows are marked separately. | Implemented; real labels required to measure quality. |
| Vietnamese, leading zeros, Vietnam date, precise VND | NFKC/whitespace normalization preserves Vietnamese accents; account/identity identifiers retain leading zeros; offset-aware dates convert before deriving Vietnam date; financial parsing/aggregation uses Decimal. | Implemented in code/tests; validate against actual bank formats. |
| Missing salary months stay unknown; period differs from pay date | Existing monthly observed ledger does not impute missing months; payroll evidence stores `payment_date`, `pay_period_start`, `pay_period_end` separately. | Implemented in current source; bank Maker review still required. |
| Duplicate uploads/earning links | File hash and per-document pipeline version idempotency; transactions use source-row identity; payroll extraction uses stable output keys; earning links are candidates and not auto-confirmed. | Implemented; run PostgreSQL race/retry tests before release. |
| Immutable originals and correction audit | Original storage object and document hash remain; export rehashes file bytes; V27 `ocr_field_corrections` is append-only and case/document/field constrained. | Implemented in code/migration; PostgreSQL trigger execution pending. |
| Maker edits preserve before/after/reason | Maker correction endpoint, restricted history endpoint, immutable old/new record; normal logs contain identifiers/hashes rather than values/reason. | Implemented; FE and Tester integration pending. |
| Camunda sensitive-data minimization | Correction outbox carries reason code and opaque references/hash only; raw/corrected values remain in domain DB. | Source-level check; no Camunda deployment/runtime is included in this archive. |
| 400 independent cases / quality thresholds | `scripts/evaluate_shadow_ocr.py` reports macro-F1, exact field accuracy and coverage, match precision and recall, by source and field; enforces case-class split counts. | Evaluator implemented; corpus not supplied, therefore metrics are **NOT_EVALUABLE**. |
| 50 dossier throughput benchmark | `scripts/evaluate_shadow_throughput.py` validates exactly 50 dossiers with 10 readable pages and 300 structured rows each; computes 95%-within-5-minute and all-within-60-minute gates. | Evaluator/template implemented; no runtime timing results supplied. |

## 3. Current data and AI position

### Data

The source already contains a broad PostgreSQL/Flyway data foundation through V26. This handoff adds V27 for observed source format and Maker OCR correction history. There remains one PostgreSQL database/schema; no split database was introduced. Core intake, source hashes, lineage, transaction rows, payroll evidence, six-month observed salary ledger, review state and export provenance are represented.

What remains outside code-only completion: actual PostgreSQL 16 migration/rehearsal; proof against the bank-approved file schemas; independent 400-case labels; 50-case throughput timings; FE correction/history integration; and deployment controls such as approved storage encryption, malware scanning, retention and access review. Therefore this is not yet safe to call a live-bank DATA acceptance.

### AI / OCR

The working AI scope is document-family suggestion, OCR, field candidates, source-linked values, transaction category suggestions, payroll-to-credit match candidates and explicit abstention. These are suggestion-only. The 20 critical fields and two period anchors are still provisional; six profiles are generic placeholders, not signed bank layouts. Confidence signals are explicitly uncalibrated. No model is trained from Maker corrections; correction rows are DB-constrained `training_eligible = FALSE`.

**Two RFP AI work packages are not yet end-to-end complete:** M AI 03 needs a versioned Financial Engine response contract containing the actual month-by-month calculation outputs, policy indicators, exclusions and evidence references. The current DATA-AI receipt stores the calculation references and output hash, not the monthly result values, so it must not fabricate a narrative from a hash. M AI 04 has DATA-AI outbox/inbox and task-gating APIs, but this archive contains no executable BPMN/DMN definitions or deployed Camunda 8 runtime. The supplied draw.io describes the flow; it is not itself an executable process model.

The RFP says a generative model is not mandatory and deterministic templates plus cited calculations can satisfy the core explanation package. Predictive default/income/fraud models are separately priced options. Accordingly, do not spend resources training an LLM for the core scope; finish the approved extraction mappings, independent measurement, exact-output explanation contract and Camunda runtime first.

## 4. Files changed in this V27 handoff

- `db/migration/V27__shadow_quality_and_ocr_corrections.sql`
- `app/models.py`, `app/main.py`, `app/service.py`, `app/document_intelligence.py`, `app/classifier.py`, `app/normalizer.py`, `app/workflow_integration.py`, `app/governance.py`, `app/config.py`, `app/schemas.py`
- `scripts/evaluate_shadow_ocr.py`, `scripts/evaluate_shadow_throughput.py`
- `templates/shadow_gold_labels_template.csv`, `templates/shadow_batch_timing_template.csv`
- `tests/test_shadow_quality_v27.py` and Flyway target contract tests
- `contracts/data-ai-openapi.json`
- `.env.example`, `docker-compose.yml`, `README.md`, `docs/FLYWAY_POSTGRESQL.md`

No project `.env` file was present in the archive; none was created or overwritten. `.env.example` is only a template.

## 5. Verification performed

- `python -m compileall -q app scripts tests`
- `python -m pytest -q`
- Result: **360 passed**.
- OpenAPI JSON regenerated from the current FastAPI application: 68 paths.
- Archive/static checks confirm V27 is additive and references the existing `data_ai` schema.
- Actual one-page OCR smoke tests used Tesseract `vie+eng`: both a native PDF and an image-only scanned PDF produced four field candidates (`employee_name`, `employer_name`, `net_salary`, `payment_date`) with valid normalized values and page/bounding-box anchors. The image-only PDF was tagged `PDF_SCANNED`.

**Not performed / not claimed:** No PostgreSQL server, `psql`, Flyway CLI or Docker runtime was available in the authoring environment. V1–V27 has not been executed against a live PostgreSQL 16 server. No Camunda BPMN/DMN deployment artifacts/runtime were found in this source archive. The supplied draw.io is a design diagram, not executable Camunda proof. OCR accuracy, 400-case thresholds, 50-case throughput, 30-day G3 Shadow, 10-business-day independent review and G4 release are not claimed as achieved.

## 6. Required next execution sequence

1. Back up a restored PostgreSQL 16 test DB; run the documented V17 append-only migration preflight; then `flyway validate` and `flyway migrate` to V27. Verify V27 constraints/triggers and repeat-write behavior.
2. Connect the FE correction controls to `POST/GET /api/v1/cases/{case_id}/fields/{field_id}/corrections` and show old/new/source anchor/reason/history. Ensure Maker-only write and Maker/Checker read gates work through Backend auth.
3. Obtain PO/bank-approved 20 critical field definitions, the two pay-period anchors, six layouts and two CSV schemas. Replace generic mapping only after versioned approval and samples.
4. Label the disjoint 400-case set independently before model output is exposed, fill `templates/shadow_gold_labels_template.csv`, and run `python scripts/evaluate_shadow_ocr.py <labels.csv> --output <metrics.json>`.
5. Run the 50-dossier benchmark, populate `templates/shadow_batch_timing_template.csv`, and run `python scripts/evaluate_shadow_throughput.py <timings.csv> --output <timing.json>`.
6. Deploy/verify the approved Camunda 8 BPMN/DMN runtime, worker idempotency, secret and PII boundaries, backup/replay, scanner, retention and staff Maker/Checker flows. Only then start supervised G3 Shadow.

Do not mark the quality Jira tasks Done solely because code and unit tests exist. Close them when the corresponding real-data metric or staging evidence is attached.
