"""Backfill source fingerprints for V26 income-ledger freshness.

Run after Flyway V26 on a restored/backup-protected PostgreSQL database.
Default mode is dry-run. Use --apply only in a controlled window with DATA-AI
workers paused; legacy Maker confirmations will need to be renewed.
"""
from __future__ import annotations

import argparse
import json

from sqlalchemy import text

from app.database import get_session_factory
from app import models
from app.ledger import rebuild_observed_income_ledger


def rebuild_all(*, apply: bool = False) -> dict:
    session = get_session_factory()()
    try:
        columns = session.execute(text("""
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'data_ai'
              AND table_name = 'income_ledger_months'
              AND column_name IN ('observed_updated_at', 'observed_source_hash')
        """)).scalars().all()
        if set(columns) != {"observed_updated_at", "observed_source_hash"}:
            raise RuntimeError("Flyway V26 is not applied: income-ledger freshness columns are missing")

        case_ids = session.query(models.Case.id).order_by(models.Case.id).all()
        total_observed_months = 0
        for (case_id,) in case_ids:
            total_observed_months += rebuild_observed_income_ledger(session, case_id)

        result = {
            "mode": "APPLY" if apply else "DRY_RUN",
            "cases_scanned": len(case_ids),
            "observed_months_after_rebuild": total_observed_months,
            "maker_reviews_may_need_renewal": True,
        }
        if apply:
            session.commit()
        else:
            session.rollback()
        return result
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply", action="store_true",
                        help="commit the rebuild; otherwise run a rollback-only dry run")
    args = parser.parse_args()
    print(json.dumps(rebuild_all(apply=args.apply), ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
