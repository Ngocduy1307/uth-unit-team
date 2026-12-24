"""100 local synthetic dossiers. No scanner/reviewer approval is fabricated."""
from __future__ import annotations
import argparse, calendar, csv, io, json, uuid
from datetime import date
from decimal import Decimal
from pathlib import Path
from sqlalchemy import text
from app import models as m, service
from app.database import get_engine, get_session_factory
from app.config import settings
from app.data_handoff import validate_declaration_payload, sha256_json
from app.pii import keyring
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ANALYSIS_DATE = date(2026, 12, 25)
NS = uuid.UUID("cf7ca332-7832-44c0-91df-86dd67db0610")
def uid(bank, kind, i):
    return uuid.uuid5(NS, f"{bank}:{kind}:{i}")

def font_name():
    if "Week9VN" not in pdfmetrics.getRegisteredFontNames():
        for candidate in (Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"), Path("C:/Windows/Fonts/arial.ttf")):
            if candidate.is_file():
                pdfmetrics.registerFont(TTFont("Week9VN", str(candidate)))
                break
        else:
            raise RuntimeError("Install DejaVu Sans or Arial for Vietnamese fixture PDFs")
    return "Week9VN"

def pdf(pages):
    buf = io.BytesIO()
    c = canvas.Canvas(buf, invariant=1)
    c.setTitle("SYNTHETIC TEST EVIDENCE — NOT A REAL DOCUMENT")
    for lines in pages:
        c.setFillColorRGB(.08,.20,.32); c.rect(0,770,596,72,fill=1,stroke=0)
        c.setFillColorRGB(1,1,1); c.setFont(font_name(),15); c.drawString(40,802,lines[0])
        c.setFont(font_name(),9); c.drawString(40,784,"SYNTHETIC / DEMO - KHÔNG CÓ GIÁ TRỊ PHÁP LÝ")
        for no,line in enumerate(lines[1:]):
            y=742-no*32
            if no%2==0:
                c.setFillColorRGB(.94,.96,.98);c.rect(34,y-10,527,26,fill=1,stroke=0)
            c.setFillColorRGB(.12,.17,.23);c.setFont(font_name(),11);c.drawString(40,y,line)
        c.setFont(font_name(),9);c.drawString(40,35,"Dữ liệu tổng hợp để kiểm thử - không phải chứng từ thật")
        c.showPage()
    c.save()
    return buf.getvalue()

def fixture(i, bank):
    import random
    rng = random.Random(711000+i)
    families = ["Nguyễn","Trần","Lê","Phạm","Hoàng","Phan","Vũ","Đặng","Bùi","Đỗ","Hồ","Ngô","Dương","Lý"]
    female = i%2==0
    given = (["Minh Anh","Ngọc Linh","Thùy Dương","Bảo Trâm","Khánh Vy","Thanh Hằng","Phương Thảo","Hồng Nhung","Mai Chi","Yến Nhi","Gia Hân","Quỳnh Mai"] if female else
             ["Anh Dũng","Minh Khang","Đức Huy","Quang Vinh","Hoàng Nam","Thanh Tùng","Tuấn Kiệt","Hữu Phúc","Gia Bảo","Minh Quân","Trọng Nghĩa","Nhật Long"])
    name = f"{families[(i*7+i//12)%len(families)]} {given[(i//2)%len(given)]}"
    jobs = [("An Mộc","Nhân viên kế toán","Kế toán",11000000),("Lam Vũ","Kỹ sư phần mềm","Công nghệ",25500000),
            ("Sao Việt Demo","Nhân viên logistics","Vận tải",14000000),("Hải Vân Demo","Kỹ thuật viên","Sản xuất",12500000),
            ("Vân Mây Demo","Chuyên viên thiết kế","Truyền thông",18000000),("Tân Lộc Demo","Chuyên viên kinh doanh","Thương mại",19000000),
            ("Mộc An Demo","Nhân viên hành chính","Dịch vụ",10000000),("Ánh Dương Demo","Trưởng nhóm vận hành","Vận hành",26500000),
            ("Nam Phong Demo","Chuyên viên chăm sóc khách hàng","Dịch vụ",12000000),("Lạc Việt Demo","Kỹ sư cơ điện","Kỹ thuật",22500000)]
    company,job,industry,base = jobs[(i-1)%len(jobs)]
    employer = f"Công ty TNHH {company} (DEMO)"
    amount = base+rng.randrange(-10,21)*100000
    account = f"000000{i:06d}"
    province = ["TP. Hồ Chí Minh","Hà Nội","Đà Nẵng","Cần Thơ","Đồng Nai","Tây Ninh","Hải Phòng"][i%7]
    birth = date(1979+rng.randrange(24),rng.randrange(1,13),rng.randrange(1,29))
    start = date(2017+rng.randrange(8),rng.randrange(1,13),1)
    # All contact details and addresses are deliberately non-contactable/fictional.
    street = f"Căn {100+i}, đường Hoa Giấy DEMO, khu dân cư mô phỏng"
    household = rng.randrange(1,6); dependents = rng.randrange(min(household,3))
    housing = "RENTED" if i%3 else "OWNED"
    expenses = [("HOUSING", 1800000+rng.randrange(0,24)*100000 if housing=="RENTED" else 350000,"Nhà ở"),
                ("LIVING", 2100000+dependents*550000+rng.randrange(10)*100000,"Ăn uống, sinh hoạt"),
                ("TRANSPORT", 450000+rng.randrange(15)*50000,"Đi lại"),
                ("UTILITIES", 350000+rng.randrange(12)*50000,"Điện, nước, internet"),
                ("HEALTH_EDUCATION", 350000+dependents*450000,"Y tế, học tập")]
    debt_payment = 0 if i%3==0 else 550000+rng.randrange(25)*100000
    debt_balance = debt_payment*rng.randrange(4,15)
    loan_amount = (15+rng.randrange(0,136,5))*1000000
    term = [6,12,18,24,36][i%5]
    purpose = ["Mua thiết bị gia đình","Sửa chữa nhà ở","Chi phí học tập","Mua phương tiện đi lại","Chi phí sinh hoạt","Mua nội thất"][i%6]
    profile = dict(gender="FEMALE" if female else "MALE",birth=birth,start=start,job=job,industry=industry,province=province,street=street,
                   household=household,dependents=dependents,housing=housing,expenses=expenses,debt_payment=debt_payment,debt_balance=debt_balance,
                   loan_amount=loan_amount,term=term,purpose=purpose)
    pages, rows, truth = [], [], []
    for month in range(6,12):
        end = calendar.monthrange(2026,month)[1]
        pay_day=date(2026,month,25 if i%3 else 27)
        net=amount+rng.randrange(-2,5)*50000+(400000 if month==11 and i%7==0 else 0)
        bank_amount=net+(350000 if i%10==0 and month==10 else 0)
        gross=net+int(net*0.125)//1000*1000
        pages.append(["PHIẾU LƯƠNG / BẢNG LƯƠNG / PAYSLIP",f"Họ và tên: {name}",f"Công ty: {employer}",
                      f"Mã nhân viên: DEMO-{i:03d}",f"Chức danh: {job}",f"Gross salary: {gross:,}",
                      f"Khấu trừ mô phỏng: {gross-net:,}",f"Net salary: {net:,}",f"Period start: 01/{month:02d}/2026",
                      f"Period end: {end:02d}/{month:02d}/2026",f"Payment date: {pay_day:%d/%m/%Y}","Currency: VND"])
        month_rows=[[pay_day.isoformat(),f"Lương tháng {month} - {company}",bank_amount,0]]
        # Three ancillary credits: never auto-accepted as salary.
        for j,(desc,credit) in enumerate([("Hoàn tiền mua hàng",rng.randrange(2,25)*10000),
                 ("Tự chuyển khoản nội bộ",rng.randrange(3,18)*100000),
                 (["Hoàn ứng công tác phí","Thưởng hiệu suất","Giao dịch chưa rõ","Giải ngân khoản vay"][i%4],rng.randrange(2,10)*100000)]):
            month_rows.append([date(2026,month,3+j*7).isoformat(),desc,credit,0])
        for j,(cat,value,label) in enumerate(expenses):
            if cat=="LIVING":
                continue
            month_rows.append([date(2026,month,2+j*3).isoformat(),label,0,value])
        if debt_payment:
            month_rows.append([date(2026,month,15).isoformat(),"Thanh toán khoản trả góp DEMO",0,debt_payment])
        merchant=["Chợ thực phẩm","Cửa hàng tiện lợi","Bữa trưa","Nhà thuốc","Cà phê","Siêu thị","Cửa hàng gia dụng","Bánh mì","Ăn tối","Gửi xe"]
        while len(month_rows)<50:
            j=len(month_rows)
            month_rows.append([date(2026,month,rng.randrange(1,end+1)).isoformat(),
                               f"{merchant[j%len(merchant)]} - GD{month:02d}{j:03d}",0,rng.randrange(2,19)*10000])
        month_rows.sort(key=lambda r:r[0])
        rows.extend(month_rows)
        truth.append({"period":f"2026-{month:02d}","payroll_net":str(net),"credit":str(bank_amount),"payroll_page":month-5,
                      "csv_row":len(rows)-50+month_rows.index(next(x for x in month_rows if x[1].startswith("Lương tháng")))+2,
                      "expected_exact_match":net==bank_amount})
    output=io.StringIO(newline="")
    w=csv.writer(output);w.writerow(["date","description","credit","debit","balance"])
    opening=30000000+i*100000
    balance=opening
    for row in rows:
        balance+=row[2]-row[3];w.writerow(row+[balance])
    credits=sum(r[2] for r in rows);debits=sum(r[3] for r in rows)
    statements=[["SAO KÊ / BANK STATEMENT / TRANSACTION HISTORY",f"Chủ tài khoản: {name}",f"Số tài khoản: {account}",f"Ngân hàng: {bank}",
                 "Chi nhánh: DEMO","Kỳ sao kê: 01/06/2026 - 30/11/2026","Từ ngày: 01/06/2026","Đến ngày: 30/11/2026",
                 f"Số dư đầu kỳ: {opening:,}",f"Số dư cuối kỳ: {balance:,}","Currency: VND"],
                ["SAO KÊ / BANK STATEMENT / TRANSACTION HISTORY",f"Tổng ghi có: {credits:,}",f"Tổng ghi nợ: {debits:,}","Số dòng giao dịch: 300",
                 "Chi tiết 300 giao dịch và số dư từng giao dịch trong CSV đi kèm."]]
    budget=[["KÊ KHAI CHI PHÍ / APPLICANT BUDGET",f"Họ và tên: {name}",f"Số người trong hộ: {household}",f"Người phụ thuộc: {dependents}"]
             +[f"{label}: {value:,} VND/tháng" for _,value,label in expenses]+[f"Tổng chi phí khai báo: {sum(v for _,v,_ in expenses):,} VND/tháng"]]
    debt=[["KÊ KHAI NGHĨA VỤ NỢ / LIABILITY SCHEDULE",f"Họ và tên: {name}",
           f"Dư nợ: {debt_balance:,} VND",f"Trả nợ hàng tháng: {debt_payment:,} VND",
           "Không có nghĩa vụ nợ hiện tại." if not debt_payment else "Khoản trả góp mô phỏng, ngày đến hạn 15.",
           f"Số tiền vay đề nghị: {loan_amount:,} VND",f"Kỳ hạn đề nghị: {term} tháng",f"Mục đích: {purpose}"]]
    docs={"phiếu_lương.pdf":pdf(pages),"sao_kê.pdf":pdf(statements),"sao_kê.csv":output.getvalue().encode("utf-8-sig"),
          "chi_phí.pdf":pdf(budget),"nghĩa_vụ_nợ.pdf":pdf(debt)}
    return name,employer,amount,account,docs,truth,profile

def preview(db, case, sources):
    """Only generated files from this local-only seed; never an upload bypass."""
    from app.ocr import extract_words
    from app.document_intelligence import extract_labeled_fields, classify_source_format, classify_document
    from app.classifier import classify_transaction
    from app.ledger import rebuild_observed_income_ledger, generate_payroll_match_candidates
    for filename, doc in sources.items():
        if filename.endswith(".csv"):
            doc.document_type="BANK_STATEMENT";doc.layout_code="GENERIC_BANK_STATEMENT";doc.source_format="CSV"
            with Path(doc.stored_path).open(encoding="utf-8-sig",newline="") as f:
                for no,row in enumerate(csv.DictReader(f),2):
                    credit, debit = Decimal(row["credit"]), Decimal(row["debit"])
                    direction="CREDIT" if credit else "DEBIT"; amount=credit or debit
                    category,confidence,_=classify_transaction(row["description"],amount,direction)
                    db.add(m.Transaction(case_id=case.id,document_id=doc.id,source_row=no,
                        transaction_date=date.fromisoformat(row["date"]),description=row["description"],amount_vnd=amount,
                        direction=direction,category=category,classification_confidence=confidence,
                        is_income_eligible=False,review_status="NEEDS_REVIEW"))
            count=300
        else:
            words,doc.page_count=extract_words(Path(doc.stored_path))
            classification=classify_document(" ".join(str(x["text"]) for x in words),filename)
            doc.document_type=classification["document_type"];doc.layout_code=classification["layout_code"]
            doc.source_format=classify_source_format(filename,words)
            items=extract_labeled_fields(words); fields=[]
            for item in items:
                row=m.ExtractedField(document_id=doc.id,output_key=service._ocr_output_key(doc.id,item),**item)
                db.add(row);fields.append(row)
            db.flush()
            payroll=service.create_payroll_evidence_candidates(db,doc,fields)
            for p in payroll:
                p.source_anchor={**(p.source_anchor or {}),"synthetic_fixture":True}
            count=len(fields)
        db.add(m.ProcessingResult(case_id=case.id,document_id=doc.id,pipeline_version="LOCAL_DEMO_PREVIEW_1",
            result_status="DEMO_PREVIEW",summary={"synthetic_fixture":True,"candidate_count":count,
            "not_scanned":True,"not_reviewed":True}))
    db.flush()
    rebuild_observed_income_ledger(db,case.id);generate_payroll_match_candidates(db,case.id)
    db.flush()
    if db.query(m.PayrollEvidence).filter_by(case_id=case.id).count()!=6:
        raise RuntimeError("Expected six extracted payroll periods")
    if db.query(m.IncomeLedgerMonth).filter_by(case_id=case.id).count()!=6:
        raise RuntimeError("Expected six observed salary months")

def seed(bank_code):
    keyring()
    db = get_session_factory()()
    created=skipped=0
    try:
        # Serialize same dataset seed across operators.
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:tag))"),{"tag":f"local100:{bank_code}"})
        bank = db.query(m.BankOrganization).filter_by(bank_code=bank_code).first()
        if bank is None:
            bank = m.BankOrganization(id=uid(bank_code,"bank",0),bank_code=bank_code,bank_name="Ngân hàng mô phỏng Local 100 (DEMO)")
            db.add(bank);db.flush()
        if bank.id != uid(bank_code,"bank",0):
            raise RuntimeError("Refusing to seed an existing non-fixture bank")
        db.commit()
        for i in range(1,101):
            stored=[]
            try:
                db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:tag))"),{"tag":f"local100:{bank_code}"})
                cid, case_id = uid(bank_code,"customer",i),uid(bank_code,"case",i)
                if db.query(m.Case).filter_by(id=case_id).first():
                    if not db.query(m.LoanApplication).filter_by(case_id=case_id,customer_id=cid).first() or db.query(m.Document).filter_by(case_id=case_id).count()!=5 or db.query(m.Transaction).filter_by(case_id=case_id).count()!=300 or db.query(m.PayrollEvidence).filter_by(case_id=case_id).count()!=6:
                        raise RuntimeError("Partial or modified fixture; investigate rather than overwrite")
                    skipped+=1;db.rollback();continue
                name, employer, amount, account, docs, truth, p=fixture(i,bank_code)
                db.add(m.CustomerProfile(id=cid,bank_id=bank.id,customer_code=f"{bank_code}-CUS-{i:03d}",full_name=name,
                    date_of_birth=p["birth"],gender=p["gender"],phone=f"000{i:07d}",email=f"local100-{i:03d}@example.invalid",
                    identity_type="CCCD",identity_last4=account[-4:]))
                db.flush()
                db.add(m.CustomerAddress(customer_id=cid,address_type="RESIDENTIAL",province_name=p["province"],ward_name="Phường mô phỏng",street_address=p["street"],is_primary=True))
                db.add(m.CustomerEmployment(customer_id=cid,employment_type="SALARIED",employer_name=employer,job_title=p["job"],industry=p["industry"],
                    start_date=p["start"],monthly_income_declared=Decimal(amount),income_basis="NET",income_currency="VND"))
                case=m.Case(id=case_id,external_case_id=f"{bank_code}-CASE-{i:03d}",bank_id=bank_code,bank_organization_id=bank.id,
                            customer_id=cid,analysis_date=ANALYSIS_DATE,status="SUBMITTED")
                db.add(case);db.flush()
                db.add(m.LoanApplication(id=uid(bank_code,"loan",i),case_id=case_id,customer_id=cid,
                    product_code="PERSONAL_UNSECURED",requested_amount=Decimal(p["loan_amount"]),requested_term_months=p["term"],loan_purpose=p["purpose"],preferred_disbursement_account_last4=account[-4:]))
                db.add(m.ApplicantSubmission(case_id=case_id,applicant_ref=f"{bank_code}-CUS-{i:03d}",form_version="1.1",
                    form_data={"full_name":name,"phone":f"000{i:07d}","email":f"local100-{i:03d}@example.invalid",
                               "date_of_birth":p["birth"].isoformat(),"residency_declaration":True,
                               "province_name":p["province"],"ward_name":"Phường mô phỏng","street_address":p["street"],
                               "employment_type":"SALARIED","employer_name":employer,"job_title":p["job"],"monthly_income_declared":str(amount),"income_basis":"NET",
                               "salary_paid_to_bank":True,"requested_amount":str(p["loan_amount"]),"requested_term_months":p["term"],
                               "loan_purpose":p["purpose"],"consent":False,"synthetic":True,"synthetic_fixture":"LOCAL100_V1"},consent_reference="SYNTHETIC-NOT-LEGAL-CONSENT",submitted_by="local100-fixture"))
                db.flush()
                sources={}
                for filename,content in docs.items():
                    doc=service.save_upload(db,case,filename,content,actor_id="local100-fixture",commit=False)
                    stored.append(Path(doc.stored_path));sources[filename]=doc
                csvdoc=sources["sao_kê.csv"]
                db.add(m.CustomerHouseholdProfile(case_id=case_id,customer_id=cid,household_size=p["household"],dependents_count=p["dependents"],housing_status=p["housing"]))
                for cat,value,label in p["expenses"]:
                    db.add(m.CustomerExpenseDeclaration(case_id=case_id,expense_category=cat,amount_vnd=Decimal(value)))
                if p["debt_payment"]:
                    db.add(m.CustomerLiabilityDeclaration(case_id=case_id,liability_type="INSTALLMENT",outstanding_balance_vnd=Decimal(p["debt_balance"]),monthly_payment_vnd=Decimal(p["debt_payment"]),account_ref_last4="0001",due_day=15,is_overdue=False))
                db.add(m.CustomerSalaryAccount(case_id=case_id,bank_name="Synthetic Bank",bank_code=bank_code,account_holder_name=name,account_number_last4=account[-4:],statement_start=date(2026,6,1),statement_end=date(2026,11,30),evidence_document_id=csvdoc.id))
                # These are explicitly unreviewed draft declarations, not trusted evidence.
                declarations={
                  "HOUSEHOLD":({"household_size":p["household"],"dependents_count":p["dependents"],"housing_status":p["housing"]},[]),
                  "EMPLOYMENT":({"employment_type":"SALARIED","employer_name":employer,"job_title":p["job"],"industry":p["industry"],"start_date":p["start"].isoformat(),"is_current":True,"income_basis":"NET","monthly_income_declared":str(amount),"currency":"VND"},["phiếu_lương.pdf"]),
                  "EXPENSES":({"answer":"HAS_ITEMS","items":[{"category":cat,"amount_vnd":str(value),"frequency":"MONTHLY","description":label} for cat,value,label in p["expenses"]]},["chi_phí.pdf"]),
                  "LIABILITIES":({"answer":"HAS_ITEMS" if p["debt_payment"] else "NONE","items":[{"liability_type":"INSTALLMENT","creditor_ref_last4":"0001","outstanding_balance_vnd":str(p["debt_balance"]),"monthly_payment_vnd":str(p["debt_payment"]),"due_day":15,"is_overdue":False}] if p["debt_payment"] else []},["nghĩa_vụ_nợ.pdf"]),
                  "SALARY_ACCOUNTS":({"accounts":[{"bank_name":"Synthetic Bank","bank_code":bank_code,"account_holder_name":name,"account_number_last4":account[-4:],"currency":"VND","statement_start":"2026-06-01","statement_end":"2026-11-30","evidence_document_id":str(csvdoc.id)}]},["sao_kê.csv","sao_kê.pdf"])
                }
                for section,(payload,files) in declarations.items():
                    normalized=validate_declaration_payload(section,payload)
                    if section=="SALARY_ACCOUNTS":
                        normalized["accounts"][0]["account_ref_id"]=str(uid(bank_code,"salary-account",i))
                    revision=m.CaseInputDeclarationRevision(id=uid(bank_code,section,i),case_id=case_id,customer_id=cid,section_code=section,revision_no=1,payload=normalized,payload_sha256=sha256_json(normalized),submitted_by="local100-fixture",source_channel="BACKEND")
                    db.add(revision);db.flush()
                    for filename in files:
                        d=sources[filename]
                        db.add(m.CaseInputDeclarationEvidenceLink(case_id=case_id,declaration_revision_id=revision.id,document_id=d.id,document_sha256=d.sha256,link_purpose="SUPPORTING_EVIDENCE"))
                preview(db,case,sources)
                db.commit();created+=1
                if created%10==0: print(f"Created {created}/100",flush=True)
            except Exception:
                db.rollback()
                for path in stored:path.unlink(missing_ok=True)
                raise
        print(json.dumps({"dataset":"SYNTHETIC_LOCAL100","created":created,"skipped_existing":skipped,"total":created+skipped,"bank_code":bank_code,"status":"PENDING_REAL_SCANNER_AND_MAKER_REVIEW"}))
    finally: db.close()

def main():
    from sqlalchemy.engine import make_url
    parser=argparse.ArgumentParser()
    parser.add_argument("--confirm-local-db",required=True,help="Exact PostgreSQL DB name; development only")
    args=parser.parse_args()
    url=make_url(settings.database_url)
    if settings.app_env.lower() not in {"development","test","testing"} or url.host not in {"localhost","127.0.0.1","::1"} or url.database!=args.confirm_local_db:
        parser.error("Requires loopback PostgreSQL, development/test APP_ENV, and exact DB name")
    with get_engine().connect() as conn:
        if conn.execute(text("SELECT current_database()")).scalar_one()!=args.confirm_local_db:
            parser.error("Connected database identity mismatch")
        latest=conn.execute(text("SELECT version FROM data_ai.flyway_schema_history WHERE success AND version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1")).scalar()
        if latest!="28":
            parser.error("Run Flyway V28 and encrypt_customer_names first")
        invalid=conn.execute(text("SELECT count(*) FROM pg_constraint WHERE conname IN ('ck_customer_name_ciphertext_v28','ck_salary_holder_ciphertext_v28') AND convalidated")).scalar_one()
        if invalid!=2:
            parser.error("Run python -m scripts.encrypt_customer_names first")
    seed("DEMO-LOCAL100")

if __name__=="__main__": main()
