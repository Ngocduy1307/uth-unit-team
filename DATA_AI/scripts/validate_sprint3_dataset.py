"""Validate the synthetic Sprint 3 data/edge-case pack; no lending formulas."""
from __future__ import annotations

import argparse
import json
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DATASET = ROOT / "sample_data" / "sprint3" / "reference_cases.json"
REQUIRED_SCENARIOS = {
    "STANDARD_PROFILE", "VARIABLE_INCOME", "ZERO_INCOME", "MISSING_SALARY_MONTH",
    "EXPENSE_BELOW_POLICY_FLOOR_REVIEW", "MULTIPLE_DEBTS",
    "MINIMUM_TERM_BOUNDARY", "MAXIMUM_TERM_BOUNDARY",
}


def _month(value: str) -> tuple[int, int]:
    parsed = date.fromisoformat(f"{value}-01")
    return parsed.year, parsed.month


def validate_dataset(path: Path = DEFAULT_DATASET) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("data_classification") != "SYNTHETIC_ONLY":
        raise ValueError("Dataset must be explicitly marked SYNTHETIC_ONLY")
    cases = payload.get("cases")
    if not isinstance(cases, list) or not cases:
        raise ValueError("Dataset must contain a non-empty cases array")

    ids: set[str] = set()
    scenarios: set[str] = set()
    total_income_months = 0
    for item in cases:
        case_id = str(item.get("case_id", "")).strip()
        if not case_id or case_id in ids:
            raise ValueError(f"Missing or duplicate case_id: {case_id!r}")
        ids.add(case_id)
        scenario = str(item.get("scenario", "")).strip()
        scenarios.add(scenario)
        term = item.get("requested_term_months")
        if not isinstance(term, int) or isinstance(term, bool) or not 6 <= term <= 36:
            raise ValueError(f"{case_id}: requested_term_months must be an integer from 6 to 36")

        months = item.get("monthly_income_observations")
        if not isinstance(months, list) or len(months) != 6:
            raise ValueError(f"{case_id}: exactly six monthly observations are required")
        keys = [_month(str(row.get("period_month", ""))) for row in months]
        if keys != sorted(keys) or len(set(keys)) != 6:
            raise ValueError(f"{case_id}: monthly observations must be unique and chronological")
        for previous, current in zip(keys, keys[1:]):
            if (current[0] * 12 + current[1]) - (previous[0] * 12 + previous[1]) != 1:
                raise ValueError(f"{case_id}: missing calendar months must be represented explicitly")
        for row in months:
            total_income_months += 1
            source_page = row.get("source_page")
            if source_page is not None and (not isinstance(source_page, int) or isinstance(source_page, bool) or source_page < 1):
                raise ValueError(f"{case_id}: source_page must be a positive one-based page number or null")
            amount = row.get("net_amount_vnd")
            if amount is not None:
                try:
                    parsed = Decimal(str(amount))
                except InvalidOperation as exc:
                    raise ValueError(f"{case_id}: invalid net_amount_vnd") from exc
                if not parsed.is_finite() or parsed < 0 or parsed.as_tuple().exponent < -6:
                    raise ValueError(f"{case_id}: net_amount_vnd must be finite, non-negative and <= 6 decimals")
            elif source_page is not None:
                raise ValueError(f"{case_id}: a missing income amount must not claim a source page")

        expenses = item.get("declared_monthly_expenses")
        liabilities = item.get("declared_liabilities")
        if not isinstance(expenses, list) or not isinstance(liabilities, list):
            raise ValueError(f"{case_id}: expense and liability declarations must be explicit arrays")
        if item.get("expense_declaration_answer") not in {"HAS_ITEMS", "NONE"}:
            raise ValueError(f"{case_id}: expense_declaration_answer must explicitly be HAS_ITEMS or NONE")
        if item["expense_declaration_answer"] != ("HAS_ITEMS" if expenses else "NONE"):
            raise ValueError(f"{case_id}: expense declaration answer contradicts its items")
        if item.get("liability_declaration_answer") not in {"HAS_ITEMS", "NONE"}:
            raise ValueError(f"{case_id}: liability_declaration_answer must explicitly be HAS_ITEMS or NONE")
        if item["liability_declaration_answer"] != ("HAS_ITEMS" if liabilities else "NONE"):
            raise ValueError(f"{case_id}: liability declaration answer contradicts its items")
        for expense in expenses:
            amount = Decimal(str(expense["amount_vnd"]))
            if (not amount.is_finite() or amount < 0 or amount >= Decimal("1000000000000000000")
                    or amount.as_tuple().exponent < -6):
                raise ValueError(f"{case_id}: invalid expense amount")
        for liability in liabilities:
            for field in ("outstanding_balance_vnd", "monthly_payment_vnd"):
                amount = Decimal(str(liability[field]))
                if (not amount.is_finite() or amount < 0 or amount >= Decimal("1000000000000000000")
                        or amount.as_tuple().exponent < -6):
                    raise ValueError(f"{case_id}: invalid liability {field}")
        flags = item.get("expected_data_ai_flags")
        if not isinstance(flags, list) or not flags or any(not isinstance(flag, str) or not flag.strip() for flag in flags):
            raise ValueError(f"{case_id}: expected_data_ai_flags must be a non-empty string array")

    missing = REQUIRED_SCENARIOS - scenarios
    if missing:
        raise ValueError(f"Dataset is missing required scenarios: {sorted(missing)}")
    if not any(row.get("net_amount_vnd") == "0" for case in cases for row in case["monthly_income_observations"]):
        raise ValueError("Dataset must include a zero-income observation")
    if not any(row.get("net_amount_vnd") is None for case in cases for row in case["monthly_income_observations"]):
        raise ValueError("Dataset must preserve at least one missing month as NULL")
    if not any(len(case.get("declared_liabilities", [])) >= 2 for case in cases):
        raise ValueError("Dataset must include a multiple-liability scenario")
    return {"case_count": len(cases), "income_month_count": total_income_months,
            "scenario_count": len(scenarios), "dataset_version": payload.get("dataset_version")}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET)
    args = parser.parse_args()
    result = validate_dataset(args.dataset)
    print(json.dumps({"status": "VALID", **result}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
