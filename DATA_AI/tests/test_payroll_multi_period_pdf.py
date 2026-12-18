from datetime import date
from types import SimpleNamespace
from uuid import uuid4

from app import models
from app.service import create_payroll_evidence_candidates


class _Query:
    def filter_by(self, **_kwargs):
        return self
    def order_by(self, *_args):
        return self
    def all(self):
        return []


class _DB:
    def __init__(self):
        self.added = []
    def query(self, _model):
        return _Query()
    def add(self, row):
        self.added.append(row)
    def flush(self):
        pass


def _field(name, page, value, line):
    normalized = {"amount_vnd": value} if name in {"gross_salary", "net_salary"} else {"date": value}
    return SimpleNamespace(
        id=uuid4(), field_name=name, page_number=page, source_line=line,
        normalized_value=normalized, bbox={"x": 10, "y": line * 10, "width": 80, "height": 8},
        coordinate_space="PDF_POINT", extraction_method="PDF_TEXT_LAYER",
        confidence=0.98, confidence_basis="NATIVE_TEXT_LAYER_UNCALIBRATED",
        extraction_decision="ABSTAIN", validation_status="VALID",
    )


def test_multi_page_payslip_pdf_creates_one_idempotent_candidate_per_page(monkeypatch):
    import app.ledger
    monkeypatch.setattr(app.ledger, "generate_payroll_match_candidates", lambda *_args, **_kwargs: 0)
    db = _DB()
    doc = SimpleNamespace(id=uuid4(), case_id=uuid4(), document_type="PAYSLIP", sha256="a" * 64)
    fields = [
        _field("gross_salary", 1, "18000000", 1), _field("net_salary", 1, "15000000", 2),
        _field("pay_period_start", 1, "2026-10-01", 3), _field("pay_period_end", 1, "2026-10-31", 4),
        _field("gross_salary", 2, "19000000", 1), _field("net_salary", 2, "16000000", 2),
        _field("pay_period_start", 2, "2026-11-01", 3), _field("pay_period_end", 2, "2026-11-30", 4),
    ]
    rows = create_payroll_evidence_candidates(db, doc, fields)
    assert len(rows) == 2
    assert rows[0].pay_period_start == date(2026, 10, 1)
    assert rows[1].pay_period_start == date(2026, 11, 1)
    assert rows[0].output_key != rows[1].output_key
    assert rows[0].source_anchor["page_number"] == 1
    assert rows[1].source_anchor["page_number"] == 2
    assert len(db.added) == 2


def test_payroll_page_with_conflicting_ocr_values_is_blocked_and_flagged(monkeypatch):
    import app.ledger
    monkeypatch.setattr(app.ledger, "generate_payroll_match_candidates", lambda *_args, **_kwargs: 0)
    db = _DB()
    doc = SimpleNamespace(id=uuid4(), case_id=uuid4(), document_type="PAYSLIP", sha256="c" * 64)
    fields = [
        _field("gross_salary", 1, "18000000", 1),
        _field("gross_salary", 1, "28000000", 2),
        _field("net_salary", 1, "15000000", 3),
    ]

    rows = create_payroll_evidence_candidates(db, doc, fields)

    assert rows == []
    issues = [row for row in db.added if isinstance(row, models.DataQualityIssue)]
    assert len(issues) == 1
    assert issues[0].issue_code == "PAYROLL_FIELD_AMBIGUOUS"
    assert issues[0].severity == "HIGH"
    assert issues[0].source_anchor["field_names"] == ["gross_salary"]


def test_payroll_candidate_does_not_fabricate_page_one_for_unanchored_fields(monkeypatch):
    import app.ledger
    monkeypatch.setattr(app.ledger, "generate_payroll_match_candidates", lambda *_args, **_kwargs: 0)
    db = _DB()
    doc = SimpleNamespace(id=uuid4(), case_id=uuid4(), document_type="PAYSLIP", sha256="b" * 64)
    fields = [_field("net_salary", None, "15000000", 1)]
    rows = create_payroll_evidence_candidates(db, doc, fields)
    assert rows == []
    assert len(db.added) == 1
    assert db.added[0].issue_code == "PAYROLL_SOURCE_PAGE_MISSING"
