from pathlib import Path
from uuid import UUID

from sqlalchemy.dialects import postgresql

from app import models
from app.service import _ocr_output_key


def test_ocr_output_key_is_stable_and_payload_sensitive():
    document_id = UUID("00000000-0000-0000-0000-000000000001")
    payload = {"field_name": "net_salary", "raw_value": "15000000", "page_number": 1}
    assert _ocr_output_key(document_id, payload) == _ocr_output_key(document_id, dict(payload))
    assert _ocr_output_key(document_id, payload) != _ocr_output_key(
        document_id, {**payload, "raw_value": "16000000"}
    )


def test_orm_has_database_uniqueness_for_retry_outputs():
    indexes = {
        table.name: {index.name for index in table.indexes}
        for table in models.Base.metadata.tables.values()
    }
    assert "uq_extracted_fields_output_key" in indexes["extracted_fields"]
    assert "uq_processing_results_document_version" in indexes["processing_results"]
    assert "uq_payroll_evidence_output_key" in indexes["payroll_evidence"]
    assert "uq_payroll_evidence_document" not in indexes["payroll_evidence"]


def test_v19_migration_is_additive_and_does_not_delete_evidence():
    migration = Path(__file__).parents[1] / "db" / "migration" / "V19__ocr_output_idempotency.sql"
    sql = migration.read_text(encoding="utf-8")
    assert "ADD COLUMN IF NOT EXISTS output_key" in sql
    assert "CREATE UNIQUE INDEX IF NOT EXISTS uq_extracted_fields_output_key" in sql
    assert "uq_processing_results_document_version" in sql
    assert "uq_payroll_evidence_document" in sql
    assert "DELETE FROM" not in sql.upper()
