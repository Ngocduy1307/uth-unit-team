"""V31 regression coverage; mock transport only, never talks to live Camunda."""
import json
import itertools
import uuid
from pathlib import Path
from unittest.mock import MagicMock
import httpx
import pytest
from lxml import etree as E
from fastapi import HTTPException
from app import models
from app.camunda_v31 import JobProjectionIn, scoped_context, project
from app.security import verify_service_assertion
from camunda.v31_contract import *
from camunda.v31_worker import Worker, JobBlocked, parse_job
from scripts.check_camunda_v31 import check

CASE=str(uuid.uuid4())
DEF="2251799813686749"
PROC="2251799813686750"
KEY="2251799813686751"
TENANT="<default>"
JOB="evidence.intake.createManifest"

def raw(job=JOB,variables=None):
    return {"type":job,"jobKey":KEY,"processInstanceKey":PROC,"processDefinitionKey":DEF,
            "processDefinitionId":PROCESS_ID,"elementId":JOBS[job].element,"tenantId":TENANT,
            "kind":"BPMN_ELEMENT","retries":3,"variables":{"caseId":CASE,"bankId":"UNIT",**(variables or {})}}

def worker(handler):
    return Worker(httpx.Client(transport=httpx.MockTransport(handler)),cluster="https://camunda.invalid",data="https://data.invalid",
        bridge="https://backend.invalid",definition=DEF,tenant=TENANT,camunda_token="test",bridge_token="bridge-test",
        data_token="data-test",signing_kid="test",signing_secret="test-secret")

def test_static_bpmn_and_immutable_migrations():
    assert check()["job_types"]==30

def test_model_digest_reproducible():
    from camunda.generate_v31 import generate,BASE
    paths=[BASE/"income-affordability-analysis_v1.1_v31.bpmn",BASE/"unit_v31_routing.dmn"]
    before=[p.read_bytes() for p in paths]
    generate()
    assert [p.read_bytes() for p in paths]==before

@pytest.mark.parametrize("field,bad",[("processDefinitionId","unrelated"),("processDefinitionKey","1"),("elementId","Other"),("tenantId","other"),("type","unknown"),("jobKey","abc"),("retries",0),("kind","TASK_LISTENER")])
def test_reject_foreign_or_invalid_activation(field,bad):
    r=raw();r[field]=bad
    with pytest.raises(JobBlocked):parse_job(r,JOB,DEF,TENANT)

def test_operation_stable_and_scoped():
    a=parse_job(raw(),JOB,DEF,TENANT)
    assert a.op==parse_job(raw(),JOB,DEF,TENANT).op
    assert a.op!=operation_key(PROC,"123",JOB)
    assert a.op!=operation_key("123",KEY,JOB)

def test_inputs_never_forward_unrelated_variables():
    j=parse_job(raw(variables={"fullName":"private","salary":1000}),JOB,DEF,TENANT)
    assert j.variables=={}

@pytest.mark.parametrize("output",[
    {"scopeStatus":"IN_SCOPE","consentStatus":"GRANTED","evidenceManifestRef":None},
    {"scopeStatus":"IN_SCOPE","consentStatus":"FAKE","evidenceManifestRef":str(uuid.uuid4())},
    {"scopeStatus":"IN_SCOPE","consentStatus":"GRANTED","evidenceManifestRef":str(uuid.uuid4()),"salary":10000},
])
def test_reject_invalid_outputs(output):
    with pytest.raises(ValueError):checked_outputs(JOBS[JOB],output)

def test_scope_null_manifest_only_for_denied():
    assert checked_outputs(JOBS[JOB],{"scopeStatus":"UNKNOWN","consentStatus":"UNKNOWN","evidenceManifestRef":None})["evidenceManifestRef"] is None

def test_scope_and_completeness_negative_cases():
    for s,c in itertools.product(ENUMS["scopeStatus"],ENUMS["consentStatus"]):
        assert (scope_decision(s,c)=="VALID")== (s=="IN_SCOPE" and c=="GRANTED")
    for status,h,v,supp in itertools.product(ENUMS["readinessStatus"],ENUMS["historyStatus"],[False,True],[False,True]):
        result=completeness_decision(status,h,v,supp)
        assert (result=="COMPLETE")== (status=="READY_FOR_BUSINESS_ENGINE" and h=="COMPLETE" and v)
        if h=="SHORT":assert result=="SHORT_HISTORY"

def eval_dmn(dec,values):
    # Test FIRST decision-table structure and rule parity for the deliberately
    # small literal unary-test subset; not a Camunda FEEL runtime substitute.
    table=dec.xpath('./*[local-name()="decisionTable"]')[0]
    assert table.get("hitPolicy")=="FIRST"
    keys=table.xpath('./*[local-name()="input"]/*[local-name()="inputExpression"]/*[local-name()="text"]/text()')
    for rule in table.xpath('./*[local-name()="rule"]'):
        inputs=rule.xpath('./*[local-name()="inputEntry"]/*[local-name()="text"]/text()')
        def matches(expr,value):
            return expr=="-" or any(json.loads(x.strip())==value for x in expr.split(","))
        if all(matches(e,values[k]) for e,k in zip(inputs,keys)):
            return json.loads(rule.xpath('./*[local-name()="outputEntry"]/*[local-name()="text"]/text()')[0])
    raise AssertionError("No DMN route")
def test_dmn_literal_rule_parity():
    root=E.parse(str(Path(__file__).parents[1]/"camunda/v31/unit_v31_routing.dmn"))
    def dec(id):return root.xpath('//*[@id=$id]',id=id)[0]
    for a,b in itertools.product(ENUMS["scopeStatus"]|{None},ENUMS["consentStatus"]|{None}):
        assert eval_dmn(dec("dmn_scope_and_consent_check"),{"scopeStatus":a,"consentStatus":b})==scope_decision(a,b)
    for a,b,c,d in itertools.product(ENUMS["readinessStatus"]|{None},ENUMS["historyStatus"]|{None},[True,False,None],[True,False,None]):
        expected=completeness_decision(a,b,c,d) if b in ("SHORT","COMPLETE","UNKNOWN") else "HOLD"
        assert eval_dmn(dec("dmn_input_completeness_check"),dict(readinessStatus=a,historyStatus=b,scheduleValid=c,supplementable=d))==expected
    for a,b,c in itertools.product(ENUMS["fileStatus"]|{None},[False,True,None],ENUMS["completenessDecision"]|{None}):
        assert eval_dmn(dec("dmn_evidence_request_routing"),dict(fileStatus=a,verifyValid=b,completenessDecision=c))==evidence_route(a,b,c)

def test_worker_local_success_and_signed_request():
    calls=[]
    def handler(req):
        calls.append(req.url.path);b=json.loads(req.content)
        if req.url.host=="data.invalid":
            assert req.headers["X-Actor-Roles"]=="WORKFLOW_ORCHESTRATOR"
            verify_service_assertion(req.headers["X-Service-Assertion"],keys={"test":"test-secret"},method="POST",path=req.url.path,query="",body=req.content,
                actor_id="camunda-v31-worker",actor_roles="WORKFLOW_ORCHESTRATOR",bank_id="UNIT",issuer="spring-boot-backend",audience="data-ai",max_skew_seconds=120,idempotency_key=None)
            response={"contract":CONTRACT,"operation_key":b["operation_key"]}
            if b["phase"]=="authorize":response["authorized"]=True
            else:response["variables"]={"scopeStatus":"IN_SCOPE","consentStatus":"GRANTED","evidenceManifestRef":str(uuid.uuid4())}
            return httpx.Response(200,json=response)
        assert req.url.path.endswith("/completion")
        assert set(b["variables"])==set(JOBS[JOB].outputs)
        return httpx.Response(204)
    worker(handler).run_job(raw(),JOB)
    assert calls==["/api/v1/workflow/v31/job-projection"]*2+["/v2/jobs/"+KEY+"/completion"]

def test_worker_bridge_rechecks_domain_and_same_operation_key():
    kind="bank.notify.processingBlocked";calls=[]
    def handler(req):
        b=json.loads(req.content);calls.append((req.url.host,b))
        if req.url.host=="data.invalid":
            return httpx.Response(200,json={"contract":CONTRACT,"operation_key":b["operation_key"],
                **({"authorized":True} if b["phase"]=="authorize" else {"variables":b["outputs"]})})
        if req.url.host=="backend.invalid":
            assert req.headers["Idempotency-Key"]==b["operation_key"]
            return httpx.Response(200,json={"contract":CONTRACT,"operation_key":b["operation_key"],"status":"COMPLETED","variables":{"notificationRef":"opaque-n1"}})
        assert req.url.path.endswith("/completion");return httpx.Response(204)
    worker(handler).run_job(raw(kind),kind)
    assert [h for h,_ in calls]==["data.invalid","backend.invalid","data.invalid","camunda.invalid"]
    assert calls[-1][1]=={"variables":{"notificationRef":"opaque-n1"}}

@pytest.mark.parametrize("job",[k for k,v in JOBS.items() if v.deferred])
def test_deferred_job_never_completes(job):
    calls=[]
    def handler(req):
        calls.append(req.url.path);assert req.url.path.endswith("/failure");assert json.loads(req.content)["retries"]==0
        return httpx.Response(204)
    variables={k: str(uuid.uuid4()) if k in UUIDS else "opaque-1" for k in JOBS[job].inputs}
    worker(handler).run_job(raw(job,variables),job)
    assert calls==["/v2/jobs/"+KEY+"/failure"]

def test_bridge_receipt_wrong_key_fails_closed():
    kind="bank.notify.processingBlocked";calls=[]
    def handler(req):
        calls.append(req.url.path);b=json.loads(req.content)
        if req.url.host=="data.invalid":return httpx.Response(200,json={"contract":CONTRACT,"operation_key":b["operation_key"],"authorized":True})
        if req.url.host=="backend.invalid":return httpx.Response(200,json={"contract":CONTRACT,"operation_key":"wrong","status":"COMPLETED","variables":{"notificationRef":"x"}})
        assert req.url.path.endswith("/failure");return httpx.Response(204)
    worker(handler).run_job(raw(kind),kind)
    assert calls[-1].endswith("/failure")

def test_completion_uncertain_does_not_issue_failure():
    calls=[]
    def handler(req):
        calls.append(req.url.path);b=json.loads(req.content)
        if req.url.host=="data.invalid":
            return httpx.Response(200,json={"contract":CONTRACT,"operation_key":b["operation_key"],
                **({"authorized":True} if b["phase"]=="authorize" else {"variables":{"scopeStatus":"UNKNOWN","consentStatus":"UNKNOWN","evidenceManifestRef":None}})})
        return httpx.Response(503)
    worker(handler).run_job(raw(),JOB)
    assert calls[-1].endswith("/completion")
    assert not any(x.endswith("/failure") for x in calls)

def test_api_denies_human_and_cross_case():
    j=parse_job(raw(),JOB,DEF,TENANT)
    p=JobProjectionIn(**j.envelope("authorize"))
    db=MagicMock()
    with pytest.raises(HTTPException) as x:scoped_context(db,p,"x","MAKER","UNIT")
    assert x.value.status_code==403
    db.query.return_value.filter_by.return_value.first.return_value=None
    with pytest.raises(HTTPException) as x:scoped_context(db,p,"x","WORKFLOW_ORCHESTRATOR","UNIT")
    assert x.value.status_code==404

def test_generated_contract_all_existing_data_api_paths():
    path=Path(__file__).parents[1]
    catalog=json.loads((path/"contracts/camunda-v31-job-contract.json").read_text())
    api=json.loads((path/"contracts/data-ai-openapi.json").read_text())["paths"]
    assert {x["job_type"] for x in catalog["jobs"]}==set(JOBS)
    for job in catalog["jobs"]:
        assert job["element"]==JOBS[job["job_type"]].element
        for route in job["existing_data_api"]:
            method,route=route.split(" ",1)
            assert route in api and method.lower() in api[route]

def test_invalid_operation_key_rejected_before_db():
    j=parse_job(raw(),JOB,DEF,TENANT)
    p=JobProjectionIn(**(j.envelope("authorize")|{"operation_key":"v31:"+"0"*64}))
    db=MagicMock()
    with pytest.raises(HTTPException) as x:scoped_context(db,p,"svc","WORKFLOW_ORCHESTRATOR","UNIT")
    assert x.value.status_code==422
    db.query.assert_not_called()

def test_worker_retries_unavailable_without_completing():
    calls=[]
    def handler(req):
        calls.append(req.url.path)
        if req.url.host=="data.invalid":return httpx.Response(503)
        assert req.url.path.endswith("/failure")
        body=json.loads(req.content)
        assert body["retries"]==2 and body["retryBackOff"]>0
        return httpx.Response(204)
    worker(handler).run_job(raw(),JOB)
    assert calls[-1].endswith("/failure")

def test_bridge_expected_bpmn_error_only():
    kind="calc.affordability.residualAndRatio"
    def handler(req):
        b=json.loads(req.content)
        if req.url.host=="data.invalid":return httpx.Response(200,json={"contract":CONTRACT,"operation_key":b["operation_key"],"authorized":True})
        if req.url.host=="backend.invalid":return httpx.Response(200,json={"contract":CONTRACT,"operation_key":b["operation_key"],"status":"BPMN_ERROR","error_code":"CALC_INPUT_REJECTED"})
        assert req.url.path.endswith("/error") and b["errorCode"]=="CALC_INPUT_REJECTED"
        return httpx.Response(204)
    worker(handler).run_job(raw(kind,{"scheduleRef":str(uuid.uuid4())}),kind)

def test_projection_denied_scope_does_not_inspect_document(monkeypatch):
    import app.camunda_v31 as a
    j=parse_job(raw(),JOB,DEF,TENANT)
    p=JobProjectionIn(**j.envelope("project"))
    case=MagicMock(id=uuid.UUID(CASE),bank_id="UNIT")
    monkeypatch.setattr(a,"scoped_context",lambda *args:(case,JOBS[JOB]))
    monkeypatch.setattr(a,"current_scope",lambda *args:("IN_SCOPE","REVOKED"))
    def forbidden(*args):raise AssertionError("No document read allowed")
    monkeypatch.setattr(a,"manifest_ref",forbidden)
    result=a.project(MagicMock(),p,"svc","WORKFLOW_ORCHESTRATOR","UNIT")
    assert result["variables"]=={"scopeStatus":"IN_SCOPE","consentStatus":"REVOKED","evidenceManifestRef":None}

def test_accepted_intake_requires_clean_scan(monkeypatch):
    import app.camunda_v31 as a
    from types import SimpleNamespace
    ref=str(uuid.uuid4())
    monkeypatch.setattr(a,"manifest_ref",lambda *args:ref)
    monkeypatch.setattr(a,"active_documents",lambda *args:[SimpleNamespace(evidence_status="RECEIVED",
        malware_scan_status="NOT_SCANNED",file_size=100,page_count=0,processing_status="PENDING")])
    with pytest.raises(HTTPException) as err:a.validate_intake(MagicMock(),MagicMock(),"ACCEPTED",ref)
    assert err.value.detail=="DOCUMENT_SCAN_REQUIRED"

def test_intake_quarantine_cannot_be_routed_as_accepted(monkeypatch):
    import app.camunda_v31 as a
    from types import SimpleNamespace
    ref=str(uuid.uuid4())
    monkeypatch.setattr(a,"manifest_ref",lambda *args:ref)
    monkeypatch.setattr(a,"active_documents",lambda *args:[SimpleNamespace(evidence_status="QUARANTINED",malware_scan_status="INFECTED")])
    with pytest.raises(HTTPException) as err:a.validate_intake(MagicMock(),MagicMock(),"ACCEPTED",ref)
    assert err.value.detail=="QUARANTINE_NOT_ROUTED"
    a.validate_intake(MagicMock(),MagicMock(),"QUARANTINE",ref)

def test_v31_review_gateway_and_extraction_fail_closed():
    root=E.parse(str(Path(__file__).parents[1]/"camunda/v31/income-affordability-analysis_v1.1_v31.bpmn"))
    for gateway,flow in [("Gw_ExtractionStatus","SF_16d"),("Gw_ReviewOutcome","SF_39e")]:
        assert root.xpath('//*[@id=$id]',id=gateway)[0].get("default")==flow
    assert root.xpath('//*[@id="SF_39c"]')[0].get("targetRef")=="Gw_MergeBeforeValidateSchedule"
    assert root.xpath('//*[@id="TimerDef_Catch_EvidenceTimeout"]/*[local-name()="timeDate"]/text()')==["=evidenceDueAt"]


def test_live_projection_never_replays_cached_authorization():
    from fastapi.testclient import TestClient
    from app.main import app
    endpoint = "/api/v1/workflow/v31/job-projection"
    client = TestClient(app)
    for path in (endpoint, endpoint + "/"):
        r = client.post(path, headers={"Idempotency-Key": "v31:cached-read"}, json={})
        assert r.status_code == 400
        assert r.json()["code"] == "LIVE_PROJECTION_REQUIRES_FRESH_READ"
    assert not any(p.get("name", "").lower() == "idempotency-key"
                   for p in app.openapi()["paths"][endpoint]["post"].get("parameters", []))
