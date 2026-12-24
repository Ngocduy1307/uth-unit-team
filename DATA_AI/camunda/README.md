# Camunda 8 integration candidate — M AI 04 / CAM 01–07
`week9_shadow.bpmn` and `week9_readiness.dmn` are executable-model candidates, generated from the supplied workflow, not deployed/validated on the nominated Camunda cluster. No G4 path is enabled. The approved Camunda owner must validate with Modeler/runtime and add BPMN DI layout/forms/task assignment/SSO, confirm supported API/edition and coordinate licensing. No Camunda worker calls have been executed here.

Only opaque case ID, version ID, fixed enumerated status/route and approved timer duration may go into workflow variables; do not copy documents, names, amounts, raw JSON or reasons. `app/main.py` already supplies signed-assertion inbox/outbox, idempotency and domain task-gate APIs. A worker must fetch its job by case ID, invoke the authorized service, re-read domain result before completing; do not accept a user-supplied `status` as authority. Store operation key and outcome durably, use bounded retries/backoff and incident reconciliation. The existing DATA-AI/Backend database remains the domain store. Camunda's internal runtime storage is not a second customer/affordability database.

| Worker job type | Actual domain boundary / owner |
|---|---|
| unit-intake-scope | Backend intake + case scope/consent-attestations; both must pass |
| unit-scan-extract | DOCUMENT_SCANNER scan then process endpoints; HOLD on unsafe evidence |
| unit-readiness | GET case data-readiness; convert route hint to fixed enum; no financial result |
| unit-evidence-request / unit-expire / unit-reopen-evidence | Backend + evidence requests, inbox expiry, resubmissions and reopen APIs |
| unit-financial-engine | Backend requests immutable financial input bundle, attests approved schedule, sends exact receipt output |
| unit-explanation | GET business-engine-receipts/{receipt_id}/explanation |
| unit-freeze / unit-checker-state / unit-reopen-review | Domain Maker freeze, independent Checker review, reopen; human completion must be authorized through Backend, not auto-granted from engine |
| unit-override-state | Named authority + applied override receipt; reject if not exact version |
| unit-export-shadow | Existing workflow export package with G3-only release control; validate receipt/output hash and snapshot |
 
EvidenceWait duration must come from approved deadline policy, not arbitrary user input. Runtime tests CAT 01–06, actual workers and BPMN task-to-API integration are BE/Camunda joint acceptance tasks. The candidate model intentionally holds on unmapped states. No credit approvals/rejections are produced.
