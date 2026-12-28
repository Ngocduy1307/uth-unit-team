"""Signed, read-only, case-bound projections for the V31 Camunda worker.
Domain mutations remain in the existing role-authorized APIs.
"""
from uuid import UUID
from pathlib import Path
from datetime import timezone, datetime
from typing import Literal, Any
from pydantic import BaseModel, ConfigDict, Field
from fastapi import HTTPException
from app import models as m
from app.config import settings
from app.security import trusted_actor_context
from app.data_handoff import latest_attestation, evaluate_data_readiness
from app.evidence_reconciliation import verify_manifest_chain, manifest_matches_document_metadata
from app.governance import get_latest_case_version, get_version_state, verify_version_integrity
from app.workflow_integration import sha256_json
from app.service import sha256_file
from camunda.v31_contract import JOBS, PROCESS_ID, CONTRACT, checked_inputs, checked_outputs, operation_key, scope_decision

class JobProjectionIn(BaseModel):
    model_config=ConfigDict(extra="forbid")
    contract: Literal["DATA_AI_CAMUNDA_V31"]
    case_id: UUID
    process_id: Literal["Process_IncomeAffordabilityOrchestrator"]
    process_key: str=Field(pattern=r"^[0-9]{1,20}$")
    definition_key: str=Field(pattern=r"^[0-9]{1,20}$")
    job_key: str=Field(pattern=r"^[0-9]{1,20}$")
    job_type: str=Field(max_length=100)
    element_id: str=Field(max_length=100)
    operation_key: str=Field(pattern=r"^v31:[a-f0-9]{64}$")
    phase: Literal["authorize","project","verify"]
    inputs: dict[str,Any]=Field(default_factory=dict,max_length=12)
    outputs: dict[str,Any]=Field(default_factory=dict,max_length=12)

def reject(code, status=409):
    raise HTTPException(status,detail=code)

def scoped_context(db,p,actor,roles,scope):
    _,r,s=trusted_actor_context(actor,roles,scope,require_bank=True)
    if r!={"WORKFLOW_ORCHESTRATOR"}:reject("WORKFLOW_SERVICE_REQUIRED",403)
    if p.job_type not in JOBS:reject("UNKNOWN_JOB_TYPE",422)
    spec=JOBS[p.job_type]
    if spec.element!=p.element_id or p.operation_key!=operation_key(p.process_key,p.job_key,p.job_type):reject("JOB_IDENTITY_MISMATCH",422)
    try:
        if set(p.inputs)!=set(spec.inputs):raise ValueError()
        checked_inputs(spec,p.inputs)
    except (ValueError,KeyError,TypeError):reject("INVALID_JOB_INPUT",422)
    case=db.query(m.Case).filter_by(id=p.case_id).first()
    binding=db.query(m.CaseWorkflowBinding).filter_by(case_id=p.case_id,process_instance_id=p.process_key,
        process_definition_key=p.definition_key,status="ACTIVE").first()
    if not case or not binding or case.bank_id!=s or binding.bank_id!=s:reject("WORKFLOW_BINDING_NOT_FOUND",404)
    return case,spec

def current_scope(db,case):
    a=latest_attestation(db,case.id)
    return (a.scope_status,a.consent_status) if a and a.bank_id==case.bank_id and a.scope_code=="VN_UNSECURED_SALARIED_VND" else ("UNKNOWN","UNKNOWN")

def version(db,case,id,states):
    row=get_latest_case_version(db,case.id)
    if not row or str(row.id)!=id or not verify_version_integrity(row):reject("STALE_VERSION")
    state,_=get_version_state(db,row.id)
    if state not in states:reject("STALE_VERSION")
    if db.query(m.CaseWorkflowReopen).filter_by(case_id=case.id,status="OPEN").first():reject("STALE_VERSION")
    return row

def receipt(db,case,ref):
    row=db.query(m.CaseBusinessEngineReceipt).filter_by(case_id=case.id,id=UUID(ref)).first()
    latest=db.query(m.CaseBusinessEngineReceipt).filter_by(case_id=case.id).order_by(
        m.CaseBusinessEngineReceipt.received_at.desc(),m.CaseBusinessEngineReceipt.id.desc()).first()
    if not row or not latest or row.id!=latest.id or row.result_status!="COMPLETED" or not row.calculation_output or sha256_json(row.calculation_output)!=row.output_sha256:
        reject("CALC_RECEIPT_NOT_CURRENT")
    bundle=db.query(m.CaseFinancialInputBundle).filter_by(case_id=case.id,id=row.bundle_id).first()
    schedule=db.query(m.CaseProposedScheduleReference).filter_by(case_id=case.id,id=row.schedule_reference_id,bundle_id=row.bundle_id).first()
    latest_bundle=db.query(m.CaseFinancialInputBundle).filter_by(case_id=case.id).order_by(m.CaseFinancialInputBundle.bundle_no.desc()).first()
    if not bundle or not latest_bundle or latest_bundle.id!=bundle.id or bundle.readiness_status!="READY_FOR_BUSINESS_ENGINE" or sha256_json(bundle.bundle_data)!=bundle.bundle_sha256 or bundle.bundle_sha256!=row.input_bundle_sha256 or not schedule:
        reject("CALC_RECEIPT_INPUT_MISMATCH")
    return row

def manifest_ref(db,case):
    entries=db.query(m.EvidenceManifestEntry).filter_by(case_id=case.id).order_by(m.EvidenceManifestEntry.sequence_no).all()
    docs=db.query(m.Document).filter_by(case_id=case.id).all()
    by_doc={e.document_id:e for e in entries}
    if len(entries)!=len(docs) or not entries or not verify_manifest_chain(entries).get("valid") or any(d.id not in by_doc or not manifest_matches_document_metadata(by_doc[d.id],d) for d in docs):
        reject("MANIFEST_NOT_READY")
    return str(entries[-1].id)

def active_documents(db,case):
    rows=db.query(m.Document).filter_by(case_id=case.id).all()
    return [d for d in rows if d.deleted_at is None and d.evidence_status!="SUPERSEDED"]

def validate_intake(db,case,claimed,ref):
    if ref!=manifest_ref(db,case):reject("MANIFEST_CHANGED")
    docs=active_documents(db,case)
    if not docs:reject("NO_ACTIVE_DOCUMENTS")
    if any(d.evidence_status=="QUARANTINED" or d.malware_scan_status=="INFECTED" for d in docs):
        if claimed!="QUARANTINE":reject("QUARANTINE_NOT_ROUTED")
        return
    if claimed=="QUARANTINE":reject("QUARANTINE_NOT_RECORDED")
    if claimed=="REJECTED":return # Backend records parser/schema/limit rejection; not a successful route.
    if len(docs)>settings.max_files_per_case or any(d.file_size>settings.max_file_mb*1024*1024 for d in docs):
        reject("DOSSIER_LIMIT")
    if sum(d.page_count or 0 for d in docs)>settings.max_pdf_pages:reject("DOSSIER_PAGE_LIMIT")
    for d in docs:
        if d.malware_scan_status!="CLEAN" or d.processing_status=="BLOCKED":reject("DOCUMENT_SCAN_REQUIRED")
        scan=db.query(m.DocumentSecurityEvent).filter_by(document_id=d.id,event_type="SCAN_COMPLETED",
              scanned_sha256=d.sha256,scan_status="CLEAN",attestation_version="V1_CLAMAV",engine_name="ClamAV").filter(m.DocumentSecurityEvent.engine_version.isnot(None)).first()
        if not scan:reject("DOCUMENT_SCAN_REQUIRED")
        path=Path(d.stored_path)
        try:
            if path.is_symlink():raise ValueError()
            path.resolve(strict=True).relative_to(settings.storage_dir.resolve())
            if not path.is_file() or sha256_file(path)!=d.sha256:raise ValueError()
        except (ValueError,OSError):reject("EVIDENCE_INTEGRITY_FAILURE")
    # Page/row accounting before extraction remains part of the bridge safe intake contract.

def check_package(db,case,ref,version_id):
    v=version(db,case,version_id,{"CHECKER_CONFIRMED"})
    row=db.query(m.CaseWorkflowExportPackage).filter_by(case_id=case.id,version_id=v.id,id=UUID(ref)).first()
    if not row or row.snapshot_sha256!=v.snapshot_sha256:reject("EXPORT_NOT_CURRENT")
    path=Path(row.package_path)
    try:
        if path.is_symlink():raise ValueError()
        path.resolve().relative_to(settings.export_dir.resolve())
        if not path.is_file() or sha256_file(path)!=row.package_sha256:raise ValueError()
    except (ValueError,OSError):reject("EXPORT_INTEGRITY_FAILED")
    return row

def project(db,p,actor,roles,scope):
    case,spec=scoped_context(db,p,actor,roles,scope)
    if spec.deferred:reject("V32_OR_RELEASE_REQUIRED")
    scope_status,consent_status=current_scope(db,case)
    scope_valid=scope_decision(scope_status,consent_status)=="VALID"
    exempt={"evidence.intake.createManifest","bank.handoff.outOfScope","bank.notify.processingBlocked"}
    if p.job_type not in exempt and not scope_valid:reject("SCOPE_CONSENT_BLOCKED")
    if p.job_type=="bank.handoff.outOfScope" and scope_status!="OUT_OF_SCOPE":reject("OUT_OF_SCOPE_NOT_CONFIRMED")
    if p.job_type=="bank.notify.processingBlocked" and scope_decision(scope_status,consent_status)!="NO_CONSENT":reject("CONSENT_BLOCK_NOT_CONFIRMED")
    if p.phase=="authorize":
        if p.outputs:reject("UNEXPECTED_OUTPUT",422)
        # Shadow publication must point to the current package and approved same-version G3.
        if p.job_type=="evidence.intake.safeValidate" and p.inputs["evidenceManifestRef"]!=manifest_ref(db,case):reject("MANIFEST_CHANGED")
        if p.job_type=="evidence.ai.classifyAndExtract":
            validate_intake(db,case,"ACCEPTED",p.inputs["intakeResultRef"])
        if p.job_type=="bank.handoff.shadowComparison":
            pkg=check_package(db,case,p.inputs["exportPackageRef"],p.inputs["analysisVersionId"])
            if not db.query(m.CaseWorkflowReleaseGate).filter_by(case_id=case.id,version_id=pkg.version_id,gate_code="G3_SHADOW",snapshot_sha256=pkg.snapshot_sha256).first():reject("G3_GATE_REQUIRED")
        return {"contract":CONTRACT,"operation_key":p.operation_key,"authorized":True}
    if p.phase=="project":
        if p.outputs or spec.owner!="DATA":reject("NOT_LOCAL_PROJECTION",422)
        if p.job_type=="evidence.intake.createManifest":
            # For denied scope never read documents. Null reference is an intentional negative outcome.
            out={"scopeStatus":scope_status,"consentStatus":consent_status,"evidenceManifestRef":manifest_ref(db,case) if scope_valid else None}
        elif p.job_type=="calc.explanation.generateTemplate":
            r=receipt(db,case,p.inputs["businessEngineReceiptId"])
            from app.ai_explanation import render_explanation
            render_explanation(r.calculation_output,r.output_sha256)
            out={"explanationRef":str(r.id)}
        else:reject("NO_LOCAL_HANDLER",422)
    else:
        if spec.owner!="BRIDGE":reject("NOT_BRIDGE_JOB",422)
        try:out=checked_outputs(spec,p.outputs)
        except (ValueError,KeyError,TypeError):reject("INVALID_BRIDGE_RESULT",422)
        if p.job_type=="evidence.intake.safeValidate":
            if out["intakeResultRef"]!=p.inputs["evidenceManifestRef"]:reject("INTAKE_MANIFEST_MISMATCH")
            validate_intake(db,case,out["fileStatus"],out["intakeResultRef"])
        elif p.job_type=="evidence.intake.quarantineFile":
            validate_intake(db,case,"QUARANTINE",p.inputs["intakeResultRef"])
        elif p.job_type=="calc.schedule.validateProposal":
            readiness=evaluate_data_readiness(db,case)
            out["readinessStatus"]=readiness["status"]
            full=len(readiness["covered_statement_months"])==6 and len(readiness["window_months"])==6
            # A short confirmed history is distinct from incomplete coverage.
            out["historyStatus"]="COMPLETE" if full else ("SHORT" if out["historyStatus"]=="SHORT" else "UNKNOWN")
            out["supplementable"]=readiness["workflow_route_hint"]=="AWAITING_EVIDENCE"
            if out["scheduleValid"]:
                sched=db.query(m.CaseProposedScheduleReference).filter_by(case_id=case.id,id=UUID(out["scheduleRef"])).first()
                if not sched:reject("SCHEDULE_REFERENCE_MISSING")
        elif p.job_type=="calc.policy.evaluateThresholds":
            receipt(db,case,out["businessEngineReceiptId"])
        elif p.job_type=="domain.review.freezeAndCheckSegregation":
            v=version(db,case,out["analysisVersionId"],{"FROZEN"})
            if v.created_by!=p.inputs["makerUserId"] or p.inputs["makerUserId"]==p.inputs["checkerUserId"]:reject("MAKER_CHECKER_ASSIGNMENT_MISMATCH")
            r=receipt(db,case,p.inputs["businessEngineReceiptId"])
            if not any(str(x.get("id"))==str(r.id) and x.get("output_sha256")==r.output_sha256 for x in v.snapshot_data.get("business_engine_receipts",[])):reject("FROZEN_RECEIPT_MISMATCH")
            out["hasOverride"]=db.query(m.CaseOverrideRequest).filter_by(case_id=case.id,version_id=v.id).first() is not None
        elif p.job_type=="domain.export.analysisPackage":
            check_package(db,case,out["exportPackageRef"],p.inputs["analysisVersionId"])
            receipt(db,case,p.inputs["businessEngineReceiptId"])
        elif p.job_type=="bank.request.evidence":
            r=db.query(m.CaseEvidenceRequest).filter_by(case_id=case.id,id=UUID(out["evidenceRequestId"]),status="AWAITING_EVIDENCE").first()
            if not r or r.due_at<=datetime.now(timezone.utc):reject("EVIDENCE_REQUEST_NOT_RECORDED")
            binding=db.query(m.CaseWorkflowBinding).filter_by(id=r.binding_id,case_id=case.id,process_instance_id=p.process_key,status="ACTIVE").first()
            if not binding:reject("REQUEST_BINDING_MISMATCH")
            out["evidenceDueAt"]=r.due_at.astimezone(timezone.utc).isoformat()
        elif p.job_type=="domain.case.markExpired":
            r=db.query(m.CaseEvidenceRequest).filter_by(case_id=case.id,id=UUID(p.inputs["evidenceRequestId"]),status="EXPIRED").first()
            if not r:reject("EXPIRY_NOT_RECORDED")
            if not db.query(m.CaseWorkflowBinding).filter_by(id=r.binding_id,case_id=case.id,process_instance_id=p.process_key).first():reject("REQUEST_BINDING_MISMATCH")
        elif p.job_type=="evidence.intake.processResubmission":
            if not db.query(m.CaseResubmission).filter_by(case_id=case.id,id=UUID(out["resubmissionRef"]),evidence_request_id=UUID(p.inputs["evidenceRequestId"])).first():reject("RESUBMISSION_NOT_RECORDED")
        elif p.job_type=="evidence.ai.classifyAndExtract":
            if out["extractionOperationKey"]!=p.operation_key:reject("EXTRACTION_OPERATION_MISMATCH")
    try:out=checked_outputs(spec,out)
    except (ValueError,KeyError,TypeError):reject("INVALID_JOB_RESULT",422)
    return {"contract":CONTRACT,"operation_key":p.operation_key,"variables":out}
