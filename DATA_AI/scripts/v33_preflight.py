"""Read-only acceptance preflight. Absent external dependencies are BLOCKED, not PASS.
Does not deploy, start, activate jobs, publish messages, or approve a credit case.
"""
from __future__ import annotations
import argparse
import json
import os
from pathlib import Path
import httpx
from app.config import settings
from app.security import parse_assertion_keys,parse_assertion_key_policies,enforce_assertion_key_policy
from camunda.v32_worker import from_env,JobBlocked
from camunda.v33_worker import verify_deployed
from camunda import v32_contract as c

def validate_policy():
    keys=parse_assertion_keys(settings.service_assertion_keys)
    policies=parse_assertion_key_policies(settings.service_assertion_key_policies,keys)
    if not policies or not settings.require_scope_consent or settings.v33_allow_g4_gate_record:
        raise ValueError("Dedicated key policies, explicit scope/consent and disabled G4 record required")
    # At minimum the orchestrator and OCR extractor must be distinct bounded principals.
    expected={"WORKFLOW_ORCHESTRATOR","DATA_AI_SERVICE","BACKEND_SCOPE_ATTESTOR","BACKEND_DATA_INGESTOR","BUSINESS_ENGINE","MAKER","CHECKER","BANK_POLICY_OWNER","NAMED_AUTHORITY","RELEASE_AUTHORITY"}
    dedicated={role for p in policies.values() for role in expected if p["roles"]==[role]}
    if expected!=dedicated:
        raise ValueError("Dedicated keys for all V33 workflow principals required")
    import hmac
    from fastapi import HTTPException
    for prefix,role,actor in (("V32_SIGNING","WORKFLOW_ORCHESTRATOR","camunda-v32-worker"),
                              ("V32_EXTRACTION_SIGNING","DATA_AI_SERVICE","data-ai-v32-extractor")):
        kid=os.environ[prefix+"_KID"];secret=os.environ[prefix+"_SECRET"]
        if kid not in keys or not hmac.compare_digest(keys[kid],secret):
            raise ValueError("Worker signing configuration mismatch")
        try:enforce_assertion_key_policy(policies,kid,actor,role,"UNIT")
        except HTTPException:raise ValueError("Worker principal/scope mismatch") from None
    return {"configured_keys":len(keys),"dedicated_role_policies":sorted(dedicated)}

def json_get(client,url,headers=None):
    r=client.get(url,headers=headers,timeout=10)
    if r.status_code!=200 or len(r.content)>1024*1024:
        raise ValueError("Read-only dependency unavailable/rejected")
    d=r.json()
    if not isinstance(d,dict):raise ValueError("Invalid response")
    return d

def validate_data_health(health,ready):
    if (health.get("service")!="data-ai" or health.get("version")!="10.3.0" or health.get("status")!="ok"
        or ready.get("status")!="ready" or ready.get("database")!="reachable"
        or str(ready.get("flyway_latest_version"))!="30"
        or not isinstance(ready.get("malware_scanner"),str)
        or ready["malware_scanner"] in {"","NOT_CONFIGURED"}):
        raise ValueError("V33 API, Flyway V30 and live scanner readiness required")
    return {"service_version":"10.3.0","schema":30,"scanner":"REPORTED_READY"}

def validate_bridge_readiness(d):
    required={k for k,s in c.JOBS.items() if s.owner=="BRIDGE" and not s.deferred}
    jobs=d.get("supported_jobs")
    if (d.get("contract")!=c.CONTRACT or d.get("status")!="ready"
        or d.get("operational_release_enabled") is not False or not isinstance(jobs,list)
        or any(not isinstance(x,str) for x in jobs) or set(jobs)!=required
        or d.get("financial_engine_status")!="ready"):
        raise ValueError("Bridge has not reported all required job types, financial engine or G4 block")
    return {"bridge_jobs":len(required),"financial_engine":"REPORTED_READY","operational_release_enabled":False}

def run(live=False,confirmed=None):
    checks=[]
    def check(name,fn):
        try:checks.append({"check":name,"status":"PASS","evidence":fn()})
        except (ValueError,RuntimeError,KeyError,OSError,AssertionError,JobBlocked,httpx.HTTPError) as e:
            # Never echo exception text containing connection URL, credentials or response body.
            checks.append({"check":name,"status":"BLOCKED","reason":type(e).__name__})
    def blocked(name):checks.append({"check":name,"status":"BLOCKED","reason":"Live isolated environment not requested"})
    from scripts.check_camunda_v33 import check as check_model
    check("STATIC_BPMN_CONTRACT",check_model)
    if not live:
        for name in ("KEY_POLICY_CONFIGURATION","POSTGRESQL_SCHEMA","DATA_API_SCANNER","DEPLOYED_BPMN","BACKEND_FINANCE_BRIDGE"):
            blocked(name)
    else:
        check("KEY_POLICY_CONFIGURATION",validate_policy)
        def database():
            from sqlalchemy.exc import SQLAlchemyError
            from app.database import get_engine
            from scripts.v33_test_guard import check_test_db_name,verify_connection
            from scripts.verify_v30_database import verify_schema
            from scripts.verify_v32_database import audit
            name=check_test_db_name(confirmed)
            try:
                with get_engine().connect() as conn:
                    conn.exec_driver_sql("SET TRANSACTION READ ONLY")
                    verify_connection(conn,name)
                    verify_schema(conn);audit(conn)
            except SQLAlchemyError:raise ValueError("PostgreSQL not reachable/readable") from None
            return {"physical_tables":22,"compatibility_views":54,"schema":30}
        check("POSTGRESQL_SCHEMA",database)
        with httpx.Client(follow_redirects=False,trust_env=False) as client:
            def data():
                from camunda.v31_worker import endpoint
                origin=endpoint(os.environ["DATA_AI_ORIGIN"])
                return validate_data_health(json_get(client,origin+"/health"),json_get(client,origin+"/ready"))
            check("DATA_API_SCANNER",data)
            check("DEPLOYED_BPMN",lambda:verify_deployed(from_env(client)))
            def bridge():
                from camunda.v31_worker import endpoint
                origin=endpoint(os.environ["V32_BRIDGE_ORIGIN"])
                token=os.environ["V32_BRIDGE_TOKEN"]
                # New V33 handshake contract, must be implemented by Backend.
                return validate_bridge_readiness(json_get(client,origin+"/api/v1/camunda/v33/readiness",{"Authorization":"Bearer "+token}))
            check("BACKEND_FINANCE_BRIDGE",bridge)
    return {"phase":"PRECHECK_ONLY","status":"PREFLIGHT_PASS_NOT_END_TO_END" if all(c["status"]=="PASS" for c in checks) else "BLOCKED",
            "checks":checks,"g4_operational":"BLOCKED","end_to_end":"NOT_VERIFIED"}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--live",action="store_true")
    p.add_argument("--confirm-test-db")
    p.add_argument("--output",type=Path)
    a=p.parse_args()
    result=run(a.live,a.confirm_test_db)
    body=json.dumps(result,ensure_ascii=False,indent=2)
    if a.output:a.output.write_text(body+"\n",encoding="utf-8")
    print(body)
    return 0 if result["status"]=="PREFLIGHT_PASS_NOT_END_TO_END" else 2
if __name__=="__main__":raise SystemExit(main())
