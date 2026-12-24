from datetime import date, datetime, timezone, timedelta
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.normalizer import normalize_date, parse_vnd
from app.data_handoff import _review_is_current, validate_declaration_payload, _duplicate_review_is_resolved
from app import models
from app.ledger import rebuild_observed_income_ledger, payroll_transaction_match_score, generate_payroll_match_candidates, _source_month_hash
from app.service import process_csv

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize(("raw", "expected"), [
    ("18.500.000", "18500000"),
    ("18,50", "18.50"),
    ("1.234,56 VND", "1234.56"),
    ("1,234.56 VND", "1234.56"),
    ("1 234,5 đ", "1234.5"),
    ("(1.000.000)", "-1000000"),
    ("0", "0"),
])
def test_money_parser_handles_vietnamese_and_common_export_formats(raw, expected):
    assert parse_vnd(raw) == Decimal(expected)


@pytest.mark.parametrize("raw", [None, "", "NaN", "Infinity", "1,2,3", "12.34.567", "1000000000000000000", "0.0000001"])
def test_money_parser_rejects_invalid_nonfinite_overflow_and_excess_scale(raw):
    assert parse_vnd(raw) is None


@pytest.mark.parametrize(("raw", "expected"), [
    ("31/10/2026", "2026-10-31"),
    ("31.10.2026", "2026-10-31"),
    ("2026/10/31", "2026-10-31"),
    ("2026-10-31T08:30:00+07:00", "2026-10-31"),
])
def test_date_normalizer_handles_explicit_bank_export_date_forms(raw, expected):
    assert normalize_date(raw) == expected


@pytest.mark.parametrize("raw", [None, "", "31/02/2026", "10/31/2026", "2026-13-01", "31-10-26"])
def test_date_normalizer_rejects_invalid_or_ambiguous_dates(raw):
    assert normalize_date(raw) is None


class _Query:
    def __init__(self, rows=None):
        self.rows = list(rows or [])

    def filter_by(self, **_kwargs):
        return self

    def filter(self, *_args):
        return self

    def order_by(self, *_args):
        return self

    def with_for_update(self):
        return self

    def all(self):
        return list(self.rows)

    def first(self):
        return self.rows[0] if self.rows else None


class _CsvSession:
    def __init__(self):
        self.added = []

    def query(self, _model):
        return _Query()

    def add(self, obj):
        self.added.append(obj)

    def flush(self):
        return None


def _csv_run(tmp_path, content):
    path = tmp_path / "transactions.csv"
    path.write_text(content, encoding="utf-8-sig")
    db = _CsvSession()
    case = SimpleNamespace(id="case-1")
    doc = SimpleNamespace(id="document-1", case_id="case-1")
    result = process_csv(db, case, doc, path)
    transactions = [row for row in db.added if isinstance(row, models.Transaction)]
    issues = [row for row in db.added if isinstance(row, models.DataQualityIssue)]
    return result, transactions, issues


def test_csv_missing_or_invalid_transaction_date_is_retained_as_null_and_quality_issue(tmp_path):
    _result, transactions, issues = _csv_run(
        tmp_path,
        "date,description,amount\nnot-a-date,LUONG THANG 10,15000000\n2026-10-05,ATM,-500000\n",
    )
    assert len(transactions) == 2
    assert transactions[0].transaction_date is None
    assert transactions[1].transaction_date == date(2026, 10, 5)
    assert any(issue.issue_code == "TRANSACTION_DATE_MISSING_OR_INVALID" for issue in issues)


def test_csv_skips_blank_rows_and_marks_conflicting_credit_debit_and_extra_columns(tmp_path):
    result, transactions, issues = _csv_run(
        tmp_path,
        "date,description,credit,debit,amount\n"
        "2026-10-01,CONFLICT,100,50,\n"
        ",,,,\n"
        "2026-10-02,LUONG,15000000,,,unexpected\n"
        "2026-10-03,NEGATIVE CREDIT,-100,,\n"
        "2026-10-04,NEGATIVE DEBIT,,-200,\n",
    )
    codes = {issue.issue_code for issue in issues}
    assert result["transaction_rows_imported"] == 4
    assert len(transactions) == 4
    assert transactions[0].amount_vnd is None
    assert transactions[0].direction == "UNKNOWN"
    assert "CSV_CREDIT_DEBIT_CONFLICT" in codes
    assert "CSV_ROW_EXTRA_COLUMNS" in codes
    assert "CSV_DIRECTION_SIGN_CONFLICT" in codes
    assert transactions[2].amount_vnd is None and transactions[2].direction == "UNKNOWN"
    assert transactions[3].amount_vnd is None and transactions[3].direction == "UNKNOWN"


def test_csv_rejects_duplicate_header_instead_of_silently_overwriting_column(tmp_path):
    path = tmp_path / "duplicate-header.csv"
    path.write_text("date,DATE,amount\n2026-10-01,2026-10-02,100\n", encoding="utf-8")
    db = _CsvSession()
    with pytest.raises(ValueError, match="trùng nhau"):
        process_csv(db, SimpleNamespace(id="case-1"),
                    SimpleNamespace(id="doc-1", case_id="case-1"), path)


def test_csv_reprocessing_reuses_identical_source_rows_without_duplicate_inserts(tmp_path):
    from uuid import uuid4
    from app.classifier import classify_transaction

    case_id, doc_id = uuid4(), uuid4()
    category, _confidence, _reasons = classify_transaction("LUONG THANG 10", 15000000.0, "CREDIT")
    existing = SimpleNamespace(
        id=uuid4(), case_id=case_id, document_id=doc_id, source_row=2,
        transaction_date=date(2026, 10, 5), description="LUONG THANG 10",
        amount_vnd=Decimal("15000000"), direction="CREDIT", category=category,
        review_status="NEEDS_REVIEW",
    )

    class ReprocessSession(_CsvSession):
        def query(self, model):
            if model is models.Transaction:
                return _Query([existing])
            return _Query()

    path = tmp_path / "same.csv"
    path.write_text("date,description,credit\n2026-10-05,LUONG THANG 10,15000000\n", encoding="utf-8-sig")
    db = ReprocessSession()
    result = process_csv(db, SimpleNamespace(id=case_id), SimpleNamespace(id=doc_id, case_id=case_id), path)

    inserted = [row for row in db.added if isinstance(row, models.Transaction)]
    assert inserted == []
    assert result["transaction_rows_imported"] == 0
    assert result["transaction_rows_reused"] == 1
    assert result["reprocess_conflicts"] == 0


def test_csv_reprocessing_preserves_old_row_and_flags_parser_output_change(tmp_path):
    from uuid import uuid4

    case_id, doc_id = uuid4(), uuid4()
    existing = SimpleNamespace(
        id=uuid4(), case_id=case_id, document_id=doc_id, source_row=2,
        transaction_date=date(2026, 10, 5), description="LUONG THANG 10",
        amount_vnd=Decimal("14000000"), direction="CREDIT", category="salary_candidate",
        review_status="CONFIRMED",
    )

    class ReprocessSession(_CsvSession):
        def query(self, model):
            if model is models.Transaction:
                return _Query([existing])
            return _Query()

    path = tmp_path / "changed.csv"
    path.write_text("date,description,credit\n2026-10-05,LUONG THANG 10,15000000\n", encoding="utf-8-sig")
    db = ReprocessSession()
    result = process_csv(db, SimpleNamespace(id=case_id), SimpleNamespace(id=doc_id, case_id=case_id), path)

    inserted = [row for row in db.added if isinstance(row, models.Transaction)]
    issues = [row for row in db.added if isinstance(row, models.DataQualityIssue)]
    assert inserted == []
    assert existing.amount_vnd == Decimal("14000000")
    assert result["reprocess_conflicts"] == 1
    assert any(issue.issue_code == "CSV_REPROCESS_OUTPUT_CHANGED" and issue.severity == "HIGH" for issue in issues)


def test_csv_reprocessing_flags_previously_stored_row_missing_from_new_parser(tmp_path):
    from uuid import uuid4

    case_id, doc_id = uuid4(), uuid4()
    existing = SimpleNamespace(
        id=uuid4(), case_id=case_id, document_id=doc_id, source_row=2,
        transaction_date=None, description="", amount_vnd=None,
        direction="UNKNOWN", category="other", review_status="NEEDS_REVIEW",
    )

    class ReprocessSession(_CsvSession):
        def query(self, model):
            if model is models.Transaction:
                return _Query([existing])
            return _Query()

    path = tmp_path / "blank-row.csv"
    path.write_text("date,description,amount\n, ,\n", encoding="utf-8-sig")
    db = ReprocessSession()
    result = process_csv(db, SimpleNamespace(id=case_id), SimpleNamespace(id=doc_id, case_id=case_id), path)

    issues = [row for row in db.added if isinstance(row, models.DataQualityIssue)]
    assert result["reprocess_conflicts"] == 1
    assert any(issue.issue_code == "CSV_REPROCESS_SOURCE_ROW_MISSING" for issue in issues)


def test_csv_duplicate_candidate_preserves_original_financial_category(tmp_path):
    from uuid import uuid4
    from app.evidence_reconciliation import transaction_fingerprint

    case_id = uuid4()
    previous = SimpleNamespace(
        id=uuid4(), case_id=case_id, document_id=uuid4(), source_row=2,
        transaction_date=date(2026, 10, 5), amount_vnd=Decimal("15000000"),
        direction="CREDIT", description="LUONG THANG 10", category="salary_candidate",
        review_status="NEEDS_REVIEW",
    )
    assert transaction_fingerprint(previous.transaction_date, previous.amount_vnd,
                                   previous.direction, previous.description)

    class DuplicateCsvSession(_CsvSession):
        def query(self, model):
            if model is models.Transaction:
                return _Query([previous])
            return _Query()
        def flush(self):
            for row in self.added:
                if isinstance(row, models.Transaction) and row.id is None:
                    row.id = uuid4()

    path = tmp_path / "same-source-duplicate.csv"
    path.write_text("date,description,amount\n2026-10-05,LUONG THANG 10,15000000\n", encoding="utf-8-sig")
    db = DuplicateCsvSession()
    case = SimpleNamespace(id=case_id)
    doc = SimpleNamespace(id=uuid4(), case_id=case_id)
    result = process_csv(db, case, doc, path)
    new_rows = [row for row in db.added if isinstance(row, models.Transaction)]
    candidates = [row for row in db.added if isinstance(row, models.TransactionDuplicateCandidate)]
    assert result["duplicate_candidates"] == 1
    assert len(new_rows) == 1 and len(candidates) == 1
    assert new_rows[0].category == "salary_candidate"
    assert new_rows[0].review_status == "NEEDS_REVIEW"


def test_csv_same_file_duplicate_group_creates_one_canonical_candidate_per_new_row(tmp_path):
    from uuid import uuid4

    class SameFileDuplicateCsvSession(_CsvSession):
        def query(self, _model):
            return _Query()
        def flush(self):
            for row in self.added:
                if isinstance(row, models.Transaction) and row.id is None:
                    row.id = uuid4()

    path = tmp_path / "same-file-duplicates.csv"
    path.write_text(
        "date,description,amount\n"
        "2026-10-05,LUONG THANG 10,15000000\n"
        "2026-10-05,LUONG THANG 10,15000000\n"
        "2026-10-05,LUONG THANG 10,15000000\n",
        encoding="utf-8-sig",
    )
    db = SameFileDuplicateCsvSession()
    case_id = uuid4()
    result = process_csv(db, SimpleNamespace(id=case_id),
                         SimpleNamespace(id=uuid4(), case_id=case_id), path)
    transactions = [row for row in db.added if isinstance(row, models.Transaction)]
    candidates = [row for row in db.added if isinstance(row, models.TransactionDuplicateCandidate)]
    assert len(transactions) == 3
    assert len(candidates) == 2
    assert result["duplicate_candidates"] == 2
    assert all(row.category == "salary_candidate" for row in transactions)
    # Both candidate edges point to the first active source row; no O(n²) pair fan-out.
    assert {row.left_transaction_id for row in candidates} | {row.right_transaction_id for row in candidates}
    assert all(transactions[0].id in {row.left_transaction_id, row.right_transaction_id} for row in candidates)


class _LedgerSession:
    def __init__(self, transactions, ledgers):
        self.transactions = transactions
        self.ledgers = ledgers
        self.added = []

    def query(self, model):
        if model is models.Transaction:
            return _Query(self.transactions)
        if model is models.IncomeLedgerMonth:
            return _Query(self.ledgers)
        return _Query()

    def add(self, obj):
        self.added.append(obj)


def test_observed_ledger_clears_stale_amount_without_fabricating_zero_or_erasing_review_values():
    ledger = SimpleNamespace(
        period_month=date(2026, 10, 1), observed_amount=Decimal("15000000"),
        accepted_amount=Decimal("12000000"), excluded_amount=None,
        month_status="MAKER_REVIEWED", observed_updated_at=None, observed_source_hash="f" * 64,
    )
    db = _LedgerSession([], [ledger])
    assert rebuild_observed_income_ledger(db, "case-1") == 0
    assert ledger.observed_amount is None
    assert ledger.accepted_amount == Decimal("12000000")
    assert ledger.month_status == "MAKER_REVIEWED"
    assert ledger.observed_updated_at is not None


def test_observed_ledger_change_resets_unaccepted_month_to_maker_review():
    tx = SimpleNamespace(
        transaction_date=date(2026, 10, 5), amount_vnd=Decimal("15000000"),
        direction="CREDIT", category="salary_candidate", review_status="NEEDS_REVIEW",
    )
    ledger = SimpleNamespace(
        period_month=date(2026, 10, 1), observed_amount=Decimal("10000000"),
        accepted_amount=None, excluded_amount=None, month_status="MAKER_REVIEWED",
        observed_updated_at=datetime(2026, 10, 6, tzinfo=timezone.utc), observed_source_hash=None,
    )
    db = _LedgerSession([tx], [ledger])
    assert rebuild_observed_income_ledger(db, "case-1") == 1
    assert ledger.observed_amount == Decimal("15000000")
    assert ledger.month_status == "NEEDS_REVIEW"
    assert ledger.observed_updated_at > datetime(2026, 10, 6, tzinfo=timezone.utc)


def test_zero_net_salary_is_not_replaced_with_gross_salary_for_match_candidate():
    # Exercise the candidate generator, not only its scoring helper.
    payroll = SimpleNamespace(net_amount=Decimal("0"), gross_amount=Decimal("20000000"),
                              payment_date=date(2026, 10, 5), pay_period_end=None, id="pay-1")
    tx = SimpleNamespace(id="tx-1", amount_vnd=Decimal("20000000"),
                         transaction_date=date(2026, 10, 5), direction="CREDIT")

    class PayrollSession:
        def __init__(self): self.added = []
        def query(self, *entities):
            if len(entities) == 1 and entities[0] is models.PayrollEvidence: return _Query([payroll])
            if len(entities) == 1 and entities[0] is models.Transaction: return _Query([tx])
            return _Query([])
        def add(self, obj): self.added.append(obj)

    db = PayrollSession()
    assert generate_payroll_match_candidates(db, "case-1") == 0
    assert not db.added
    score, reasons = payroll_transaction_match_score(Decimal("0"), payroll.payment_date,
                                                       tx.amount_vnd, tx.transaction_date)
    assert score == 0 and reasons == ["AMOUNT_MISMATCH"]


def test_maker_review_must_be_newer_than_observed_snapshot():
    observed_at = datetime(2026, 10, 10, 10, 0, tzinfo=timezone.utc)
    stale = SimpleNamespace(created_at=observed_at - timedelta(seconds=1))
    current = SimpleNamespace(created_at=observed_at + timedelta(seconds=1))
    source_hash = "a" * 64
    assert not _review_is_current(stale, observed_at, source_hash)
    assert _review_is_current(current, observed_at, source_hash)
    assert not _review_is_current(current, None, source_hash)
    assert not _review_is_current(current, observed_at, None)


def test_v26_migration_and_orm_add_observation_freshness_without_touching_old_migrations():
    migration = (ROOT / "db/migration/V26__income_ledger_observation_freshness.sql").read_text(encoding="utf-8")
    assert "ADD COLUMN IF NOT EXISTS observed_updated_at TIMESTAMPTZ" in migration
    assert "COALESCE(reviewed_at, CURRENT_TIMESTAMP)" in migration
    assert "COMMENT ON COLUMN income_ledger_months.observed_updated_at" in migration
    assert "ADD COLUMN IF NOT EXISTS observed_source_hash VARCHAR(64)" in migration
    assert "COMMENT ON COLUMN income_ledger_months.observed_source_hash" in migration
    assert "observed_updated_at" in models.IncomeLedgerMonth.__table__.c
    assert "observed_source_hash" in models.IncomeLedgerMonth.__table__.c
    assert (ROOT / "db/migration/V25__drop_duplicate_income_ledger_index.sql").exists()


def test_v26_migration_and_orm_store_maker_selected_duplicate_row_safely():
    migration = (ROOT / "db/migration/V26__income_ledger_observation_freshness.sql").read_text(encoding="utf-8")
    assert "ADD COLUMN IF NOT EXISTS resolved_duplicate_transaction_id UUID" in migration
    assert "ADD COLUMN IF NOT EXISTS previous_transaction_review_status VARCHAR(30)" in migration
    assert "fk_evidence_review_resolved_transaction_case" in migration
    assert "REFERENCES transactions (id, case_id) ON DELETE RESTRICT" in migration
    assert "COMMENT ON COLUMN evidence_review_decisions.resolved_duplicate_transaction_id" in migration
    assert "resolved_duplicate_transaction_id" in models.EvidenceReviewDecision.__table__.c
    assert "previous_transaction_review_status" in models.EvidenceReviewDecision.__table__.c
    fk_names = {fk.name for fk in models.EvidenceReviewDecision.__table__.foreign_key_constraints}
    assert "fk_evidence_review_resolved_transaction_case" in fk_names


def test_same_monthly_total_but_changed_source_rows_invalidates_maker_review():
    previous_tx = SimpleNamespace(id="old-tx", document_id="doc-1", source_row=4, source_page=1,
        transaction_date=date(2026, 10, 5), amount_vnd=Decimal("15000000"), direction="CREDIT",
        category="salary_candidate", review_status="NEEDS_REVIEW", description="LUONG T10")
    changed_tx = SimpleNamespace(id="new-tx", document_id="doc-2", source_row=7, source_page=2,
        transaction_date=date(2026, 10, 5), amount_vnd=Decimal("15000000"), direction="CREDIT",
        category="salary_candidate", review_status="NEEDS_REVIEW", description="LUONG T10")
    old_hash = _source_month_hash([previous_tx])
    assert old_hash != _source_month_hash([changed_tx])
    ledger = SimpleNamespace(period_month=date(2026, 10, 1), observed_amount=Decimal("15000000"),
        accepted_amount=None, excluded_amount=None, month_status="MAKER_REVIEWED",
        observed_updated_at=datetime(2026, 10, 6, tzinfo=timezone.utc), observed_source_hash=old_hash)
    db = _LedgerSession([changed_tx], [ledger])
    rebuild_observed_income_ledger(db, "case-1")
    assert ledger.observed_amount == Decimal("15000000")
    assert ledger.observed_source_hash == _source_month_hash([changed_tx])
    assert ledger.observed_updated_at > datetime(2026, 10, 6, tzinfo=timezone.utc)
    assert ledger.month_status == "NEEDS_REVIEW"


def test_declaration_amount_rejects_numeric_24_6_overflow():
    payload = {"employment_type": "SALARIED", "currency": "VND", "income_basis": "NET",
               "is_current": True, "monthly_income_declared": "1000000000000000000"}
    with pytest.raises(ValueError, match=r"below 10\^18"):
        validate_declaration_payload("EMPLOYMENT", payload)


def test_duplicate_readiness_requires_a_live_selected_same_case_source_row():
    from uuid import uuid4
    left_id, right_id, candidate_id, doc_id = uuid4(), uuid4(), uuid4(), uuid4()
    candidate = SimpleNamespace(id=candidate_id, left_transaction_id=left_id, right_transaction_id=right_id)
    selected = SimpleNamespace(id=left_id, review_status="DUPLICATE", document_id=doc_id)
    assert not _duplicate_review_is_resolved(candidate, None, {left_id: selected})
    assert not _duplicate_review_is_resolved(
        candidate, SimpleNamespace(decision_code="NEEDS_MORE_EVIDENCE"), {left_id: selected})
    assert not _duplicate_review_is_resolved(
        candidate, SimpleNamespace(decision_code="CONFIRMED_DUPLICATE", resolved_duplicate_transaction_id=None),
        {left_id: selected})
    assert not _duplicate_review_is_resolved(
        candidate, SimpleNamespace(decision_code="CONFIRMED_DUPLICATE", resolved_duplicate_transaction_id=right_id),
        {right_id: SimpleNamespace(id=right_id, review_status="NEEDS_REVIEW", document_id=doc_id)})
    assert not _duplicate_review_is_resolved(
        candidate, SimpleNamespace(decision_code="CONFIRMED_DUPLICATE", resolved_duplicate_transaction_id=left_id),
        {left_id: SimpleNamespace(id=left_id, review_status="DUPLICATE", document_id=None)})
    assert _duplicate_review_is_resolved(
        candidate, SimpleNamespace(decision_code="CONFIRMED_DUPLICATE", resolved_duplicate_transaction_id=left_id),
        {left_id: selected})
    assert _duplicate_review_is_resolved(
        candidate, SimpleNamespace(decision_code="NOT_DUPLICATE", resolved_duplicate_transaction_id=None), {})


def test_v17_recovery_docs_preserve_historical_migration_and_restore_canonical_trigger():
    runbook = (ROOT / "docs/V17_MIGRATION_PREFLIGHT.md").read_text(encoding="utf-8")
    restore_sql = (ROOT / "db/operations/restore_document_security_append_only.sql").read_text(encoding="utf-8")
    historical_v17 = (ROOT / "db/migration/V17__production_security_scan_and_integrity.sql").read_text(encoding="utf-8")
    assert "flyway repair" in runbook
    assert "flyway -target=17 migrate" in runbook
    assert "trg_document_security_events_append_only" in runbook
    assert "CREATE TRIGGER trg_document_security_events_append_only" in restore_sql
    assert "reject_append_only_mutation()" in restore_sql
    assert "UPDATE document_security_events e" in historical_v17


def test_readiness_helper_detects_legacy_conflicting_payroll_fields():
    from app.data_handoff import _ambiguous_payroll_field_groups
    from uuid import uuid4

    document_id = uuid4()
    fields = [
        SimpleNamespace(id=uuid4(), document_id=document_id, page_number=1,
                        field_name="gross_salary", normalized_value={"amount_vnd": "18000000"},
                        raw_value="18.000.000"),
        SimpleNamespace(id=uuid4(), document_id=document_id, page_number=1,
                        field_name="gross_salary", normalized_value={"amount_vnd": "28000000"},
                        raw_value="28.000.000"),
        SimpleNamespace(id=uuid4(), document_id=document_id, page_number=1,
                        field_name="net_salary", normalized_value={"amount_vnd": "15000000"},
                        raw_value="15.000.000"),
    ]

    class FieldSession:
        def query(self, _model):
            return _Query(fields)

    conflicts = _ambiguous_payroll_field_groups(FieldSession(), {document_id})

    assert len(conflicts) == 1
    assert conflicts[0]["document_id"] == str(document_id)
    assert conflicts[0]["page_number"] == 1
    assert conflicts[0]["field_name"] == "gross_salary"
    assert conflicts[0]["distinct_value_count"] == 2
    assert len(conflicts[0]["field_ids"]) == 2


def test_readiness_helper_ignores_identical_payroll_values_and_unanchored_fields():
    from app.data_handoff import _ambiguous_payroll_field_groups
    from uuid import uuid4

    document_id = uuid4()
    fields = [
        SimpleNamespace(id=uuid4(), document_id=document_id, page_number=1,
                        field_name="net_salary", normalized_value={"amount_vnd": "15000000"},
                        raw_value="15.000.000"),
        SimpleNamespace(id=uuid4(), document_id=document_id, page_number=1,
                        field_name="net_salary", normalized_value={"amount_vnd": "15000000"},
                        raw_value="15.000.000"),
        SimpleNamespace(id=uuid4(), document_id=document_id, page_number=None,
                        field_name="gross_salary", normalized_value={"amount_vnd": "18000000"},
                        raw_value="18.000.000"),
    ]

    class FieldSession:
        def query(self, _model):
            return _Query(fields)

    assert _ambiguous_payroll_field_groups(FieldSession(), {document_id}) == []


def test_out_of_scope_foreign_currency_is_not_normalized_to_vnd():
    assert parse_vnd("1,234.56 USD") is None
    assert parse_vnd("$123") is None
