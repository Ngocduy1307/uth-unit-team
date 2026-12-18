"""Compare two independently produced result CSVs without embedding formulas.

Reference CSV: case_id,metric,value,tolerance
Actual CSV:    case_id,metric,value
"""
from __future__ import annotations

import argparse
import csv
import sys
from decimal import Decimal, InvalidOperation
from pathlib import Path

REQUIRED_REFERENCE = {"case_id", "metric", "value", "tolerance"}
REQUIRED_ACTUAL = {"case_id", "metric", "value"}


def _read_rows(path: Path, required: set[str], label: str) -> dict[tuple[str, str], dict]:
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if not reader.fieldnames:
            raise ValueError(f"{label} CSV must contain columns: {', '.join(sorted(required))}")
        cleaned_headers = [str(header or "").strip() for header in reader.fieldnames]
        normalized_headers = [header.casefold() for header in cleaned_headers]
        if any(not header for header in cleaned_headers) or len(normalized_headers) != len(set(normalized_headers)):
            raise ValueError(f"{label} CSV contains a blank or duplicate header")
        aliases = dict(zip(normalized_headers, cleaned_headers))
        missing_headers = required - set(aliases)
        if missing_headers:
            raise ValueError(f"{label} CSV must contain columns: {', '.join(sorted(required))}")
        reader.fieldnames = cleaned_headers
        rows: dict[tuple[str, str], dict] = {}
        for line_no, row in enumerate(reader, start=2):
            if row.get(None):
                raise ValueError(f"{label} CSV line {line_no}: extra values beyond the declared header")
            if any(row.get(header) is None for header in cleaned_headers):
                raise ValueError(f"{label} CSV line {line_no}: missing column values")
            case_id = str(row.get(aliases["case_id"], "")).strip()
            metric = str(row.get(aliases["metric"], "")).strip()
            key = (case_id, metric)
            if not all(key):
                raise ValueError(f"{label} CSV line {line_no}: case_id and metric are required")
            if key in rows:
                raise ValueError(f"{label} CSV line {line_no}: duplicate key {key}")
            try:
                value = Decimal(str(row.get(aliases["value"], "")).strip())
                if not value.is_finite():
                    raise InvalidOperation
                tolerance_raw = row.get(aliases["tolerance"], "0") if "tolerance" in aliases else "0"
                tolerance = Decimal(str(tolerance_raw).strip())
                if not tolerance.is_finite() or tolerance < 0:
                    raise InvalidOperation
            except (InvalidOperation, ValueError) as exc:
                raise ValueError(f"{label} CSV line {line_no}: value/tolerance must be finite decimals") from exc
            rows[key] = {"value": value, "tolerance": tolerance}
    if not rows:
        raise ValueError(f"{label} CSV contains no data rows; do not treat an empty template as a comparison")
    return rows


def compare(reference_path: Path, actual_path: Path, output_path: Path) -> dict:
    resolved_paths = {path.resolve() for path in (reference_path, actual_path, output_path)}
    if len(resolved_paths) != 3:
        raise ValueError("Reference, actual and output CSV paths must be three different files")
    reference = _read_rows(reference_path, REQUIRED_REFERENCE, "Reference")
    actual = _read_rows(actual_path, REQUIRED_ACTUAL, "Actual")
    keys = sorted(set(reference) | set(actual))
    counts = {"PASS": 0, "FAIL": 0, "MISSING_REFERENCE": 0, "MISSING_ACTUAL": 0}
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with output_path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=[
            "case_id", "metric", "reference_value", "actual_value", "difference", "tolerance", "status"
        ])
        writer.writeheader()
        for case_id, metric in keys:
            ref = reference.get((case_id, metric))
            got = actual.get((case_id, metric))
            if ref is None:
                status, difference, tolerance = "MISSING_REFERENCE", "", ""
            elif got is None:
                status, difference, tolerance = "MISSING_ACTUAL", "", format(ref["tolerance"], "f")
            else:
                diff = abs(got["value"] - ref["value"])
                tolerance = ref["tolerance"]
                difference = format(diff, "f")
                status = "PASS" if diff <= tolerance else "FAIL"
                tolerance = format(tolerance, "f")
            counts[status] += 1
            writer.writerow({
                "case_id": case_id, "metric": metric,
                "reference_value": format(ref["value"], "f") if ref else "",
                "actual_value": format(got["value"], "f") if got else "",
                "difference": difference, "tolerance": tolerance, "status": status,
            })
    return {"counts": counts, "total": len(keys), "output": str(output_path)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--actual", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = compare(args.reference, args.actual, args.output)
    print(result)
    return 0 if result["counts"]["FAIL"] == 0 and result["counts"]["MISSING_ACTUAL"] == 0 and result["counts"]["MISSING_REFERENCE"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
