"""V29 schema/row verification. --write-smoke only on local named disposable clone.
All smoke fixture writes are rolled back. No real consent or personal data is created.
"""
from __future__ import annotations
import argparse
import json
import uuid
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from app.database import get_engine
from app.config import settings

GROUPS = {
    "case_history": ("applicant_submissions","audit_events","customer_declaration_revisions","ENTITY_VERSION"),
    "case_audit_entries": ("case_audit_chain_v29","management_audit_logs","staff_role_assignment_history"),
    "customer_consents": ("consent_events","case_scope_consent_attestations"),
    "customer_declarations": ("customer_household_profiles","customer_expense_declarations",
                              "customer_liability_declarations","customer_salary_accounts"),
}
VIEW_NAMES = {
    ("case_audit_chain" if v == "case_audit_chain_v29" else v)
    for vv in GROUPS.values() for v in vv if v != "ENTITY_VERSION"
}
ROLES={"BANK","SYSTEM_ADMIN","MAKER","CHECKER"}

def verify_schema(conn):
    latest=conn.execute(text("SELECT version FROM data_ai.flyway_schema_history WHERE success AND version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1")).scalar_one()
    assert latest=="29", f"Expected V29, got {latest}"
    tables=set(conn.execute(text("SELECT table_name FROM information_schema.tables WHERE table_schema='data_ai' AND table_type='BASE TABLE'")).scalars())
    views=set(conn.execute(text("SELECT table_name FROM information_schema.views WHERE table_schema='data_ai'")).scalars())
    assert len(tables)==58, f"Expected 58 physical tables including Flyway, got {len(tables)}"
    assert set(GROUPS)<=tables
    assert not (VIEW_NAMES & tables), "Legacy tables still physically present"
    assert VIEW_NAMES<=views, f"Missing compatibility views: {VIEW_NAMES-views}"
    assert "bank_branches" not in tables|views
    assert not conn.execute(text("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='data_ai' AND table_name='staff_users' AND column_name='branch_id')")).scalar_one()
    assert set(conn.execute(text("SELECT role_code FROM data_ai.access_roles")).scalars())==ROLES
    counts={}
    for target,kinds in GROUPS.items():
        counts[target]={k:int(n) for k,n in conn.execute(text(f"SELECT record_type,count(*) FROM data_ai.{target} GROUP BY record_type"))}
        for kind in kinds:
            if kind=="ENTITY_VERSION":
                continue
            view="case_audit_chain" if kind=="case_audit_chain_v29" else kind
            n=conn.execute(text(f"SELECT count(*) FROM data_ai.{view}")).scalar_one()
            assert n==counts[target].get(kind,0), f"Projection mismatch for {view}"
    result={"flyway":latest,"physical_tables_including_flyway":len(tables),"business_tables":len(tables)-1,
            "compatibility_views":len(VIEW_NAMES),"roles":sorted(ROLES),"physical_row_counts":counts}
    print(json.dumps(result,ensure_ascii=False,indent=2))

def write_smoke(conn):
    from app.pii import encrypt_name
    u=lambda: uuid.uuid4()
    bank, customer, case, app = u(),u(),u(),u()
    code="V29-SMOKE-"+str(bank)[:8]
    def run(sql, **values):
        return conn.execute(text(sql),values)
    def must_fail(sql, **values):
        savepoint=conn.begin_nested()
        try:
            run(sql,**values)
        except DBAPIError:
            savepoint.rollback()
        else:
            savepoint.rollback()
            raise AssertionError("Expected PostgreSQL guard to reject statement")
    run("SELECT set_config('data_ai.actor_id','v29-synthetic-test',true)")
    run("INSERT INTO data_ai.bank_organizations(id,bank_code,bank_name) VALUES(:id,:code,'Synthetic V29 QA')",id=bank,code=code)
    run("INSERT INTO data_ai.customer_profiles(id,bank_id,customer_code,full_name,phone) VALUES(:id,:bank,:code,:name,'0900000000')",
        id=customer,bank=bank,code=code,name=encrypt_name("Synthetic V29 QA"))
    run("INSERT INTO data_ai.cases(id,bank_id,bank_organization_id,customer_id,external_case_id) VALUES(:id,:code,:bank,:customer,:code)",
        id=case,bank=bank,customer=customer,code=code)
    run("INSERT INTO data_ai.loan_applications(id,case_id,customer_id,requested_amount,requested_term_months,loan_purpose) VALUES(:id,:case,:customer,10000000,12,'Synthetic QA')",id=app,case=case,customer=customer)
    for expected in (1,2):
        n=run("""INSERT INTO data_ai.applicant_submissions(id,case_id,applicant_ref,form_version,form_data,submitted_by)
                 VALUES(:id,:case,:ref,'1.1',CAST(:payload AS jsonb),'v29-qa')
                 RETURNING submission_version_no""",id=u(),case=case,ref=code,payload=json.dumps({"test":expected})).scalar_one()
        assert n==expected,f"Bad submission revision {n}"
    run("UPDATE data_ai.cases SET status='SUBMITTED' WHERE id=:id",id=case)
    run("UPDATE data_ai.customer_profiles SET customer_status='INACTIVE' WHERE id=:id",id=customer)
    assert run("SELECT max(version_no) FROM data_ai.case_history WHERE subject_type='cases' AND subject_id=:id",id=case).scalar_one()==2
    assert run("SELECT max(version_no) FROM data_ai.case_history WHERE subject_type='customer_profiles' AND subject_id=:id",id=customer).scalar_one()==2
    run("INSERT INTO data_ai.audit_events(id,case_id,action,entity_type,entity_id) VALUES(:id,:case,'SMOKE','case',:ref)",id=u(),case=case,ref=str(case))
    run("INSERT INTO data_ai.management_audit_logs(id,bank_id,actor_external_id,actor_role,action,target_type) VALUES(:id,:bank,'v29-qa','MAKER','SMOKE','case')",id=u(),bank=bank)
    assert run("SELECT count(*) FROM data_ai.case_audit_entries WHERE record_type='management_audit_logs' AND actor_external_id='v29-qa'").scalar_one()==1
    # Consent smoke intentionally records denial, never a false legal grant.
    run("""INSERT INTO data_ai.consent_events(id,case_id,customer_id,consent_reference,purpose_code,notice_version,consent_status,captured_at,captured_by,capture_channel)
           VALUES(:id,:case,:customer,:ref,'SYNTHETIC_QA','TEST','DENIED',now(),'v29-qa','QA')""",id=u(),case=case,customer=customer,ref=code)
    run("""INSERT INTO data_ai.case_scope_consent_attestations(id,case_id,bank_id,scope_code,scope_status,consent_status,consent_reference,purpose_code,notice_version,backend_decision_reference,attestation_sha256,attested_by,attested_at)
           VALUES(:id,:case,:bank,'VN_UNSECURED_SALARIED_VND','IN_SCOPE','NOT_GRANTED',:ref,'SYNTHETIC_QA','TEST',:ref,repeat('0',64),'v29-qa',now())""",
           id=u(),case=case,bank=code,ref=code)
    assert run("SELECT count(*) FROM data_ai.customer_consents WHERE case_id=:case",case=case).scalar_one()==2
    exp=u()
    run("INSERT INTO data_ai.customer_expense_declarations(id,case_id,expense_category,amount_vnd) VALUES(:id,:case,'FOOD',100000)",id=exp,case=case)
    run("UPDATE data_ai.customer_expense_declarations SET amount_vnd=120000 WHERE id=:id",id=exp)
    assert run("SELECT amount_vnd FROM data_ai.customer_expense_declarations WHERE id=:id",id=exp).scalar_one()==120000
    for i in range(3):
        run("INSERT INTO data_ai.customer_salary_accounts(id,case_id,bank_name) VALUES(:id,:case,'Synthetic QA')",id=u(),case=case)
    must_fail("INSERT INTO data_ai.customer_salary_accounts(id,case_id,bank_name) VALUES(:id,:case,'Synthetic QA')",id=u(),case=case)
    must_fail("UPDATE data_ai.case_history SET recorded_by='tampering' WHERE case_id=:case",case=case)
    must_fail("DELETE FROM data_ai.applicant_submissions WHERE case_id=:case",case=case)
    must_fail("INSERT INTO data_ai.customer_declaration_revisions(id,case_id,section_code,revision_no,payload,submitted_by) VALUES(:id,:case,'LEGACY',1,'{}','qa')",id=u(),case=case)
    must_fail("INSERT INTO data_ai.access_roles(id,role_code,role_name) VALUES(:id,'CUSTOMER','Invalid')",id=u())
    print("PASS: physical writes, view updates, revisions, consent kinds, append-only and salary cap; rolling back all test data.")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--write-smoke",action="store_true")
    p.add_argument("--confirm-test-db")
    args=p.parse_args()
    url=make_url(settings.database_url)
    if args.write_smoke and (url.host not in {"localhost","127.0.0.1","::1"} or
        args.confirm_test_db!=url.database or not str(url.database).endswith("_v29_test") or
        settings.app_env.lower() not in {"development","test","testing"}):
        p.error("Write smoke needs a local disposable clone named *_v29_test and exact confirmation.")
    with get_engine().connect() as conn:
        verify_schema(conn)
        if args.write_smoke:
            assert conn.execute(text("SELECT current_database()")).scalar_one()==args.confirm_test_db
            try:
                write_smoke(conn)
            finally:
                conn.rollback()
if __name__=="__main__": main()
