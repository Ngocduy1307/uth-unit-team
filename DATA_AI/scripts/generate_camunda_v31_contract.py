"""Generate machine-readable contract and exact existing API references."""
from pathlib import Path
import json
from dataclasses import asdict
from camunda.v31_contract import JOBS, CONTRACT, PROCESS_ID, ENUMS, BOOLS, UUIDS, ERROR_BY_JOB, SCHEMA_VERSION
ROOT=Path(__file__).resolve().parents[1]
C="/api/v1/cases/{case_id}"
W="/api/v1/workflow"
API={
 "evidence.intake.createManifest":[f"GET {C}/evidence/provenance",f"POST {C}/scope-consent-attestations",f"POST {C}/documents"],
 "evidence.intake.safeValidate":[f"POST {C}/documents/{{document_id}}/security-scan",f"GET {C}/documents"],
 "evidence.intake.quarantineFile":[f"POST {C}/documents/{{document_id}}/security-scan"],
 "evidence.ai.classifyAndExtract":[f"POST {C}/documents/{{document_id}}/process",f"GET {C}/fields",f"GET {C}/transactions"],
 "domain.aggregate.income":[f"GET {C}/data-readiness",f"POST {C}/input-reviews",f"POST {C}/evidence/reconciliations"],
 "calc.aggregate.expenseBasis":[f"POST {C}/declarations/{{section_code}}/revisions",f"POST {C}/input-reviews"],
 "calc.aggregate.obligationRegister":[f"POST {C}/declarations/{{section_code}}/revisions",f"POST {C}/input-reviews"],
 "calc.schedule.validateProposal":[f"GET {C}/data-readiness",f"POST {C}/financial-input-bundles",f"POST {C}/proposed-schedule-references"],
 "calc.scenario.buildProvisional":[],
 "bank.request.evidence":[f"POST {C}/workflow/evidence-requests"],
 "evidence.intake.processResubmission":[f"POST {C}/workflow/evidence-requests/{{request_id}}/resubmit",f"POST {C}/documents/{{document_id}}/replace"],
 "domain.case.markExpired":[f"POST {W}/events"],
 "calc.affordability.residualAndRatio":[f"GET {C}/financial-input-bundles/{{bundle_id}}"],
 "calc.affordability.stressScenarios":[f"GET {C}/financial-input-bundles/{{bundle_id}}"],
 "calc.policy.evaluateThresholds":[f"POST {C}/business-engine-receipts"],
 "ops.incident.holdAndNotify":[f"POST {W}/events"],
 "calc.explanation.generateTemplate":[f"GET {C}/business-engine-receipts/{{receipt_id}}/explanation"],
 "domain.review.freezeAndCheckSegregation":[f"POST {C}/governance/freeze",f"GET {C}/governance/versions",f"POST {C}/governance/versions/{{version_id}}/override-requests"],
 "domain.export.analysisPackage":[f"POST {C}/workflow/export-packages"],
 "domain.review.supersedeAndReturn":[f"POST {C}/governance/versions/{{version_id}}/checker-review"],
 "domain.snapshot.reopenEvidenceChange":[f"POST {C}/workflow/reopen"],
 "domain.snapshot.reopenPolicyChange":[f"POST {C}/workflow/reopen"],
 "domain.snapshot.markPostExpired":[f"POST {W}/events"],
 "ops.case.stopAndInvalidate":[f"POST {W}/events"],
 "bank.handoff.manualProcess":[],
 "bank.handoff.outOfScope":[],
 "bank.notify.processingBlocked":[],
 "bank.notify.escalationSlaReminder":[],
 "bank.handoff.shadowComparison":[f"POST {C}/workflow/release-gates"],
 "bank.handoff.operationalCreditDecision":[f"POST {C}/workflow/release-gates"],
}
NOTES={
 "evidence.intake.createManifest":"Local signed readback: manifest already recorded by upload; scope/consent from authoritative attestation. Denied consent returns null manifest.",
 "evidence.intake.safeValidate":"Bridge executes scanner with DOCUMENT_SCANNER only, parser sandbox/allowlist and total dossier limits. intakeResultRef must equal input manifest UUID; domain verifies CLEAN byte-bound scan/hash before accepting. Rejected files/rows retained with reason.",
 "evidence.intake.quarantineFile":"Confirm existing quarantine; no deletion or parse. Domain confirms recorded QUARANTINED/INFECTED.",
 "evidence.ai.classifyAndExtract":"Bridge must persist extraction command by operation key, trigger process endpoint using DATA_AI_SERVICE, durable extraction result publisher. Return extractionOperationKey exactly equal to operation_key. Late-message correlation lifecycle V32; no fake worker response.",
 "domain.aggregate.income":"Read/rebuild observed ledger via DATA service and persist authoritative ledger ref, never infer accepted salary. Bridge owns exact pinned draft ledger reference.",
 "calc.aggregate.expenseBasis":"External Calculation Service validates E and approved floor; do not synthesize missing declaration.",
 "calc.aggregate.obligationRegister":"External Calculation Service deduplicates obligations, records source refs and D.",
 "calc.schedule.validateProposal":"External approved schedule validation (math, charges, product). Domain replaces readiness/status and evidence coverage from DB; scheduleRef is same-case schedule UUID or null if invalid.",
 "calc.scenario.buildProvisional":"V32: distinct PROVISIONAL contract, never treated as complete.",
 "bank.request.evidence":"Backend records authorized evidence request then returns UUID and due date. Domain re-reads binding and due_at. Manual-review route must not send arbitrary request.",
 "evidence.intake.processResubmission":"Backend submits authorized evidence against exact evidenceRequestId; same-case resubmission UUID required.",
 "domain.case.markExpired":"Backend submits contiguous EVIDENCE_EXPIRED event, not before due_at. Domain verifies expiry recorded on bound process.",
 "calc.affordability.residualAndRatio":"Calculation Service owns R/Q; consumes immutable bundle and exact schedule; no money in variables.",
 "calc.affordability.stressScenarios":"Calculation Service owns baseline plus two approved stress scenarios, bound to same calculation.",
 "calc.policy.evaluateThresholds":"External policy registry decides label; signed BUSINESS_ENGINE receipt with hash-bound exact output required before completing.",
 "ops.incident.holdAndNotify":"V32: calcIncidentKey + durable incident state and correlated resolution.",
 "calc.explanation.generateTemplate":"Local readback requires latest completed exact receipt, bundle/schedule binding and output hash; render template. Return receipt UUID, not explanation text.",
 "domain.review.freezeAndCheckSegregation":"Backend records actual Maker freeze, Checker assignment independent; re-read version and receipt. Never sign as a human from the worker.",
 "domain.export.analysisPackage":"Backend performs export with authenticated Maker/Checker. Domain re-reads latest confirmed snapshot and package hash; never output success on stale ref.",
 "domain.review.supersedeAndReturn":"V32: durable supersede/return lifecycle (no auto overwrite).",
 "domain.snapshot.reopenEvidenceChange":"V32: reopen during review + after completion.",
 "domain.snapshot.reopenPolicyChange":"V32: reopen policy or schedule reference change.",
 "domain.snapshot.markPostExpired":"V32: historical snapshot invalidation and export gate.",
 "ops.case.stopAndInvalidate":"V32: transactional technical hold + invalidation.",
 "bank.handoff.manualProcess":"V32: approved manual process after recorded technical stop.",
 "bank.handoff.outOfScope":"Backend external handoff; no credit decision. Domain scope must be OUT_OF_SCOPE.",
 "bank.notify.processingBlocked":"Backend notification; no consent, no OCR.",
 "bank.notify.escalationSlaReminder":"Backend approved notification/SSO and SLA; no new approval.",
 "bank.handoff.shadowComparison":"G3 only: authoritative gate + current hash-verified package required, external comparison reference.",
 "bank.handoff.operationalCreditDecision":"Disabled until separately authorized G4 runtime acceptance; never active in V31.",
}
def field_schema(k):
    if k in ENUMS:return {"type":"string","enum":sorted(ENUMS[k])}
    if k in BOOLS:return {"type":"boolean"}
    if k=="evidenceDueAt":return {"type":"string","format":"date-time","maxLength":35}
    if k in UUIDS:
        v={"type":"string","format":"uuid"}
        if k in {"evidenceManifestRef","scheduleRef"}:return {"anyOf":[v,{"type":"null"}]}
        return v
    return {"type":"string","pattern":"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$"}
def make():
    jobs=[]
    for k,s in JOBS.items():
        jobs.append({"job_type":k,**asdict(s),"existing_data_api":API[k],"acceptance":NOTES[k],"allowed_bpmn_errors":sorted(ERROR_BY_JOB.get(k,[]))})
    out={"contract":CONTRACT,"process_id":PROCESS_ID,"flyway_schema":SCHEMA_VERSION,"jobs":jobs,
         "bridge_endpoint":"POST /api/v1/camunda/v31/execute","projection_endpoint":"POST /api/v1/workflow/v31/job-projection",
         "bridge_auth":"Dedicated Bearer credential, stable signed domain requests, operation_key idempotency; never impersonate Maker/Checker.",
         "known_errors":"V32/G4 jobs are disabled and never return success in V31.","field_types":{k:field_schema(k) for k in sorted({v for s in JOBS.values() for v in s.inputs+s.outputs})}}
    (ROOT/"contracts/camunda-v31-job-contract.json").write_text(json.dumps(out,indent=2,ensure_ascii=False)+"\n",encoding="utf-8")
if __name__=="__main__":make()
