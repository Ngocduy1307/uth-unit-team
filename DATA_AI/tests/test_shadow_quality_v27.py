from datetime import timezone
from decimal import Decimal
from pathlib import Path
import csv
import io
import json
import zipfile

import pytest
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable

from app import models
from app.classifier import classify_transaction
from app.document_intelligence import _normalize_field, classify_source_format
from app.normalizer import normalize_date
from app.schemas import OCRFieldCorrectionIn
from app.workflow_integration import build_export_zip, sha256_bytes
from scripts.evaluate_shadow_ocr import evaluate, load_csv
from scripts.evaluate_shadow_throughput import evaluate_csv

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "db/migration/V27__shadow_quality_and_ocr_corrections.sql"


def test_v27_migration_is_additive_and_correction_table_is_frozen_guarded_append_only():
    sql = MIGRATION.read_text(encoding="utf-8")
    assert "ALTER TABLE documents" in sql and "ADD COLUMN IF NOT EXISTS source_format" in sql
    assert "CREATE TABLE IF NOT EXISTS ocr_field_corrections" in sql
    assert "trg_guard_frozen_ocr_field_corrections" in sql
    assert "guard_case_data_when_frozen()" in sql
    assert "BEFORE UPDATE OR DELETE" in sql
    ddl = str(CreateTable(models.OCRFieldCorrection.__table__).compile(dialect=postgresql.dialect()))
    for column in ("original_raw_value", "corrected_raw_value", "reason", "corrected_by", "training_eligible"):
        assert column in ddl


def test_maker_correction_schema_requires_nonblank_value_and_meaningful_reason():
    correction = OCRFieldCorrectionIn(corrected_raw_value=" 001234567890 ", reason="Bank statement verified")
    assert correction.corrected_raw_value == "001234567890"
    with pytest.raises(Exception):
        OCRFieldCorrectionIn(corrected_raw_value="   ", reason="not enough")


def test_identifier_normalization_preserves_leading_zeroes_and_masking():
    normalized, status = _normalize_field("account_number", "00 123-456 789")
    assert status == "VALID" and normalized == {"value": "00123456789"}
    normalized, status = _normalize_field("identity_number_masked", "0XX123456789")
    assert status == "VALID" and normalized == {"value": "0XX123456789"}


def test_vietnam_timezone_conversion_happens_before_extracting_calendar_date():
    assert normalize_date("2026-12-22T17:30:00Z") == "2026-12-23"
    assert normalize_date("2026-12-22T23:30:00-05:00") == "2026-12-23"
    assert normalize_date("22/12/2026") == "2026-12-22"


@pytest.mark.parametrize("filename,words,expected", [
    ("a.csv", [], "CSV"), ("a.png", [], "IMAGE_SCANNED"),
    ("a.pdf", [{"extraction_method": "PDF_TEXT_LAYER"}], "PDF_DIGITAL"),
    ("a.pdf", [{"extraction_method": "TESSERACT_OCR"}], "PDF_SCANNED"),
    ("a.pdf", [{"extraction_method": "PDF_TEXT_LAYER"}, {"extraction_method": "TESSERACT_OCR"}], "PDF_MIXED"),
    ("a.pdf", [], "PDF_UNKNOWN"),
])
def test_source_format_classifier_is_explicit_and_does_not_guess_bank_layout(filename, words, expected):
    assert classify_source_format(filename, words) == expected


@pytest.mark.parametrize("description,expected", [
    ("HOAN TIEN GIAO DICH", "reversal"),
    ("GIAI NGAN KHOAN VAY", "borrowing"),
    ("CHUYEN TIEN NOI BO", "transfer"),
    ("HOAN UNG CONG TAC PHI", "reimbursement"),
    ("LUONG THANG 13", "variable_pay"),
    ("LUONG THANG 11", "salary_candidate"),
    ("NOI DUNG KHONG RO", "unknown"),
])
def test_classifier_handles_vietnamese_categories_and_never_auto_admits_income(description, expected):
    category, confidence, eligible = classify_transaction(description, Decimal("1000000.00"), "CREDIT")
    assert category == expected
    assert confidence >= 0
    assert eligible is False


def test_export_package_contains_verified_originals_and_source_lineage():
    original = b"Date,Amount\n2026-12-01,15000000\n"
    package, manifest = build_export_zip(
        manifest={"case_id": "case-v27"}, analysis_snapshot={"fields": []}, evidence_rows=[
            {"document_id": "doc-1", "filename": "statement.csv", "mime_type": "text/csv", "file_size": len(original),
             "sha256": sha256_bytes(original), "source_format": "CSV"}],
        evidence_files=[{"document_id": "doc-1", "filename": "../../statement.csv",
                         "sha256": sha256_bytes(original), "content": original}],
        source_lineage={"field_anchors": [{"line": 2}]},
    )
    with zipfile.ZipFile(io.BytesIO(package)) as archive:
        assert "originals/doc-1/statement.csv" in archive.namelist()
        assert archive.read("originals/doc-1/statement.csv") == original
        assert json.loads(archive.read("source_lineage.json")) == {"field_anchors": [{"line": 2}]}
        assert manifest["source_file_count"] == 1
        for name, digest in manifest["package_files"].items():
            assert sha256_bytes(archive.read(name)) == digest


def test_export_rejects_original_bytes_that_do_not_match_manifest_hash():
    with pytest.raises(ValueError, match="hash mismatch"):
        build_export_zip(manifest={}, analysis_snapshot={}, evidence_rows=[], evidence_files=[
            {"document_id": "doc-1", "filename": "x.pdf", "sha256": "a" * 64, "content": b"altered"}])


def test_shadow_evaluator_uses_independent_truth_and_correct_precision_recall_denominators():
    result = evaluate([
        {"record_type": "DOC_CLASS", "case_id": "CASE-1", "case_class": "FULL_SUPPORTED", "source_format": "PDF_SCANNED", "expected_label": "PAYSLIP", "predicted_label": "PAYSLIP"},
        {"record_type": "DOC_CLASS", "case_id": "CASE-1", "case_class": "FULL_SUPPORTED", "source_format": "PDF_SCANNED", "expected_label": "BANK_STATEMENT", "predicted_label": "PAYSLIP"},
        {"record_type": "FIELD", "case_id": "CASE-1", "case_class": "FULL_SUPPORTED", "source_format": "PDF_SCANNED", "field_name": "net_salary", "expected_value": "15000000", "predicted_value": "15000000", "readable_in_scope": True, "attempted": True},
        {"record_type": "FIELD", "case_id": "CASE-1", "case_class": "FULL_SUPPORTED", "source_format": "PDF_SCANNED", "field_name": "net_salary", "expected_value": "12000000", "predicted_value": "", "readable_in_scope": True, "attempted": False},
        {"record_type": "PAYROLL_MATCH", "case_id": "CASE-1", "case_class": "FULL_SUPPORTED", "source_format": "CSV", "expected_match": True, "predicted_match": True},
        {"record_type": "PAYROLL_MATCH", "case_id": "CASE-1", "case_class": "FULL_SUPPORTED", "source_format": "CSV", "expected_match": False, "predicted_match": True},
        {"record_type": "PAYROLL_MATCH", "case_id": "CASE-1", "case_class": "FULL_SUPPORTED", "source_format": "CSV", "expected_match": True, "predicted_match": False},
    ])
    assert result["document_classification"]["macro_f1"] is not None
    assert result["field_extraction"]["accuracy_on_attempted"] == 1.0
    assert result["field_extraction"]["coverage_on_readable_in_scope"] == 0.5
    assert result["payroll_matching"]["precision"] == 0.5
    assert result["payroll_matching"]["recall"] == 0.5
    assert result["field_extraction"]["gate"] == "FAIL"
    assert result["interpretation"].startswith("Only adjudicated labels")
    assert result["dataset_case_split"]["FULL_SUPPORTED"] == 1
    assert result["dataset_case_split"]["MATERIAL_UNRESOLVED"] == 0
    assert result["dataset_case_split"]["gate"] == "FAIL"


def test_shadow_evaluator_loads_csv_template_with_explicit_boolean_columns(tmp_path):
    path = tmp_path / "labels.csv"
    path.write_text(
        "record_type,case_id,case_class,source_format,field_name,expected_label,predicted_label,expected_value,predicted_value,readable_in_scope,attempted,expected_match,predicted_match\n"
        "FIELD,C-01,FULL_SUPPORTED,CSV,net_salary,,,15000000,15000000,true,true,,\n", encoding="utf-8")
    rows = load_csv(path)
    assert rows[0]["readable_in_scope"] is True
    assert rows[0]["attempted"] is True


def test_week9_throughput_evaluator_applies_50_dossier_95_percent_five_minute_gate(tmp_path):
    from datetime import datetime, timedelta, timezone
    path = tmp_path / "timing.csv"
    start = datetime(2026, 12, 22, tzinfo=timezone.utc)
    lines = ["case_id,readable_pages,structured_rows,status,started_at,completed_at"]
    for index in range(50):
        seconds = 280 if index < 48 else 340
        end = start + timedelta(seconds=seconds)
        lines.append(f"C-{index:02d},10,300,COMPLETED,{start.isoformat()},{end.isoformat()}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    result = evaluate_csv(path)
    assert result["five_minute_gate"] == "PASS"
    assert result["all_within_60_minutes_gate"] == "PASS"
    assert result["completed_within_5_minutes"] == 48
    assert result["maker_review_time_included"] is False
