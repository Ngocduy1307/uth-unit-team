from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ROOT / "db" / "migration"


def test_v22_pins_search_path_for_all_schema_local_functions():
    sql = (MIGRATIONS / "V22__fix_function_search_path.sql").read_text(encoding="utf-8")
    assert "n.nspname = 'data_ai'" in sql
    assert "ALTER FUNCTION %s SET search_path = data_ai, pg_temp" in sql


def test_v23_drops_three_case_lookup_indexes_covered_by_unique_prefixes():
    sql = (MIGRATIONS / "V23__remove_provably_redundant_indexes.sql").read_text(encoding="utf-8")
    assert "ix_cases_external_case_id" in sql
    assert "ix_documents_case_id" in sql
    assert "ix_transactions_case_id" in sql
    assert "ix_consent_latest_case_purpose" not in sql
    # V23 left the duplicate income-ledger index in place; V25 removes it.
    assert "ix_income_ledger_case_month" not in sql


def test_orm_uses_timezone_aware_utc_defaults_and_no_delete_orphan():
    models = (ROOT / "app" / "models.py").read_text(encoding="utf-8")
    assert "default=lambda: datetime.now(timezone.utc)" in models
    assert "datetime.utcnow" not in models
    assert 'cascade="all, delete-orphan"' not in models
