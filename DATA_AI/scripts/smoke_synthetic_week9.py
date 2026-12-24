"""Offline native-text smoke test; not a runtime or independent 400-case acceptance."""
import json,tempfile
from pathlib import Path
from scripts.seed_week9 import fixture
from app.ocr import extract_words
from app.document_intelligence import extract_labeled_fields
from decimal import Decimal

def main():
    matching=attempted=expected=0
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/"payroll.pdf"
        for i in range(1,51):
            _,_,_,_,docs,truth,_=fixture(i,"DEMO-WEEK9")
            path.write_bytes(docs["phiếu_lương.pdf"])
            words,pages=extract_words(path)
            fields=extract_labeled_fields(words)
            values={r["page_number"]:r for r in fields if r["field_name"]=="net_salary"}
            for t in truth:
                expected+=1
                field=values.get(t["payroll_page"])
                if field and field.get("normalized_value") and field["bbox"]:
                    attempted+=1
                    if Decimal(field["normalized_value"]["amount_vnd"])==Decimal(t["payroll_net"]):
                        matching+=1
    print(json.dumps({"basis":"synthetic native PDF smoke only; not gold corpus or scanner/integration benchmark",
                      "dossiers":50,"expected_net_salary_fields":expected,"anchored_attempts":attempted,"exact_matches":matching}))
if __name__=="__main__":main()
