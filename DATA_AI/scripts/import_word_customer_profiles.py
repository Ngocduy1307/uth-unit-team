"""Import the supplied 100-record Vietnamese Word intake into a dedicated local test bank.
No canonical loan, OCR, payroll, consent attestation, full CCCD, or third-party identity is fabricated.
Run --preview first; source remains on the user's machine. No PII is printed.
"""
from __future__ import annotations
import argparse
from collections import Counter
from datetime import datetime, date
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
import io
import json
import re
import uuid

from app.word_intake import WORD_BANK_CODE, WORD_FORM_VERSION, WORD_IMPORT_TYPE

NS = uuid.UUID("d86c43a2-664e-4b30-aef0-c3a4fa913371")
PRODUCTS = {"Vay mua nhà/đất", "Vay mua ô tô", "Vay du học", "Chứng minh tài chính", "Tiêu dùng khác"}
EXPECTED_LABELS = {
    5:"Họ và tên",6:"Ngày sinh",7:"Giới tính",8:"Số CCCD",9:"Địa chỉ cư trú hiện tại",
    10:"Điện thoại di động",11:"Email",13:"Tên cơ quan công tác",14:"Địa chỉ",15:"Điện thoại",
    16:"Vị trí công tác",18:"Lương",19:"Kinh doanh",20:"Cho thuê tài sản",21:"Khác",22:"Tổng cộng",
}
INCOME_KEYS = ("salary","business","rental","other","total")
ACTOR = "local-word-import"

def uid(kind, no):
    return uuid.uuid5(NS, f"{WORD_BANK_CODE}:{kind}:{no}")

def vnd(value):
    value=value.strip()
    if not re.fullmatch(r"\d+|\d{1,3}(?:\.\d{3})+",value):
        raise ValueError("Invalid VND amount format")
    return str(int(value.replace(".","")))

def parse_document(path):
    from docx import Document
    from docx.oxml.text.paragraph import CT_P
    from docx.oxml.table import CT_Tbl
    from docx.text.paragraph import Paragraph
    from docx.table import Table
    raw=Path(path).read_bytes()
    source_hash=sha256(raw).hexdigest()
    doc=Document(io.BytesIO(raw))
    records=[]
    pending=None
    seen_ids=set()
    for node in doc.element.body.iterchildren():
        if isinstance(node,CT_P):
            label=Paragraph(node,doc).text.strip()
            m=re.fullmatch(r"Mã hồ sơ:\s*(\d+)",label)
            if m:
                if pending is not None: raise ValueError("Missing table for previous record")
                pending=int(m.group(1))
        elif isinstance(node,CT_Tbl):
            if pending is None: raise ValueError("Table lacks a numbered intake record")
            no=pending;pending=None
            t=Table(node,doc)
            try:
                if len(t.rows)!=40 or len(t.columns)!=5: raise ValueError("Unexpected Word table layout")
                cell=lambda row,col=0:t.rows[row].cells[col].text.strip()
                if any(cell(r)!=expected for r,expected in EXPECTED_LABELS.items()):
                    raise ValueError("Unexpected field labels; stop rather than map the wrong columns")
                products=re.findall(r"☒\s*([^☐☒\n]+)",cell(0))
                if len(products)!=1 or products[0].strip().rstrip(":") not in PRODUCTS: raise ValueError("Invalid selected product")
                product=products[0].strip().rstrip(":")
                amount_match=re.search(r"Số tiền/Hạn mức vay:\s*([\d.]+)\s*VNĐ",cell(27))
                term_match=re.search(r"Thời hạn vay/cấp hạn mức:\s*(\d+)\s*tháng",cell(28))
                if not amount_match or not term_match: raise ValueError("Missing loan amount or term")
                amount=vnd(amount_match.group(1));term=int(term_match.group(1))
                if int(amount)<=0 or not 1<=term<=360: raise ValueError("Invalid amount or term")
                identity=cell(8,1)
                if not re.fullmatch(r"\d{12}",identity) or identity in seen_ids: raise ValueError("Missing or duplicated borrower identity")
                seen_ids.add(identity)
                if not re.fullmatch(r"\d{10}",cell(10,1)):raise ValueError("Invalid borrower phone")
                if "@" not in cell(11,1):raise ValueError("Missing borrower email")
                birth=datetime.strptime(cell(6,1),"%d/%m/%Y").date()
                gender_value=cell(7,1)
                genders=re.findall(r"☒\s*(Nam|Nữ)",gender_value)
                if len(genders)!=1:raise ValueError("Invalid gender selection")
                address=[s.strip() for s in cell(9,1).split(",")]
                if len(address)!=3 or not all(address):raise ValueError("Unexpected address format")
                incomes={k:vnd(cell(j,1)) for j,k in enumerate(INCOME_KEYS,18)}
                if sum(int(incomes[k]) for k in INCOME_KEYS[:4])!=int(incomes["total"]):raise ValueError("Income total does not reconcile")
                spouse_present=bool(cell(5,3))
                spouse_income=({k:vnd(cell(j,3)) for j,k in enumerate(INCOME_KEYS,18)} if spouse_present else None)
                if spouse_income and sum(int(spouse_income[k]) for k in INCOME_KEYS[:4])!=int(spouse_income["total"]):
                    raise ValueError("Spouse declared income total does not reconcile")
                collateral=any(cell(r,c) for r in (31,32,33,34,35,37) for c in (1,3))
                if not all(cell(r,1) for r in (5,9,13,16)):raise ValueError("Required borrower field missing")
                records.append({"no":no,"name":cell(5,1),"dob":birth,"gender":"MALE" if genders[0]=="Nam" else "FEMALE",
                    "last4":identity[-4:],"phone":cell(10,1),"email":cell(11,1),"street":address[0],"ward":address[1],"province":address[2],
                    "employer":cell(13,1),"work_address":cell(14,1),"job_title":cell(16,1),"income":incomes,
                    "product":product,"amount":amount,"term":term,"spouse_present":spouse_present,
                    "spouse_income":spouse_income,"collateral":collateral})
            except (ValueError,IndexError,AttributeError) as exc:
                # Never include original cell text or identity in console errors.
                raise ValueError(f"Record {no:03d}: invalid or unexpected intake field ({type(exc).__name__})") from None
    if pending is not None or len(records)!=100 or {r["no"] for r in records}!=set(range(1,101)):
        raise ValueError("Expected exactly Word records 01-100")
    return source_hash,sorted(records,key=lambda r:r["no"])

def summary(records):
    return {"records":len(records),"products":dict(Counter(r["product"] for r in records)),
            "term_within_6_36":sum(6<=r["term"]<=36 for r in records),
            "term_outside_6_36":sum(not 6<=r["term"]<=36 for r in records),
            "spouse_declaration_present":sum(r["spouse_present"] for r in records),
            "collateral_details_present":sum(r["collateral"] for r in records),
            "canonical_loan_applications_to_create":0,"documents_to_create":0,"status":"DRAFT_UNVERIFIED"}

def payload_for(r,source_hash):
    reasons=["PRODUCT_OUTSIDE_APPROVED_MVP","INCOME_BASIS_NOT_STATED",
             "INCOME_EVIDENCE_MISSING","CONSENT_UNVERIFIED","FINANCIAL_DECLARATIONS_INCOMPLETE"]
    if not 6<=r["term"]<=36:reasons.append("TERM_OUTSIDE_MVP")
    if not r["collateral"]:reasons.append("COLLATERAL_DETAILS_MISSING")
    return {"import_type":WORD_IMPORT_TYPE,"source_record_no":r["no"],"source_sha256":source_hash,
            "full_name":r["name"],"product_label":r["product"],"requested_amount":r["amount"],
            "requested_term_months":r["term"],"currency":"VND","declared_income_vnd":r["income"],
            "spouse_present":r["spouse_present"],"spouse_declared_income_vnd":r["spouse_income"],
            "collateral_details_available":r["collateral"],"consent":None,
            "income_basis":None,"scope_reasons":reasons}

def import_records(source_hash,records):
    from app import models as m
    from app.database import get_session_factory
    from app.pii import keyring
    from app.audit_governance import append_case_audit_entry
    from sqlalchemy import text
    keyring()
    created=skipped=0
    with get_session_factory()() as db:
        # Entire batch atomic; advisory lock prevents concurrent imports.
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:name))"),{"name":WORD_BANK_CODE})
        bank=db.query(m.BankOrganization).filter_by(bank_code=WORD_BANK_CODE).first()
        if bank is None:
            bank=m.BankOrganization(id=uid("bank",0),bank_code=WORD_BANK_CODE,bank_name="Local Word intake - test only")
            db.add(bank);db.flush()
        if bank.id!=uid("bank",0):raise RuntimeError("Refusing to modify a pre-existing non-import tenant")
        for r in records:
            no=r["no"];cid=uid("customer",no);case_id=uid("case",no)
            case=db.get(m.Case,case_id)
            if case is not None:
                snapshot=db.query(m.ApplicantSubmission).filter_by(case_id=case_id,form_version=WORD_FORM_VERSION).first()
                customer=db.get(m.CustomerProfile,cid)
                if not snapshot or snapshot.form_data.get("source_sha256")!=source_hash or case.customer_id!=cid or not customer or case.bank_organization_id!=bank.id:
                    raise RuntimeError(f"Imported case {no:03d} is conflicting/partial; refusing overwrite")
                skipped+=1;continue
            if db.get(m.CustomerProfile,cid):raise RuntimeError(f"Orphan customer for record {no:03d}; refusing overwrite")
            customer_code=f"{WORD_BANK_CODE}-CUS-{no:03d}"
            case_code=f"{WORD_BANK_CODE}-CASE-{no:03d}"
            db.add(m.CustomerProfile(id=cid,bank_id=bank.id,customer_code=customer_code,full_name=r["name"],
                date_of_birth=r["dob"],gender=r["gender"],phone=r["phone"],email=r["email"],
                identity_type="CCCD",identity_last4=r["last4"],dependents_count=None))
            db.flush()
            db.add(m.CustomerAddress(id=uid("address",no),customer_id=cid,address_type="RESIDENTIAL",province_name=r["province"],
                          ward_name=r["ward"],street_address=r["street"],is_primary=True))
            db.add(m.CustomerEmployment(id=uid("employment",no),customer_id=cid,employment_type="SALARIED",employer_name=r["employer"],
                       job_title=r["job_title"],work_address=r["work_address"],monthly_income_declared=Decimal(r["income"]["salary"]),
                       income_basis=None,income_currency="VND",is_current=True))
            case=m.Case(id=case_id,external_case_id=case_code,bank_id=WORD_BANK_CODE,bank_organization_id=bank.id,
                        customer_id=cid,status="DRAFT",analysis_date=None)
            db.add(case);db.flush()
            submission=m.ApplicantSubmission(id=uid("snapshot",no),case_id=case_id,applicant_ref=customer_code,
                       form_version=WORD_FORM_VERSION,form_data=payload_for(r,source_hash),consent_reference=None,submitted_by=ACTOR)
            db.add(submission);db.flush()
            append_case_audit_entry(db,case=case,actor_id=ACTOR,actor_role="LEGACY",action_code="WORD_INTAKE_IMPORTED",
               entity_type="APPLICANT_SUBMISSION",entity_id=str(submission.id),reason="Local intake preview, not verified evidence",
               details={"source_sha256":source_hash,"source_record_no":no,"status":"DRAFT_UNVERIFIED"})
            created+=1
        db.commit()
    return {"bank_code":WORD_BANK_CODE,"created":created,"skipped_existing":skipped,"total":created+skipped,
            **summary(records)}

def verify_records(source_hash,records):
    from app import models as m
    from app.database import get_session_factory
    from sqlalchemy import text
    db=get_session_factory()()
    try:
        cases=db.query(m.Case).filter_by(bank_id=WORD_BANK_CODE).all()
        assert len(cases)==len(records)==100
        for expected in records:
            no=expected["no"];case=db.get(m.Case,uid("case",no))
            assert case and case.customer_id==uid("customer",no)
            c=db.get(m.CustomerProfile,case.customer_id)
            snap=db.query(m.ApplicantSubmission).filter_by(case_id=case.id,form_version=WORD_FORM_VERSION).one()
            assert c.full_name==expected["name"] and c.identity_last4==expected["last4"]
            assert snap.form_data==payload_for(expected,source_hash)
            assert db.execute(text("SELECT full_name FROM data_ai.customer_profiles WHERE id=:cid"),{"cid":c.id}).scalar_one().startswith("enc:v1:")
            assert db.query(m.CustomerAddress).filter_by(customer_id=c.id).count()==1
            assert db.query(m.CustomerEmployment).filter_by(customer_id=c.id).one().monthly_income_declared==Decimal(expected["income"]["salary"])
            assert db.query(m.LoanApplication).filter_by(case_id=case.id).count()==0
            assert db.query(m.Document).filter_by(case_id=case.id).count()==0
        return {"verified":len(cases),"encrypted_names":len(cases),"canonical_loans":0,"document_count":0,
                "existing_local100":db.query(m.Case).filter_by(bank_id="DEMO-LOCAL100").count()}
    finally:db.close()

def preflight(name):
    from sqlalchemy import text
    from sqlalchemy.engine import make_url
    from app.config import settings
    from app.database import get_engine
    from app.pii import keyring
    url=make_url(settings.database_url)
    if settings.app_env.lower() not in {"development","test","testing"} or url.host not in {"localhost","127.0.0.1","::1"} or url.database!=name:
        raise RuntimeError("Requires the exact existing local development/test PostgreSQL database name")
    keyring()
    with get_engine().connect() as c:
        if c.execute(text("SELECT current_database()")).scalar_one()!=name:raise RuntimeError("Database identity mismatch")
        version=c.execute(text("SELECT version FROM data_ai.flyway_schema_history WHERE success AND version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1")).scalar()
        if version!="28":raise RuntimeError("Requires Flyway V28")
        validated=c.execute(text("SELECT count(*) FROM pg_constraint WHERE conname IN ('ck_customer_name_ciphertext_v28','ck_salary_holder_ciphertext_v28') AND convalidated")).scalar_one()
        if validated!=2:raise RuntimeError("Run the V28 name encryption backfill first")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--file",type=Path,required=True)
    mode=p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--preview",action="store_true")
    mode.add_argument("--import-local",action="store_true")
    mode.add_argument("--verify",action="store_true")
    p.add_argument("--confirm-local-db")
    p.add_argument("--authorized-test-data",action="store_true",help="Confirm authorization for local-only testing; not legal loan consent")
    a=p.parse_args()
    source_hash,records=parse_document(a.file)
    if a.preview:
        print(json.dumps(summary(records),ensure_ascii=False,indent=2));return
    if not a.confirm_local_db or not a.authorized_test_data:p.error("Specify exact local DB and --authorized-test-data after confirming permission")
    preflight(a.confirm_local_db)
    if a.import_local:print(json.dumps(import_records(source_hash,records),ensure_ascii=False,indent=2))
    print(json.dumps(verify_records(source_hash,records),ensure_ascii=False,indent=2))

if __name__=="__main__":main()
