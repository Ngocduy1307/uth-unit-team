from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "db" / "migration" / "V20__repair_rbac_and_close_input_guards.sql"


def test_v20_repairs_rbac_by_business_codes_and_uses_fresh_ids():
    sql = MIGRATION.read_text(encoding="utf-8")
    assert "ON CONFLICT (role_code) DO NOTHING" in sql
    assert "ON CONFLICT (permission_code) DO NOTHING" in sql
    assert "000000000014" in sql and "000000000015" in sql
    assert all(f"0000000000{i:02d}" in sql for i in range(26, 34))
    assert "ON CONFLICT DO NOTHING" in sql


def test_v20_guards_only_the_four_input_tables_and_keeps_post_freeze_outputs_open():
    sql = MIGRATION.read_text(encoding="utf-8")
    for table in (
        "case_input_declaration_revisions",
        "case_input_declaration_evidence_links",
        "case_input_review_decisions",
        "case_scope_consent_attestations",
    ):
        assert table in sql
    assert "case_financial_input_bundles" not in sql
    assert "case_proposed_schedule_references" not in sql
    assert "case_business_engine_receipts" not in sql
    assert "guard_case_data_when_frozen()" in sql


def test_v20_removes_only_redundant_v17_append_only_trigger_and_checks_insert_scan_state():
    sql = MIGRATION.read_text(encoding="utf-8")
    assert "DROP TRIGGER IF EXISTS trg_document_security_events_append_only_v17" in sql
    assert "trg_document_security_events_append_only ON" not in sql
    assert "BEFORE INSERT ON documents" in sql
    assert "'NOT_SCANNED', 'PENDING'" in sql
    assert "ck_documents_scan_status_insert_v20" in sql


def test_ocr_pipeline_prefetches_output_keys_once_instead_of_selecting_per_token():
    source = (ROOT / "app" / "service.py").read_text(encoding="utf-8")
    assert "existing_fields_by_key = {" in source
    assert "db.query(models.ExtractedField)" in source
    assert "existing_fields_by_key.get(output_key)" in source
    assert "filter_by(output_key=output_key).first()" not in source
