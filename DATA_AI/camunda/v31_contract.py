"""V31: explicit task contract. No financial values or user data in workflow variables."""
from __future__ import annotations
from dataclasses import dataclass
from hashlib import sha256
import re
from uuid import UUID
from datetime import datetime
from typing import Mapping

PROCESS_ID = "Process_IncomeAffordabilityOrchestrator"
CONTRACT = "DATA_AI_CAMUNDA_V31"
SCHEMA_VERSION = "30"
# Owner: local projection (DATA), bridge to authorized Backend/Calculation service,
# or explicitly disabled until V32/release acceptance. Inputs and outputs are
# allowlisted, and external jobs may receive only opaque references.
@dataclass(frozen=True)
class JobSpec:
    element: str
    owner: str
    inputs: tuple[str, ...] = ()
    outputs: tuple[str, ...] = ()
    deferred: bool = False

JOBS = {
    "evidence.intake.createManifest": JobSpec("Task_IntakeManifest", "DATA", (), ("scopeStatus","consentStatus","evidenceManifestRef")),
    "evidence.intake.safeValidate": JobSpec("Task_SafeIntake", "BRIDGE", ("evidenceManifestRef",), ("fileStatus","intakeResultRef")),
    "evidence.intake.quarantineFile": JobSpec("Task_QuarantineFile", "BRIDGE", ("intakeResultRef",), ("quarantineRef",)),
    "evidence.ai.classifyAndExtract": JobSpec("Task_ExtractData", "BRIDGE", ("intakeResultRef",), ("extractionOperationKey",)),
    "domain.aggregate.income": JobSpec("Task_AggregateIncome", "BRIDGE", (), ("ledgerVersionRef",)),
    "calc.aggregate.expenseBasis": JobSpec("Task_AggregateExpense", "BRIDGE", (), ("expenseBasisRef",)),
    "calc.aggregate.obligationRegister": JobSpec("Task_AggregateDebt", "BRIDGE", (), ("obligationRegisterRef",)),
    "calc.schedule.validateProposal": JobSpec("Task_ValidateSchedule", "BRIDGE", (), ("scheduleValid","scheduleRef","readinessStatus","historyStatus","supplementable")),
    "calc.scenario.buildProvisional": JobSpec("Task_ProvisionalScenario", "BRIDGE", (), ("provisionalResultRef",), True),
    "bank.request.evidence": JobSpec("Event_SendEvidenceRequest", "BRIDGE", ("evidenceRequestRoute",), ("evidenceRequestId","evidenceDueAt")),
    "evidence.intake.processResubmission": JobSpec("Task_ProcessResubmit", "BRIDGE", ("evidenceRequestId",), ("resubmissionRef",)),
    "domain.case.markExpired": JobSpec("Task_MarkExpiredWait", "BRIDGE", ("evidenceRequestId",), ("expiryRef",)),
    "calc.affordability.residualAndRatio": JobSpec("Task_CalcResidualRatio", "BRIDGE", ("scheduleRef",), ("calculationResultRef",)),
    "calc.affordability.stressScenarios": JobSpec("Task_StressAnalysis", "BRIDGE", ("calculationResultRef",), ("stressResultRef",)),
    "calc.policy.evaluateThresholds": JobSpec("Task_DmnPolicyThreshold", "BRIDGE", ("calculationResultRef","stressResultRef"), ("policyLabel","businessEngineReceiptId")),
    "ops.incident.holdAndNotify": JobSpec("Task_CalcHoldIncident", "BRIDGE", (), ("calcIncidentKey",), True),
    "calc.explanation.generateTemplate": JobSpec("Task_GenerateExplanation", "DATA", ("businessEngineReceiptId",), ("explanationRef",)),
    "domain.review.freezeAndCheckSegregation": JobSpec("Task_FreezeVersion", "BRIDGE", ("businessEngineReceiptId","makerUserId","checkerUserId"), ("analysisVersionId","hasOverride")),
    "domain.export.analysisPackage": JobSpec("Task_ExportPackage", "BRIDGE", ("analysisVersionId","businessEngineReceiptId"), ("exportPackageRef","reviewExported")),
    "domain.review.supersedeAndReturn": JobSpec("Task_RejectBack", "BRIDGE", (), ("reworkRef",), True),
    "domain.snapshot.reopenEvidenceChange": JobSpec("Task_InvalidateReopenEvidence", "BRIDGE", (), ("reopenRef",), True),
    "domain.snapshot.reopenPolicyChange": JobSpec("Task_InvalidateReopenPolicy", "BRIDGE", (), ("reopenRef",), True),
    "domain.snapshot.markPostExpired": JobSpec("Task_MarkPostExpired", "BRIDGE", (), ("expiryRef",), True),
    "ops.case.stopAndInvalidate": JobSpec("Task_RecordIntegrityStop", "BRIDGE", (), ("integrityStopRef",), True),
    "bank.handoff.manualProcess": JobSpec("Event_NotifyManualProcess", "BRIDGE", ("integrityStopRef",), ("handoffRef",), True),
    "bank.handoff.outOfScope": JobSpec("Event_RouteOutOfScope", "BRIDGE", (), ("handoffRef",)),
    "bank.notify.processingBlocked": JobSpec("Event_RouteNoConsent", "BRIDGE", (), ("notificationRef",)),
    "bank.notify.escalationSlaReminder": JobSpec("Event_NotifyEscalationSLA", "BRIDGE", (), ("notificationRef",)),
    "bank.handoff.shadowComparison": JobSpec("Event_ShadowSave", "BRIDGE", ("exportPackageRef","analysisVersionId"), ("shadowRef",)),
    "bank.handoff.operationalCreditDecision": JobSpec("Event_OperationalHandoff", "BRIDGE", ("exportPackageRef","analysisVersionId"), ("handoffRef",), True),
}
# Data only flows as fixed enums, booleans, UUIDs or constrained opaque references.
ENUMS = {
    "scopeStatus": {"IN_SCOPE","OUT_OF_SCOPE","UNKNOWN"},
    "consentStatus": {"GRANTED","NOT_GRANTED","REVOKED","UNKNOWN"},
    "fileStatus": {"ACCEPTED","QUARANTINE","REJECTED"},
    "readinessStatus": {"READY_FOR_BUSINESS_ENGINE","INSUFFICIENT_EVIDENCE","NEEDS_MAKER_REVIEW","BLOCKED"},
    "historyStatus": {"COMPLETE","SHORT","UNKNOWN"},
    "evidenceRequestRoute": {"REPLACE_UNSAFE","REPLACE_REJECTED","VERIFY_OWNERSHIP","SUPPLEMENT","MANUAL_REVIEW"},
    "policyLabel": {"MET","EXCEPTION","INSUFFICIENT_EVIDENCE","OUT_OF_SCOPE"},
    "completenessDecision": {"COMPLETE","MISSING_CAN_SUPPLEMENT","SHORT_HISTORY","HOLD"},
}
BOOLS = {"scheduleValid","supplementable","reviewExported","hasOverride","verifyValid"}
UUIDS = {"evidenceManifestRef","intakeResultRef","caseId","businessEngineReceiptId","analysisVersionId","evidenceRequestId","exportPackageRef","resubmissionRef","scheduleRef"}
REF_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$")
ERR_CODES = {"EXTRACTION_SERVICE_OUTAGE","DETERMINISTIC_CALC_FAILURE","CALC_INPUT_REJECTED","STALE_VERSION","EVIDENCE_INTEGRITY_FAILURE"}
ERROR_BY_JOB = {
    "evidence.intake.safeValidate": {"EVIDENCE_INTEGRITY_FAILURE"},
    "evidence.ai.classifyAndExtract": {"EXTRACTION_SERVICE_OUTAGE","EVIDENCE_INTEGRITY_FAILURE"},
    "calc.affordability.residualAndRatio": {"DETERMINISTIC_CALC_FAILURE","CALC_INPUT_REJECTED"},
    "calc.affordability.stressScenarios": {"DETERMINISTIC_CALC_FAILURE","CALC_INPUT_REJECTED"},
    "calc.policy.evaluateThresholds": {"DETERMINISTIC_CALC_FAILURE","CALC_INPUT_REJECTED"},
    "domain.review.freezeAndCheckSegregation": {"STALE_VERSION","EVIDENCE_INTEGRITY_FAILURE"},
    "domain.export.analysisPackage": {"STALE_VERSION","EVIDENCE_INTEGRITY_FAILURE"},
}
def safe_value(key, value):
    if key in ENUMS:
        if not isinstance(value,str) or value not in ENUMS[key]: raise ValueError("INVALID_ENUM")
    elif key in BOOLS:
        if type(value) is not bool: raise ValueError("INVALID_BOOLEAN")
    elif key=="evidenceDueAt":
        if not isinstance(value,str) or len(value)>35:raise ValueError("INVALID_DUE_DATE")
        dt=datetime.fromisoformat(value.replace("Z","+00:00"))
        if dt.tzinfo is None or dt.utcoffset() is None:raise ValueError("INVALID_DUE_DATE")
    elif key in UUIDS:
        if not isinstance(value,str): raise ValueError("INVALID_UUID")
        if str(UUID(value)) != value: raise ValueError("INVALID_UUID")
    elif not isinstance(value,str) or not REF_RE.fullmatch(value):
        raise ValueError("INVALID_OPAQUE_REFERENCE")
    return value

def operation_key(process_key: str, job_key: str, job_type: str) -> str:
    return "v31:" + sha256(f"{process_key}|{job_key}|{job_type}".encode()).hexdigest()

def checked_inputs(spec: JobSpec, variables: Mapping):
    if not isinstance(variables, Mapping): raise ValueError("INVALID_VARIABLES")
    return {key:safe_value(key,variables[key]) for key in spec.inputs}

def checked_outputs(spec: JobSpec, variables: Mapping):
    if not isinstance(variables, Mapping) or set(variables) != set(spec.outputs):
        raise ValueError("UNEXPECTED_OUTPUT_FIELDS")
    out = {}
    for key in spec.outputs:
        if key=="evidenceManifestRef" and variables[key] is None and scope_decision(variables.get("scopeStatus"),variables.get("consentStatus"))!="VALID": out[key]=None
        elif key=="scheduleRef" and variables[key] is None and variables.get("scheduleValid") is False: out[key]=None
        else: out[key]=safe_value(key,variables[key])
    if spec.element == "Task_ExportPackage" and out["reviewExported"] is not True:
        raise ValueError("EXPORT_NOT_CONFIRMED")
    return out

def scope_decision(scope, consent):
    if scope == "OUT_OF_SCOPE": return "OUT_OF_SCOPE"
    if scope == "IN_SCOPE" and consent == "GRANTED": return "VALID"
    return "NO_CONSENT"

def completeness_decision(status, history, schedule, supplementable):
    if history == "SHORT": return "SHORT_HISTORY"
    if status == "READY_FOR_BUSINESS_ENGINE" and history == "COMPLETE" and schedule is True: return "COMPLETE"
    if status == "INSUFFICIENT_EVIDENCE" and history in ("COMPLETE","UNKNOWN") and supplementable is True: return "MISSING_CAN_SUPPLEMENT"
    return "HOLD"

def evidence_route(file_status, verified, completeness):
    if file_status == "QUARANTINE": return "REPLACE_UNSAFE"
    if file_status == "REJECTED": return "REPLACE_REJECTED"
    if verified is False: return "VERIFY_OWNERSHIP"
    if completeness == "MISSING_CAN_SUPPLEMENT": return "SUPPLEMENT"
    return "MANUAL_REVIEW"
