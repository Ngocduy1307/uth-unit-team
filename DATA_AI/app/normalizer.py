from __future__ import annotations

import re
from datetime import datetime
from zoneinfo import ZoneInfo
from decimal import Decimal, InvalidOperation


_MAX_MONEY = Decimal("1000000000000000000")  # NUMERIC(24,6): 18 integer digits.
_CURRENCY_RE = re.compile(r"(?i)(?:VNĐ|VND|USD|US\$)|[₫đĐ$]")


def parse_vnd(value: str | None) -> Decimal | None:
    """Parse a bank-export amount without silently accepting NaN/overflow.

    Vietnamese separators are preferred (dot thousands, comma decimal). A
    common US-style grouped value is also recognized when both separators are
    present. Ambiguous/malformed strings return None for a DATA_QUALITY issue.
    """
    if value is None:
        return None
    raw = str(value).strip().replace("\u00a0", " ").replace("\u202f", " ")
    if not raw:
        return None

    negative_parentheses = raw.startswith("(") and raw.endswith(")")
    if negative_parentheses:
        raw = raw[1:-1].strip()
    raw = _CURRENCY_RE.sub("", raw)
    raw = re.sub(r"\s+", "", raw).replace("−", "-").replace("–", "-")
    if not raw or not re.fullmatch(r"[+-]?(?:\d[\d.,']*|[.,]\d+)", raw):
        return None

    raw = raw.replace("'", "")
    comma_count, dot_count = raw.count(","), raw.count(".")
    if comma_count and dot_count:
        # The right-most separator is the decimal separator.
        if raw.rfind(",") > raw.rfind("."):
            raw = raw.replace(".", "").replace(",", ".")
        else:
            raw = raw.replace(",", "")
    elif comma_count:
        groups = raw.split(",")
        if len(groups) > 2 and all(len(group) == 3 and group.isdigit() for group in groups[1:]):
            raw = "".join(groups)
        elif len(groups) == 2 and len(groups[1]) == 3 and len(groups[0].lstrip("+-")) in {1, 2, 3}:
            raw = "".join(groups)
        elif len(groups) == 2 and 1 <= len(groups[1]) <= 6 and groups[1].isdigit():
            raw = groups[0] + "." + groups[1]
        else:
            return None
    elif dot_count:
        groups = raw.split(".")
        if len(groups) == 1:
            pass
        elif all(len(group) == 3 and group.isdigit() for group in groups[1:]):
            raw = "".join(groups)
        else:
            # Dots are the Vietnamese thousands separator unless there is a
            # single, explicitly fractional component of 1-6 digits.
            if len(groups) == 2 and 1 <= len(groups[1]) <= 6 and groups[1].isdigit():
                raw = groups[0] + "." + groups[1]
            else:
                return None

    try:
        amount = Decimal(raw)
    except InvalidOperation:
        return None
    if negative_parentheses:
        amount = -abs(amount)
    if not amount.is_finite() or abs(amount) >= _MAX_MONEY or max(0, -amount.as_tuple().exponent) > 6:
        return None
    return amount


def normalize_date(value: str | None) -> str | None:
    """Normalize unambiguous bank statement date formats to ISO calendar date."""
    if not value:
        return None
    raw = str(value).strip().replace("\u00a0", " ")
    if not raw:
        return None

    # ISO timestamps may be UTC/offset-aware. Convert aware values to the
    # product's Vietnam business timezone before deriving the calendar date.
    # Date-only and naive timestamps retain their supplied calendar date.
    iso_candidate = raw.replace("Z", "+00:00")
    try:
        parsed_datetime = datetime.fromisoformat(iso_candidate)
        if parsed_datetime.tzinfo is not None:
            parsed_datetime = parsed_datetime.astimezone(ZoneInfo("Asia/Ho_Chi_Minh"))
        return parsed_datetime.date().isoformat()
    except ValueError:
        pass

    for fmt in (
        "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y",
        "%Y-%m-%d", "%Y/%m/%d", "%Y.%m.%d",
    ):
        try:
            return datetime.strptime(raw, fmt).date().isoformat()
        except ValueError:
            continue
    return None
