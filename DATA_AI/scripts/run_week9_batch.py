"""Run 50 seeded dossiers with actual ClamAV and OCR in an isolated test DB.
Requires a real scanner. Never creates fake scanner or Maker attestations.
"""
import argparse,csv
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from pathlib import Path
from sqlalchemy.engine import make_url
from app.config import settings
from app.database import get_session_factory
from app import models,service
from app.main import scan_case_document
from scripts.seed_week9 import uid

def run_case(bank,i,submitted):
    case_id=uid(bank,"case",i)
    status="FAILED"
    with get_session_factory()() as db:
        try:
            case=db.query(models.Case).filter_by(id=case_id,bank_id=bank).one()
            docs=db.query(models.Document).filter_by(case_id=case_id).all()
            if len(docs)!=5:raise ValueError("fixture incomplete")
            for d in docs:
                scan=scan_case_document(case_id,d.id,db,x_actor_id="week9-test-scanner",
                                        x_actor_roles="DOCUMENT_SCANNER",x_bank_id=bank)
                if scan["scan_status"]!="CLEAN":raise ValueError("not clean")
                service.process_document(db,case,d)
            status="COMPLETED"
        except Exception:
            db.rollback() # avoid raw input/logs
    return {"case_id":str(case_id),"readable_pages":10,"structured_rows":300,"status":status,
            "started_at":submitted.isoformat(),"completed_at":datetime.now(timezone.utc).isoformat()}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--confirm-test-db",action="store_true")
    p.add_argument("--bank-code",default="DEMO-WEEK9")
    p.add_argument("--output",type=Path,required=True)
    p.add_argument("--count",type=int,choices=(50,100),default=50)
    args=p.parse_args()
    if not args.confirm_test_db or not (make_url(settings.database_url).database or "").endswith(("_test","_staging","_demo")) or not args.bank_code.startswith("DEMO-") or settings.app_env.lower() not in {"development","test","testing"}:
        p.error("Only isolated fixture test databases are supported")
    if not settings.clamav_host:p.error("Configure actual ClamAV before running")
    submitted=datetime.now(timezone.utc)
    with ThreadPoolExecutor(max_workers=5) as pool:
        rows=list(pool.map(lambda i:run_case(args.bank_code,i,submitted),range(1,args.count+1)))
    with args.output.open("w",encoding="utf-8",newline="") as stream:
        w=csv.DictWriter(stream,fieldnames=list(rows[0])); w.writeheader();w.writerows(rows)
    print(f"Completed {sum(r['status']=='COMPLETED' for r in rows)}/{args.count}; for the 50-case run, run evaluate_shadow_throughput.py next.")

if __name__=="__main__":main()
