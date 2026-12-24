from pathlib import Path

from sqlalchemy import UniqueConstraint

from app import models

ROOT = Path(__file__).resolve().parents[1]


def test_v25_drops_only_the_income_ledger_index_duplicated_by_unique_constraint():
    sql = (ROOT / "db/migration/V25__drop_duplicate_income_ledger_index.sql").read_text(encoding="utf-8")
    assert "DROP INDEX IF EXISTS data_ai.ix_income_ledger_case_month" in sql
    assert "DROP TABLE" not in sql.upper()
    assert "DROP CONSTRAINT" not in sql.upper()


def test_income_ledger_model_keeps_the_unique_case_month_contract_without_extra_index():
    table = models.IncomeLedgerMonth.__table__
    assert any(
        isinstance(constraint, UniqueConstraint)
        and tuple(column.name for column in constraint.columns) == ("case_id", "period_month")
        for constraint in table.constraints
    )
    assert not any(index.name == "ix_income_ledger_months_case_id" for index in table.indexes)


def test_v28_release_advances_flyway_readiness_target():
    config = (ROOT / "app/config.py").read_text(encoding="utf-8")
    readiness = (ROOT / "app/production_readiness.py").read_text(encoding="utf-8")
    env = (ROOT / ".env.example").read_text(encoding="utf-8")
    compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    assert 'required_flyway_version: str = DATA_AI_SCHEMA_VERSION' in config
    assert '!= DATA_AI_SCHEMA_VERSION' in readiness
    assert "REQUIRED_FLYWAY_VERSION=28" in env
    assert "REQUIRED_FLYWAY_VERSION:-28" in compose
