"""Evidence-ledger helpers. This module never decides eligible/accepted income."""
from __future__ import annotations
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal
from sqlalchemy import or_, select
import hashlib
import json


def _as_date(value) -> date | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def payroll_transaction_match_score(payroll_amount: Decimal | None,
                                    payroll_date: date | None,
                                    transaction_amount: Decimal | None,
                                    transaction_date: date | None) -> tuple[float, list[str]]:
    if payroll_amount is None or transaction_amount is None or payroll_date is None or transaction_date is None:
        return 0.0, ["MISSING_AMOUNT_OR_DATE"]
    if payroll_amount != transaction_amount:
        return 0.0, ["AMOUNT_MISMATCH"]
    day_delta = abs((payroll_date - transaction_date).days)
    if day_delta > 5:
        return 0.0, ["PAYMENT_DATE_OUTSIDE_5_DAY_WINDOW"]
    return max(0.80, 1.0 - day_delta * 0.04), ["EXACT_AMOUNT", f"DATE_DELTA_DAYS:{day_delta}"]


def _source_month_hash(rows) -> str | None:
    """Fingerprint the exact transaction set behind one observed month."""
    if not rows:
        return None
    payload = []
    for tx in sorted(rows, key=lambda row: str(getattr(row, "id", ""))):
        tx_date = _as_date(tx.transaction_date)
        amount = Decimal(tx.amount_vnd)
        payload.append({
            "id": str(getattr(tx, "id", "")),
            "document_id": str(getattr(tx, "document_id", "") or ""),
            "source_row": getattr(tx, "source_row", None),
            "source_page": getattr(tx, "source_page", None),
            "transaction_date": tx_date.isoformat() if tx_date else None,
            "amount_vnd": format(amount, "f"),
            "direction": getattr(tx, "direction", None),
            "category": getattr(tx, "category", None),
            "description": getattr(tx, "description", "") or "",
        })
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


INACTIVE_TRANSACTION_REVIEW_STATES = ("DUPLICATE", "MAKER_REJECTED", "UNABLE_TO_VERIFY")


def is_salary_credit(transaction) -> bool:
    """The current category and duplicate decision must support salary matching."""
    return (transaction.direction == "CREDIT"
            and getattr(transaction, "category", None) == "salary_candidate"
            and getattr(transaction, "review_status", None) not in INACTIVE_TRANSACTION_REVIEW_STATES
            and transaction.amount_vnd is not None and transaction.amount_vnd > 0)


def _inactive_documents(models):
    return select(models.Document.id).where(or_(
        models.Document.evidence_status == "SUPERSEDED", models.Document.deleted_at.isnot(None)))


def rebuild_observed_income_ledger(db, case_id) -> int:
    """Rebuild observed monthly salary candidates; invalidate stale Maker review.

    A month with no remaining source transactions is missing evidence (NULL),
    not zero income. Reviewer-owned accepted/excluded values are never changed.
    The source hash also invalidates review when source rows change but their sum
    remains identical.
    """
    from app import models

    # A case-level row lock serializes rebuilds triggered by different source
    # documents or concurrent Maker duplicate decisions. It prevents two
    # transactions from creating/updating the same (case, month) snapshot at
    # the same time and makes the source hash + observed amount atomic.
    db.query(models.Case).filter_by(id=case_id).with_for_update().first()

    rows = (db.query(models.Transaction).filter(
        models.Transaction.case_id == case_id,
        models.Transaction.direction == "CREDIT",
        models.Transaction.category == "salary_candidate",
        models.Transaction.review_status.not_in(INACTIVE_TRANSACTION_REVIEW_STATES),
        models.Transaction.transaction_date.isnot(None),
        models.Transaction.amount_vnd > 0,
        ~models.Transaction.document_id.in_(_inactive_documents(models)),
    ).all())
    totals: dict[date, Decimal] = defaultdict(Decimal)
    rows_by_month = defaultdict(list)
    for tx in rows:
        try:
            parsed = _as_date(tx.transaction_date)
        except (TypeError, ValueError):
            continue
        if parsed is None:
            continue
        month = date(parsed.year, parsed.month, 1)
        totals[month] += Decimal(tx.amount_vnd)
        rows_by_month[month].append(tx)

    existing_rows = db.query(models.IncomeLedgerMonth).filter_by(case_id=case_id).all()
    by_month = {row.period_month: row for row in existing_rows}
    now = datetime.now(timezone.utc)
    observed_month_count = 0

    for month in sorted(set(by_month) | set(totals)):
        ledger = by_month.get(month)
        observed = totals.get(month)
        source_hash = _source_month_hash(rows_by_month.get(month, []))
        if ledger is None:
            ledger = models.IncomeLedgerMonth(
                case_id=case_id, period_month=month, observed_amount=observed,
                accepted_amount=None, excluded_amount=None, month_status="NEEDS_REVIEW",
                exclusion_reasons=[], observed_updated_at=now,
                observed_source_hash=source_hash,
            )
            db.add(ledger)
            if observed is not None:
                observed_month_count += 1
            continue

        if observed is None:
            # A removed/reclassified source must not leave an old number appearing current.
            if ledger.observed_amount is not None or getattr(ledger, "observed_source_hash", None) is not None:
                ledger.observed_amount = None
                ledger.observed_source_hash = None
                ledger.observed_updated_at = now
                if ledger.accepted_amount is None:
                    ledger.month_status = "NEEDS_REVIEW"
            continue

        source_changed = getattr(ledger, "observed_source_hash", None) != source_hash
        amount_changed = ledger.observed_amount != observed
        if amount_changed or source_changed:
            ledger.observed_amount = observed
            ledger.observed_source_hash = source_hash
            ledger.observed_updated_at = now
            if ledger.accepted_amount is None:
                ledger.month_status = "NEEDS_REVIEW"
        elif ledger.observed_updated_at is None:
            ledger.observed_updated_at = now
        observed_month_count += 1

    return observed_month_count


def generate_payroll_match_candidates(db, case_id) -> int:
    """Suggest exact-amount payroll-to-credit matches; no match is auto-accepted."""
    from app import models
    payroll_items = db.query(models.PayrollEvidence).filter_by(case_id=case_id).filter(~models.PayrollEvidence.document_id.in_(_inactive_documents(models))).all()
    transactions = db.query(models.Transaction).filter_by(
        case_id=case_id, direction="CREDIT", category="salary_candidate").filter(
        models.Transaction.review_status.not_in(INACTIVE_TRANSACTION_REVIEW_STATES), models.Transaction.amount_vnd > 0,
        ~models.Transaction.document_id.in_(_inactive_documents(models))).all()
    existing_pairs = set(db.query(models.EarningMatchCandidate.payroll_evidence_id,
                                  models.EarningMatchCandidate.transaction_id)
                         .filter(models.EarningMatchCandidate.payroll_evidence_id.in_([p.id for p in payroll_items]))
                         .all()) if payroll_items else set()
    created = 0
    for payroll in payroll_items:
        payroll_date = payroll.payment_date
        payroll_amount = payroll.net_amount
        if payroll_date is None or payroll_amount is None or payroll_amount <= 0:
            continue
        for tx in transactions:
            if not is_salary_credit(tx) or not tx.transaction_date:
                continue
            try:
                tx_date = _as_date(tx.transaction_date)
            except ValueError:
                continue
            score, reasons = payroll_transaction_match_score(
                Decimal(payroll_amount), payroll_date, Decimal(tx.amount_vnd), tx_date)
            if score <= 0:
                continue
            pair = (payroll.id, tx.id)
            if pair in existing_pairs:
                continue
            db.add(models.EarningMatchCandidate(case_id=case_id,
                payroll_evidence_id=payroll.id, transaction_id=tx.id,
                similarity_score=score, match_reasons=reasons, review_status="SUGGESTED"))
            existing_pairs.add(pair)
            created += 1
    return created
