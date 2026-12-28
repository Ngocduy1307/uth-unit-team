"""Offline lifecycle/worker regression. Fake store models constraints in test only;
real PostgreSQL transaction/concurrency/Zeebe acceptance is a separate V33 gate."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4, UUID
import json
import shutil
import httpx
import pytest
from fastapi import HTTPException
from app import camunda_v32 as a, models as m
from camunda import v32_contract as c
from camunda.v32_worker import Worker,parse_job,JobBlocked
from camunda.v32_extraction_worker import ExtractionWorker
from app.workflow_integration import sha256_json
from scripts.check_camunda_v32 import check

CASE=uuid4(); BIND=uuid4(); DEF="2251799813686749"; PROC="2251799813686750"; JOB="2251799813686751"; TENANT="<default>"
SCHED=str(uuid4()); MANIFEST=str(uuid4()); VERSION=uuid4(); CORR="v32:"+str(uuid4())
def raw(k,inputs=None,job=JOB):
    return {"type":k,"jobKey":job,"processInstanceKey":PROC,"processDefinitionKey":DEF,
            "processDefinitionId":c.PROCESS_ID,"elementId":c.JOBS[k].element,"tenantId":TENANT,"kind":"BPMN_ELEMENT",
            "retries":3,"variables":{"caseId":str(CASE),"bankId":"UNIT","workflowCorrelationKey":CORR,**(inputs or {})}}
def cmd(k,inputs=None,job=JOB,phase="project",error=None):
    j=parse_job(raw(k,inputs,job),k,DEF,TENANT)
    return a.JobIn(**j.envelope(phase,error_code=error))

class Query:
    def __init__(self,rows):self.rows=list(rows)
    def filter_by(self,**kw):return Query([x for x in self.rows if all(getattr(x,k,None)==v for k,v in kw.items())])
    def with_for_update(self,*args,**kw):return self
    def populate_existing(self):return self
    def order_by(self,*args):
        if self.rows and all(getattr(x,"created_at",None) for x in self.rows):self.rows.sort(key=lambda x:x.created_at,reverse=True)
        return self
    def first(self):return self.rows[0] if self.rows else None
    def all(self):return self.rows

class Store:
    def __init__(self):
        self.rows={};self.commits=0;self.flushes=0
    def query(self,model):return Query(self.rows.get(model,[]))
    def add(self,obj):self.rows.setdefault(type(obj),[]).append(obj)
    def flush(self):self.flushes+=1
    def commit(self):self.commits+=1
    def rollback(self):pass

@pytest.fixture
def ctx(monkeypatch):
    db=Store();case=SimpleNamespace(id=CASE,bank_id="UNIT")
    binding=SimpleNamespace(id=BIND,case_id=CASE,bank_id="UNIT",process_instance_id=PROC,process_definition_key=DEF,business_key=CORR,status="ACTIVE")
    monkeypatch.setattr(a,"context",lambda *args:(case,binding))
    monkeypatch.setattr(a,"version_guard",lambda *args:None)
    monkeypatch.setattr(a.v31,"current_scope",lambda *args:("IN_SCOPE","GRANTED"))
    monkeypatch.setattr(a.v31,"manifest_ref",lambda *args:MANIFEST)
    monkeypatch.setattr(a.v31,"validate_intake",lambda *args:None)
    monkeypatch.setattr(a,"account_dossier",lambda *args:{"document_count":1,"page_units":1,"csv_rows":0})
    monkeypatch.setattr(a,"current_schedule",lambda *args:None)
    return db,case,binding
def err(code,fn,*args):
    with pytest.raises(HTTPException) as ex:fn(*args)
    assert ex.value.detail==code

def test_static_and_regeneration():
    from camunda.generate_v32 import generate,BASE
    old=[p.read_bytes() for p in sorted(BASE.iterdir()) if p.is_file()]
    generate()
    assert old==[p.read_bytes() for p in sorted(BASE.iterdir()) if p.is_file()]
    assert check()["job_types"]==33

@pytest.mark.parametrize("field,value",[("tenantId","other"),("processDefinitionKey","0"),("jobKey","bad"),("elementId","unrelated"),("processDefinitionId","other"),("retries",0),("kind","TASK_LISTENER")])
def test_parse_context_fails_closed(field,value):
    k="ops.incident.holdAndNotify";r=raw(k,{"scheduleRef":SCHED});r[field]=value
    with pytest.raises(JobBlocked):parse_job(r,k,DEF,TENANT)

def test_operation_identity_changes_across_jobs():
    k="domain.review.supersedeAndReturn"
    assert cmd(k).operation_key==cmd(k).operation_key
    assert cmd(k).operation_key!=cmd(k,job="2").operation_key
    assert cmd(k).operation_key.startswith("v32:")
def test_scope_roles_separated():
    err("V32_DEDICATED_ROLE_REQUIRED",a.identity,"actor","MAKER","UNIT","WORKFLOW_ORCHESTRATOR")
    err("V32_DEDICATED_ROLE_REQUIRED",a.identity,"actor","WORKFLOW_ORCHESTRATOR,MAKER","UNIT","WORKFLOW_ORCHESTRATOR")
def test_exact_output_allowlist():
    with pytest.raises(ValueError):c.checked_outputs(c.JOBS["ops.incident.verifyResolution"],{"creditApproved":True})
    with pytest.raises(ValueError):c.checked_outputs(c.JOBS["ops.extraction.verifyResult"],{"extractionStatus":"ALMOST_DONE"})

def test_dispatch_replay_one_record(ctx):
    db,case,binding=ctx;p=cmd("evidence.ai.classifyAndExtract",{"intakeResultRef":MANIFEST})
    first=a.lifecycle(db,case,binding,p);second=a.lifecycle(db,case,binding,p)
    assert first==second=={"extractionOperationKey":p.operation_key}
    assert len(db.rows[a.ENTITY])==1
    assert db.rows[a.ENTITY][0].payload["manifest_ref"]==MANIFEST
def test_dispatch_key_reuse_with_altered_input_conflict(ctx):
    db,case,binding=ctx;p=cmd("evidence.ai.classifyAndExtract",{"intakeResultRef":MANIFEST})
    a.lifecycle(db,case,binding,p)
    other=p.model_copy(update={"inputs":{"intakeResultRef":str(uuid4())}})
    err("V32_IDEMPOTENCY_CONFLICT",a.lifecycle,db,case,binding,other)
def test_outbox_content_hash_conflict(ctx):
    db,case,binding=ctx
    a.put(db,case,binding,"TEST_EVENT","test:key",{"ref":"A"})
    err("V32_IDEMPOTENCY_CONFLICT",a.put,db,case,binding,"TEST_EVENT","test:key",{"ref":"B"})
    row=db.rows[a.ENTITY][0];row.payload={"ref":"TAMPER"}
    err("V32_EVENT_HASH_MISMATCH",a.event_check,row)
def test_dispatch_after_fallback_is_blocked(ctx):
    db,case,binding=ctx
    fallback=cmd("ops.extraction.recordFallback",{"intakeResultRef":MANIFEST},job="3")
    a.lifecycle(db,case,binding,fallback)
    err("V32_EXTRACTION_CANCELLED",a.lifecycle,db,case,binding,cmd("evidence.ai.classifyAndExtract",{"intakeResultRef":MANIFEST}))
def test_timeout_cancels_existing_operation_and_late_result(ctx):
    db,case,binding=ctx;p=cmd("evidence.ai.classifyAndExtract",{"intakeResultRef":MANIFEST})
    a.lifecycle(db,case,binding,p)
    fallback=cmd("ops.extraction.recordFallback",{"intakeResultRef":MANIFEST},job="3")
    assert a.lifecycle(db,case,binding,fallback)==a.lifecycle(db,case,binding,fallback)
    signal=a.SignalIn(case_id=CASE,process_key=PROC,definition_key=DEF,kind="EXTRACTION_COMPLETED",reference=p.operation_key)
    err("V32_EXTRACTION_CANCELLED",a.signal,db,signal,"ocr","DATA_AI_SERVICE","UNIT")
    err("V32_EXTRACTION_CANCELLED",a.lifecycle,db,case,binding,p)
def test_callback_cannot_claim_completed_without_actual_pipeline(ctx,monkeypatch):
    db,case,binding=ctx;p=cmd("evidence.ai.classifyAndExtract",{"intakeResultRef":MANIFEST})
    a.lifecycle(db,case,binding,p)
    monkeypatch.setattr(a.v31,"active_documents",lambda *args:[SimpleNamespace(id=uuid4(),sha256="a"*64,processing_status="COMPLETED")])
    signal=a.SignalIn(case_id=CASE,process_key=PROC,definition_key=DEF,kind="EXTRACTION_COMPLETED",reference=p.operation_key)
    err("V32_EXTRACTION_INCOMPLETE",a.signal,db,signal,"ocr","DATA_AI_SERVICE","UNIT")
def test_callback_replay_and_conflict(ctx,monkeypatch):
    db,case,binding=ctx;p=cmd("evidence.ai.classifyAndExtract",{"intakeResultRef":MANIFEST})
    a.lifecycle(db,case,binding,p);monkeypatch.setattr(a,"verify_extraction",lambda *args:True)
    signal=a.SignalIn(case_id=CASE,process_key=PROC,definition_key=DEF,kind="EXTRACTION_COMPLETED",reference=p.operation_key)
    x=a.signal(db,signal,"ocr","DATA_AI_SERVICE","UNIT")
    assert x==a.signal(db,signal,"ocr","DATA_AI_SERVICE","UNIT")
    err("V32_IDEMPOTENCY_CONFLICT",a.signal,db,signal.model_copy(update={"kind":"EXTRACTION_FAILED"}),"ocr","DATA_AI_SERVICE","UNIT")
    verify=cmd("ops.extraction.verifyResult",{"extractionOperationKey":p.operation_key},job="3")
    assert a.lifecycle(db,case,binding,verify)=={"extractionStatus":"COMPLETED"}
def test_extraction_message_without_receipt_is_blocked(ctx):
    db,case,binding=ctx;p=cmd("evidence.ai.classifyAndExtract",{"intakeResultRef":MANIFEST})
    a.lifecycle(db,case,binding,p)
    err("V32_EXTRACTION_RESULT_NOT_RECORDED",a.lifecycle,db,case,binding,cmd("ops.extraction.verifyResult",{"extractionOperationKey":p.operation_key},job="3"))
def test_incident_hold_requires_failure_and_resolves_once(ctx):
    db,case,binding=ctx
    hold=cmd("ops.incident.holdAndNotify",{"scheduleRef":SCHED},job="4")
    err("V32_CALC_FAILURE_NOT_RECORDED",a.lifecycle,db,case,binding,hold)
    failure=cmd("calc.affordability.residualAndRatio",{"scheduleRef":SCHED},phase="failure",error="DETERMINISTIC_CALC_FAILURE")
    assert a.fail_receipt(db,case,binding,failure).id==a.fail_receipt(db,case,binding,failure).id
    out=a.lifecycle(db,case,binding,hold)
    assert out==a.lifecycle(db,case,binding,hold)
    verify=cmd("ops.incident.verifyResolution",{"calcIncidentKey":out["calcIncidentKey"],"scheduleRef":SCHED},job="5")
    err("V32_INCIDENT_NOT_RESOLVED",a.lifecycle,db,case,binding,verify)
    signal=a.SignalIn(case_id=CASE,process_key=PROC,definition_key=DEF,kind="INCIDENT_RESOLVED",reference=out["calcIncidentKey"],resolution_reference="fix-123")
    err("V32_DEDICATED_ROLE_REQUIRED",a.signal,db,signal,"orchestrator","WORKFLOW_ORCHESTRATOR","UNIT")
    assert a.signal(db,signal,"engine","BUSINESS_ENGINE","UNIT")==a.signal(db,signal,"engine","BUSINESS_ENGINE","UNIT")
    assert a.lifecycle(db,case,binding,verify)=={}
    assert a.open_incident(db,case,binding) is None
def test_incident_resolution_reject_wrong_schedule(ctx):
    db,case,binding=ctx
    failure=cmd("calc.affordability.residualAndRatio",{"scheduleRef":SCHED},phase="failure",error="DETERMINISTIC_CALC_FAILURE")
    a.fail_receipt(db,case,binding,failure)
    out=a.lifecycle(db,case,binding,cmd("ops.incident.holdAndNotify",{"scheduleRef":SCHED},job="4"))
    verify=cmd("ops.incident.verifyResolution",{"calcIncidentKey":out["calcIncidentKey"],"scheduleRef":str(uuid4())},job="5")
    err("V32_INCIDENT_SCHEDULE_MISMATCH",a.lifecycle,db,case,binding,verify)
def test_failure_code_allowlist(ctx):
    db,case,binding=ctx
    f=cmd("calc.affordability.residualAndRatio",{"scheduleRef":SCHED},phase="failure",error="EVIDENCE_INTEGRITY_FAILURE")
    err("V32_UNEXPECTED_BPMN_ERROR",a.fail_receipt,db,case,binding,f)
def test_expiry_serialized_replay(ctx):
    db,case,binding=ctx
    req=m.CaseEvidenceRequest(id=uuid4(),case_id=CASE,binding_id=BIND,status="AWAITING_EVIDENCE",due_at=a.now()-timedelta(seconds=1))
    db.add(req);p=cmd("domain.case.markExpired",{"evidenceRequestId":str(req.id)})
    x=a.lifecycle(db,case,binding,p)
    assert req.status=="EXPIRED" and req.resolved_at and x==a.lifecycle(db,case,binding,p)
@pytest.mark.parametrize("status,delta",[("AWAITING_EVIDENCE",30),("RECEIVED",-30),("CANCELLED",-30)])
def test_expiry_rejects_early_or_resubmitted(ctx,status,delta):
    db,case,binding=ctx
    req=m.CaseEvidenceRequest(id=uuid4(),case_id=CASE,binding_id=BIND,status=status,due_at=a.now()+timedelta(seconds=delta));db.add(req)
    err("V32_EVIDENCE_NOT_EXPIRED",a.lifecycle,db,case,binding,cmd("domain.case.markExpired",{"evidenceRequestId":str(req.id)}))
def test_rework_never_forges_checker(ctx,monkeypatch):
    db,case,binding=ctx;v=SimpleNamespace(id=VERSION,snapshot_sha256="a"*64)
    monkeypatch.setattr(a,"current_version",lambda *args:v)
    monkeypatch.setattr(a,"get_version_state",lambda *args:("FROZEN",[]))
    p=cmd("domain.review.supersedeAndReturn")
    err("V32_AUTHORIZED_RETURN_OR_REOPEN_REQUIRED",a.lifecycle,db,case,binding,p)
    monkeypatch.setattr(a,"get_version_state",lambda *args:("RETURNED_TO_MAKER",[]))
    assert a.lifecycle(db,case,binding,p)==a.lifecycle(db,case,binding,p)
    assert list(db.rows)==[a.ENTITY]
def test_reopen_requires_authenticated_change_signal(ctx,monkeypatch):
    db,case,binding=ctx;v=SimpleNamespace(id=VERSION,snapshot_sha256="a"*64)
    monkeypatch.setattr(a,"current_version",lambda *args:v)
    monkeypatch.setattr(a,"get_version_state",lambda *args:("RETURNED_TO_MAKER",[]))
    err("V32_CHANGE_SIGNAL_REQUIRED",a.lifecycle,db,case,binding,cmd("domain.snapshot.reopenPolicyChange"))
def test_integrity_stop_and_manual_referral(ctx,monkeypatch):
    db,case,binding=ctx;monkeypatch.setattr(a,"get_latest_case_version",lambda *args:None)
    p=cmd("ops.case.stopAndInvalidate")
    err("V32_INTEGRITY_FAILURE_NOT_RECORDED",a.lifecycle,db,case,binding,p)
    failure=cmd("evidence.intake.safeValidate",{"evidenceManifestRef":MANIFEST},job="2",phase="failure",error="EVIDENCE_INTEGRITY_FAILURE")
    a.fail_receipt(db,case,binding,failure);stop=a.lifecycle(db,case,binding,p)
    referral=cmd("bank.handoff.manualProcess",stop,job="3")
    assert a.lifecycle(db,case,binding,referral)==a.lifecycle(db,case,binding,referral)
    assert db.rows[a.ENTITY][-1].payload["credit_decision"] is False
def test_version_guard_immediate_integrity_and_stale():
    db=MagicMock();row=SimpleNamespace(event_type="V32_JOB_FAILURE",payload={"error_code":"EVIDENCE_INTEGRITY_FAILURE"})
    row.payload_sha256=sha256_json(row.payload)
    db.query.return_value.filter.return_value.all.return_value=[row]
    err("V32_INTEGRITY_STOPPED",a.version_guard,db,CASE)
    row.event_type="V32_REWORK";row.payload={"version_id":str(VERSION)};row.payload_sha256=sha256_json(row.payload)
    err("STALE_VERSION",a.version_guard,db,CASE,VERSION)
    a.version_guard(db,CASE,uuid4())
def test_version_guard_freshness_deadline():
    db=MagicMock();row=SimpleNamespace(event_type="V32_FRESHNESS_ANCHOR",payload={"version_id":str(VERSION),"due_at":(a.now()-timedelta(seconds=1)).isoformat()})
    row.payload_sha256=sha256_json(row.payload);db.query.return_value.filter.return_value.all.return_value=[row]
    err("V32_FRESHNESS_ALREADY_EXPIRED",a.version_guard,db,CASE,VERSION)
def test_freshness_deadline_immutable(ctx,monkeypatch):
    db,case,binding=ctx
    p=cmd("domain.export.analysisPackage",{"analysisVersionId":str(VERSION),"businessEngineReceiptId":str(uuid4())},phase="verify")
    out={"exportPackageRef":str(uuid4()),"reviewExported":True}
    monkeypatch.setenv("V32_FRESHNESS_SECONDS","600")
    monkeypatch.setattr(a.v31,"version",lambda *args:SimpleNamespace(created_at=a.now()))
    due=a.freeze_deadline(db,case,binding,p,out)
    monkeypatch.setenv("V32_FRESHNESS_SECONDS","900")
    assert due==a.freeze_deadline(db,case,binding,p,out)
    err("V32_FRESHNESS_PACKAGE_CONFLICT",a.freeze_deadline,db,case,binding,p,{**out,"exportPackageRef":str(uuid4())})
def test_freshness_expiry_requires_committed_due_time(ctx,monkeypatch):
    db,case,binding=ctx;pkg=str(uuid4());due=(a.now()-timedelta(seconds=1)).isoformat()
    monkeypatch.setattr(a,"current_version",lambda *args:SimpleNamespace(id=VERSION))
    a.put(db,case,binding,"V32_FRESHNESS_ANCHOR","freshness:"+str(VERSION),{"package_ref":pkg,"due_at":due})
    p=cmd("domain.snapshot.markPostExpired",{"analysisVersionId":str(VERSION),"exportPackageRef":pkg,"freshnessDueAt":due})
    assert a.lifecycle(db,case,binding,p)==a.lifecycle(db,case,binding,p)
def test_dossier_actual_pdf_counts_and_csv_rows(tmp_path,monkeypatch):
    import fitz
    pdf=tmp_path/"source.pdf";d=fitz.open();d.new_page();d.new_page();d.save(pdf);d.close()
    csv=tmp_path/"source.csv";csv.write_text("a,b\n1,2\n3,4\n",encoding="utf8")
    docs=[SimpleNamespace(path=pdf),SimpleNamespace(path=csv)]
    monkeypatch.setattr(a.v31,"active_documents",lambda *args:docs)
    def copy(doc):
        dst=tmp_path/("copy"+doc.path.suffix);shutil.copy(doc.path,dst);return dst
    monkeypatch.setattr(a.service,"_verified_processing_copy",copy)
    assert a.account_dossier(None,None)=={"document_count":2,"page_units":2,"csv_rows":2}
    monkeypatch.setattr(a.settings,"max_pdf_pages",1)
    err("V32_DOSSIER_PAGE_LIMIT",a.account_dossier,None,None)
    assert not list(tmp_path.glob("copy*"))
    monkeypatch.setattr(a.settings,"max_pdf_pages",100)
    monkeypatch.setattr(a.settings,"max_csv_rows",1)
    err("V32_DOSSIER_ROW_LIMIT",a.account_dossier,None,None)
    assert not list(tmp_path.glob("copy*"))
def test_fresh_bundle_detects_revised_values(monkeypatch):
    import app.data_handoff as dh
    b=SimpleNamespace(bundle_data={"readiness":{"status":"READY"},"rows":[{"id":1},{"id":2}]})
    monkeypatch.setattr(a,"evaluate_data_readiness",lambda *args:{"status":"READY_FOR_BUSINESS_ENGINE"})
    monkeypatch.setattr(dh,"build_financial_input_payload",lambda *args,**kwargs:{"readiness":{"status":"READY"},"rows":[{"id":2},{"id":1}]})
    a.fresh_bundle(None,None,b)
    monkeypatch.setattr(dh,"build_financial_input_payload",lambda *args,**kwargs:{"readiness":{"status":"READY"},"rows":[{"id":3},{"id":1}]})
    err("V32_INPUT_BUNDLE_STALE",a.fresh_bundle,None,None,b)
def test_relay_payload_has_no_domain_variables(ctx):
    db,case,binding=ctx;p=cmd("evidence.ai.classifyAndExtract",{"intakeResultRef":MANIFEST})
    row=a.put(db,case,binding,"V32_MSG_EXTRACTION_RESULT","extract-result:"+p.operation_key,{"extraction_operation_key":p.operation_key,"status":"COMPLETED"})
    msg=a.message_plan(row,binding)
    assert msg["messageId"]==str(row.id) and msg["correlationKey"]==p.operation_key and msg["variables"]=={}
def test_review_message_is_bound_to_process_and_receipt(ctx):
    db,case,binding=ctx;receipt=str(uuid4())
    row=a.put(db,case,binding,"V32_MSG_POLICY_CHANGED","change:key",{"version_id":str(VERSION),"review_receipt_id":receipt,"change_ref":"policy-v2"})
    msg=a.message_plan(row,binding)
    assert msg["correlationKey"]==CORR+":"+receipt
def test_relay_ack_rejects_old_lease_attempt(monkeypatch):
    db=MagicMock();row=SimpleNamespace(status="IN_FLIGHT",claimed_by="worker-123",attempts=2,locked_until=a.now()+timedelta(seconds=20))
    db.query.return_value.join.return_value.filter.return_value.with_for_update.return_value.first.return_value=row
    p=a.AckIn(worker_id="worker-123",attempt=1,decision="DELIVERED")
    err("V32_RELAY_LEASE_LOST",a.ack_message,db,uuid4(),p,"worker","WORKFLOW_ORCHESTRATOR","UNIT")

def worker(handler):
    return Worker(httpx.Client(transport=httpx.MockTransport(handler)),cluster="https://camunda.invalid",data="https://data.invalid",bridge="https://backend.invalid",
        definition=DEF,tenant=TENANT,camunda_token="camunda",bridge_token="bridge",data_token="data",signing_kid="kid",signing_secret="secret")
def test_durable_error_before_camunda_boundary():
    k="calc.affordability.residualAndRatio";order=[]
    def handler(req):
        body=json.loads(req.content);order.append((req.url.host,req.url.path,body.get("phase")))
        if req.url.host=="data.invalid":
            return httpx.Response(200,json={"contract":c.CONTRACT,"operation_key":body["operation_key"],"authorized":True,"failure_ref":str(uuid4())})
        if req.url.host=="backend.invalid":
            assert req.headers["Idempotency-Key"]==body["operation_key"]
            return httpx.Response(200,json={"contract":c.CONTRACT,"operation_key":body["operation_key"],"status":"BPMN_ERROR","error_code":"DETERMINISTIC_CALC_FAILURE"})
        assert body["errorCode"]=="DETERMINISTIC_CALC_FAILURE"
        return httpx.Response(204)
    worker(handler).run_job(raw(k,{"scheduleRef":SCHED}),k)
    assert order[-2][2]=="failure" and order[-1][1].endswith("/error")
def test_no_boundary_when_failure_receipt_write_fails():
    k="calc.affordability.residualAndRatio";calls=[]
    def handler(req):
        body=json.loads(req.content);calls.append(req.url.host)
        if req.url.host=="data.invalid":
            if body["phase"]=="failure":return httpx.Response(503)
            return httpx.Response(200,json={"contract":c.CONTRACT,"operation_key":body["operation_key"],"authorized":True})
        assert req.url.host=="backend.invalid"
        return httpx.Response(200,json={"contract":c.CONTRACT,"operation_key":body["operation_key"],"status":"BPMN_ERROR","error_code":"DETERMINISTIC_CALC_FAILURE"})
    worker(handler).run_job(raw(k,{"scheduleRef":SCHED}),k)
    assert calls==["data.invalid","backend.invalid","data.invalid"]
def test_g4_never_calls_bridge():
    k="bank.handoff.operationalCreditDecision"
    def handler(req):
        assert req.url.host=="camunda.invalid" and req.url.path.endswith("/failure")
        assert json.loads(req.content)["retries"]==0
        return httpx.Response(204)
    worker(handler).run_job(raw(k,{"exportPackageRef":str(uuid4()),"analysisVersionId":str(VERSION)}),k)
def test_relay_uncertain_publish_sends_retry_not_delivery():
    event_id=str(uuid4());order=[]
    def handler(req):
        b=json.loads(req.content);order.append((req.url.path,b))
        if req.url.path.endswith("/claim"):
            return httpx.Response(200,json={"events":[{"event_id":event_id,"attempt":2,"message":{"name":"Msg_IncidentResolved_V32","messageId":event_id,"correlationKey":str(uuid4()),"timeToLive":3600000,"variables":{}}}]})
        if req.url.host=="camunda.invalid":return httpx.Response(503)
        return httpx.Response(200,json={"status":"PENDING"})
    worker(handler).relay_once("UNIT","worker-123")
    assert order[-1][1]["decision"]=="RETRY" and order[-1][1]["attempt"]==2
def test_real_extraction_consumer_http_calls_without_camunda():
    event_id=str(uuid4());doc=str(uuid4());order=[]
    def handler(req):
        b=json.loads(req.content);order.append((req.url.path,b))
        assert req.headers["X-Actor-Roles"]=="DATA_AI_SERVICE"
        if req.url.path.endswith("/claim"):
            return httpx.Response(200,json={"events":[{"event_id":event_id,"case_id":str(CASE),"process_key":PROC,"definition_key":DEF,"attempt":1,"document_ids":[doc]}]})
        if req.url.path.endswith("/process"):return httpx.Response(200,json={"document_id":doc,"status":"PROCESSED"})
        return httpx.Response(200,json={"status":"DELIVERED"})
    w=ExtractionWorker(httpx.Client(transport=httpx.MockTransport(handler)),data="https://data.invalid",definition=DEF,scope="UNIT",token="token",kid="kid",secret="secret")
    w.consume_once()
    assert order[-1][1]["decision"]=="COMPLETED" and order[1][1]["document_id"]==doc
def test_v32_endpoints_never_use_generic_idempotency_cache():
    from fastapi.testclient import TestClient
    from app.main import app
    client=TestClient(app)
    for path in ("/api/v1/workflow/v32/job","/api/v1/workflow/v32/signal","/api/v1/workflow/v32/messages/claim","/api/v1/workflow/v32/extraction/claim","/api/v1/workflow/v32/provisional-input"):
        r=client.post(path,headers={"Idempotency-Key":"v32:cached-response"},json={})
        assert r.status_code==400
        assert not any(x.get("name","").lower()=="idempotency-key" for x in app.openapi()["paths"][path]["post"].get("parameters",[]))

def test_v32_correlation_key_must_be_generated_before_process_start():
    k="domain.review.supersedeAndReturn";r=raw(k)
    r["variables"]["workflowCorrelationKey"]="not-a-v32-key"
    with pytest.raises(JobBlocked):parse_job(r,k,DEF,TENANT)
def test_initial_message_uses_preallocated_correlation_key(ctx):
    db,case,binding=ctx
    msg=a.put(db,case,binding,"V32_MSG_MAKER_SUBMITTED","submitted:"+str(BIND),{"case_ref":str(CASE)})
    assert a.message_plan(msg,binding)["correlationKey"]==CORR
def test_dedicated_extraction_cannot_be_claimed_by_generic_relay():
    assert "V32_EXTRACTION_DISPATCH" in a.DEDICATED_TYPES
    assert "V32_CALC_INCIDENT" not in a.DEDICATED_TYPES
def test_provisional_only_empty_financial_scenario_is_not_a_completed_receipt():
    from app.schemas import BusinessEngineReceiptIn
    p=BusinessEngineReceiptIn(bundle_id=uuid4(),input_bundle_sha256="a"*64,calculation_reference="hold-1",
        calculation_version="external",policy_reference="p",policy_version="1",product_code="u",product_version="1",
        product_sha256="a"*64,policy_sha256="b"*64,result_status="HOLD",scenario_references={"PROVISIONAL":"draft-1"},
        output_sha256="c"*64,received_at=a.now())
    assert p.calculation_output is None and p.result_status=="HOLD"
def test_v32_contract_catalog_covers_every_local_route():
    from scripts.generate_camunda_v32_contract import generate
    from app.main import app
    generate()
    contract=json.loads((Path(__file__).resolve().parents[1]/"contracts/camunda-v32-job-contract.json").read_text())
    assert {j["job_type"] for j in contract["jobs"]}==set(c.JOBS)
    for path in contract["local_routes"]:assert path in app.openapi()["paths"]
