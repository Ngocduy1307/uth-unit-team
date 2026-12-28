import re
from pathlib import Path
from uuid import uuid4
import pytest
from pydantic import ValidationError
from fastapi import HTTPException
from app import models
from app.main import app
from app.schemas import CustomerCreate, StaffSyncIn, CaseCreate, LoanApplicationCreate
from app.security import trusted_actor_context, enforce_bank_scope
from scripts.verify_v30_database import NEW_GROUPS, TABLES, VIEWS, ROLES

ROOT=Path(__file__).resolve().parents[1]
SQL=(ROOT/"db/migration/V30__compact_single_tenant_domains.sql").read_text(encoding="utf-8")

def test_exact_physical_manifest():
    names=set()
    for p in (ROOT/"db/migration").glob("V*.sql"):
        if int(p.name.split("__")[0][1:]) >= 29: continue
        names.update(x.split(".")[-1] for x in re.findall(r"CREATE TABLE(?: IF NOT EXISTS)?\s+((?:[a-zA-Z_][\w]*\.)?[a-zA-Z_][\w]*)",p.read_text(encoding="utf-8"),re.I))
    v29=(names-(models.V29_COMPATIBILITY_VIEWS-{"case_audit_chain"})-{"bank_branches","case_audit_entries"} |
         {"case_history","case_audit_entries","customer_consents","customer_declarations","flyway_schema_history"})
    kinds={k for ks in NEW_GROUPS.values() for k in ks}
    assert len(v29)==58 and len(kinds)==42
    assert (v29-kinds-{"bank_organizations"}|set(NEW_GROUPS))==TABLES
    assert len(TABLES)==22 and len(VIEWS)==54
    assert VIEWS==models.V30_COMPATIBILITY_VIEWS
    for target,kinds in NEW_GROUPS.items():
        for k in kinds:
            assert f"('{k}','{target}')" in SQL
            assert models.Base.metadata.tables[k].info["is_compatibility_view"]

def test_retired_bank_catalog_and_board_roles():
    assert ROLES=={"MAKER","CHECKER","SYSTEM_ADMIN"}
    assert not hasattr(models,"BankOrganization")
    assert "bank_organization_id" not in models.Case.__table__.columns
    assert "bank_id" not in models.CustomerProfile.__table__.columns
    assert "bank_id" not in models.StaffUser.__table__.columns
    assert "bank_id" not in CustomerCreate.model_fields
    assert "bank_id" not in StaffSyncIn.model_fields
    assert CaseCreate(external_case_id="v30").bank_id=="UNIT"
    assert LoanApplicationCreate(external_case_id="v30",requested_amount=1,requested_term_months=12,
        loan_purpose="test",consent_reference="test").bank_id=="UNIT"
    assert "/api/v1/admin/banks" not in app.openapi()["paths"]
    with pytest.raises(ValidationError):
        StaffSyncIn(employee_code="x",full_name="X",email="x@example.invalid",roles=["BANK"])
    with pytest.raises(ValidationError):
        StaffSyncIn(employee_code="x",full_name="X",email="x@example.invalid")

def test_role_and_legacy_service_scope():
    for role in ROLES:
        enforce_bank_scope("LEGACY-1","UNIT",{role})
    with pytest.raises(HTTPException) as exc:
        trusted_actor_context("x","BANK","UNIT")
    assert exc.value.status_code==403
    with pytest.raises(HTTPException) as exc:
        enforce_bank_scope("LEGACY-1","UNIT",{"DATA_AI_SERVICE"})
    assert exc.value.status_code==404

def test_migration_contains_copy_integrity_and_schema_guards():
    for marker in ("EXCEPT ALL","copy count mismatch","FOREIGN KEY(%I,%s)",
        "CREATE UNIQUE INDEX IF NOT EXISTS","v30_markers","record kind is immutable",
        "INSTEAD OF INSERT","record_type=%L","ON DELETE %s ON UPDATE %s",
        "DROP TABLE bank_organizations","BANK_SCOPE_RETIRED","v30_strip_technical",
        "v30_ck_","DROP TABLE data_ai.%I","v30 expected 22"):
        assert marker.lower() in SQL.lower()
    assert "DROP TABLE data_ai.%I CASCADE" not in SQL
