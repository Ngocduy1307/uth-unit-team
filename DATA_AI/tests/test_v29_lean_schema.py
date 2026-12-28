from pathlib import Path
from types import SimpleNamespace
import re
from uuid import uuid4
import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from app import main, models
from app.schemas import StaffSyncIn, ApplicantSubmissionIn
from scripts.verify_v29_database import GROUPS, VIEW_NAMES

ROOT=Path(__file__).resolve().parents[1]
SQL=(ROOT/"db/migration/V29__lean_maker_case_history_audit_consent.sql").read_text(encoding="utf-8")

def test_exact_physical_reduction_and_compatibility_views():
    names=set()
    for p in (ROOT/"db/migration").glob("V*.sql"):
        if p.name.startswith(("V29", "V30")):
            continue
        names.update(x.split(".")[-1] for x in re.findall(r"CREATE TABLE(?: IF NOT EXISTS)?\s+((?:[a-zA-Z_][\w]*\.)?[a-zA-Z_][\w]*)",p.read_text(encoding="utf-8"),re.I))
    assert len(names)==66
    remaining=names-(VIEW_NAMES-{"case_audit_chain"})-{"bank_branches","case_audit_entries"}|set(GROUPS)
    assert len(remaining)==57
    assert VIEW_NAMES==models.V29_COMPATIBILITY_VIEWS
    assert "DROP TABLE bank_branches" in SQL
    for target in GROUPS:
        assert f"v29_merge('{target}'" in SQL
    assert "EXCEPT ALL" in SQL and "copy row count mismatch" in SQL

def test_branch_and_redundant_staff_type_removed():
    assert not hasattr(models,"BankBranch")
    assert "branch_id" not in models.StaffUser.__table__.c
    assert "staff_type" not in models.StaffUser.__table__.c
    assert "branch_id" not in StaffSyncIn.model_fields
    assert "staff_type" not in StaffSyncIn.model_fields
    assert "/api/v1/admin/banks/{bank_id}/branches" not in main.app.openapi()["paths"]

@pytest.mark.parametrize("role",["SYSTEM_ADMIN","MAKER","CHECKER"])
def test_three_catalog_roles(role):
    p=StaffSyncIn(employee_code="test",full_name="Test",email="qa@example.invalid",roles=[role])
    assert p.roles==[role]

@pytest.mark.parametrize("roles",[["BANK"],["CUSTOMER"],["BANK_ADMIN"],["DATA_AI_SERVICE"],["MAKER","CHECKER"],[]])
def test_old_or_conflicting_staff_roles_rejected(roles):
    with pytest.raises(ValidationError):
        StaffSyncIn(employee_code="test",full_name="Test",email="qa@example.invalid",roles=roles)

@pytest.mark.parametrize("roles",[{"BANK"},{"SYSTEM_ADMIN"},{"CHECKER"},{"DATA_AI_SERVICE"},{"CUSTOMER"},{"MAKER","CHECKER"}])
def test_only_maker_can_write(roles):
    with pytest.raises(HTTPException) as ex:
        main._require_maker_writer("qa",roles,None)
    assert ex.value.status_code==403

def test_maker_actor_transaction_local():
    class DB:
        def execute(self,stmt,params):
            assert "set_config('data_ai.actor_id'" in str(stmt)
            assert params["actor"]=="maker-qa"
    main._require_maker_writer("maker-qa",{"MAKER"},DB())

def test_version_endpoints_and_migration_guards():
    paths=main.app.openapi()["paths"]
    assert "/api/v1/cases/{case_id}/history" in paths
    assert "/api/v1/customers/{customer_id}/history" in paths
    for token in ("v29_allocate_submission","v29_case_history","v29_customer_history",
                  "v29_legacy_revision_retired","v29_chain_guard","v29_attestation_bank",
                  "v29_salary_limit","v29_append_only","v29_no_truncate","MIGRATION_BASELINE"):
        assert token in SQL
    assert "submission_version_no" in models.ApplicantSubmission.__table__.c

def test_consent_required_and_no_fake_attestation(monkeypatch):
    case=SimpleNamespace(id=uuid4(),customer_id=uuid4(),bank_id="BANK-QA")
    monkeypatch.setattr(main.repository,"get_case",lambda db,id:case)
    monkeypatch.setattr(main,"_require_maker_writer",lambda *a: None)
    monkeypatch.setattr(main,"_assert_case_bank_scope",lambda *a:("maker",{"MAKER"}))
    for value in (False,None,"true"):
        with pytest.raises(HTTPException) as ex:
            main.create_applicant_submission(case.id,ApplicantSubmissionIn(applicant_ref="A",
                consent_reference="EVIDENCE-REF",form_data={"consent":value}),db=None)
        assert ex.value.status_code==422
    added=[]
    db=SimpleNamespace(add=added.append)
    main._record_maker_consent(db,case,"maker","EVIDENCE-REF",None,"1.1")
    assert len(added)==1 and isinstance(added[0],models.ConsentEvent)
    assert added[0].notice_version=="UNVERIFIED"
    assert added[0].metadata_json["legal_validation_owner"]=="BACKEND"
