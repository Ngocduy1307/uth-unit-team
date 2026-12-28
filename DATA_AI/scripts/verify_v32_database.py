"""Run on the user's actual PostgreSQL clone; default read-only; optional rolled-back smoke.
Not executed in the packaging environment (no PostgreSQL server).
"""
from __future__ import annotations
import argparse,json,secrets
from uuid import uuid4
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_engine
from scripts.verify_v30_database import verify_schema
from app import models as m, camunda_v32 as v
from app.workflow_integration import sha256_json

def audit(conn):
    count=0
    for row in conn.execute(text("""SELECT e.payload,e.payload_sha256,
       e.case_id=b.case_id AS binding_matches,e.status,e.attempts
      FROM data_ai.workflow_outbox_events e LEFT JOIN data_ai.case_workflow_bindings b ON b.id=e.binding_id
      WHERE left(e.event_type,4)='V32_'""")).mappings():
        assert row["binding_matches"] is True and sha256_json(row["payload"])==row["payload_sha256"],"V32 binding/payload mismatch"
        assert row["status"] in {"PENDING","IN_FLIGHT","DELIVERED","DEAD_LETTER"} and 0<=row["attempts"]<=8
        count+=1
    print(json.dumps({"v32_events_verified":count,"mode":"read-only checks; no customer data displayed"}))

def smoke(conn):
    from app.pii import encrypt_name
    from fastapi import HTTPException
    customer,case_id,binding_id=uuid4(),uuid4(),uuid4()
    code="V32-QA-"+uuid4().hex[:12];defkey=str(1000000000000000+secrets.randbelow(8000000000000000))
    proc=str(1000000000000000+secrets.randbelow(8000000000000000))
    conn.execute(text("SELECT set_config('data_ai.actor_id','v32-smoke',true)"))
    conn.execute(text("INSERT INTO data_ai.customer_profiles(id,customer_code,full_name,phone) VALUES(:id,:code,:name,'0000000000')"),
        {"id":customer,"code":code,"name":encrypt_name("Synthetic V32 QA")})
    conn.execute(text("INSERT INTO data_ai.cases(id,customer_id,external_case_id) VALUES(:id,:customer,:code)"),
        {"id":case_id,"customer":customer,"code":code})
    conn.execute(text("""INSERT INTO data_ai.case_workflow_bindings(id,case_id,bank_id,engine_name,process_definition_key,process_instance_id,business_key,status)
      VALUES(:id,:case,'UNIT','CAMUNDA_8',:definition,:proc,:business,'ACTIVE')"""),
      {"id":binding_id,"case":case_id,"definition":defkey,"proc":proc,"business":"v32:"+str(uuid4())})
    with Session(bind=conn,join_transaction_mode="create_savepoint") as db:
        case=db.get(m.Case,case_id);binding=db.get(m.CaseWorkflowBinding,binding_id)
        payload={"incident_ref":str(uuid4()),"resolution_reference":"synthetic-test"}
        event=v.put(db,case,binding,"V32_MSG_INCIDENT_RESOLVED","v32-smoke:"+code,payload)
        eid=event.id
        assert v.put(db,case,binding,"V32_MSG_INCIDENT_RESOLVED","v32-smoke:"+code,payload).id==eid
        db.commit()
        claim=v.claim_messages(db,v.ClaimIn(definition_key=defkey,worker_id="v32-smoke",limit=1),"smoke","WORKFLOW_ORCHESTRATOR","UNIT")
        assert len(claim["events"])==1 and claim["events"][0]["event_id"]==str(eid)
        attempt=claim["events"][0]["attempt"]
        try:v.ack_message(db,eid,v.AckIn(worker_id="different-worker",attempt=attempt,decision="DELIVERED"),"smoke","WORKFLOW_ORCHESTRATOR","UNIT")
        except HTTPException as exc:assert exc.detail=="V32_RELAY_LEASE_LOST";db.rollback()
        else:raise AssertionError("Wrong worker could acknowledge")
        assert v.ack_message(db,eid,v.AckIn(worker_id="v32-smoke",attempt=attempt,decision="DELIVERED"),"smoke","WORKFLOW_ORCHESTRATOR","UNIT")["status"]=="DELIVERED"
    sp=conn.begin_nested()
    try:
        try:conn.execute(text("UPDATE data_ai.workflow_outbox_events SET payload='{}'::jsonb WHERE id=:id"),{"id":eid})
        except DBAPIError as exc:
            assert getattr(exc.orig,"sqlstate",None) in {"55000","23514","P0001"}
        else:raise AssertionError("Immutable event payload was writable")
    finally:sp.rollback()
    print("PASS: V32 event insertion, duplicate replay, isolated claim, wrong owner rejection, ack, immutable content; outer transaction will roll back.")

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--write-smoke",action="store_true");ap.add_argument("--confirm-test-db")
    args=ap.parse_args();url=make_url(settings.database_url)
    if args.write_smoke and (url.host not in {"localhost","127.0.0.1","::1"} or args.confirm_test_db!=url.database or not str(url.database).endswith("_v30_test") or settings.app_env.lower() not in {"development","test","testing"}):
        ap.error("Use an explicitly confirmed local disposable DB ending in _v30_test")
    with get_engine().connect() as conn:
        if not args.write_smoke:conn.execute(text("SET TRANSACTION READ ONLY"))
        verify_schema(conn);audit(conn)
        if args.write_smoke:
            assert conn.execute(text("SELECT current_database()")).scalar_one()==args.confirm_test_db
            try:smoke(conn)
            finally:conn.rollback()
if __name__=="__main__":main()
