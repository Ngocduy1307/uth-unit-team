"""Reproducible synthetic evidence benchmark; no DB, scanner, Camunda or credit decision."""
from __future__ import annotations
import argparse
from collections import Counter
import csv
from decimal import Decimal
import io
import json
from pathlib import Path
import statistics
import tempfile
import time
from app.classifier import classify_transaction
from app.document_intelligence import classify_document, extract_labeled_fields
from app.ocr import extract_words
from scripts.seed_local_demo import fixture
from scripts.seed_week9 import rasterize_payroll

EXPECTED_DOCUMENT = {"phiếu_lương.pdf":"PAYSLIP","sao_kê.pdf":"BANK_STATEMENT","chi_phí.pdf":"APPLICANT_BUDGET","nghĩa_vụ_nợ.pdf":"LOAN_DOCUMENT"}

EXPECTED_CREDIT = {"Lương tháng": "salary_candidate", "Hoàn tiền": "reversal",
                   "Tự chuyển": "transfer", "Hoàn ứng": "reimbursement",
                   "Thưởng": "variable_pay", "Giao dịch chưa rõ": "unknown",
                   "Giải ngân": "borrowing"}


def payroll_metrics(words, truth):
    fields = extract_labeled_fields(words)
    selected = {}
    for row in fields:
        if row["field_name"] == "net_salary" and row.get("normalized_value") and row.get("bbox"):
            selected.setdefault(row["page_number"], []).append(row)
    result = Counter(expected=len(truth))
    for item in truth:
        rows = selected.get(item["payroll_page"], [])
        if len(rows) != 1:
            result["missing_or_ambiguous"] += 1
            continue
        result["anchored"] += 1
        amount = Decimal(str(rows[0]["normalized_value"]["amount_vnd"]))
        result["exact" if amount == Decimal(item["payroll_net"]) else "incorrect"] += 1
    return result


def run(count=100, raster=True):
    if not 1 <= count <= 100:
        raise ValueError("count must be 1..100")
    totals, payroll, categories, document_types = Counter(), Counter(), Counter(), Counter()
    native_times, raster_results = [], {}
    start = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix="v33-fixtures-") as tmp:
        path = Path(tmp)
        for i in range(1, count + 1):
            tick = time.perf_counter()
            _, _, _, _, docs, truth, _ = fixture(i, "DEMO-V33-OFFLINE")
            totals["dossiers"] += 1
            totals["documents"] += len(docs)
            for name, data in docs.items():
                if name.endswith(".csv"):
                    rows = list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"))))
                    previous = Decimal(30000000+i*100000)
                    for row in rows:
                        credit, debit = Decimal(row["credit"]), Decimal(row["debit"])
                        direction = "CREDIT" if credit else "DEBIT"
                        category, _, eligible = classify_transaction(row["description"], credit or debit, direction)
                        expected = (next((v for k,v in EXPECTED_CREDIT.items() if row["description"].startswith(k)), None)
                                    if credit else "not_credit")
                        totals["transaction_rows"] += 1
                        totals["classification_correct"] += int(category == expected)
                        totals["untrusted_income_auto_eligible"] += int(bool(eligible))
                        totals["false_salary_candidates"] += int(category == "salary_candidate" and expected != "salary_candidate")
                        previous += credit-debit
                        totals["balance_arithmetic_correct"] += int(previous == Decimal(row["balance"]))
                        categories[category] += 1
                    for item in truth:
                        row = rows[item["csv_row"]-2]
                        observed = Decimal(row["credit"]) == Decimal(item["payroll_net"])
                        totals["salary_crosscheck_expected"] += 1
                        totals["salary_crosscheck_correct"] += int(observed == item["expected_exact_match"])
                        totals["salary_crosscheck_mismatches"] += int(not observed)
                    continue
                f = path / name
                f.write_bytes(data)
                words, pages = extract_words(f)
                totals["native_pdf_pages"] += pages
                totals["native_pdf_files"] += 1
                doc_type = classify_document(" ".join(str(w["text"]) for w in words),name)["document_type"]
                document_types[f"{name}:{doc_type}"] += 1
                totals["document_classification_correct"] += int(doc_type == EXPECTED_DOCUMENT[name])
                if name == "phiếu_lương.pdf":
                    payroll.update(payroll_metrics(words,truth))
            native_times.append(time.perf_counter()-tick)
        if raster:
            for mode, number in (("scan",1),("blur",2),("mixed",3)):
                _, _, _, _, docs, truth, _ = fixture(number,"DEMO-V33-OFFLINE")
                f = path / f"{mode}.pdf"
                f.write_bytes(rasterize_payroll(docs["phiếu_lương.pdf"],mode))
                tick = time.perf_counter()
                words,pages = extract_words(f)
                stats = payroll_metrics(words,truth)
                raster_results[mode] = {"pages":pages, **stats, "seconds":round(time.perf_counter()-tick,3)}
    required_ok = (totals["documents"] == count*5 and totals["native_pdf_pages"] == count*10
                   and totals["transaction_rows"] == count*300
                   and totals["classification_correct"] == totals["transaction_rows"]
                   and totals["document_classification_correct"] == count*4
                   and totals["balance_arithmetic_correct"] == totals["transaction_rows"]
                   and totals["salary_crosscheck_correct"] == count*6
                   and payroll["exact"] == count*6 and not totals["untrusted_income_auto_eligible"]
                   and not totals["false_salary_candidates"])
    return {"scope":"synthetic native evidence benchmark; raster exploratory; no DB/scanner/engine/credit decisions",
            "native_required_checks":"PASS" if required_ok else "FAIL",
            "totals":dict(totals), "native_net_salary":dict(payroll),
            "document_classification_predictions":dict(document_types),
            "transaction_classification_predictions":dict(categories),
            "raster_samples":raster_results,
            "timing_seconds":{"native_dossier_p50":round(statistics.median(native_times),3),
                              "native_dossier_p95":round(sorted(native_times)[max(0,(95*len(native_times)+99)//100-1)],3),
                              "wall":round(time.perf_counter()-start,3)}}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--count",type=int,default=100)
    p.add_argument("--no-raster",action="store_true")
    p.add_argument("--output",type=Path)
    a=p.parse_args()
    result=run(a.count,not a.no_raster)
    body=json.dumps(result,ensure_ascii=False,indent=2)
    if a.output:
        a.output.parent.mkdir(parents=True,exist_ok=True)
        a.output.write_text(body+"\n",encoding="utf-8")
    print(body)
    return 0 if result["native_required_checks"]=="PASS" else 1

if __name__=="__main__":
    raise SystemExit(main())
