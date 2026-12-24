"""Read-only count, link and integrity verification for the Local100 fixture."""
import argparse, csv, hashlib, json
from pathlib import Path
from decimal import Decimal
from sqlalchemy import text
from app.config import settings
from app.database import get_engine, get_session_factory
from app import models as m
from app.data_handoff import evaluate_data_readiness
from sqlalchemy.engine import make_url

def verify():
    db=get_session_factory()()
    try:
        cases=db.query(m.Case).filter_by(bank_id="DEMO-LOCAL100").all()
        assert len(cases)==100, f"Expected 100 cases; found {len(cases)}"
        totals=dict(cases=0,customers=0,applications=0,documents=0,transactions=0,fields=0,payroll=0,ledger=0,matches=0,declarations=0,encrypted_names=0,file_hashes=0,not_scanned=0,unreviewed=0)
        names=set()
        for c in cases:
            totals["cases"]+=1
            customer=db.query(m.CustomerProfile).filter_by(id=c.customer_id,bank_id=c.bank_organization_id).one()
            names.add(customer.full_name); totals["customers"]+=1
            raw=db.execute(text("SELECT full_name FROM data_ai.customer_profiles WHERE id=:id"),{"id":customer.id}).scalar_one()
            assert raw.startswith("enc:v1:"); totals["encrypted_names"]+=1
            db.query(m.LoanApplication).filter_by(case_id=c.id,customer_id=customer.id).one();totals["applications"]+=1
            docs=db.query(m.Document).filter_by(case_id=c.id).all(); assert len(docs)==5
            totals["documents"]+=len(docs)
            for doc in docs:
                content=Path(doc.stored_path).read_bytes()
                assert hashlib.sha256(content).hexdigest()==doc.sha256
                totals["file_hashes"]+=1
                if doc.malware_scan_status=="NOT_SCANNED": totals["not_scanned"]+=1
                if doc.original_filename.endswith(".csv"):
                    with Path(doc.stored_path).open(encoding="utf-8-sig",newline="") as f: rows=list(csv.DictReader(f))
                    txs=db.query(m.Transaction).filter_by(case_id=c.id,document_id=doc.id).order_by(m.Transaction.source_row).all()
                    assert len(txs)==len(rows)==300
                    for no,(r,t) in enumerate(zip(rows,txs),2):
                        assert t.source_row==no and t.transaction_date.isoformat()==r["date"]
                        assert t.amount_vnd==Decimal(r["credit"] or 0)+Decimal(r["debit"] or 0)
                        assert t.description==r["description"]
                        if not t.is_income_eligible and t.review_status=="NEEDS_REVIEW": totals["unreviewed"]+=1
                    for a,b in zip(rows,rows[1:]):
                        assert Decimal(b["balance"])==Decimal(a["balance"])+Decimal(b["credit"])-Decimal(b["debit"])
                    totals["transactions"]+=len(txs)
                totals["fields"]+=db.query(m.ExtractedField).filter_by(document_id=doc.id).count()
            payroll=db.query(m.PayrollEvidence).filter_by(case_id=c.id).all();assert len(payroll)==6
            ledger=db.query(m.IncomeLedgerMonth).filter_by(case_id=c.id).all(); assert len(ledger)==6
            totals["payroll"]+=len(payroll);totals["ledger"]+=len(ledger)
            totals["matches"]+=db.query(m.EarningMatchCandidate).filter_by(case_id=c.id).count()
            revs=db.query(m.CaseInputDeclarationRevision).filter_by(case_id=c.id,customer_id=c.customer_id).all()
            assert {r.section_code for r in revs}=={"HOUSEHOLD","EMPLOYMENT","EXPENSES","LIABILITIES","SALARY_ACCOUNTS"}
            totals["declarations"]+=len(revs)
            assert not evaluate_data_readiness(db,c)["ready_for_business_engine"]
        totals["distinct_names"]=len(names)
        assert totals["transactions"]==30000 and totals["encrypted_names"]==100
        assert totals["matches"]==590, totals
        print(json.dumps(totals,ensure_ascii=False,indent=2))
        return totals
    finally: db.close()

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--confirm-local-db",required=True)
    args=parser.parse_args()
    url=make_url(settings.database_url)
    if url.host not in {"localhost","127.0.0.1","::1"} or url.database!=args.confirm_local_db:
        parser.error("Local database name/host mismatch")
    verify()
