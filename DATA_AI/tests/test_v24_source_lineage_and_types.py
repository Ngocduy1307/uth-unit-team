from pathlib import Path

from sqlalchemy import Date, Numeric
from sqlalchemy.dialects.postgresql import INET

from app import models
from app.document_intelligence import FIELD_PATTERNS, FIELD_TYPES, get_ocr_catalog
from app.service import _payroll_page_output_key

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "db" / "migration" / "V24__source_page_payroll_periods_and_financial_types.sql"


def test_v24_adds_source_page_and_page_scoped_payroll_uniqueness_without_editing_old_migrations():
    sql = MIGRATION.read_text(encoding="utf-8")
    assert "ADD COLUMN IF NOT EXISTS source_page INTEGER" in sql
    assert "ADD COLUMN IF NOT EXISTS output_key VARCHAR(64)" in sql
    assert "DROP INDEX IF EXISTS uq_payroll_evidence_document" in sql
    assert "uq_payroll_evidence_output_key" in sql
    assert "DO NOT" not in sql.upper()
    assert (ROOT / "db" / "migration" / "V19__ocr_output_idempotency.sql").read_text(encoding="utf-8").find("uq_payroll_evidence_document") >= 0


def test_v24_orm_uses_date_and_numeric_24_6_for_source_financial_inputs():
    assert isinstance(models.Case.__table__.c.analysis_date.type, Date)
    assert isinstance(models.Transaction.__table__.c.transaction_date.type, Date)
    assert isinstance(models.Transaction.__table__.c.amount_vnd.type, Numeric)
    assert models.Transaction.__table__.c.amount_vnd.type.precision == 24
    assert models.Transaction.__table__.c.amount_vnd.type.scale == 6
    assert "source_page" in models.Transaction.__table__.c
    assert models.PayrollEvidence.__table__.c.output_key is not None
    assert models.PayrollEvidence.__table__.c.gross_amount.type.precision == 24
    assert models.CustomerExpenseDeclaration.__table__.c.amount_vnd.type.scale == 6
    assert models.CustomerLiabilityDeclaration.__table__.c.monthly_payment_vnd.type.precision == 24
    assert isinstance(models.ManagementAuditLog.__table__.c.ip_address.type, INET)


def test_pay_period_fields_remain_provisional_and_page_anchored():
    assert "pay_period_start" in FIELD_PATTERNS and "pay_period_end" in FIELD_PATTERNS
    assert FIELD_TYPES["pay_period_start"] == "DATE"
    catalog = get_ocr_catalog()
    assert catalog["field_count"] == 22
    assert catalog["bank_approval_status"] == "PENDING_BANK_PO_SIGNOFF"


def test_payroll_page_key_is_stable_and_page_distinct():
    from uuid import UUID
    document_id = UUID("00000000-0000-0000-0000-000000000111")
    assert _payroll_page_output_key(document_id, 1) == _payroll_page_output_key(document_id, 1)
    assert _payroll_page_output_key(document_id, 1) != _payroll_page_output_key(document_id, 2)
