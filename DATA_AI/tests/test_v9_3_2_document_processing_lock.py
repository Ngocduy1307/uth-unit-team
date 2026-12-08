from sqlalchemy import select
from sqlalchemy.dialects import postgresql

from app.models import Document


def test_document_processing_lock_compiles_to_postgresql_for_update():
    statement = (select(Document)
                 .where(Document.id == "00000000-0000-0000-0000-000000000001")
                 .with_for_update())
    compiled = str(statement.compile(dialect=postgresql.dialect()))
    assert "FOR UPDATE" in compiled
    assert "FROM documents" in compiled


def test_document_processing_lock_is_scoped_to_document_and_case():
    statement = (select(Document)
                 .where(Document.id == "00000000-0000-0000-0000-000000000001",
                        Document.case_id == "00000000-0000-0000-0000-000000000002")
                 .with_for_update())
    compiled = str(statement.compile(dialect=postgresql.dialect()))
    assert "documents.id =" in compiled
    assert "documents.case_id =" in compiled
    assert compiled.endswith("FOR UPDATE")
