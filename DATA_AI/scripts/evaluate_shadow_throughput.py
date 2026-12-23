#!/usr/bin/env python3
"""Evaluate the Week 9 / RFP NFR-03 50-dossier processing benchmark.

CSV columns: case_id, readable_pages, structured_rows, status, started_at,
completed_at. Timestamps must be timezone-aware ISO-8601 values. The evaluator
reports observed machine processing only; Maker correction/review time is not
included in the five-minute extraction/ledger gate.
"""
from __future__ import annotations
import argparse
import csv
import json
import math
from datetime import datetime
from pathlib import Path

REQUIRED = {"case_id", "readable_pages", "structured_rows", "status", "started_at", "completed_at"}


def parse_time(value: str, row: int, column: str) -> datetime:
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"row {row}: invalid {column} ISO-8601 timestamp") from exc
    if parsed.tzinfo is None or parsed.utcoffset() is None:
        raise ValueError(f"row {row}: {column} must include a timezone")
    return parsed


def evaluate_csv(path: Path) -> dict:
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        missing = REQUIRED - set(reader.fieldnames or [])
        if missing:
            raise ValueError("CSV missing required columns: " + ", ".join(sorted(missing)))
        seen: set[str] = set()
        rows = []
        for row_no, row in enumerate(reader, start=2):
            case_id = (row["case_id"] or "").strip()
            if not case_id or case_id in seen:
                raise ValueError(f"row {row_no}: case_id must be non-empty and unique")
            seen.add(case_id)
            try:
                pages = int(row["readable_pages"])
                structured_rows = int(row["structured_rows"])
            except (TypeError, ValueError) as exc:
                raise ValueError(f"row {row_no}: pages and structured_rows must be integers") from exc
            if pages != 10 or structured_rows != 300:
                raise ValueError(f"row {row_no}: expected exactly 10 readable pages and 300 structured rows")
            started = parse_time(row["started_at"], row_no, "started_at")
            completed = parse_time(row["completed_at"], row_no, "completed_at")
            elapsed = (completed - started).total_seconds()
            if elapsed < 0:
                raise ValueError(f"row {row_no}: completed_at precedes started_at")
            rows.append({"case_id": case_id, "status": (row["status"] or "").strip().upper(), "elapsed_seconds": elapsed})

    count = len(rows)
    durations = sorted(r["elapsed_seconds"] for r in rows if r["status"] == "COMPLETED")
    completed = len(durations)
    within_5m = sum(duration <= 300 for duration in durations)
    all_within_60m = completed == 50 and len(durations) == 50 and all(value <= 3600 for value in durations)
    target_count = math.ceil(50 * 0.95)
    five_min_gate = "PASS" if count == 50 and within_5m >= target_count else "FAIL" if count >= 50 else "NOT_EVALUABLE"
    sixty_min_gate = "PASS" if count == 50 and all_within_60m else "FAIL" if count >= 50 else "NOT_EVALUABLE"
    p95 = durations[min(len(durations) - 1, math.ceil(0.95 * len(durations)) - 1)] if durations else None
    return {
        "benchmark_basis": "50 dossiers x 10 readable pages x 300 structured rows",
        "dossier_count": count, "completed_count": completed,
        "failed_or_incomplete_count": count - completed,
        "completed_within_5_minutes": within_5m,
        "required_within_5_minutes": target_count,
        "within_5_minutes_ratio": round(within_5m / count, 6) if count else None,
        "p95_completed_seconds": round(p95, 3) if p95 is not None else None,
        "max_completed_seconds": round(max(durations), 3) if durations else None,
        "five_minute_gate": five_min_gate,
        "all_within_60_minutes_gate": sixty_min_gate,
        "maker_review_time_included": False,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    result = evaluate_csv(args.csv)
    output = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args.output:
        args.output.write_text(output, encoding="utf-8")
    else:
        print(output, end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
