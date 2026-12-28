"""Seed 100 synthetic dossiers WITHOUT preview, scan, consent or review in a disposable local clone.
Default mode writes a reproducible fixture plan only (no DB).
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import re
from app import models as m
from app.config import settings
from app.database import get_engine,get_session_factory
from scripts.seed_local_demo import fixture,seed,uid
from scripts.v33_test_guard import check_test_db_name,check_storage,verify_connection

def namespace(run_id):
    if not re.fullmatch(r"[A-Z0-9]{4,16}",run_id):
        raise ValueError("Use 4..16 uppercase ASCII letters/digits for run ID")
    return "DEMO-V33-"+run_id

def create_plan(run):
    tag=namespace(run)
    rows=[]
    for i in range(1,101):
        _,_,_,_,docs,truth,_=fixture(i,tag)
        rows.append({"case_id":str(uid(tag,"case",i)), "external_case_id":f"{tag}-CASE-{i:03d}",
                     "documents":{n:hashlib.sha256(b).hexdigest() for n,b in docs.items()},
                     "salary_periods":len(truth),"expected_salary_discrepancies":sum(not r["expected_exact_match"] for r in truth)})
    return {"dataset":"V33_SYNTHETIC_100","namespace":tag,"scope":"UNIT","count":100,"cases":rows}

def check_fixture_rows(db,plan,storage,*,require_all=True,allow_supplementary=False):
    from uuid import UUID
    found=0
    for item in plan["cases"]:
        cid=UUID(item["case_id"])
        case=db.get(m.Case,cid)
        if not case:
            if require_all:raise ValueError("Missing planned case")
            continue
        if case.bank_id!="UNIT" or case.external_case_id!=item["external_case_id"]:
            raise ValueError("Fixture case identity mismatch")
        rows=db.query(m.Document).filter_by(case_id=cid).all()
        expected=set(item["documents"].items())
        actual={(d.original_filename,d.sha256) for d in rows}
        if (not expected <= actual or (not allow_supplementary and (len(rows)!=5 or expected!=actual))):
            raise ValueError("Fixture document identity/count mismatch")
        # Validate original evidence; supplementary files remain governed by DATA pipeline.
        for d in [d for d in rows if (d.original_filename,d.sha256) in expected]:
            f=Path(d.stored_path).resolve()
            if not f.is_relative_to(storage) or not f.is_file() or hashlib.sha256(f.read_bytes()).hexdigest()!=d.sha256:
                raise ValueError("Fixture storage missing/outside test storage/hash mismatch")
        found+=1
    return found

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--run-id",required=True)
    p.add_argument("--plan",type=Path,required=True)
    p.add_argument("--write",action="store_true")
    p.add_argument("--fixture-dir",type=Path,help="Optional NEW directory to materialize the 500 synthetic files; no DB required")
    p.add_argument("--confirm-test-db")
    a=p.parse_args()
    try:
        plan=create_plan(a.run_id)
        if a.plan.exists():
            # Reuse only precisely identical plan; never overwrite a different run.
            if json.loads(a.plan.read_text(encoding="utf-8"))!=plan:
                raise ValueError("Existing plan differs")
        if a.write:
            dbname=check_test_db_name(a.confirm_test_db)
            storage=check_storage(dbname)
            with get_engine().connect() as conn:
                conn.exec_driver_sql("SET TRANSACTION READ ONLY")
                verify_connection(conn,dbname)
                from scripts.verify_v30_database import verify_schema
                verify_schema(conn)
            with get_session_factory()() as db:
                db.execute(__import__("sqlalchemy").text("SET TRANSACTION READ ONLY"))
                check_fixture_rows(db,plan,storage,require_all=False)
        if not a.plan.exists():
            a.plan.parent.mkdir(parents=True,exist_ok=True)
            with a.plan.open("x",encoding="utf-8") as f:json.dump(plan,f,ensure_ascii=False,indent=2)
        if a.fixture_dir:
            a.fixture_dir.mkdir(parents=True,exist_ok=False)
            for i,item in enumerate(plan["cases"],1):
                out=a.fixture_dir/item["external_case_id"];out.mkdir()
                _,_,_,_,docs,_,_=fixture(i,plan["namespace"])
                for name,data in docs.items():
                    if hashlib.sha256(data).hexdigest()!=item["documents"][name]:
                        raise ValueError("Fixture changed since plan creation")
                    with (out/name).open("xb") as file:file.write(data)
            print("500 synthetic document files materialized; no approval or processing states asserted.")
        if a.write:
            seed(plan["namespace"],preview_enabled=False,scope="UNIT")
            with get_session_factory()() as db:
                db.execute(__import__("sqlalchemy").text("SET TRANSACTION READ ONLY"))
                total=check_fixture_rows(db,plan,storage)
            print(json.dumps({"status":"SEEDED_NOT_PROCESSED","verified_cases":total,"verified_documents":total*5}))
        else:print("Plan created/verified; no database connection and no evidence status fabricated.")
    except ValueError as exc:p.error(str(exc))
    return 0
if __name__=="__main__":raise SystemExit(main())
