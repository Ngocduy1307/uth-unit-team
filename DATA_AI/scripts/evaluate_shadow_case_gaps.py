"""RFP AT03 case-gap recall and false machine-ready gate; no raw PII."""
import argparse,csv,json
from pathlib import Path
def evaluate(path):
    with Path(path).open(encoding="utf-8-sig",newline="") as f:
        rows=list(csv.DictReader(f))
    ids=set(); classes={"FULL_SUPPORTED":0,"MATERIAL_UNRESOLVED":0}
    tp=fn=false_ready=0
    def flag(r,k):
        value=r[k].strip().lower()
        if value not in {"true","false","1","0"}:raise ValueError(f"Invalid boolean: {k}")
        return value in {"true","1"}
    for r in rows:
        cid=r["case_id"].strip()
        if not cid or cid in ids or not r["adjudicator_ref"] or not r["policy_version"]:raise ValueError("Require unique case and independent adjudication/policy references")
        ids.add(cid); classes[r["case_class"]]+=1
        truth=flag(r,"expected_material_gap")
        if truth != (r["case_class"]=="MATERIAL_UNRESOLVED"):raise ValueError("Case class/gap truth conflict")
        predicted=flag(r,"predicted_material_gap"); ready=flag(r,"ready_for_final_analysis")
        tp+=truth and predicted;fn+=truth and not predicted;false_ready+=truth and ready
    recall=tp/(tp+fn) if tp+fn else None
    return {"case_count":len(ids),"class_counts":classes,"gap_recall":recall,"false_ready_count":false_ready,
      "gate":"PASS" if len(ids)==400 and min(classes.values())==200 and recall is not None and recall>=.95 and false_ready==0 else ("NOT_EVALUABLE" if len(ids)<400 else "FAIL")}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("csv");p.add_argument("--output",type=Path);a=p.parse_args()
    result=json.dumps(evaluate(a.csv),indent=2)
    if a.output:a.output.write_text(result,encoding="utf-8")
    else:print(result)
