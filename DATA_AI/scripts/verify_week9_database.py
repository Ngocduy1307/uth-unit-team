"""Read-only verification of the shared synthetic fixture; never print PII."""
import argparse,json
from sqlalchemy import text
from app.database import get_session_factory
from app import models
def main():
    p=argparse.ArgumentParser();p.add_argument("--bank-code",default="DEMO-WEEK9");a=p.parse_args()
    if not a.bank_code.startswith("DEMO-"):p.error("fixture bank only")
    with get_session_factory()() as db:
        counts={}
        for table,join in [
          ("cases",""),
          ("loan_applications","JOIN data_ai.loan_applications x ON x.case_id=c.id"),
          ("documents","JOIN data_ai.documents x ON x.case_id=c.id"),
          ("declarations","JOIN data_ai.case_input_declaration_revisions x ON x.case_id=c.id"),
          ("customer_names_encrypted","JOIN data_ai.customer_profiles x ON x.id=c.customer_id AND x.full_name LIKE 'enc:v1:%'"),
          ("submission_names_encrypted","JOIN data_ai.applicant_submissions x ON x.case_id=c.id AND x.form_data->>'full_name' LIKE 'enc:v1:%'")]:
            counts[table]=db.execute(text(f"SELECT count(*) FROM data_ai.cases c {join} WHERE c.bank_id=:bank"),{"bank":a.bank_code}).scalar_one()
        expected={"cases":100,"loan_applications":100,"documents":500,"declarations":500,"customer_names_encrypted":100,"submission_names_encrypted":100}
        print(json.dumps({"status":"PASS" if counts==expected else "CHECK_REQUIRED","bank_code":a.bank_code,"actual":counts,"expected":expected},indent=2))
        return 0 if counts==expected else 2
if __name__=="__main__":raise SystemExit(main())
