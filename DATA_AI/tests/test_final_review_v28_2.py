"""Final review regression tests; independent of a production database."""
from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

import pytest
from app import models
from app.normalizer import parse_vnd
from app.document_intelligence import classify_document
from app.ledger import generate_payroll_match_candidates, is_salary_credit
from app.main import _staff_document_out, _staff_transaction_out
from app.ai_explanation import EngineOutput, bind_output
from app.workflow_integration import sha256_json
from scripts.evaluate_shadow_ocr import evaluate
from test_week9_v28 import make_output


@pytest.mark.parametrize("raw", ["12 34", "1.2.3,45", "1,23,456.78", "1VND2",
                                 "12'34", "1 234.567,89", "(+100)", "1VND VND", "1.234.56"])
def test_invalid_grouping_never_becomes_a_valid_amount(raw):
    assert parse_vnd(raw) is None


@pytest.mark.parametrize("raw,expected", [("1'234'567", "1234567"), ("1 234,5 đ", "1234.5"),
                                           ("0.001", "0.001"), ("1.234,567890", "1234.567890"),
                                           ("VND 12,345.67", "12345.67")])
def test_valid_vnd_formats_preserve_decimal(raw, expected):
    assert parse_vnd(raw) == Decimal(expected)


def test_vietnamese_document_classification_uses_independent_content_signals():
    assert classify_document("SAO KÊ TÀI KHOẢN\nLỊCH SỬ GIAO DỊCH")["document_type"] == "BANK_STATEMENT"
    assert classify_document("PHIẾU LƯƠNG\nLương gross\nThực lĩnh")["document_type"] == "PAYSLIP"
    assert classify_document("BẢNG LƯƠNG bang luong")["classification_status"] == "ABSTAINED"
    assert classify_document("unrelated", "payslip_salary_slip.pdf")["classification_status"] == "ABSTAINED"
    assert classify_document("sao kê lịch sử giao dịch phiếu lương thực lĩnh")["classification_status"] == "ABSTAINED"


class Query:
    def __init__(self, rows): self.rows = rows
    def filter_by(self, **kwargs): return self
    def filter(self, *args): return self
    def all(self): return self.rows


def test_candidate_suggests_only_positive_nonduplicate_salary_credit():
    case_id = uuid4()
    payroll = SimpleNamespace(id=uuid4(), payment_date=date(2026, 11, 25), net_amount=Decimal("9000000"))
    def transaction(category, review_status="NEEDS_REVIEW", direction="CREDIT", amount="9000000"):
        return SimpleNamespace(id=uuid4(), transaction_date=payroll.payment_date, amount_vnd=Decimal(amount),
                               category=category, review_status=review_status, direction=direction)

    valid = transaction("salary_candidate")
    rows = [valid, transaction("loan_disbursement"), transaction("self_transfer"),
            transaction("salary_candidate", "DUPLICATE"), transaction("unknown"),
            transaction("salary_candidate", "MAKER_REJECTED"), transaction("salary_candidate", "UNABLE_TO_VERIFY"),
            transaction("salary_candidate", direction="DEBIT"), transaction("salary_candidate", amount="0")]
    class Session:
        def __init__(self): self.added = []
        def query(self, *entities):
            if len(entities) == 1 and entities[0] is models.PayrollEvidence: return Query([payroll])
            if len(entities) == 1 and entities[0] is models.Transaction: return Query(rows)
            return Query([])
        def add(self, obj): self.added.append(obj)
    db = Session()
    assert generate_payroll_match_candidates(db, case_id) == 1
    assert db.added[0].transaction_id == valid.id
    assert db.added[0].review_status == "SUGGESTED"
    assert [is_salary_credit(row) for row in rows] == [True, False, False, False, False, False, False, False, False]


def test_documents_do_not_expose_internal_paths_and_transaction_keeps_exact_scale():
    case_id = uuid4()
    d = SimpleNamespace(id=uuid4(), case_id=case_id, original_filename="phiếu lương.pdf",
        sha256="a"*64, document_type="PAYSLIP", layout_code="GENERIC_PAYSLIP", source_format="PDF_NATIVE",
        evidence_status="RECEIVED", processing_status="PENDING", page_count=1, file_size=100,
        mime_type="application/pdf", malware_scan_status="NOT_SCANNED", stored_path="/private/storage",
        storage_object_key="private-object", encryption_key_reference="secret-ref")
    assert not {"stored_path", "storage_object_key", "encryption_key_reference"} & _staff_document_out(d).keys()
    t = SimpleNamespace(id=uuid4(), case_id=case_id, document_id=d.id, source_row=2, source_page=1,
        transaction_date=date(2026, 11, 25), description="sample", amount_vnd=Decimal("999999999999999999.123456"),
        direction="CREDIT", category="salary_candidate", classification_confidence=Decimal("0.8500"),
        is_income_eligible=False, review_status="NEEDS_REVIEW", created_at=datetime.now(timezone.utc))
    assert _staff_transaction_out(t)["amount_vnd"] == "999999999999999999.123456"


def test_gold_evaluation_unreadable_empty_attempt_is_not_correct_and_duplicates_rejected():
    item = {"record_type": "FIELD", "case_id": "C1", "case_class": "FULL_SUPPORTED", "source_format": "PDF_SCANNED",
            "field_name": "net_salary", "expected_value": "", "predicted_value": "", "readable_in_scope": False,
            "attempted": True, "item_id": "D1-P1-net_salary"}
    r = evaluate([item])
    assert r["field_extraction"]["correct_attempts"] == 0
    assert r["field_extraction"]["accuracy_on_attempted"] == 0
    assert r["numeric_targets_gate"] == "FAIL"
    assert r["acceptance_status"] == "PENDING_INDEPENDENT_CORPUS_AND_SIGNOFF"
    with pytest.raises(ValueError, match="Duplicate gold item_id"): evaluate([item,item])


@pytest.mark.parametrize("field", ["living_expenses_vnd", "existing_debt_vnd", "proposed_payment_vnd"])
def test_new_financial_engine_receipt_rejects_negative_costs_without_recalculation(field):
    out, bundle, refs = make_output()
    data = out.model_dump(mode="json")
    for scenario in data["scenarios"].values():
        scenario["months"][0][field] = "-1"
    modified = EngineOutput.model_validate(data)
    with pytest.raises(ValueError, match="cannot be negative"):
        bind_output(modified, bundle, 6, refs, sha256_json(data))


def test_new_receipt_rejects_discontinuous_monthly_schedule():
    out, bundle, refs = make_output()
    data = out.model_dump(mode="json")
    for scenario in data["scenarios"].values():
        scenario["months"][-1]["month"] = "2027-08"
    modified = EngineOutput.model_validate(data)
    with pytest.raises(ValueError, match="consecutive"):
        bind_output(modified, bundle, 6, refs, sha256_json(data))


@pytest.mark.parametrize("description, expected", [
    ("CHUYỂN TIỀN LƯƠNG THÁNG 11", "salary_candidate"),
    ("CHUYỂN KHOẢN NỘI BỘ LƯƠNG", "transfer"),
    ("CÔNG TÁC PHÍ CHUYỂN TIỀN", "reimbursement"),
    ("CHUYỂN KHOẢN THƯỞNG THÁNG 13", "variable_pay"),
    ("SALARY-REVERSAL", "reversal"),
    ("VOLUME", "unknown"),
])
def test_credit_classification_respects_specific_evidence_and_boundaries(description, expected):
    from app.classifier import classify_transaction
    category, confidence, eligible = classify_transaction(description, Decimal("1000000"), "CREDIT")
    assert category == expected
    assert not eligible
