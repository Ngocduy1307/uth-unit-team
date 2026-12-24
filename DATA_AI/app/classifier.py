from __future__ import annotations

import re
import unicodedata
from decimal import Decimal


def _fold_vietnamese(value: str) -> str:
    value = unicodedata.normalize("NFKD", value or "")
    value = "".join(ch for ch in value if not unicodedata.combining(ch))
    value = value.replace("đ", "d").replace("Đ", "D")
    return re.sub(r"[^\w]+|_", " ", value.casefold()).strip()


def classify_transaction(description: str, amount: Decimal | int | str | None, direction: str):
    """Seven-way incoming-credit suggestion; no category grants salary eligibility."""
    if (direction or "").upper() != "CREDIT":
        return "not_credit", 0.99, False

    text = _fold_vietnamese(description)
    rules = [
        (("hoan tien", "hoan tra", "tra lai", "refund", "reversal", "chargeback", "hoan phi"),
         "reversal", 0.94),
        (("giai ngan", "khoan vay", "tien vay", "nhan tien vay", "disbursement", "loan proceeds"),
         "borrowing", 0.94),
        (("chuyen tien noi bo", "tu chuyen", "chuyen khoan cua toi", "chuyen khoan noi bo",
          "internal transfer", "self transfer", "nap tien", "top up"),
         "transfer", 0.86),
        (("hoan ung", "hoan chi", "cong tac phi", "chi phi cong tac", "reimbursement", "expense claim"),
         "reimbursement", 0.88),
        (("thuong", "bonus", "thang 13", "luong thang 13", "thu nhap bien doi", "phu cap"),
         "variable_pay", 0.88),
        (("luong", "salary", "payroll", "net pay", "monthly pay"),
         "salary_candidate", 0.88),
        (("chuyen tien", "chuyen khoan", "transfer"), "transfer", 0.86),
    ]
    for keywords, category, confidence in rules:
        if any(re.search(r"(?<!\w)" + re.escape(keyword) + r"(?!\w)", text) for keyword in keywords):
            return category, confidence, False
    return "unknown", 0.25, False
