"""Compare the tracked OpenAPI contract with the installed app.

Does not silently overwrite contracts/data-ai-openapi.json. An optional
candidate is for review only and contains API schema, not customer data.
"""
from __future__ import annotations

import argparse
from importlib.metadata import version
import json
from pathlib import Path

from app.main import app

ROOT = Path(__file__).resolve().parents[1]
TRACKED = ROOT / "contracts" / "data-ai-openapi.json"
PACKAGES = ("fastapi", "starlette", "pydantic", "pydantic-core",
            "pydantic-settings", "typing-inspection", "typing-extensions", "annotated-types")


def differences(expected, actual, where="$"):
    if type(expected) is not type(actual):
        yield f"{where}: type differs ({type(expected).__name__} vs {type(actual).__name__})"
    elif isinstance(expected, dict):
        for key in sorted(expected.keys() - actual.keys()):
            yield f"{where}.{key}: missing from runtime"
        for key in sorted(actual.keys() - expected.keys()):
            yield f"{where}.{key}: added in runtime"
        for key in sorted(expected.keys() & actual.keys()):
            yield from differences(expected[key], actual[key], f"{where}.{key}")
    elif isinstance(expected, list):
        if len(expected) != len(actual):
            yield f"{where}: list length differs ({len(expected)} vs {len(actual)})"
        for i, (left, right) in enumerate(zip(expected, actual)):
            yield from differences(left, right, f"{where}[{i}]")
    elif expected != actual:
        yield f"{where}: value differs"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", type=Path, help="Optional new JSON path for review (never the tracked contract)")
    args = parser.parse_args()
    print("Schema generator versions:")
    for package in PACKAGES:
        print(f"  {package}=={version(package)}")
    expected = json.loads(TRACKED.read_text(encoding="utf-8"))
    actual = app.openapi()
    if args.candidate:
        if args.candidate.resolve() == TRACKED.resolve() or args.candidate.exists():
            parser.error("Choose a new separate candidate file; tracked contract is not overwritten")
        with args.candidate.open("x", encoding="utf-8") as stream:
            json.dump(actual, stream, ensure_ascii=False, indent=2)
            stream.write("\n")
    if expected == actual:
        print("PASS: checked-in OpenAPI exactly matches runtime application")
        return 0
    mismatches = list(differences(expected, actual))
    print(f"FAIL: {len(mismatches)} schema differences (review before any contract update)")
    for mismatch in mismatches[:20]:
        print(" ", mismatch)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
