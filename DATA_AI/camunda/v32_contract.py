"""V32 job contract. Original 30 types preserved; three lifecycle guards added."""
from dataclasses import replace
from hashlib import sha256
from uuid import UUID
from camunda import v31_contract as old
from camunda.v31_contract import JobSpec, PROCESS_ID, SCHEMA_VERSION, ERROR_BY_JOB

CONTRACT = "DATA_AI_CAMUNDA_V32"
JOBS = dict(old.JOBS)
def change(key, **kw):
    JOBS[key] = replace(JOBS[key], **kw)

LOCAL = {
    "evidence.ai.classifyAndExtract": (("intakeResultRef",), ("extractionOperationKey",)),
    "domain.case.markExpired": (("evidenceRequestId",), ("expiryRef",)),
    "ops.incident.holdAndNotify": (("scheduleRef",), ("calcIncidentKey",)),
    "domain.review.supersedeAndReturn": ((), ("reworkRef",)),
    "domain.snapshot.reopenEvidenceChange": ((), ("reopenRef",)),
    "domain.snapshot.reopenPolicyChange": ((), ("reopenRef",)),
    "domain.snapshot.markPostExpired": (("analysisVersionId","exportPackageRef","freshnessDueAt"), ("expiryRef",)),
    "ops.case.stopAndInvalidate": ((), ("integrityStopRef",)),
    "bank.handoff.manualProcess": (("integrityStopRef",), ("handoffRef",)),
}
for k,(i,o) in LOCAL.items(): change(k, owner="DATA", inputs=i, outputs=o, deferred=False)
change("calc.scenario.buildProvisional", inputs=("readinessStatus","completenessDecision"), deferred=False)
change("domain.export.analysisPackage", outputs=(*old.JOBS["domain.export.analysisPackage"].outputs, "freshnessDueAt"))
# Calculation jobs explicitly bind every step to the proposed schedule.
for k in ("calc.affordability.stressScenarios","calc.policy.evaluateThresholds"):
    change(k,inputs=("scheduleRef",*JOBS[k].inputs))
JOBS.update({
    "ops.extraction.recordFallback": JobSpec("Task_V32ExtractionFallback","DATA",("intakeResultRef",),("fallbackRef",)),
    "ops.extraction.verifyResult": JobSpec("Task_V32VerifyExtractionResult","DATA",("extractionOperationKey",),("extractionStatus",)),
    "ops.incident.verifyResolution": JobSpec("Task_V32VerifyIncidentResolution","DATA",("calcIncidentKey","scheduleRef"),()),
})
ERROR_BY_JOB = dict(ERROR_BY_JOB)
ERROR_BY_JOB.update({
    "evidence.ai.classifyAndExtract":{"EXTRACTION_SERVICE_OUTAGE","EVIDENCE_INTEGRITY_FAILURE"},
    "ops.extraction.verifyResult":{"EVIDENCE_INTEGRITY_FAILURE"},
    "ops.extraction.recordFallback":{"EVIDENCE_INTEGRITY_FAILURE"},
    "evidence.intake.createManifest":{"EVIDENCE_INTEGRITY_FAILURE"},
    "calc.explanation.generateTemplate":{"EVIDENCE_INTEGRITY_FAILURE"},
})
def operation_key(process_key,job_key,job_type):
    return "v32:"+sha256(f"{process_key}|{job_key}|{job_type}".encode()).hexdigest()

def safe_value(key,value):
    if key == "workflowCorrelationKey":
        if not isinstance(value,str) or not value.startswith("v32:") or str(UUID(value[4:]))!=value[4:]:
            raise ValueError("INVALID_WORKFLOW_CORRELATION_KEY")
        return value
    if key == "extractionStatus":
        if value not in ("COMPLETED","FAILED"): raise ValueError("INVALID_EXTRACTION_STATUS")
        return value
    if key == "freshnessDueAt": return old.safe_value("evidenceDueAt",value)
    if key in {"calcIncidentKey","reworkRef","reopenRef","expiryRef","integrityStopRef","handoffRef","fallbackRef","provisionalResultRef"}:
        if not isinstance(value,str) or str(UUID(value)) != value: raise ValueError("INVALID_UUID")
        return value
    if key == "extractionOperationKey":
        if not isinstance(value,str) or not value.startswith("v32:") or len(value)!=68 or any(c not in "0123456789abcdef" for c in value[4:]):
            raise ValueError("INVALID_EXTRACTION_KEY")
        return value
    return old.safe_value(key,value)

def checked_inputs(spec,variables):
    return {k:safe_value(k,variables[k]) for k in spec.inputs}

def checked_outputs(spec,variables):
    if not isinstance(variables,dict) or set(variables)!=set(spec.outputs): raise ValueError("UNEXPECTED_OUTPUT_FIELDS")
    out={}
    for k,v in variables.items():
        if k=="evidenceManifestRef" and v is None and old.scope_decision(variables.get("scopeStatus"),variables.get("consentStatus"))!="VALID": out[k]=None
        elif k=="scheduleRef" and v is None and variables.get("scheduleValid") is False: out[k]=None
        else: out[k]=safe_value(k,v)
    if spec.element=="Task_ExportPackage" and out["reviewExported"] is not True: raise ValueError("EXPORT_NOT_CONFIRMED")
    return out
