from __future__ import annotations

import re
from datetime import datetime
from zoneinfo import ZoneInfo
from decimal import Decimal, InvalidOperation


_MAX_MONEY = Decimal("1000000000000000000")  # NUMERIC(24,6): 18 integer digits.
_CURRENCY_EDGE = r"(?:VNĐ|VND|[₫đĐ])"


def _integer_digits(raw: str, separator: str | None = None) -> str | None:
    if re.fullmatch(r"[0-9]+", raw):
        return raw
    if separator and re.fullmatch(r"[1-9][0-9]{0,2}(?:" + re.escape(separator) + r"[0-9]{3})+", raw):
        return raw.replace(separator, "")
    return None


def parse_vnd(value: str | None) -> Decimal | None:
    """Parse VND with strict grouping; reject uncertain amounts rather than guess."""
    if value is None:
        return None
    raw = str(value).strip().replace("\u00a0", " ").replace("\u202f", " ")
    raw = raw.replace("−", "-").replace("–", "-")
    negative_parentheses = raw.startswith("(") and raw.endswith(")")
    if negative_parentheses:
        raw = raw[1:-1].strip()
    # Only a single currency suffix or prefix is allowed, never within digits.
    raw, prefix = re.subn(r"^" + _CURRENCY_EDGE + r"\s*", "", raw, flags=re.I)
    raw, suffix = re.subn(r"\s*" + _CURRENCY_EDGE + r"$", "", raw, flags=re.I)
    if prefix + suffix > 1:
        return None
    sign = ""
    if raw[:1] in {"+", "-"}:
        if negative_parentheses:
            return None
        sign, raw = raw[0], raw[1:].strip()
    if not re.fullmatch(r"[0-9.,' ]+", raw):
        return None

    punctuation = [sep for sep in (".", ",") if sep in raw]
    grouping = [sep for sep in (" ", "'") if sep in raw]
    if len(grouping) > 1:
        return None
    fraction = None
    if len(punctuation) == 2:
        if grouping:
            return None
        decimal_sep = max(punctuation, key=raw.rfind)
        if raw.count(decimal_sep) != 1:
            return None
        integer, fraction = raw.split(decimal_sep)
        whole = _integer_digits(integer, next(x for x in punctuation if x != decimal_sep))
    elif len(punctuation) == 1:
        sep = punctuation[0]
        # A valid thousands pattern wins (Vietnamese/US bank exports).
        whole = _integer_digits(raw, sep) if not grouping else None
        if whole is None:
            if raw.count(sep) != 1:
                return None
            integer, fraction = raw.split(sep)
            whole = _integer_digits(integer, grouping[0] if grouping else None) if integer else "0"
    else:
        whole = _integer_digits(raw, grouping[0] if grouping else None)
    if whole is None or (fraction is not None and not re.fullmatch(r"[0-9]{1,6}", fraction)):
        return None
    try:
        amount = Decimal(("-" if negative_parentheses else sign) + whole +
                         ("." + fraction if fraction is not None else ""))
    except InvalidOperation:
        return None
    if not amount.is_finite() or abs(amount) >= _MAX_MONEY:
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
