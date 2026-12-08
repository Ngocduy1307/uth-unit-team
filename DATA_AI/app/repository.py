"""Database read/write helpers for the DATA-AI domain.

Repository functions stage changes in the caller's SQLAlchemy transaction.
The API/service boundary owns commit and rollback so multi-step operations can
remain atomic.
"""
from sqlalchemy.orm import Session
from app import models


def create_case(db: Session, external_case_id: str, bank_id: str, analysis_date=None):
    """Stage a case insert without committing the caller's transaction."""
    obj = models.Case(
        external_case_id=external_case_id,
        bank_id=bank_id,
        analysis_date=analysis_date,
    )
    db.add(obj)
    db.flush()  # surface constraint errors while the caller can still roll back
    return obj


def get_case(db: Session, case_id):
    """Fetch a case by primary key using the Session identity map when possible."""
    return db.get(models.Case, case_id)


def list_case_documents(db: Session, case_id):
    """List case documents newest-first with a stable tie-breaker."""
    return (
        db.query(models.Document)
        .filter(models.Document.case_id == case_id)
        .order_by(models.Document.created_at.desc(), models.Document.id.desc())
        .all()
    )


def list_case_transactions(db: Session, case_id):
    """List transactions in source-file order with a stable tie-breaker."""
    return (
        db.query(models.Transaction)
        .filter(models.Transaction.case_id == case_id)
        .order_by(models.Transaction.source_row.asc(), models.Transaction.id.asc())
        .all()
    )
