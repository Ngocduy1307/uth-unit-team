from pathlib import Path

ROOT = Path(__file__).parents[1]


def test_v21_converts_case_cascade_foreign_keys_to_restrict():
    sql = (ROOT / "db/migration/V21__protect_case_history_from_cascade_delete.sql").read_text(encoding="utf-8")
    assert "confrelid = 'data_ai.cases'::regclass" in sql
    assert "c.confdeltype = 'c'" in sql
    assert "ON DELETE RESTRICT" in sql
    assert "ON DELETE CASCADE" in sql
    assert "DROP CONSTRAINT" in sql and "ADD CONSTRAINT" in sql


def test_case_owned_orm_relationships_do_not_delete_orphan_evidence():
    source = (ROOT / "app/models.py").read_text(encoding="utf-8")
    assert 'relationship(back_populates="documents")' in source
    assert 'relationship(back_populates="transactions")' in source
    assert 'relationship(back_populates="fields")' in source
    assert 'relationship(back_populates="documents", cascade="all, delete-orphan")' not in source
    assert 'relationship(back_populates="transactions", cascade="all, delete-orphan")' not in source
    assert 'relationship(back_populates="fields", cascade="all, delete-orphan")' not in source
