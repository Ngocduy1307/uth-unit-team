"""V32 durable workflow lifecycle, using existing immutable workflow outbox rows.

Case lock is the transaction boundary. Domain records remain immutable; output
references are replayed only for the same binding, job and input digest.
Transport delivery state does not change the authoritative event content.
"""
from __future__ import annotations
from datetime import datetime, timezone, timedelta
from pathlib import Path
from uuid import UUID, uuid4
from typing import Literal, Any
import csv
import os
import re
from pydantic import BaseModel, ConfigDict, Field
from fastapi import HTTPException
from app import models as m, camunda_v31 as v31, service
from app.config import settings
from app.security import trusted_actor_context
from app.workflow_integration import sha256_json
from app.data_handoff import evaluate_data_readiness
from app.governance import get_latest_case_version, get_version_state, verify_version_integrity
from app.file_safety import remove_processing_copy
from camunda import v32_contract as c, v31_contract as old

ENTITY = m.WorkflowOutboxEvent
MSG_TYPES = {"V32_MSG_EXTRACTION_RESULT", "V32_MSG_INCIDENT_RESOLVED", "V32_MSG_EVIDENCE_RESUBMITTED", "V32_MSG_EVIDENCE_CHANGED", "V32_MSG_POLICY_CHANGED", "V32_MSG_MAKER_SUBMITTED"}
INVALIDATING = {"V32_INTEGRITY_STOP","V32_POST_EXPIRED","V32_REWORK","V32_REOPEN_EVIDENCE","V32_REOPEN_POLICY","V32_JOB_FAILURE","V32_FRESHNESS_ANCHOR","V32_ASYNC_INTEGRITY"}
CALC_TYPES = {"calc.affordability.residualAndRatio","calc.affordability.stressScenarios","calc.policy.evaluateThresholds"}
MAX_MESSAGE_AGE = 900
# Every state transition is immutable and uses a dedicated idempotency key.
def now(): return datetime.now(timezone.utc)
def reject(code, status=409): raise HTTPException(status, detail=code)

class JobIn(BaseModel):
    model_config=ConfigDict(extra="forbid")
    contract: Literal["DATA_AI_CAMUNDA_V32"]
    case_id: UUID
    process_id: Literal["Process_IncomeAffordabilityOrchestrator"]
    correlation_key: str=Field(pattern=r"^v32:[0-9a-f-]{36}$")
    process_key: str=Field(pattern=r"^[0-9]{1,20}$")
    definition_key: str=Field(pattern=r"^[0-9]{1,20}$")
    job_key: str=Field(pattern=r"^[0-9]{1,20}$")
    job_type: str=Field(max_length=100)
    element_id: str=Field(max_length=100)
    operation_key: str=Field(pattern=r"^v32:[a-f0-9]{64}$")
    phase: Literal["authorize","project","verify","failure"]
    inputs: dict[str,Any]=Field(default_factory=dict,max_length=16)
    outputs: dict[str,Any]=Field(default_factory=dict,max_length=16)
    error_code: str|None=Field(default=None,max_length=80)

class SignalIn(BaseModel):
    model_config=ConfigDict(extra="forbid")
    case_id: UUID
    process_key: str=Field(pattern=r"^[0-9]{1,20}$")
    definition_key: str=Field(pattern=r"^[0-9]{1,20}$")
    kind: Literal["EXTRACTION_COMPLETED","EXTRACTION_FAILED","INCIDENT_RESOLVED","EVIDENCE_RESUBMITTED","EVIDENCE_CHANGED","POLICY_CHANGED","MAKER_SUBMITTED"]
    reference: str=Field(min_length=1,max_length=80)
    resolution_reference: str|None=Field(default=None,max_length=160)

class ClaimIn(BaseModel):
    model_config=ConfigDict(extra="forbid")
    definition_key: str=Field(pattern=r"^[0-9]{1,20}$")
    worker_id: str=Field(pattern=r"^[A-Za-z0-9_.:-]{8,120}$")
    limit: int=Field(default=5,ge=1,le=10)

class AckIn(BaseModel):
    model_config=ConfigDict(extra="forbid")
    worker_id: str=Field(pattern=r"^[A-Za-z0-9_.:-]{8,120}$")
    attempt: int=Field(ge=1,le=8)
    decision: Literal["DELIVERED","RETRY","DEAD_LETTER"]

def identity(actor,roles,scope,expected):
    a,r,s=trusted_actor_context(actor,roles,scope,require_bank=True)
    if r != {expected}:reject("V32_DEDICATED_ROLE_REQUIRED",403)
    return a,s

def context(db,p,scope):
    # Same order as case-owned writes: case first, binding second.
    case=db.query(m.Case).filter_by(id=p.case_id).populate_existing().with_for_update().first()
    if not case or case.bank_id!=scope:reject("V32_BINDING_NOT_FOUND",404)
    binding=db.query(m.CaseWorkflowBinding).filter_by(case_id=case.id,bank_id=scope,
        process_instance_id=p.process_key,process_definition_key=p.definition_key,status="ACTIVE").with_for_update().first()
    if not binding:reject("V32_BINDING_NOT_FOUND",404)
    try:c.safe_value("workflowCorrelationKey",binding.business_key)
    except (ValueError,TypeError):reject("V32_BINDING_NOT_FOUND",404)
    if getattr(p,"correlation_key",binding.business_key)!=binding.business_key:reject("V32_BINDING_NOT_FOUND",404)
    return case,binding

def event_check(row):
    if row and (not isinstance(row.payload,dict) or sha256_json(row.payload)!=row.payload_sha256):
        reject("V32_EVENT_HASH_MISMATCH")
    return row

def by_key(db,case,binding,key):
    row=db.query(ENTITY).filter_by(case_id=case.id,idempotency_key=key).first()
    if row and row.binding_id!=binding.id:reject("V32_EVENT_BINDING_MISMATCH")
    return event_check(row)

def find_ref(db,case,binding,ref,event_type):
    try: uid=UUID(str(ref))
    except (TypeError,ValueError):reject("V32_INVALID_REFERENCE",422)
    row=db.query(ENTITY).filter_by(id=uid,case_id=case.id,binding_id=binding.id,event_type=event_type).first()
    if not row:reject("V32_EVENT_NOT_FOUND")
    return event_check(row)

def latest_event(db,case,binding,event_type):
    return event_check(db.query(ENTITY).filter_by(case_id=case.id,binding_id=binding.id,event_type=event_type)
        .order_by(ENTITY.created_at.desc(),ENTITY.id.desc()).first())

def put(db,case,binding,event_type,key,payload):
    # Only internal functions construct these payloads. JSON contains references, codes,
    # hashes, and operational deadlines; never customer PII, file names, income amounts.
    prior=by_key(db,case,binding,key)
    digest=sha256_json(payload)
    if prior:
        if prior.event_type!=event_type or prior.payload_sha256!=digest:reject("V32_IDEMPOTENCY_CONFLICT")
        return prior
    row=ENTITY(id=uuid4(),case_id=case.id,binding_id=binding.id,event_type=event_type,
        idempotency_key=key,correlation_id=uuid4(),payload=payload,payload_sha256=digest,status="PENDING",
        attempts=0,available_at=now(),created_at=now())
    db.add(row);db.flush()
    return row

def version_guard(db,case_id,version_id=None):
    """Guard use as a *current* analysis; historical inputs remain preserved."""
    rows=db.query(ENTITY).filter(ENTITY.case_id==case_id,ENTITY.event_type.in_(INVALIDATING)).all()
    for row in rows:
        p=event_check(row).payload
        if row.event_type in {"V32_INTEGRITY_STOP","V32_ASYNC_INTEGRITY"} or (row.event_type=="V32_JOB_FAILURE" and p.get("error_code")=="EVIDENCE_INTEGRITY_FAILURE"):
            reject("V32_INTEGRITY_STOPPED")
        if version_id is not None and p.get("version_id")==str(version_id):
            if row.event_type=="V32_FRESHNESS_ANCHOR":
                if datetime.fromisoformat(p["due_at"])<=now():reject("V32_FRESHNESS_ALREADY_EXPIRED")
            elif row.event_type!="V32_JOB_FAILURE":reject("STALE_VERSION")

def current_version(db,case):
    v=get_latest_case_version(db,case.id)
    if not v or not verify_version_integrity(v):reject("STALE_VERSION")
    return v

def fresh_bundle(db,case,bundle,*,provisional=False):
    from app.data_handoff import build_financial_input_payload
    readiness=evaluate_data_readiness(db,case)
    expected="INSUFFICIENT_EVIDENCE" if provisional else "READY_FOR_BUSINESS_ENGINE"
    if readiness["status"]!=expected:reject("V32_INPUT_BUNDLE_STALE")
    fresh=build_financial_input_payload(db,case,readiness,allow_provisional=provisional)
    if provisional and fresh.get("provisional_only") is not True:reject("V32_PROVISIONAL_STALE")
    def normalized(value):
        return {k:sorted(v,key=sha256_json) if isinstance(v,list) else v for k,v in value.items()}
    if sha256_json(normalized(fresh))!=sha256_json(normalized(bundle.bundle_data)):reject("V32_INPUT_BUNDLE_STALE")

def current_schedule(db,case,ref):
    sched=db.query(m.CaseProposedScheduleReference).filter_by(case_id=case.id,id=UUID(ref)).first()
    bundle=db.query(m.CaseFinancialInputBundle).filter_by(case_id=case.id).order_by(m.CaseFinancialInputBundle.bundle_no.desc()).first()
    if not sched or not bundle or bundle.id!=sched.bundle_id or bundle.readiness_status!="READY_FOR_BUSINESS_ENGINE" or sha256_json(bundle.bundle_data)!=bundle.bundle_sha256:
        reject("V32_SCHEDULE_STALE")
    fresh_bundle(db,case,bundle)
    # Require the most recent schedule for that bundle; old proposal cannot be reused.
    latest=db.query(m.CaseProposedScheduleReference).filter_by(case_id=case.id,bundle_id=bundle.id).order_by(
        m.CaseProposedScheduleReference.created_at.desc(),m.CaseProposedScheduleReference.id.desc()).first()
    if not latest or latest.id!=sched.id:reject("V32_SCHEDULE_STALE")
    return sched,bundle

def account_dossier(db,case):
    """Count actual verified source bytes before OCR, not zero page-count metadata."""
    import fitz
    from PIL import Image
    docs=v31.active_documents(db,case)
    pages=rows=0
    for doc in docs:
        # Existing no-follow byte-bound temporary copy, removed on every path.
        try: path=service._verified_processing_copy(doc)
        except service.EvidenceIntegrityError:reject("EVIDENCE_INTEGRITY_FAILURE")
        except (OSError,ValueError):reject("V32_DOSSIER_PARSE_FAILED")
        try:
            ext=path.suffix.lower()
            if ext==".pdf":
                with fitz.open(path) as pdf:
                    if pdf.is_encrypted or pdf.page_count<1:reject("V32_DOSSIER_PARSE_FAILED")
                    pages+=pdf.page_count
            elif ext==".csv":
                with path.open("r",encoding="utf-8-sig",newline="") as f:
                    # Same reader dialect heuristic as actual CSV processing.
                    sample=f.read(4096);f.seek(0)
                    try: dialect=csv.Sniffer().sniff(sample,delimiters=",;\t|")
                    except csv.Error: dialect=csv.excel
                    reader=csv.reader(f,dialect,strict=True);next(reader,None)
                    for _ in reader:
                        rows+=1
                        if rows>settings.max_csv_rows:reject("V32_DOSSIER_ROW_LIMIT")
            elif ext in {".jpg",".jpeg",".png"}:
                with Image.open(path) as image:
                    image.verify()
                pages+=1
            else:reject("V32_DOSSIER_PARSE_FAILED")
            if pages>settings.max_pdf_pages:reject("V32_DOSSIER_PAGE_LIMIT")
        except HTTPException:raise
        except Exception:reject("V32_DOSSIER_PARSE_FAILED")
        finally:remove_processing_copy(path)
    return {"document_count":len(docs),"page_units":pages,"csv_rows":rows}

def base_payload(p):
    return {"job_type":p.job_type,"job_key":p.job_key,"input_sha256":sha256_json(p.inputs),"operation_key":p.operation_key}

def replay(db,case,binding,p,key=None):
    row=by_key(db,case,binding,key or p.operation_key)
    if row and any(row.payload.get(k)!=v for k,v in base_payload(p).items()):reject("V32_IDEMPOTENCY_CONFLICT")
    return row

def response(p,out=None,**kw):
    return {"contract":c.CONTRACT,"operation_key":p.operation_key,**({"variables":out} if out is not None else {}),**kw}

def store_job(db,case,binding,p,event_type,extra=None):
    return put(db,case,binding,event_type,p.operation_key,{**base_payload(p),**(extra or {})})

def get_dispatch(db,case,binding,op):
    c.safe_value("extractionOperationKey",op)
    row=by_key(db,case,binding,op)
    if not row or row.event_type!="V32_EXTRACTION_DISPATCH":reject("V32_EXTRACTION_NOT_DISPATCHED")
    return row

def extraction_fallback(db,case,binding,dispatch):
    return by_key(db,case,binding,"fallback:"+str(dispatch.id)) if dispatch else None

def verify_extraction(db,case,binding,dispatch):
    if extraction_fallback(db,case,binding,dispatch):reject("V32_EXTRACTION_CANCELLED")
    if v31.manifest_ref(db,case)!=dispatch.payload["manifest_ref"]:reject("V32_EXTRACTION_MANIFEST_STALE")
    v31.validate_intake(db,case,"ACCEPTED",dispatch.payload["manifest_ref"])
    from app.service import PIPELINE_VERSION
    docs=v31.active_documents(db,case)
    if not docs:reject("V32_EXTRACTION_INCOMPLETE")
    for doc in docs:
        key=f"document:{doc.id}:{doc.sha256}:{PIPELINE_VERSION}"
        run=db.query(m.PipelineRun).filter_by(case_id=case.id,document_id=doc.id,idempotency_key=key,status="COMPLETED").first()
        result=db.query(m.ProcessingResult).filter_by(case_id=case.id,document_id=doc.id,pipeline_version=PIPELINE_VERSION,result_status="COMPLETED").first()
        if not run or not result or doc.processing_status!="COMPLETED":reject("V32_EXTRACTION_INCOMPLETE")
    return True

def fail_receipt(db,case,binding,p):
    if p.error_code not in c.ERROR_BY_JOB.get(p.job_type,set()):reject("V32_UNEXPECTED_BPMN_ERROR",422)
    if p.outputs:reject("V32_UNEXPECTED_OUTPUT",422)
    payload={**base_payload(p),"error_code":p.error_code,"schedule_ref":p.inputs.get("scheduleRef")}
    return put(db,case,binding,"V32_JOB_FAILURE","failure:"+p.operation_key,payload)

def open_incident(db,case,binding):
    incident=latest_event(db,case,binding,"V32_CALC_INCIDENT")
    if incident and not by_key(db,case,binding,"resolved:"+str(incident.id)):return incident
    return None

def freeze_deadline(db,case,binding,p,verified):
    # Explicit deployment policy, no invented SLA. A retry must reuse committed
    # deadline; configuration changes cannot extend an existing version.
    key="freshness:"+str(verified["analysisVersionId"] if "analysisVersionId" in verified else p.inputs["analysisVersionId"])
    prior=by_key(db,case,binding,key)
    if prior:
        if prior.payload.get("package_ref")!=verified["exportPackageRef"]:reject("V32_FRESHNESS_PACKAGE_CONFLICT")
        if datetime.fromisoformat(prior.payload["due_at"])<=now():reject("V32_FRESHNESS_ALREADY_EXPIRED")
        return prior.payload["due_at"]
    try: seconds=int(os.environ["V32_FRESHNESS_SECONDS"])
    except (KeyError,ValueError):reject("V32_FRESHNESS_POLICY_NOT_CONFIGURED",503)
    if not 60<=seconds<=31536000:reject("V32_FRESHNESS_POLICY_INVALID",503)
    version_id=p.inputs["analysisVersionId"]
    v=v31.version(db,case,version_id,{"CHECKER_CONFIRMED"})
    due=(v.created_at+timedelta(seconds=seconds)).astimezone(timezone.utc)
    if due<=now():reject("V32_FRESHNESS_ALREADY_EXPIRED")
    put(db,case,binding,"V32_FRESHNESS_ANCHOR",key,{"version_id":version_id,"package_ref":verified["exportPackageRef"],"due_at":due.isoformat(),"policy_seconds":seconds})
    return due.isoformat()

def check_freshness(db,case,binding,version_id,package_ref):
    anchor=by_key(db,case,binding,"freshness:"+version_id)
    if not anchor or anchor.payload["package_ref"]!=package_ref:reject("V32_FRESHNESS_ANCHOR_MISSING")
    due=datetime.fromisoformat(anchor.payload["due_at"])
    if due<=now():reject("V32_FRESHNESS_ALREADY_EXPIRED")
    return anchor

def verify_shadow_package(db,case,version_id,package_ref):
    """V33: enforce the same current package/gate at authorization AND readback."""
    pkg=v31.check_package(db,case,package_ref,version_id)
    gate=db.query(m.CaseWorkflowReleaseGate).filter_by(case_id=case.id,version_id=pkg.version_id,
        gate_code="G3_SHADOW",snapshot_sha256=pkg.snapshot_sha256).first()
    manifest=pkg.package_manifest
    if not gate or not isinstance(manifest,dict):
        reject("G3_GATE_REQUIRED")
    for field in ("product_code","product_version","policy_reference","policy_version"):
        if not manifest.get(field) or getattr(gate,field)!=manifest[field]:
            reject("V33_G3_PACKAGE_VERSION_MISMATCH")
    handoff=manifest.get("financial_engine_handoff") or {}
    receipt_ref=handoff.get("business_engine_receipt_id")
    if not isinstance(receipt_ref,str):reject("V33_G3_PACKAGE_RECEIPT_MISSING")
    receipt=v31.receipt(db,case,receipt_ref)
    if receipt.output_sha256!=handoff.get("business_engine_output_sha256"):
        reject("V33_G3_PACKAGE_RECEIPT_MISMATCH")
    current_schedule(db,case,str(receipt.schedule_reference_id))
    return pkg,gate


def legacy_project(db,p,actor,roles,scope,outputs=None):
    """Reuse V31 readback for unchanged tasks without weakening its contract."""
    spec=old.JOBS[p.job_type]
    legacy=v31.JobProjectionIn(contract=old.CONTRACT,case_id=p.case_id,process_id=p.process_id,
        process_key=p.process_key,definition_key=p.definition_key,job_key=p.job_key,job_type=p.job_type,
        element_id=p.element_id,operation_key=old.operation_key(p.process_key,p.job_key,p.job_type),
        phase=p.phase,inputs={k:p.inputs[k] for k in spec.inputs},outputs=outputs if outputs is not None else p.outputs)
    return v31.project(db,legacy,actor,roles,scope)

def lifecycle(db,case,binding,p):
    k=p.job_type
    existing=replay(db,case,binding,p)
    if k=="evidence.ai.classifyAndExtract":
        ref=p.inputs["intakeResultRef"]
        v31.validate_intake(db,case,"ACCEPTED",ref)
        if existing:
            if extraction_fallback(db,case,binding,existing):reject("V32_EXTRACTION_CANCELLED")
        else:
            prev=latest_event(db,case,binding,"V32_EXTRACTION_FALLBACK")
            if prev and prev.payload.get("manifest_ref")==ref:reject("V32_EXTRACTION_CANCELLED")
            counts=account_dossier(db,case)
            store_job(db,case,binding,p,"V32_EXTRACTION_DISPATCH",{"manifest_ref":ref,**counts})
        return {"extractionOperationKey":p.operation_key}
    if k=="ops.extraction.verifyResult":
        if latest_event(db,case,binding,"V32_ASYNC_INTEGRITY") or latest_event(db,case,binding,"V32_INTEGRITY_STOP"):
            reject("EVIDENCE_INTEGRITY_FAILURE")
        dispatch=get_dispatch(db,case,binding,p.inputs["extractionOperationKey"])
        if extraction_fallback(db,case,binding,dispatch):reject("V32_EXTRACTION_CANCELLED")
        row=by_key(db,case,binding,"extract-result:"+dispatch.idempotency_key)
        if not row or row.event_type!="V32_MSG_EXTRACTION_RESULT":reject("V32_EXTRACTION_RESULT_NOT_RECORDED")
        result=row.payload["status"]
        if result=="INTEGRITY_FAILURE":reject("EVIDENCE_INTEGRITY_FAILURE")
        if result=="COMPLETED":verify_extraction(db,case,binding,dispatch)
        return {"extractionStatus":result}
    if k=="ops.extraction.recordFallback":
        if latest_event(db,case,binding,"V32_ASYNC_INTEGRITY") or latest_event(db,case,binding,"V32_INTEGRITY_STOP"):reject("EVIDENCE_INTEGRITY_FAILURE")
        ref=p.inputs["intakeResultRef"]
        dispatch=latest_event(db,case,binding,"V32_EXTRACTION_DISPATCH")
        if dispatch and dispatch.payload["manifest_ref"]!=ref: dispatch=None
        event=existing or store_job(db,case,binding,p,"V32_EXTRACTION_FALLBACK",{"manifest_ref":ref,"dispatch_ref":str(dispatch.id) if dispatch else None})
        if dispatch:
            put(db,case,binding,"V32_EXTRACTION_CANCELLED","fallback:"+str(dispatch.id),{"dispatch_ref":str(dispatch.id),"fallback_ref":str(event.id)})
        return {"fallbackRef":str(event.id)}
    if k=="ops.incident.holdAndNotify":
        schedule=p.inputs["scheduleRef"]
        if existing:return {"calcIncidentKey":str(existing.id)}
        f=latest_event(db,case,binding,"V32_JOB_FAILURE")
        if not f or f.payload["error_code"]!="DETERMINISTIC_CALC_FAILURE" or f.payload["schedule_ref"]!=schedule:reject("V32_CALC_FAILURE_NOT_RECORDED")
        if by_key(db,case,binding,"incident-for:"+str(f.id)):reject("V32_FAILURE_ALREADY_HELD")
        incident=store_job(db,case,binding,p,"V32_CALC_INCIDENT",{"schedule_ref":schedule,"failure_ref":str(f.id)})
        put(db,case,binding,"V32_INCIDENT_FAILURE_LINK","incident-for:"+str(f.id),{"incident_ref":str(incident.id)})
        return {"calcIncidentKey":str(incident.id)}
    if k=="ops.incident.verifyResolution":
        inc=find_ref(db,case,binding,p.inputs["calcIncidentKey"],"V32_CALC_INCIDENT")
        if inc.payload["schedule_ref"]!=p.inputs["scheduleRef"]:reject("V32_INCIDENT_SCHEDULE_MISMATCH")
        current_schedule(db,case,p.inputs["scheduleRef"])
        resolved=by_key(db,case,binding,"resolved:"+str(inc.id))
        if not resolved or resolved.event_type!="V32_MSG_INCIDENT_RESOLVED":reject("V32_INCIDENT_NOT_RESOLVED")
        return {}
    if k=="domain.case.markExpired":
        r=db.query(m.CaseEvidenceRequest).filter_by(case_id=case.id,binding_id=binding.id,id=UUID(p.inputs["evidenceRequestId"])).with_for_update().first()
        if not r or r.due_at>now() or r.status not in {"AWAITING_EVIDENCE","EXPIRED"}:reject("V32_EVIDENCE_NOT_EXPIRED")
        if r.status=="AWAITING_EVIDENCE":
            r.status="EXPIRED";r.updated_at=now();r.resolved_at=r.updated_at
        event=existing or store_job(db,case,binding,p,"V32_EVIDENCE_EXPIRED",{"request_id":str(r.id)})
        return {"expiryRef":str(event.id)}
    if k in {"domain.review.supersedeAndReturn","domain.snapshot.reopenEvidenceChange","domain.snapshot.reopenPolicyChange"}:
        v=current_version(db,case)
        state,_=get_version_state(db,v.id)
        reopen=db.query(m.CaseWorkflowReopen).filter_by(case_id=case.id,based_on_version_id=v.id,status="OPEN").first()
        # Never impersonate Maker/Checker or rewrite an immutable frozen version.
        if k=="domain.review.supersedeAndReturn":
            authority_rejected=False
            if state=="CHECKER_CONFIRMED" and not reopen:
                for proposal in db.query(m.CaseOverrideRequest).filter_by(case_id=case.id,version_id=v.id).all():
                    decision=db.query(m.CaseOverrideEvent).filter_by(case_id=case.id,request_id=proposal.id,event_type="REJECTED",actor_role="NAMED_AUTHORITY",proposal_sha256=proposal.proposal_sha256).first()
                    if decision:authority_rejected=True;break
            if state!="RETURNED_TO_MAKER" and not (state=="CHECKER_CONFIRMED" and (reopen or authority_rejected)):reject("V32_AUTHORIZED_RETURN_OR_REOPEN_REQUIRED")
            ev="V32_REWORK";outkey="reworkRef"
        else:
            reason="EVIDENCE_UPDATED" if k.endswith("EvidenceChange") else None
            signal_kind="EVIDENCE_CHANGED" if reason else "POLICY_CHANGED"
            signal_event=by_key(db,case,binding,"v32-change:"+str(v.id)+":"+signal_kind)
            if not signal_event or signal_event.payload.get("version_id")!=str(v.id):reject("V32_CHANGE_SIGNAL_REQUIRED")
            if state!="RETURNED_TO_MAKER" and not (state=="CHECKER_CONFIRMED" and reopen):reject("V32_AUTHORIZED_REOPEN_REQUIRED")
            if reason:
                previous={str(d.get("id")) for d in v.snapshot_data.get("documents",[])}
                if not any(str(d.id) not in previous for d in v31.active_documents(db,case)):
                    reject("V32_NEW_EVIDENCE_NOT_UPLOADED")
            ev="V32_REOPEN_EVIDENCE" if reason else "V32_REOPEN_POLICY";outkey="reopenRef"
        if existing and existing.payload.get("version_id")!=str(v.id):reject("STALE_VERSION")
        event=existing or store_job(db,case,binding,p,ev,{"version_id":str(v.id),"reopen_id":str(reopen.id) if reopen else None,"snapshot_sha256":v.snapshot_sha256})
        return {outkey:str(event.id)}
    if k=="domain.snapshot.markPostExpired":
        v=current_version(db,case)
        if str(v.id)!=p.inputs["analysisVersionId"]:reject("STALE_VERSION")
        anchor=by_key(db,case,binding,"freshness:"+str(v.id))
        if not anchor or anchor.payload["package_ref"]!=p.inputs["exportPackageRef"] or anchor.payload["due_at"]!=p.inputs["freshnessDueAt"] or datetime.fromisoformat(anchor.payload["due_at"])>now():reject("V32_FRESHNESS_NOT_EXPIRED")
        event=existing or store_job(db,case,binding,p,"V32_POST_EXPIRED",{"version_id":str(v.id),"package_ref":p.inputs["exportPackageRef"]})
        return {"expiryRef":str(event.id)}
    if k=="ops.case.stopAndInvalidate":
        failure=latest_event(db,case,binding,"V32_JOB_FAILURE")
        if not failure or failure.payload.get("error_code")!="EVIDENCE_INTEGRITY_FAILURE":reject("V32_INTEGRITY_FAILURE_NOT_RECORDED")
        version=get_latest_case_version(db,case.id)
        event=existing or store_job(db,case,binding,p,"V32_INTEGRITY_STOP",{"version_id":str(version.id) if version else None,"failure_ref":str(failure.id)})
        return {"integrityStopRef":str(event.id)}
    if k=="bank.handoff.manualProcess":
        stop=find_ref(db,case,binding,p.inputs["integrityStopRef"],"V32_INTEGRITY_STOP")
        event=existing or store_job(db,case,binding,p,"V32_MANUAL_HANDOFF_REQUESTED",{"integrity_stop_ref":str(stop.id),"credit_decision":False})
        # Queued referral, not proof the external recipient has accepted it.
        return {"handoffRef":str(event.id)}
    reject("V32_LOCAL_HANDLER_MISSING",422)

def job(db,p,actor,roles,scope):
    _,scope=identity(actor,roles,scope,"WORKFLOW_ORCHESTRATOR")
    spec=c.JOBS.get(p.job_type)
    if not spec or spec.deferred or p.element_id!=spec.element or p.operation_key!=c.operation_key(p.process_key,p.job_key,p.job_type):reject("V32_JOB_IDENTITY_INVALID",422)
    try:
        if set(p.inputs)!=set(spec.inputs):raise ValueError()
        c.checked_inputs(spec,p.inputs)
    except (ValueError,KeyError,TypeError):reject("V32_JOB_INPUT_INVALID",422)
    if p.phase!="failure" and p.error_code is not None:reject("V32_UNEXPECTED_ERROR",422)
    case,binding=context(db,p,scope)
    k=p.job_type
    exempt={"evidence.intake.createManifest","bank.handoff.outOfScope","bank.notify.processingBlocked","ops.case.stopAndInvalidate","bank.handoff.manualProcess","ops.extraction.recordFallback","domain.case.markExpired","domain.snapshot.markPostExpired"}
    if p.phase!="failure" and k not in exempt and old.scope_decision(*v31.current_scope(db,case))!="VALID":reject("SCOPE_CONSENT_BLOCKED")
    if k not in {"ops.case.stopAndInvalidate","bank.handoff.manualProcess","ops.extraction.verifyResult","ops.extraction.recordFallback"} and not (p.phase=="failure" and p.error_code=="EVIDENCE_INTEGRITY_FAILURE"):
        version_guard(db,case.id)
    if p.phase=="failure":
        row=fail_receipt(db,case,binding,p)
        db.commit();return response(p,failure_ref=str(row.id))
    if p.phase!="verify" and p.outputs:reject("V32_UNEXPECTED_OUTPUT",422)
    if k in {"calc.explanation.generateTemplate","domain.review.freezeAndCheckSegregation","domain.export.analysisPackage"}:
        r=v31.receipt(db,case,p.inputs["businessEngineReceiptId"])
        current_schedule(db,case,str(r.schedule_reference_id))
    if k in CALC_TYPES:
        if open_incident(db,case,binding):reject("V32_CALC_INCIDENT_OPEN")
        current_schedule(db,case,p.inputs["scheduleRef"])
    if k in {"bank.handoff.shadowComparison","domain.export.analysisPackage"}:
        version_guard(db,case.id,p.inputs["analysisVersionId"])
        if k=="bank.handoff.shadowComparison":
            check_freshness(db,case,binding,p.inputs["analysisVersionId"],p.inputs["exportPackageRef"])
            shadow_package,shadow_gate=verify_shadow_package(db,case,p.inputs["analysisVersionId"],p.inputs["exportPackageRef"])
            if p.phase=="verify":
                try: checked=c.checked_outputs(spec,p.outputs)
                except (ValueError,TypeError,KeyError):reject("V32_INVALID_JOB_OUTPUT",422)
                # Only a hash-bound readback of the Bridge's attested shadow reference;
                # never an operational decision or proof that external ledger received it.
                store_job(db,case,binding,p,"V32_SHADOW_BRIDGE_VERIFIED",{
                    "version_id":p.inputs["analysisVersionId"],"package_ref":str(shadow_package.id),
                    "package_sha256":shadow_package.package_sha256,"gate_ref":str(shadow_gate.id),
                    "shadow_ref":checked["shadowRef"],"credit_decision":False})
    if k in c.LOCAL or k.startswith("ops.extraction.") or k=="ops.incident.verifyResolution":
        if p.phase=="authorize":return response(p,authorized=True)
        if p.phase!="project":reject("V32_NOT_BRIDGE_JOB",422)
        out=lifecycle(db,case,binding,p)
        out=c.checked_outputs(spec,out)
        db.commit();return response(p,out)
    if k=="calc.scenario.buildProvisional":
        if p.inputs["readinessStatus"]!="INSUFFICIENT_EVIDENCE" or p.inputs["completenessDecision"]!="MISSING_CAN_SUPPLEMENT":reject("V32_PROVISIONAL_NOT_ALLOWED")
        readiness=evaluate_data_readiness(db,case)
        if readiness["status"]!="INSUFFICIENT_EVIDENCE" or readiness["workflow_route_hint"]!="AWAITING_EVIDENCE":reject("V32_PROVISIONAL_STALE")
        if p.phase=="authorize":return response(p,authorized=True)
        if p.phase!="verify":reject("V32_NOT_LOCAL_JOB",422)
        out=c.checked_outputs(spec,p.outputs)
        r=db.query(m.CaseBusinessEngineReceipt).filter_by(case_id=case.id,id=UUID(out["provisionalResultRef"]),result_status="HOLD").first()
        b=db.query(m.CaseFinancialInputBundle).filter_by(case_id=case.id).order_by(m.CaseFinancialInputBundle.bundle_no.desc()).first()
        if not r or not b or r.bundle_id!=b.id or b.readiness_status!="INSUFFICIENT_EVIDENCE" or sha256_json(b.bundle_data)!=b.bundle_sha256 or r.input_bundle_sha256!=b.bundle_sha256 or r.calculation_output is not None or set(r.scenario_references)!={"PROVISIONAL"}:
            reject("V32_PROVISIONAL_RECEIPT_INVALID")
        fresh_bundle(db,case,b,provisional=True)
        return response(p,out)
    # V31 bridge logic retained; V32 adds validations on the edges.
    if k=="evidence.intake.safeValidate" and p.phase=="verify":
        prior=replay(db,case,binding,p)
        if prior and prior.event_type=="V32_INTAKE_REJECTED":
            if prior.payload["manifest_ref"]!=v31.manifest_ref(db,case):reject("MANIFEST_CHANGED")
            return response(p,{"fileStatus":"REJECTED","intakeResultRef":prior.payload["manifest_ref"]})
    if p.phase=="authorize" and k=="evidence.intake.safeValidate":
        if p.inputs["evidenceManifestRef"]!=v31.manifest_ref(db,case):reject("MANIFEST_CHANGED")
    try:legacy=legacy_project(db,p,actor,roles,scope)
    except HTTPException as exc:
        if p.phase=="verify" and k=="evidence.intake.safeValidate" and exc.detail in ("DOSSIER_LIMIT","DOSSIER_PAGE_LIMIT"):
            store_job(db,case,binding,p,"V32_INTAKE_REJECTED",{"reason_code":exc.detail,"manifest_ref":p.inputs["evidenceManifestRef"]})
            db.commit()
            return response(p,{"fileStatus":"REJECTED","intakeResultRef":p.inputs["evidenceManifestRef"]})
        raise
    if p.phase=="authorize":return response(p,authorized=legacy.get("authorized") is True)
    out=legacy["variables"]
    if p.phase=="verify" and k=="evidence.intake.safeValidate" and out["fileStatus"]=="ACCEPTED":
        try:account_dossier(db,case)
        except HTTPException as exc:
            if exc.detail=="EVIDENCE_INTEGRITY_FAILURE":raise
            if isinstance(exc.detail,str) and exc.detail.startswith("V32_DOSSIER_"):
                store_job(db,case,binding,p,"V32_INTAKE_REJECTED",{"reason_code":exc.detail,"manifest_ref":p.inputs["evidenceManifestRef"]})
                out["fileStatus"]="REJECTED"
            else:raise
    if p.phase=="verify" and k=="calc.schedule.validateProposal" and out["scheduleValid"]:
        try:current_schedule(db,case,out["scheduleRef"])
        except HTTPException as exc:
            if exc.detail not in ("V32_SCHEDULE_STALE","V32_INPUT_BUNDLE_STALE") and not isinstance(exc.detail,dict):raise
            out["scheduleValid"]=False;out["scheduleRef"]=None
    if p.phase=="verify" and k=="calc.policy.evaluateThresholds":
        receipt=v31.receipt(db,case,out["businessEngineReceiptId"])
        if str(receipt.schedule_reference_id)!=p.inputs["scheduleRef"]:reject("V32_RECEIPT_SCHEDULE_MISMATCH")
        # Never accept an old calculation receipt after a governed restart/error.
        invalid=db.query(ENTITY).filter(ENTITY.case_id==case.id,ENTITY.binding_id==binding.id,
            ENTITY.event_type.in_({"V32_REWORK","V32_REOPEN_EVIDENCE","V32_REOPEN_POLICY","V32_JOB_FAILURE"})).order_by(ENTITY.created_at.desc()).first()
        if invalid and receipt.created_at<=event_check(invalid).created_at:reject("V32_CALC_RECEIPT_STALE")
    if p.phase=="verify" and k=="domain.export.analysisPackage":
        out["freshnessDueAt"]=freeze_deadline(db,case,binding,p,out)
    if p.phase=="verify" and k=="evidence.intake.processResubmission":
        request=db.query(m.CaseEvidenceRequest).filter_by(id=UUID(p.inputs["evidenceRequestId"]),case_id=case.id,binding_id=binding.id,status="RECEIVED").first()
        res=db.query(m.CaseResubmission).filter_by(id=UUID(out["resubmissionRef"]),case_id=case.id,evidence_request_id=UUID(p.inputs["evidenceRequestId"])).first()
        if not request or not res or sha256_json(res.impact_list)!=res.impact_sha256:reject("V32_RESUBMISSION_NOT_CURRENT")
    out=c.checked_outputs(spec,out)
    db.commit()
    return response(p,out)

def signal(db,p,actor,roles,scope):
    role={"INCIDENT_RESOLVED":"BUSINESS_ENGINE","POLICY_CHANGED":"BANK_POLICY_OWNER",
          "EVIDENCE_RESUBMITTED":"MAKER","EVIDENCE_CHANGED":"MAKER","MAKER_SUBMITTED":"MAKER"}.get(p.kind,"DATA_AI_SERVICE")
    _,scope=identity(actor,roles,scope,role)
    case,binding=context(db,p,scope)
    version_guard(db,case.id)
    if p.kind!="MAKER_SUBMITTED" and old.scope_decision(*v31.current_scope(db,case))!="VALID":reject("SCOPE_CONSENT_BLOCKED")
    if p.kind=="MAKER_SUBMITTED":
        if p.reference!=str(case.id) or p.resolution_reference is not None:reject("V32_START_REFERENCE_INVALID",422)
        key="submitted:"+str(binding.id);event_type="V32_MSG_MAKER_SUBMITTED";payload={"case_ref":str(case.id)}
    elif p.kind=="EVIDENCE_RESUBMITTED":
        try:request_id=UUID(p.reference)
        except ValueError:reject("V32_REQUEST_REFERENCE_INVALID",422)
        req=db.query(m.CaseEvidenceRequest).filter_by(case_id=case.id,binding_id=binding.id,id=request_id,status="RECEIVED").first()
        res=db.query(m.CaseResubmission).filter_by(case_id=case.id,evidence_request_id=request_id).first()
        if p.resolution_reference is not None or not req or not res or sha256_json(res.impact_list)!=res.impact_sha256:reject("V32_RESUBMISSION_NOT_CURRENT")
        key="v32-resubmitted:"+str(req.id);event_type="V32_MSG_EVIDENCE_RESUBMITTED";payload={"request_id":str(req.id),"resubmission_ref":str(res.id)}
    elif p.kind in {"EVIDENCE_CHANGED","POLICY_CHANGED"}:
        v=current_version(db,case)
        if str(v.id)!=p.reference:reject("STALE_VERSION")
        state,_=get_version_state(db,v.id)
        reopen=db.query(m.CaseWorkflowReopen).filter_by(case_id=case.id,based_on_version_id=v.id,status="OPEN").first()
        if state!="RETURNED_TO_MAKER" and not (state=="CHECKER_CONFIRMED" and reopen):reject("V32_AUTHORIZED_RETURN_OR_REOPEN_REQUIRED")
        if p.kind=="EVIDENCE_CHANGED":
            if p.resolution_reference is not None or (reopen and reopen.reason_code!="EVIDENCE_UPDATED"):reject("V32_AUTHORIZED_REOPEN_REQUIRED")
            previous={str(d.get("id")) for d in v.snapshot_data.get("documents",[])}
            if not any(str(d.id) not in previous for d in v31.active_documents(db,case)):reject("V32_NEW_EVIDENCE_NOT_UPLOADED")
            detail=v31.manifest_ref(db,case);event_type="V32_MSG_EVIDENCE_CHANGED"
        else:
            if not p.resolution_reference or not old.REF_RE.fullmatch(p.resolution_reference) or (reopen and reopen.reason_code not in {"POLICY_VERSION_CHANGED","PRODUCT_VERSION_CHANGED"}):reject("V32_POLICY_CHANGE_REFERENCE_REQUIRED")
            detail=p.resolution_reference;event_type="V32_MSG_POLICY_CHANGED"
        valid_receipts=[r for r in v.snapshot_data.get("business_engine_receipts",[]) if r.get("result_status")=="COMPLETED"]
        if not valid_receipts:reject("V32_REVIEW_RECEIPT_REQUIRED")
        cycle=max(valid_receipts,key=lambda r:(str(r.get("received_at")),str(r.get("id"))))["id"]
        c.safe_value("businessEngineReceiptId",cycle)
        key="v32-change:"+str(v.id)+":"+p.kind
        payload={"version_id":str(v.id),"change_ref":detail,"review_receipt_id":cycle}
    elif p.kind=="INCIDENT_RESOLVED":
        if not p.resolution_reference or not old.REF_RE.fullmatch(p.resolution_reference):reject("V32_RESOLUTION_REFERENCE_REQUIRED",422)
        inc=find_ref(db,case,binding,p.reference,"V32_CALC_INCIDENT")
        current_schedule(db,case,inc.payload["schedule_ref"])
        key="resolved:"+str(inc.id)
        payload={"incident_ref":str(inc.id),"resolution_reference":p.resolution_reference}
        existing=by_key(db,case,binding,key)
        if not existing:
            current=open_incident(db,case,binding)
            if not current or current.id!=inc.id:reject("V32_INCIDENT_NOT_CURRENT")
        event_type="V32_MSG_INCIDENT_RESOLVED"
    else:
        if p.resolution_reference is not None:reject("V32_UNEXPECTED_REFERENCE",422)
        try:dispatch=get_dispatch(db,case,binding,p.reference)
        except ValueError:reject("V32_INVALID_EXTRACTION_KEY",422)
        if extraction_fallback(db,case,binding,dispatch):reject("V32_EXTRACTION_CANCELLED")
        if dispatch.payload["manifest_ref"]!=v31.manifest_ref(db,case):reject("V32_EXTRACTION_MANIFEST_STALE")
        status="COMPLETED" if p.kind=="EXTRACTION_COMPLETED" else "FAILED"
        if status=="COMPLETED":verify_extraction(db,case,binding,dispatch)
        key="extract-result:"+dispatch.idempotency_key
        payload={"extraction_operation_key":dispatch.idempotency_key,"status":status}
        event_type="V32_MSG_EXTRACTION_RESULT"
    event=put(db,case,binding,event_type,key,payload)
    db.commit()
    return {"event_id":str(event.id),"status":"QUEUED","camunda_correlated":False}

def message_plan(row, binding):
    event_check(row)
    p=row.payload
    if row.event_type=="V32_MSG_EXTRACTION_RESULT":
        name="Msg_ExtractionResult_V32";key=c.safe_value("extractionOperationKey",p["extraction_operation_key"])
        variables={} # actual status is read from DB by V32 guard
    elif row.event_type=="V32_MSG_INCIDENT_RESOLVED":
        name="Msg_IncidentResolved_V32";key=c.safe_value("calcIncidentKey",p["incident_ref"]);variables={}
    elif row.event_type=="V32_MSG_EVIDENCE_RESUBMITTED":
        name="Msg_EvidenceResubmitted_V32";key=c.safe_value("evidenceRequestId",p["request_id"]);variables={}
    elif row.event_type=="V32_MSG_EVIDENCE_CHANGED":
        name="Msg_EvidenceChanged_V32";key=binding.business_key+":"+c.safe_value("businessEngineReceiptId",p["review_receipt_id"]);variables={}
    elif row.event_type=="V32_MSG_POLICY_CHANGED":
        name="Msg_PolicyOrScheduleChanged_V32";key=binding.business_key+":"+c.safe_value("businessEngineReceiptId",p["review_receipt_id"]);variables={}
    elif row.event_type=="V32_MSG_MAKER_SUBMITTED":
        name="Msg_MakerCaseSubmitted_V32";key=c.safe_value("workflowCorrelationKey",binding.business_key);variables={}
    else:reject("V32_MESSAGE_TYPE_INVALID")
    return {"name":name,"correlationKey":key,"messageId":str(row.id),"timeToLive":3600000,"variables":variables}

def claim_messages(db,p,actor,roles,scope):
    _,scope=identity(actor,roles,scope,"WORKFLOW_ORCHESTRATOR")
    # Dedicated V32 relay reads only exact-definition, scoped communication records.
    # Ordinary Backend claim excludes these records.
    clock=now()
    eligible=(db.query(ENTITY).join(m.CaseWorkflowBinding,ENTITY.binding_id==m.CaseWorkflowBinding.id)
        .filter(m.CaseWorkflowBinding.bank_id==scope,m.CaseWorkflowBinding.process_definition_key==p.definition_key,
                m.CaseWorkflowBinding.status=="ACTIVE",ENTITY.event_type.in_(MSG_TYPES))
        .filter(((ENTITY.status=="PENDING") & (ENTITY.available_at<=clock)) |
            ((ENTITY.status=="IN_FLIGHT") & (ENTITY.locked_until<=clock)))
        .order_by(ENTITY.created_at,ENTITY.id).with_for_update(of=ENTITY,skip_locked=True).limit(p.limit).all())
    output=[]
    for row in eligible:
        # Do not publish after the bounded safe retry window. Advance to the
        # lease state first because V16 only permits PENDING->DEAD_LETTER at 8 attempts.
        if row.attempts>=8:
            row.status="DEAD_LETTER";row.claimed_by=None;row.locked_until=None;row.last_error_code="MAX_DELIVERY_ATTEMPTS";continue
        binding=db.query(m.CaseWorkflowBinding).filter_by(id=row.binding_id).first()
        row.attempts+=1;row.status="IN_FLIGHT";row.claimed_by=p.worker_id;row.locked_until=clock+timedelta(seconds=60)
        db.flush()
        if not binding or binding.status!="ACTIVE" or (clock-row.created_at).total_seconds()>MAX_MESSAGE_AGE:
            row.status="DEAD_LETTER";row.claimed_by=None;row.locked_until=None;row.last_error_code="V32_MESSAGE_WINDOW_EXPIRED";continue
        try:plan=message_plan(row,binding)
        except (HTTPException,ValueError,KeyError,TypeError):
            row.status="DEAD_LETTER";row.claimed_by=None;row.locked_until=None;row.last_error_code="V32_MESSAGE_INVALID";continue
        output.append({"event_id":str(row.id),"attempt":row.attempts,"process_key":binding.process_instance_id,"message":plan})
    db.commit()
    return {"events":output}

def ack_message(db,event_id,p,actor,roles,scope):
    _,scope=identity(actor,roles,scope,"WORKFLOW_ORCHESTRATOR")
    row=db.query(ENTITY).join(m.CaseWorkflowBinding,ENTITY.binding_id==m.CaseWorkflowBinding.id).filter(
        ENTITY.id==event_id,m.CaseWorkflowBinding.bank_id==scope,ENTITY.event_type.in_(MSG_TYPES)).with_for_update(of=ENTITY).first()
    if not row:reject("V32_MESSAGE_NOT_FOUND",404)
    if row.status=="DELIVERED" and p.decision=="DELIVERED" and p.attempt==row.attempts:return {"status":"DELIVERED","duplicate":True}
    clock=now()
    if row.status!="IN_FLIGHT" or row.claimed_by!=p.worker_id or row.attempts!=p.attempt or row.locked_until<=clock:
        reject("V32_RELAY_LEASE_LOST")
    if p.decision=="DELIVERED":
        row.status="DELIVERED";row.delivered_at=clock;row.last_error_code=None
    elif p.decision=="DEAD_LETTER" or row.attempts>=8 or (clock-row.created_at).total_seconds()>MAX_MESSAGE_AGE:
        row.status="DEAD_LETTER";row.last_error_code="V32_MESSAGE_RECONCILIATION_REQUIRED"
    else:
        row.status="PENDING";row.available_at=clock+timedelta(seconds=min(120,5*2**(row.attempts-1)));row.last_error_code="V32_PUBLISH_UNCERTAIN"
    row.claimed_by=None;row.locked_until=None
    db.commit();return {"status":row.status}

DEDICATED_TYPES=MSG_TYPES|{"V32_EXTRACTION_DISPATCH"}

class WorkIn(BaseModel):
    model_config=ConfigDict(extra="forbid")
    case_id: UUID
    process_key: str=Field(pattern=r"^[0-9]{1,20}$")
    definition_key: str=Field(pattern=r"^[0-9]{1,20}$")
    worker_id: str=Field(pattern=r"^[A-Za-z0-9_.:-]{8,120}$")
    attempt: int=Field(ge=1,le=8)
    document_id: UUID|None=None
    decision: Literal["COMPLETED","FAILED","RETRY","INTEGRITY_FAILURE"]|None=None

def claim_extraction(db,p,actor,roles,scope):
    _,scope=identity(actor,roles,scope,"DATA_AI_SERVICE")
    clock=now()
    q=(db.query(ENTITY).join(m.CaseWorkflowBinding,ENTITY.binding_id==m.CaseWorkflowBinding.id)
        .filter(m.CaseWorkflowBinding.bank_id==scope,m.CaseWorkflowBinding.process_definition_key==p.definition_key,
                m.CaseWorkflowBinding.status=="ACTIVE",ENTITY.event_type=="V32_EXTRACTION_DISPATCH")
        .filter(((ENTITY.status=="PENDING") & (ENTITY.available_at<=clock)) |
            ((ENTITY.status=="IN_FLIGHT") & (ENTITY.locked_until<=clock)))
        .order_by(ENTITY.created_at,ENTITY.id).with_for_update(of=ENTITY,skip_locked=True).limit(1))
    result=[]
    for row in q.all():
        if row.attempts>=8:
            row.status="DEAD_LETTER";row.claimed_by=None;row.locked_until=None;row.last_error_code="MAX_DELIVERY_ATTEMPTS";continue
        b=db.query(m.CaseWorkflowBinding).filter_by(id=row.binding_id).first()
        row.attempts+=1;row.status="IN_FLIGHT";row.claimed_by=p.worker_id;row.locked_until=clock+timedelta(minutes=30)
        db.flush()
        if not b or b.status!="ACTIVE" or not event_check(row):reject("V32_DISPATCH_BINDING_INVALID")
        # Return opaque identifiers only. Source bytes are accessed locally by DATA.
        doc_ids=[str(d.id) for d in db.query(m.Document).filter_by(case_id=row.case_id).all() if d.deleted_at is None and d.evidence_status!="SUPERSEDED"]
        result.append({"event_id":str(row.id),"case_id":str(row.case_id),"process_key":b.process_instance_id,
            "definition_key":b.process_definition_key,"attempt":row.attempts,"document_ids":doc_ids})
    db.commit();return {"events":result}

def work_context(db,event_id,p,actor,roles,scope):
    _,scope=identity(actor,roles,scope,"DATA_AI_SERVICE")
    case,binding=context(db,p,scope)
    row=db.query(ENTITY).filter_by(id=event_id,case_id=case.id,binding_id=binding.id,event_type="V32_EXTRACTION_DISPATCH").with_for_update().first()
    if not row:reject("V32_DISPATCH_NOT_FOUND",404)
    event_check(row)
    if row.status!="IN_FLIGHT" or row.claimed_by!=p.worker_id or row.attempts!=p.attempt or not row.locked_until or row.locked_until<=now():
        reject("V32_EXTRACTION_LEASE_LOST")
    return case,binding,row

def process_extraction_document(db,event_id,p,actor,roles,scope):
    if p.document_id is None or p.decision is not None:reject("V32_DOCUMENT_COMMAND_INVALID",422)
    case,binding,row=work_context(db,event_id,p,actor,roles,scope)
    version_guard(db,case.id)
    if extraction_fallback(db,case,binding,row):reject("V32_EXTRACTION_CANCELLED")
    if old.scope_decision(*v31.current_scope(db,case))!="VALID":reject("SCOPE_CONSENT_BLOCKED")
    if row.payload["manifest_ref"]!=v31.manifest_ref(db,case):reject("V32_EXTRACTION_MANIFEST_STALE")
    doc=db.query(m.Document).filter_by(case_id=case.id,id=p.document_id).first()
    if not doc or doc.deleted_at or doc.evidence_status=="SUPERSEDED":reject("V32_DOCUMENT_NOT_ACTIVE")
    try:
        service.process_document(db,case,doc) # actual OCR/parser pipeline; commits on success
    except service.EvidenceIntegrityError:
        db.rollback();reject("EVIDENCE_INTEGRITY_FAILURE")
    except Exception:
        db.rollback();reject("V32_OCR_PROCESS_FAILED")
    return {"document_id":str(p.document_id),"status":"PROCESSED"}

def finish_extraction(db,event_id,p,actor,roles,scope):
    if p.document_id is not None or p.decision is None:reject("V32_FINISH_COMMAND_INVALID",422)
    case,binding,row=work_context(db,event_id,p,actor,roles,scope)
    if extraction_fallback(db,case,binding,row) or row.payload["manifest_ref"]!=v31.manifest_ref(db,case) or old.scope_decision(*v31.current_scope(db,case))!="VALID":
        row.status="DEAD_LETTER";row.last_error_code="V32_EXTRACTION_CANCELLED"
    elif p.decision=="RETRY" and row.attempts<8:
        row.status="PENDING";row.available_at=now()+timedelta(seconds=min(120,5*2**(row.attempts-1)));row.last_error_code="V32_OCR_RETRY"
    else:
        status=p.decision if p.decision!="RETRY" else "FAILED"
        if status=="COMPLETED":verify_extraction(db,case,binding,row)
        # An integrity failure is distinct from an OCR outage. Guard raises
        # evidence-integrity BPMN error on receipt instead of manual extraction.
        if status=="INTEGRITY_FAILURE":
            put(db,case,binding,"V32_ASYNC_INTEGRITY","integrity:"+str(row.id),{"dispatch_ref":str(row.id)})
        put(db,case,binding,"V32_MSG_EXTRACTION_RESULT","extract-result:"+row.idempotency_key,
            {"extraction_operation_key":row.idempotency_key,"status":status})
        row.status="DELIVERED";row.delivered_at=now();row.last_error_code=None
    row.claimed_by=None;row.locked_until=None
    db.commit();return {"status":row.status}

class ProvisionalIn(BaseModel):
    model_config=ConfigDict(extra="forbid")
    case_id: UUID
    process_key: str=Field(pattern=r"^[0-9]{1,20}$")
    definition_key: str=Field(pattern=r"^[0-9]{1,20}$")

def provisional_input(db,p,actor,roles,scope):
    actor,scope=identity(actor,roles,scope,"BUSINESS_ENGINE")
    case,binding=context(db,p,scope)
    version_guard(db,case.id)
    if old.scope_decision(*v31.current_scope(db,case))!="VALID":reject("SCOPE_CONSENT_BLOCKED")
    readiness=evaluate_data_readiness(db,case)
    if readiness["status"]!="INSUFFICIENT_EVIDENCE" or readiness["workflow_route_hint"]!="AWAITING_EVIDENCE":reject("V32_PROVISIONAL_NOT_ALLOWED")
    from app.data_handoff import build_financial_input_payload
    payload=build_financial_input_payload(db,case,readiness,allow_provisional=True)
    digest=sha256_json(payload)
    latest=db.query(m.CaseFinancialInputBundle).filter_by(case_id=case.id).order_by(m.CaseFinancialInputBundle.bundle_no.desc()).first()
    if latest and latest.bundle_sha256==digest and latest.readiness_status=="INSUFFICIENT_EVIDENCE":
        row=latest
    else:
        row=m.CaseFinancialInputBundle(id=uuid4(),case_id=case.id,bundle_no=latest.bundle_no+1 if latest else 1,
            readiness_status="INSUFFICIENT_EVIDENCE",readiness=readiness,bundle_data=payload,bundle_sha256=digest,created_by=actor)
        db.add(row);db.flush()
        put(db,case,binding,"V32_PROVISIONAL_BUNDLE","v32-provisional:"+str(row.id),{"bundle_id":str(row.id),"bundle_sha256":digest,"operational_use_allowed":False})
    db.commit()
    return {"bundle_id":str(row.id),"bundle_sha256":digest,"readiness_status":"INSUFFICIENT_EVIDENCE","operational_use_allowed":False,"bundle_data":payload}
