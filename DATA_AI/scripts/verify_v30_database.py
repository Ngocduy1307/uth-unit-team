"""V30 real PostgreSQL acceptance check; write smoke rolls back on a local clone."""
from __future__ import annotations
import argparse
import json
from uuid import uuid4
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from app.config import settings
from app.database import get_engine
from scripts.verify_v29_database import GROUPS as V29_GROUPS

NEW_GROUPS = {
    "customer_records": ("customer_profiles","customer_addresses","customer_employments"),
    "configuration_records": ("form_definitions","form_field_definitions","source_inventory","field_mapping_registry","permissions"),
    "processing_records": ("processing_results","pipeline_runs","data_quality_issues","ocr_field_corrections","document_security_events","document_replacements","export_jobs"),
    "evidence_records": ("payroll_evidence","income_ledger_months","earning_match_candidates","evidence_manifest_entries","transaction_duplicate_candidates","evidence_reconciliation_runs","evidence_review_decisions"),
    "governance_records": ("case_analysis_versions","case_governance_events","case_override_requests","case_override_events","case_override_application_receipts"),
    "workflow_records": ("loan_applications","case_workflow_bindings","workflow_outbox_events","workflow_inbox_events","case_evidence_requests","case_resubmissions","case_workflow_reopens","case_workflow_release_gates","case_workflow_export_packages"),
    "ai_handoff_records": ("case_input_declaration_revisions","case_input_declaration_evidence_links","case_input_review_decisions","case_financial_input_bundles","case_proposed_schedule_references","case_business_engine_receipts"),
}
GROUPS = V29_GROUPS | NEW_GROUPS
ROOT_TABLES = {"cases","documents","extracted_fields","transactions","staff_users",
               "access_roles","staff_user_roles","role_permissions","service_assertion_nonces",
               "api_idempotency_records","flyway_schema_history"}
TABLES = ROOT_TABLES | set(GROUPS)
VIEWS = {"case_audit_chain" if k=="case_audit_chain_v29" else k
         for ks in GROUPS.values() for k in ks if k!="ENTITY_VERSION"}
ROLES = {"SYSTEM_ADMIN","MAKER","CHECKER"}

def verify_schema(conn):
    latest = conn.execute(text("SELECT version FROM data_ai.flyway_schema_history WHERE success AND version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1")).scalar_one()
    assert latest=="30", f"Expected V30, got {latest}"
    tables = set(conn.execute(text("SELECT table_name FROM information_schema.tables WHERE table_schema='data_ai' AND table_type='BASE TABLE'")).scalars())
    views = set(conn.execute(text("SELECT table_name FROM information_schema.views WHERE table_schema='data_ai'")).scalars())
    assert tables==TABLES, f"Missing {TABLES-tables}; extra {tables-TABLES}"
    assert len(TABLES)==22 and len(VIEWS)==54
    assert VIEWS<=views, f"Missing views: {VIEWS-views}"
    assert not ({"bank_organizations","bank_branches"} & (tables|views))
    assert set(conn.execute(text("SELECT role_code FROM data_ai.access_roles")).scalars())==ROLES
    assert not conn.execute(text("""SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='data_ai'
      AND ((table_name IN ('customer_profiles','staff_users') AND column_name='bank_id')
      OR (table_name='cases' AND column_name='bank_organization_id')))""")).scalar_one()
    counts={}
    for target,kinds in GROUPS.items():
        counts[target]={k:int(n) for k,n in conn.execute(text(f"SELECT record_type,count(*) FROM data_ai.{target} GROUP BY record_type"))}
        assert set(counts[target])<=set(kinds)
        for kind in kinds:
            if kind=="ENTITY_VERSION": continue
            view="case_audit_chain" if kind=="case_audit_chain_v29" else kind
            assert conn.execute(text(f"SELECT count(*) FROM data_ai.{view}")).scalar_one()==counts[target].get(kind,0), f"Row-count mismatch for {view}"
    constraints=conn.execute(text("""SELECT count(*) FROM pg_constraint c JOIN pg_class cl ON cl.oid=c.conrelid
       WHERE cl.relnamespace='data_ai'::regnamespace AND c.contype='f' AND c.conname LIKE 'v30_fk_%'""")).scalar_one()
    assert constraints>0, "No typed foreign keys"
    print(json.dumps({"version":latest,"physical_tables":len(tables),"business_tables":len(tables)-1,"compatibility_views":len(VIEWS),
                      "roles":sorted(ROLES),"typed_foreign_keys":constraints,"rows_by_domain":counts},ensure_ascii=False,indent=2))

def write_smoke(conn):
    from app.pii import encrypt_name
    customer,case,loan,address,employment=uuid4(),uuid4(),uuid4(),uuid4(),uuid4()
    code="V30-SMOKE-"+uuid4().hex[:12]
    def run(sql,**params): return conn.execute(text(sql),params)
    def reject(sql,**params):
        savepoint=conn.begin_nested()
        try:
            run(sql,**params)
        except DBAPIError as exc:
            if getattr(exc.orig,"sqlstate",None) not in {"23503","23514","23502","P0001","23000"}:
                raise
        else:
            raise AssertionError("Expected database-integrity rejection")
        finally:
            savepoint.rollback()
    run("SELECT set_config('data_ai.actor_id','v30-test',true)")
    run("INSERT INTO data_ai.customer_profiles(id,customer_code,full_name,phone) VALUES(:id,:code,:name,'0000000000')",
        id=customer,code=code,name=encrypt_name("Synthetic V30 QA"))
    run("INSERT INTO data_ai.customer_addresses(id,customer_id,address_type) VALUES(:id,:customer,'RESIDENTIAL')",id=address,customer=customer)
    run("INSERT INTO data_ai.customer_employments(id,customer_id,employment_type) VALUES(:id,:customer,'SALARIED')",id=employment,customer=customer)
    reject("INSERT INTO data_ai.customer_addresses(id,customer_id,address_type) VALUES(:id,:fake,'RESIDENTIAL')",id=uuid4(),fake=address)
    run("INSERT INTO data_ai.cases(id,customer_id,external_case_id) VALUES(:id,:customer,:code)",id=case,customer=customer,code=code)
    assert run("SELECT bank_id FROM data_ai.cases WHERE id=:id",id=case).scalar_one()=="UNIT"
    run("INSERT INTO data_ai.loan_applications(id,case_id,customer_id,requested_amount,requested_term_months,loan_purpose) VALUES(:id,:case,:customer,10000000,12,'Synthetic QA')",id=loan,case=case,customer=customer)
    run("UPDATE data_ai.customer_profiles SET customer_status='INACTIVE' WHERE id=:id",id=customer)
    run("UPDATE data_ai.cases SET status='SUBMITTED' WHERE id=:id",id=case)
    assert run("SELECT max(version_no) FROM data_ai.case_history WHERE subject_type='customer_profiles' AND subject_id=:id",id=customer).scalar_one()==2
    assert run("SELECT max(version_no) FROM data_ai.case_history WHERE subject_type='cases' AND subject_id=:id",id=case).scalar_one()==2
    assert run("SELECT count(*) FROM data_ai.customer_records WHERE id IN (:customer,:address,:employment)",customer=customer,address=address,employment=employment).scalar_one()==3
    assert run("SELECT count(*) FROM data_ai.workflow_records WHERE id=:id AND record_type='loan_applications'",id=loan).scalar_one()==1
    reject("UPDATE data_ai.customer_records SET record_type='customer_addresses' WHERE id=:id",id=customer)
    reject("INSERT INTO data_ai.access_roles(id,role_code,role_name) VALUES(:id,'BANK','Retired')",id=uuid4())
    reject("UPDATE data_ai.case_history SET recorded_by='tampered' WHERE case_id=:id",id=case)
    run("SET CONSTRAINTS ALL IMMEDIATE")
    print("PASS: customer views, typed reference isolation, case, loan, history, role constraint. All fixture writes rolled back.")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--write-smoke",action="store_true")
    p.add_argument("--confirm-test-db")
    args=p.parse_args()
    url=make_url(settings.database_url)
    if args.write_smoke and (url.host not in {"localhost","127.0.0.1","::1"} or
        args.confirm_test_db!=url.database or not str(url.database).endswith("_v30_test") or
        settings.app_env.lower() not in {"development","test","testing"}):
        p.error("Write smoke needs a local disposable clone ending in _v30_test and exact confirmation.")
    with get_engine().connect() as conn:
        verify_schema(conn)
        if args.write_smoke:
            assert conn.execute(text("SELECT current_database()")).scalar_one()==args.confirm_test_db
            try: write_smoke(conn)
            finally: conn.rollback()
if __name__=="__main__": main()
