import json
from types import SimpleNamespace
from pathlib import Path
import threading
import time
import httpx
import pytest
from fastapi import HTTPException
from app.security import parse_assertion_key_policies,enforce_assertion_key_policy
from camunda import v32_contract as c
from camunda.v32_worker import JobBlocked
from camunda.v33_worker import ACTIVE_JOBS,BPMN,validate_jobs,verify_deployed,run_pool
from scripts.v33_preflight import validate_bridge_readiness,validate_data_health
from scripts.seed_v33_acceptance import namespace
from scripts.benchmark_v33_offline import run
from scripts.v33_test_guard import check_test_db_name
from app.config import settings

KEYS={"orch":"a"*32,"ocr":"b"*32}
POLICIES={"orch":{"roles":["WORKFLOW_ORCHESTRATOR"],"banks":["UNIT"],"actors":["camunda-v32-worker"]},
          "ocr":{"roles":["DATA_AI_SERVICE"],"banks":["UNIT"],"actors":["data-ai-v32-extractor"]}}

def test_purpose_key_policy_rejects_role_escalation_scope_and_actor():
    p=parse_assertion_key_policies(json.dumps(POLICIES),KEYS)
    enforce_assertion_key_policy(p,"orch","camunda-v32-worker","WORKFLOW_ORCHESTRATOR","UNIT")
    for actor,role,scope in [("camunda-v32-worker","DATA_AI_SERVICE","UNIT"),
                             ("camunda-v32-worker","WORKFLOW_ORCHESTRATOR","OTHER"),
                             ("different","WORKFLOW_ORCHESTRATOR","UNIT"),
                             ("camunda-v32-worker","WORKFLOW_ORCHESTRATOR,MAKER","UNIT")]:
        with pytest.raises(HTTPException) as e:enforce_assertion_key_policy(p,"orch",actor,role,scope)
        assert e.value.status_code==403

@pytest.mark.parametrize("patch",[{"ocr":None},{"orch":{"roles":["WORKFLOW_ORCHESTRATOR"],"banks":["*"],"actors":["camunda-v32-worker"]}},
                                  {"orch":{"roles":["WORKFLOW_ORCHESTRATOR"],"banks":["UNIT"],"actors":[]}}])
def test_invalid_policy_fails_closed(patch):
    with pytest.raises(RuntimeError):parse_assertion_key_policies(json.dumps({**POLICIES,**patch}),KEYS)

def test_policy_requires_every_key_and_distinct_secrets():
    with pytest.raises(RuntimeError):parse_assertion_key_policies(json.dumps({"orch":POLICIES["orch"]}),KEYS)
    with pytest.raises(RuntimeError):parse_assertion_key_policies(json.dumps(POLICIES),{"orch":"same","ocr":"same"})
    assert parse_assertion_key_policies("",KEYS)=={}

@pytest.mark.parametrize("jobs,n",[([],4),([ACTIVE_JOBS[0]]*2,4),(["bank.handoff.operationalCreditDecision"],4),([ACTIVE_JOBS[0]],9)])
def test_worker_rejects_unsafe_activation(jobs,n):
    with pytest.raises(ValueError):validate_jobs(jobs,n)

def mock_worker(*,xml=None,tenant="<default>",key="123"):
    def handler(request):
        if request.url.path.endswith("/xml"):
            return httpx.Response(200,content=BPMN.read_bytes() if xml is None else xml)
        return httpx.Response(200,json={"processDefinitionKey":key,"processDefinitionId":c.PROCESS_ID,"tenantId":tenant})
    return SimpleNamespace(definition="123",tenant="<default>",cluster="http://localhost:8080",
                           camunda_token="test",client=httpx.Client(transport=httpx.MockTransport(handler)))

def test_exact_deployment_pin():
    w=mock_worker()
    with w.client:
        assert verify_deployed(w)["definition_key"]=="123"

@pytest.mark.parametrize("kwargs",[{"xml":b"wrong"},{ "tenant":"wrong"},{"key":"124"}])
def test_wrong_definition_rejected_before_activation(kwargs):
    w=mock_worker(**kwargs)
    with w.client,pytest.raises(JobBlocked):verify_deployed(w)

def test_parallel_lanes_bounded_and_all_jobs_poll():
    stop=threading.Event()
    lock=threading.Lock()
    active=set();seen=set();peak=0
    def poll(kind):
        nonlocal peak
        with lock:
            assert kind not in active
            active.add(kind);seen.add(kind);peak=max(peak,len(active))
        time.sleep(.005)
        with lock:
            active.remove(kind)
            if len(seen)==len(ACTIVE_JOBS):stop.set()
    timer=threading.Timer(3,stop.set);timer.start()
    try:run_pool(SimpleNamespace(poll_once=poll),ACTIVE_JOBS,4,stop,pause=.001)
    finally:timer.cancel()
    assert seen==set(ACTIVE_JOBS) and 1<peak<=4

def test_preflight_denies_scanner_missing_and_wrong_bridge_jobs():
    health={"service":"data-ai","version":"10.3.0","status":"ok"}
    ready={"status":"ready","database":"reachable","flyway_latest_version":"30","malware_scanner":"NOT_CONFIGURED"}
    with pytest.raises(ValueError):validate_data_health(health,ready)
    assert validate_data_health(health,{**ready,"malware_scanner":"ClamAV test"})["schema"]==30
    obj=json.loads(Path("contracts/v33-backend-readiness.example.json").read_text())
    assert validate_bridge_readiness(obj)["bridge_jobs"]==18
    with pytest.raises(ValueError):validate_bridge_readiness({**obj,"supported_jobs":[]})
    with pytest.raises(ValueError):validate_bridge_readiness({**obj,"operational_release_enabled":True})

def test_disposable_db_guard(monkeypatch):
    monkeypatch.setattr(settings,"app_env","test")
    monkeypatch.setattr(settings,"database_url","postgresql+psycopg://u:p@localhost:5432/qa_v30_test")
    assert check_test_db_name("qa_v30_test")=="qa_v30_test"
    with pytest.raises(ValueError):check_test_db_name("some_other_db")
    monkeypatch.setattr(settings,"app_env","production")
    with pytest.raises(ValueError):check_test_db_name("qa_v30_test")

def test_fixture_namespace():
    assert namespace("QA01")=="DEMO-V33-QA01"
    for tag in ("../x","a","qa01",""):
        with pytest.raises(ValueError):namespace(tag)

def test_real_native_fixture_smoke():
    result=run(2,raster=False)
    assert result["native_required_checks"]=="PASS"
    assert result["totals"]["transaction_rows"]==600
    assert result["native_net_salary"]["exact"]==12

def test_shadow_gate_package_version_and_receipt_must_match(monkeypatch):
    from app import camunda_v32 as v
    from unittest.mock import MagicMock
    from uuid import uuid4
    fields={"product_code":"P","product_version":"1","policy_reference":"R","policy_version":"2"}
    receipt=SimpleNamespace(output_sha256="a"*64,schedule_reference_id=uuid4())
    package=SimpleNamespace(id=uuid4(),version_id=uuid4(),snapshot_sha256="b"*64,
                            package_manifest={**fields,"financial_engine_handoff":{"business_engine_receipt_id":str(uuid4()),"business_engine_output_sha256":receipt.output_sha256}})
    gate=SimpleNamespace(**fields,id=uuid4())
    db=MagicMock();db.query.return_value.filter_by.return_value.first.return_value=gate
    monkeypatch.setattr(v.v31,"check_package",lambda *_:package)
    monkeypatch.setattr(v.v31,"receipt",lambda *_:receipt)
    monkeypatch.setattr(v,"current_schedule",lambda *_:None)
    case=SimpleNamespace(id=uuid4())
    assert v.verify_shadow_package(db,case,str(package.version_id),str(package.id))==(package,gate)
    gate.policy_version="changed"
    with pytest.raises(HTTPException) as e:v.verify_shadow_package(db,case,str(package.version_id),str(package.id))
    assert e.value.detail=="V33_G3_PACKAGE_VERSION_MISMATCH"
    gate.policy_version="2"; receipt.output_sha256="c"*64
    with pytest.raises(HTTPException) as e:v.verify_shadow_package(db,case,str(package.version_id),str(package.id))
    assert e.value.detail=="V33_G3_PACKAGE_RECEIPT_MISMATCH"

@pytest.mark.parametrize("scenario",["old_version","reopen","revoked","tampered","ok"])
def test_download_only_current_verified_package(monkeypatch,tmp_path,scenario):
    from app import main,models
    from uuid import uuid4
    from unittest.mock import MagicMock
    from hashlib import sha256
    case,package,version=uuid4(),uuid4(),uuid4()
    file=tmp_path/"evidence.zip";file.write_bytes(b"synthetic")
    row=SimpleNamespace(version_id=version,snapshot_sha256="b"*64,package_path=str(file),
                        package_sha256=sha256(b"synthetic").hexdigest())
    current=SimpleNamespace(id=uuid4() if scenario=="old_version" else version,snapshot_sha256=row.snapshot_sha256)
    reopen=SimpleNamespace() if scenario=="reopen" else None
    def query(model):
        q=MagicMock();q.filter_by.return_value.first.return_value=row if model==models.CaseWorkflowExportPackage else reopen
        return q
    db=SimpleNamespace(query=query)
    monkeypatch.setattr(main,"_workflow_case_context",lambda *_:None)
    monkeypatch.setattr(main.v32,"version_guard",lambda *_:None)
    monkeypatch.setattr(main,"get_latest_case_version",lambda *_:current)
    monkeypatch.setattr(main,"verify_version_integrity",lambda *_:True)
    monkeypatch.setattr(main,"get_version_state",lambda *_:("CHECKER_CONFIRMED",[]))
    monkeypatch.setattr(main,"_v10_latest_attestation",lambda *_:SimpleNamespace(scope_status="IN_SCOPE",consent_status="REVOKED" if scenario=="revoked" else "GRANTED"))
    monkeypatch.setattr(settings,"export_dir",tmp_path)
    if scenario=="tampered":file.write_bytes(b"tampered")
    if scenario=="ok":
        assert main.download_case_workflow_export_package(case,package,db,"maker","MAKER","UNIT").path==file
    else:
        with pytest.raises(HTTPException) as e:main.download_case_workflow_export_package(case,package,db,"maker","MAKER","UNIT")
        assert e.value.status_code==409

def test_g4_gate_record_disabled_by_default(monkeypatch):
    from app import main
    from uuid import uuid4
    monkeypatch.setattr(settings,"v33_allow_g4_gate_record",False)
    with pytest.raises(HTTPException) as e:
        main.record_case_workflow_release_gate(uuid4(),SimpleNamespace(gate_code="G4_OPERATIONAL"))
    assert e.value.detail=="V33_G4_RELEASE_NOT_ACCEPTED"

def test_v33_all_routing_decisions_deployment_pinned():
    from scripts.check_camunda_v33 import check
    result=check()
    assert result["pinned_decisions"]==3 and result["decision_binding"]=="deployment"
    assert result["sequence_flows"]==119 and result["release_blocked_jobs"]==1
    assert result["original_migration_hashes_verified"]==30
