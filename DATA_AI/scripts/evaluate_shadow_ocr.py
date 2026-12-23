#!/usr/bin/env python3
"""Evaluate OCR/transaction suggestions against independently adjudicated labels.

Input is a UTF-8 CSV with one row per DOC_CLASS, FIELD, or PAYROLL_MATCH item.
This script intentionally does not infer gold labels or convert OCR confidence to
accuracy. It reports raw counts, coverage, macro-F1, precision and recall.
"""
from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path
from typing import Iterable

TRUE = {"1", "true", "yes", "y"}
FALSE = {"0", "false", "no", "n"}
REQUIRED_COLUMNS = {
    "record_type", "case_id", "source_format", "field_name", "expected_label",
    "predicted_label", "expected_value", "predicted_value", "readable_in_scope",
    "attempted", "expected_match", "predicted_match", "case_class",
}


def _bool(value: str, *, field: str, row_number: int) -> bool:
    normalized = (value or "").strip().casefold()
    if normalized in TRUE:
        return True
    if normalized in FALSE:
        return False
    raise ValueError(f"row {row_number}: {field} must be true/false or 1/0")


def _safe_ratio(numerator: int, denominator: int) -> float | None:
    return round(numerator / denominator, 6) if denominator else None


def _macro_f1(rows: list[dict]) -> dict:
    labels = sorted({r["expected_label"] for r in rows} | {r["predicted_label"] for r in rows})
    per_class = {}
    f1_values = []
    for label in labels:
        tp = sum(r["expected_label"] == label and r["predicted_label"] == label for r in rows)
        fp = sum(r["expected_label"] != label and r["predicted_label"] == label for r in rows)
        fn = sum(r["expected_label"] == label and r["predicted_label"] != label for r in rows)
        precision = _safe_ratio(tp, tp + fp)
        recall = _safe_ratio(tp, tp + fn)
        f1 = (2 * precision * recall / (precision + recall)) if precision is not None and recall is not None and precision + recall else 0.0
        per_class[label] = {"tp": tp, "fp": fp, "fn": fn, "precision": precision,
                            "recall": recall, "f1": round(f1, 6)}
        f1_values.append(f1)
    return {"document_count": len(rows), "macro_f1": round(sum(f1_values) / len(f1_values), 6) if f1_values else None,
            "per_class": per_class}


def _field_metrics(rows: list[dict]) -> dict:
    attempted = [r for r in rows if r["attempted"]]
    readable = [r for r in rows if r["readable_in_scope"]]
    attempted_readable = [r for r in attempted if r["readable_in_scope"]]
    correct = sum(r["expected_value"] == r["predicted_value"] for r in attempted)
    return {
        "readable_in_scope": len(readable), "attempted": len(attempted),
        "attempted_readable_in_scope": len(attempted_readable), "correct_attempts": correct,
        "accuracy_on_attempted": _safe_ratio(correct, len(attempted)),
        "coverage_on_readable_in_scope": _safe_ratio(len(attempted_readable), len(readable)),
    }


def _match_metrics(rows: list[dict]) -> dict:
    tp = sum(r["expected_match"] and r["predicted_match"] for r in rows)
    fp = sum((not r["expected_match"]) and r["predicted_match"] for r in rows)
    fn = sum(r["expected_match"] and (not r["predicted_match"]) for r in rows)
    return {"adjudicated_pairs": len(rows), "true_positive": tp, "false_positive": fp,
            "false_negative": fn, "precision": _safe_ratio(tp, tp + fp),
            "recall": _safe_ratio(tp, tp + fn)}


def evaluate(rows: Iterable[dict]) -> dict:
    parsed = list(rows)
    # The 400-case acceptance set must be independently identified as at least
    # 200 complete supported and 200 materially unresolved/out-of-scope cases.
    case_classes: dict[str, set[str]] = defaultdict(set)
    for row in parsed:
        case_classes[row["case_id"]].add(row["case_class"])
    conflicting_case_classes = sorted(case_id for case_id, labels in case_classes.items() if len(labels) != 1)
    if conflicting_case_classes:
        raise ValueError("case_id has conflicting case_class labels: " + ", ".join(conflicting_case_classes[:10]))
    class_counts = {"FULL_SUPPORTED": 0, "MATERIAL_UNRESOLVED": 0}
    for labels in case_classes.values():
        label = next(iter(labels))
        if label not in class_counts:
            raise ValueError(f"unsupported case_class {label!r}; expected FULL_SUPPORTED or MATERIAL_UNRESOLVED")
        class_counts[label] += 1
    case_split_gate = "PASS" if min(class_counts.values()) >= 200 else "FAIL" if case_classes else "NOT_EVALUABLE"
    doc_rows = [r for r in parsed if r["record_type"] == "DOC_CLASS"]
    field_rows = [r for r in parsed if r["record_type"] == "FIELD"]
    match_rows = [r for r in parsed if r["record_type"] == "PAYROLL_MATCH"]

    by_format: dict[str, dict] = {}
    formats = sorted({r["source_format"] or "UNKNOWN" for r in parsed})
    for fmt in formats:
        current = [r for r in parsed if (r["source_format"] or "UNKNOWN") == fmt]
        by_format[fmt] = {
            "document_classification": _macro_f1([r for r in current if r["record_type"] == "DOC_CLASS"]),
            "field_extraction": _field_metrics([r for r in current if r["record_type"] == "FIELD"]),
            "payroll_matching": _match_metrics([r for r in current if r["record_type"] == "PAYROLL_MATCH"]),
        }
    by_field: dict[str, dict] = {}
    for field_name in sorted({r["field_name"] for r in field_rows}):
        by_field[field_name] = _field_metrics([r for r in field_rows if r["field_name"] == field_name])

    doc = _macro_f1(doc_rows)
    fields = _field_metrics(field_rows)
    matches = _match_metrics(match_rows)
    return {
        "evaluation_basis": "independently_adjudicated_gold_labels",
        "dataset_case_count": len(case_classes),
        "dataset_case_split": {**class_counts, "target_each": 200, "gate": case_split_gate},
        "record_counts": {"documents": len(doc_rows), "fields": len(field_rows), "payroll_match_pairs": len(match_rows)},
        "document_classification": {**doc, "target_macro_f1": 0.90,
            "gate": "PASS" if doc["macro_f1"] is not None and doc["macro_f1"] >= 0.90 else "FAIL" if doc["macro_f1"] is not None else "NOT_EVALUABLE"},
        "field_extraction": {**fields, "target_accuracy": 0.95, "target_coverage": 0.80,
            "gate": "PASS" if fields["accuracy_on_attempted"] is not None and fields["coverage_on_readable_in_scope"] is not None and fields["accuracy_on_attempted"] >= 0.95 and fields["coverage_on_readable_in_scope"] >= 0.80 else "FAIL" if fields["accuracy_on_attempted"] is not None and fields["coverage_on_readable_in_scope"] is not None else "NOT_EVALUABLE"},
        "payroll_matching": {**matches, "target_precision": 0.98, "target_recall": 0.80,
            "gate": "PASS" if matches["precision"] is not None and matches["recall"] is not None and matches["precision"] >= 0.98 and matches["recall"] >= 0.80 else "FAIL" if matches["precision"] is not None and matches["recall"] is not None else "NOT_EVALUABLE"},
        "field_metrics_by_name": by_field,
        "metrics_by_source_format": by_format,
        "interpretation": "Only adjudicated labels count as truth. Empty denominators are NOT_EVALUABLE; OCR confidence is not an accuracy metric.",
    }


def load_csv(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        missing = REQUIRED_COLUMNS - set(reader.fieldnames or [])
        if missing:
            raise ValueError("CSV missing required columns: " + ", ".join(sorted(missing)))
        rows = []
        for row_number, raw in enumerate(reader, start=2):
            kind = (raw["record_type"] or "").strip().upper()
            if kind not in {"DOC_CLASS", "FIELD", "PAYROLL_MATCH"}:
                raise ValueError(f"row {row_number}: unsupported record_type {kind!r}")
            if None in raw:
                raise ValueError(f"row {row_number}: too many CSV columns")
            row = {key: (value or "").strip() for key, value in raw.items() if key is not None}
            row["record_type"] = kind
            row["case_id"] = row["case_id"].strip()
            row["case_class"] = row["case_class"].strip().upper()
            if not row["case_id"] or row["case_class"] not in {"FULL_SUPPORTED", "MATERIAL_UNRESOLVED"}:
                raise ValueError(f"row {row_number}: case_id and a valid case_class are required")
            row["source_format"] = row["source_format"] or "UNKNOWN"
            if kind == "DOC_CLASS":
                if not row["expected_label"]:
                    raise ValueError(f"row {row_number}: DOC_CLASS needs expected_label")
                row["expected_label"] = row["expected_label"].upper()
                row["predicted_label"] = row["predicted_label"].upper() or "__ABSTAIN__"
            elif kind == "FIELD":
                row["readable_in_scope"] = _bool(row["readable_in_scope"], field="readable_in_scope", row_number=row_number)
                row["attempted"] = _bool(row["attempted"], field="attempted", row_number=row_number)
                if not row["field_name"] or (row["readable_in_scope"] and not row["expected_value"]):
                    raise ValueError(f"row {row_number}: FIELD requires field_name and expected_value when readable")
            else:
                row["expected_match"] = _bool(row["expected_match"], field="expected_match", row_number=row_number)
                row["predicted_match"] = _bool(row["predicted_match"], field="predicted_match", row_number=row_number)
            rows.append(row)
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path, help="independently adjudicated labels CSV")
    parser.add_argument("--output", type=Path, help="optional JSON output path")
    args = parser.parse_args()
    result = evaluate(load_csv(args.csv))
    rendered = json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    if args.output:
        args.output.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
