"""Read-only audit of the exact synthetic fixture namespace and live Camunda process state.
This is evidence collection, not automatic G4 release authorization.
"""
from __future__ import annotations
import argparse
from collections import Counter
import json
import os
from pathlib import Path
from uuid import UUID
import httpx
from sqlalchemy import text
from app import models as m
from app.database import get_session_factory
from app.workflow_integration import sha256_json
from scripts.seed_v33_acceptance import create_plan,check_fixture_rows
from scripts.v33_test_guard import check_test_db_name,check_storage,verify_connection
from camunda.v31_worker import endpoint
from camunda import v32_contract as c

def report_case(db,item,definition):
    cid=UUID(item["case_id"])
    bindings=db.query(m.CaseWorkflowBinding).filter_by(case_id=cid,bank_id="UNIT").all()
    matches=[b for b in bindings if b.process_definition_key==definition]
    # One case can have old bindings, but not in this isolated fixture; reconcile instead.
    if len(bindings)!=1 or len(matches)!=1:
        return {"case_id":str(cid),"status":"BLOCKED_BINDING","binding_count":len(bindings)}
    b=matches[0]
    c.safe_value("workflowCorrelationKey",b.business_key)
    events=db.query(m.WorkflowOutboxEvent).filter_by(case_id=cid).all()
    corrupt=sum(e.binding_id!=b.id or sha256_json(e.payload)!=e.payload_sha256 for e in events)
    if corrupt:return {"case_id":str(cid),"status":"FAIL_EVENT_INTEGRITY","invalid_events":corrupt}
    counts=Counter(e.event_type for e in events if e.event_type.startswith("V32_"))
    releases=db.query(m.CaseWorkflowReleaseGate).filter_by(case_id=cid,gate_code="G4_OPERATIONAL").count()
    dead=sum(e.status=="DEAD_LETTER" for e in events)
    return {"case_id":str(cid),"process_key":b.process_instance_id,"binding_status":b.status,
            "status":"FAIL_G4_GATE_PRESENT" if releases else ("RECONCILE_DEAD_LETTERS" if dead else "EVIDENCE_COLLECTED"),
            "v32_events":dict(counts),"dead_letters":dead,
            "document_processing":dict(Counter(d.processing_status for d in db.query(m.Document).filter_by(case_id=cid).all())),
            "document_scan":dict(Counter(d.malware_scan_status for d in db.query(m.Document).filter_by(case_id=cid).all()))}

def read_camunda(client,origin,token,definition,tenant,case):
    key=case.get("process_key")
    if not key or not key.isascii() or not key.isdigit() or len(key)>20:return "UNVERIFIED"
    try:
        res=client.get(origin+"/v2/process-instances/"+key,headers={"Authorization":"Bearer "+token},timeout=10)
        if res.status_code!=200 or len(res.content)>1024*1024:return "UNVERIFIED"
        d=res.json()
        if (str(d.get("processInstanceKey"))!=key or str(d.get("processDefinitionKey"))!=definition
                or d.get("processDefinitionId")!=c.PROCESS_ID or d.get("tenantId")!=tenant):
            return "IDENTITY_MISMATCH"
        state=d.get("state")
        return state if state in {"ACTIVE","COMPLETED","CANCELED","CANCELLED"} else "UNVERIFIED"
    except (httpx.HTTPError,ValueError,AttributeError):return "UNVERIFIED"

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--confirm-test-db",required=True)
    p.add_argument("--run-id",required=True)
    p.add_argument("--plan",type=Path,required=True)
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--camunda",action="store_true",help="Read the real process-instance state when available")
    a=p.parse_args()
    try:
        dbname=check_test_db_name(a.confirm_test_db)
        storage=check_storage(dbname)
        plan=create_plan(a.run_id)
        if json.loads(a.plan.read_text(encoding="utf-8"))!=plan:raise ValueError("Plan does not match reproducible fixture")
        definition=os.environ["CAMUNDA_DEFINITION_KEY"]
        if not definition.isascii() or not definition.isdigit() or len(definition)>20:raise ValueError("Invalid definition key")
        with get_session_factory()() as db:
            db.execute(text("SET TRANSACTION READ ONLY"))
            verify_connection(db,dbname)
            verified=check_fixture_rows(db,plan,storage,allow_supplementary=True)
            cases=[report_case(db,i,definition) for i in plan["cases"]]
        if a.camunda:
            origin=endpoint(os.environ["CAMUNDA_ORIGIN"])
            token=os.environ["CAMUNDA_ACCESS_TOKEN"]
            tenant=os.getenv("CAMUNDA_TENANT_ID","<default>")
            with httpx.Client(follow_redirects=False,trust_env=False) as client:
                for item in cases:item["camunda_state"]=read_camunda(client,origin,token,definition,tenant,item)
        else:
            for item in cases:item["camunda_state"]="NOT_REQUESTED"
        status=Counter(i["status"] for i in cases)
        states=Counter(i["camunda_state"] for i in cases)
        result={"dataset":plan["namespace"],"verified_cases":verified,"verified_documents":verified*5,
                "binding_event_evidence":dict(status),"live_camunda_states":dict(states),
                "end_to_end":"REQUIRES_SCENARIO_EVIDENCE_AND_OWNER_SIGNOFF","g4":"BLOCKED","cases":cases}
        a.output.write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
        print(json.dumps({k:v for k,v in result.items() if k!="cases"},indent=2))
        return 2 if status["EVIDENCE_COLLECTED"]!=100 or states["UNVERIFIED"] or states["IDENTITY_MISMATCH"] or not a.camunda else 0
    except (ValueError,KeyError,OSError) as exc:
        p.error("Acceptance evidence blocked; verify exact test DB, fixture/run identity, storage and configuration")
if __name__=="__main__":raise SystemExit(main())
