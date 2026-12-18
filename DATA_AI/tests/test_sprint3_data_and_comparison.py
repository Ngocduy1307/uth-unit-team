import csv
from pathlib import Path

import pytest

from scripts.validate_sprint3_dataset import DEFAULT_DATASET, validate_dataset
from scripts.compare_calculation_results import compare


def test_sprint3_reference_pack_covers_all_eight_required_scenarios():
    result = validate_dataset(DEFAULT_DATASET)
    assert result["case_count"] == 8
    assert result["income_month_count"] == 48
    assert result["scenario_count"] == 8


def test_sprint3_validator_rejects_a_missing_month_instead_of_silently_imputing(tmp_path):
    payload = __import__("json").loads(DEFAULT_DATASET.read_text(encoding="utf-8"))
    payload["cases"][0]["monthly_income_observations"].pop()
    path = tmp_path / "broken.json"
    path.write_text(__import__("json").dumps(payload), encoding="utf-8")
    with pytest.raises(ValueError, match="exactly six"):
        validate_dataset(path)


def test_reference_vs_actual_comparison_pass_and_fail_are_explicit(tmp_path):
    reference = tmp_path / "reference.csv"
    actual = tmp_path / "actual.csv"
    output = tmp_path / "comparison.csv"
    reference.write_text("case_id,metric,value,tolerance\nC1,eligible_income,100,1\nC1,monthly_debt,50,0\n", encoding="utf-8")
    actual.write_text("case_id,metric,value\nC1,eligible_income,100.5\nC1,monthly_debt,55\n", encoding="utf-8")
    result = compare(reference, actual, output)
    assert result["counts"]["PASS"] == 1
    assert result["counts"]["FAIL"] == 1
    with output.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    assert rows[0]["status"] == "PASS"
    assert rows[1]["status"] == "FAIL"


def test_comparator_rejects_header_only_templates(tmp_path):
    reference = tmp_path / "reference.csv"
    actual = tmp_path / "actual.csv"
    reference.write_text("case_id,metric,value,tolerance\n", encoding="utf-8")
    actual.write_text("case_id,metric,value\n", encoding="utf-8")
    with pytest.raises(ValueError, match="no data rows"):
        compare(reference, actual, tmp_path / "out.csv")


def test_dataset_rejects_invalid_pdf_page_anchor(tmp_path):
    payload = __import__("json").loads(DEFAULT_DATASET.read_text(encoding="utf-8"))
    payload["cases"][0]["monthly_income_observations"][0]["source_page"] = 0
    path = tmp_path / "bad-page.json"
    path.write_text(__import__("json").dumps(payload), encoding="utf-8")
    with pytest.raises(ValueError, match="positive one-based page"):
        validate_dataset(path)


def test_sprint3_dataset_requires_explicit_none_or_has_items_answers(tmp_path):
    payload = __import__("json").loads(DEFAULT_DATASET.read_text(encoding="utf-8"))
    payload["cases"][0]["liability_declaration_answer"] = "NONE"
    path = tmp_path / "contradictory-declaration.json"
    path.write_text(__import__("json").dumps(payload), encoding="utf-8")
    with pytest.raises(ValueError, match="liability declaration answer contradicts"):
        validate_dataset(path)


def test_comparator_rejects_duplicate_headers_and_extra_row_values(tmp_path):
    reference = tmp_path / "reference.csv"
    actual = tmp_path / "actual.csv"
    reference.write_text("case_id,metric,value,tolerance,Metric\nC1,m,1,0,m2\n", encoding="utf-8")
    actual.write_text("case_id,metric,value\nC1,m,1\n", encoding="utf-8")
    with pytest.raises(ValueError, match="duplicate header"):
        compare(reference, actual, tmp_path / "out.csv")

    reference.write_text("case_id,metric,value,tolerance\nC1,m,1,0\n", encoding="utf-8")
    actual.write_text("case_id,metric,value\nC1,m,1,extra\n", encoding="utf-8")
    with pytest.raises(ValueError, match="extra values"):
        compare(reference, actual, tmp_path / "out.csv")


def test_comparator_does_not_overwrite_its_input_files(tmp_path):
    reference = tmp_path / "reference.csv"
    actual = tmp_path / "actual.csv"
    reference.write_text("case_id,metric,value,tolerance\nC1,m,1,0\n", encoding="utf-8")
    actual.write_text("case_id,metric,value\nC1,m,1\n", encoding="utf-8")
    with pytest.raises(ValueError, match="three different files"):
        compare(reference, actual, actual)
