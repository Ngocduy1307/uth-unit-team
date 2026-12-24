"""Deterministic synthetic dossiers. ONLY for an isolated shared PostgreSQL test DB.
Run python -m scripts.seed_week9 --confirm-test-db --bank-code DEMO-WEEK9
No real PII, no fabricated CLEAN scan, no automatic Maker/Checker decision.
"""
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
        c.setFont(font_name(), 11)
        c.drawString(40, 805, "SYNTHETIC / DEMO — KHÔNG CÓ GIÁ TRỊ PHÁP LÝ")
        for no, line in enumerate(lines):
            c.drawString(40, 780-no*23, line)
        c.showPage()
    c.save()
    return buf.getvalue()

def rasterize_payroll(content, mode):
    import pymupdf as fitz
    from PIL import Image, ImageFilter
    doc = fitz.open(stream=content, filetype="pdf")
    output = fitz.open()
    for j,page in enumerate(doc):
        if mode=="mixed" and j%2==0:
            output.insert_pdf(doc,from_page=j,to_page=j)
            continue
        pix=page.get_pixmap(matrix=fitz.Matrix(2,2),alpha=False)
        img=Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
        if mode=="blur":
            img=img.filter(ImageFilter.GaussianBlur(1.8))
        buf=io.BytesIO();img.save(buf,format="PNG")
        p=output.new_page(width=page.rect.width,height=page.rect.height)
        p.insert_image(p.rect,stream=buf.getvalue())
    return output.tobytes(garbage=4,deflate=True,no_new_id=True)

def fixture(i, bank):
    name = f"Khách Hàng Giả Lập {i:03d}"
    employer = f"Công ty Giả Lập {(i-1)%10+1:02d}"
    amount = 12000000 + i*175000
    account = f"000000{i:06d}"
    case_class = "FULL_SUPPORTED" if i <= 50 else "MATERIAL_UNRESOLVED"
    # Six pages of payroll; latter half includes realistic discrepancies.
    pages, rows, truth = [], [], []
    for month in range(6, 12):
        end = calendar.monthrange(2026, month)[1]
        pay_day = date(2026, month, 25)
        net = amount + (100000 if i%5==0 and month==11 else 0)
        bank_amount = net + (500000 if i>50 and month==10 else 0)
        period_start, period_end = date(2026, month, 1), date(2026,month,end)
        pages.append(["PHIẾU LƯƠNG / BẢNG LƯƠNG / PAYSLIP",
                      f"Họ và tên: {name}", f"Công ty: {employer}",
                      f"Mã nhân viên: DEMO-{i:03d}", f"Gross salary: {net+1500000:,}",
                      f"Net salary: {net:,}", f"Period start: {period_start:%d/%m/%Y}",
                      f"Period end: {period_end:%d/%m/%Y}", f"Payment date: {pay_day:%d/%m/%Y}",
                      "Currency: VND"])
        rows.append([pay_day.isoformat(), f"Lương tháng {month} DEMO", bank_amount, 0])
        truth.append({"period":f"2026-{month:02d}","payroll_net":str(net),"credit":str(bank_amount),
                      "payroll_page":month-5,"csv_row":len(rows)+1,"expected_exact_match":net==bank_amount})
        # 49 rows/month: 6 categories, 43 debit rows. Exact 300 total.
        for j, (desc, credit) in enumerate([
                ("Thưởng tháng 13", 900000), ("Hoàn ứng công tác phí", 180000),
                ("Tự chuyển khoản nội bộ", 200000), ("Giải ngân khoản vay", 500000),
                ("Hoàn tiền", 50000), ("Giao dịch chưa rõ", 12000)]):
            rows.append([date(2026,month,2+j).strftime("%d/%m/%Y"),desc,credit,0])
        for j in range(43):
            rows.append([date(2026,month,1+j%24).isoformat(),f"Chi tiêu DEMO {j:02d}",0,10000+j*3000])
    assert len(rows)==300
    output = io.StringIO(newline="")
    w = csv.writer(output); w.writerow(["date","description","credit","debit"]); w.writerows(rows)
    credits, debits = sum(r[2] for r in rows),sum(r[3] for r in rows)
    opening = 1_000_000
    statements = [
        ["SAO KÊ / BANK STATEMENT / TRANSACTION HISTORY", f"Chủ tài khoản: {name}",
         f"Số tài khoản: {account}", f"Ngân hàng: {bank}", "Chi nhánh: DEMO",
         "Kỳ sao kê: 01/06/2026 - 30/11/2026", "Từ ngày: 01/06/2026", "Đến ngày: 30/11/2026",
         f"Số dư đầu kỳ: {opening:,}", f"Số dư cuối kỳ: {opening+credits-debits:,}", "Currency: VND"],
        ["SAO KÊ / BANK STATEMENT", f"Tổng ghi có: {credits:,}", f"Tổng ghi nợ: {debits:,}",
         "Số dòng giao dịch: 300", "Chi tiết giao dịch được cung cấp trong CSV đi kèm."]]
    budget = [["APPLICANT BUDGET / KÊ KHAI CHI PHÍ", f"Họ và tên: {name}",
               "Tiền nhà: 2,500,000 VND", "Sinh hoạt: 3,000,000 VND", "Chi phí khác: 1,000,000 VND"]]
    debt = [["LOAN AGREEMENT / HỢP ĐỒNG TÍN DỤNG", f"Họ và tên: {name}",
             "Dư nợ: 6,000,000 VND", "Trả nợ hàng tháng: 1,000,000 VND",
             "Kỳ hạn đề xuất: 12 tháng", "Lịch trả nợ đề xuất phải do Financial Engine cung cấp."]]
    docs = {"phiếu_lương.pdf":pdf(pages), "sao_kê.pdf":pdf(statements),
            "sao_kê.csv":output.getvalue().encode("utf-8-sig"),
            "chi_phí.pdf":pdf(budget), "nghĩa_vụ_nợ.pdf":pdf(debt)}
    if i>50:
        # Keep the source pages; include independent hard-format fixtures for KAN-468/469.
        if i%4==0: docs["phiếu_lương.pdf"]=rasterize_payroll(docs["phiếu_lương.pdf"],"scan")
        elif i%4==1: docs["phiếu_lương.pdf"]=rasterize_payroll(docs["phiếu_lương.pdf"],"blur")
        elif i%4==2: docs["phiếu_lương.pdf"]=rasterize_payroll(docs["phiếu_lương.pdf"],"mixed")
    return name,employer,amount,account,docs,truth,case_class

def seed(bank_code):
    keyring()
    db = get_session_factory()()
    created=skipped=0
    try:
        # Serialize same dataset seed across operators.
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:tag))"),{"tag":f"week9:{bank_code}"})
        bank = db.query(m.BankOrganization).filter_by(bank_code=bank_code).first()
        if bank is None:
            bank = m.BankOrganization(id=uid(bank_code,"bank",0),bank_code=bank_code,bank_name="Synthetic Week 9 Test Bank")
            db.add(bank);db.flush()
        if bank.id != uid(bank_code,"bank",0):
            raise RuntimeError("Refusing to seed an existing non-fixture bank")
        db.commit()
        for i in range(1,101):
            stored=[]
            try:
                db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:tag))"),{"tag":f"week9:{bank_code}"})
                cid, case_id = uid(bank_code,"customer",i),uid(bank_code,"case",i)
                if db.query(m.Case).filter_by(id=case_id).first():
                    if not db.query(m.LoanApplication).filter_by(case_id=case_id,customer_id=cid).first() or db.query(m.Document).filter_by(case_id=case_id).count()!=5:
                        raise RuntimeError("Partial or modified fixture; investigate rather than overwrite")
                    skipped+=1;db.rollback();continue
                name, employer, amount, account, docs, truth, cls=fixture(i,bank_code)
                db.add(m.CustomerProfile(id=cid,bank_id=bank.id,customer_code=f"{bank_code}-CUS-{i:03d}",full_name=name,
                    date_of_birth=date(1990+i%12,1+i%12,1+i%27),phone=f"000{i:07d}",email=f"week9-{i:03d}@example.invalid",
                    identity_type="CCCD",identity_last4=account[-4:]))
                db.flush()
                db.add(m.CustomerAddress(customer_id=cid,address_type="RESIDENTIAL",province_name="TP. Hồ Chí Minh",ward_name="Phường giả lập",street_address=f"Địa chỉ thử nghiệm {i}",is_primary=True))
                db.add(m.CustomerEmployment(customer_id=cid,employment_type="SALARIED",employer_name=employer,job_title="Nhân viên giả lập",
                    start_date=date(2022,1,1),monthly_income_declared=Decimal(amount),income_basis="NET",income_currency="VND"))
                case=m.Case(id=case_id,external_case_id=f"{bank_code}-CASE-{i:03d}",bank_id=bank_code,bank_organization_id=bank.id,
                            customer_id=cid,analysis_date=ANALYSIS_DATE,status="SUBMITTED")
                db.add(case);db.flush()
                db.add(m.LoanApplication(id=uid(bank_code,"loan",i),case_id=case_id,customer_id=cid,
                    product_code="PERSONAL_UNSECURED",requested_amount=Decimal(30000000+i*100000),requested_term_months=12,loan_purpose="Kiểm thử tổng hợp"))
                db.add(m.ApplicantSubmission(case_id=case_id,applicant_ref=f"{bank_code}-CUS-{i:03d}",form_version="1.1",
                    form_data={"full_name":name,"phone":f"000{i:07d}","email":f"week9-{i:03d}@example.invalid",
                               "date_of_birth":date(1990+i%12,1+i%12,1+i%27).isoformat(),"residency_declaration":True,
                               "province_name":"TP. Hồ Chí Minh","ward_name":"Phường giả lập","street_address":f"Địa chỉ thử nghiệm {i}",
                               "employment_type":"SALARIED","employer_name":employer,"job_title":"Nhân viên giả lập","monthly_income_declared":str(amount),"income_basis":"NET",
                               "salary_paid_to_bank":True,"requested_amount":str(30000000+i*100000),"requested_term_months":12,
                               "loan_purpose":"Kiểm thử tổng hợp","consent":False,"synthetic":True},consent_reference="SYNTHETIC-NOT-LEGAL-CONSENT",submitted_by="week9-fixture"))
                db.flush()
                sources={}
                for filename,content in docs.items():
                    doc=service.save_upload(db,case,filename,content,actor_id="week9-fixture",commit=False)
                    stored.append(Path(doc.stored_path));sources[filename]=doc
                csvdoc=sources["sao_kê.csv"]
                db.add(m.CustomerHouseholdProfile(case_id=case_id,customer_id=cid,household_size=2,dependents_count=1,housing_status="RENTED"))
                db.add(m.CustomerExpenseDeclaration(case_id=case_id,expense_category="LIVING",amount_vnd=Decimal("6500000")))
                db.add(m.CustomerLiabilityDeclaration(case_id=case_id,liability_type="INSTALLMENT",outstanding_balance_vnd=Decimal("6000000"),monthly_payment_vnd=Decimal("1000000"),account_ref_last4="0001",due_day=15,is_overdue=False))
                db.add(m.CustomerSalaryAccount(case_id=case_id,bank_name="Synthetic Bank",bank_code=bank_code,account_holder_name=name,account_number_last4=account[-4:],statement_start=date(2026,6,1),statement_end=date(2026,11,30),evidence_document_id=csvdoc.id))
                # These are explicitly unreviewed draft declarations, not trusted evidence.
                declarations={
                  "HOUSEHOLD":({"household_size":2,"dependents_count":1,"housing_status":"RENTED"},[]),
                  "EMPLOYMENT":({"employment_type":"SALARIED","employer_name":employer,"start_date":"2022-01-01","is_current":True,"income_basis":"NET","monthly_income_declared":str(amount),"currency":"VND"},["phiếu_lương.pdf"]),
                  "EXPENSES":({"answer":"HAS_ITEMS","items":[{"category":"LIVING","amount_vnd":"6500000","frequency":"MONTHLY"}]},["chi_phí.pdf"]),
                  "LIABILITIES":({"answer":"HAS_ITEMS","items":[{"liability_type":"INSTALLMENT","creditor_ref_last4":"0001","outstanding_balance_vnd":"6000000","monthly_payment_vnd":"1000000","due_day":15,"is_overdue":False}]},["nghĩa_vụ_nợ.pdf"]),
                  "SALARY_ACCOUNTS":({"accounts":[{"bank_name":"Synthetic Bank","bank_code":bank_code,"account_holder_name":name,"account_number_last4":account[-4:],"currency":"VND","statement_start":"2026-06-01","statement_end":"2026-11-30","evidence_document_id":str(csvdoc.id)}]},["sao_kê.csv","sao_kê.pdf"])
                }
                for section,(payload,files) in declarations.items():
                    normalized=validate_declaration_payload(section,payload)
                    if section=="SALARY_ACCOUNTS":
                        normalized["accounts"][0]["account_ref_id"]=str(uid(bank_code,"salary-account",i))
                    revision=m.CaseInputDeclarationRevision(id=uid(bank_code,section,i),case_id=case_id,customer_id=cid,section_code=section,revision_no=1,payload=normalized,payload_sha256=sha256_json(normalized),submitted_by="week9-fixture",source_channel="BACKEND")
                    db.add(revision);db.flush()
                    for filename in files:
                        d=sources[filename]
                        db.add(m.CaseInputDeclarationEvidenceLink(case_id=case_id,declaration_revision_id=revision.id,document_id=d.id,document_sha256=d.sha256,link_purpose="SUPPORTING_EVIDENCE"))
                db.commit();created+=1
            except Exception:
                db.rollback()
                for path in stored:path.unlink(missing_ok=True)
                raise
        print(json.dumps({"dataset":"SYNTHETIC_WEEK9","created":created,"skipped_existing":skipped,"total":created+skipped,"bank_code":bank_code,"status":"PENDING_REAL_SCANNER_AND_MAKER_REVIEW"}))
    finally: db.close()

def generate(root, bank):
    root.mkdir(parents=True,exist_ok=True)
    index=[]
    for i in range(1,101):
        _,_,_,_,docs,truth,cls=fixture(i,bank)
        case=root/f"CASE-{i:03d}";case.mkdir(exist_ok=True)
        for filename, content in docs.items():
            (case/filename).write_bytes(content)
        index.append({"case_id":str(uid(bank,"case",i)),"external_case_id":f"{bank}-CASE-{i:03d}","case_class":cls,"benchmark":i<=50,"pages":10,"csv_rows":300,"expected_links":truth})
    (root/"fixture_truth.json").write_text(json.dumps(index,ensure_ascii=False,indent=2),encoding="utf-8")
    print(f"Generated {len(index)} synthetic dossiers (not independent gold labels)")

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--confirm-test-db",action="store_true")
    p.add_argument("--bank-code",default="DEMO-WEEK9")
    p.add_argument("--generate-only",type=Path)
    args=p.parse_args()
    if not args.bank_code.startswith("DEMO-"):
        p.error("Only explicit DEMO-* bank codes are supported")
    if args.generate_only:
        generate(args.generate_only,args.bank_code);return
    from sqlalchemy.engine import make_url
    dbname=make_url(settings.database_url).database or ""
    if not args.confirm_test_db or settings.app_env.lower() not in {"development","test","testing"} or not dbname.lower().endswith(("_test","_staging","_demo")):
        p.error("Requires --confirm-test-db, development/test APP_ENV and DB name ending _test/_staging/_demo; never production")
    seed(args.bank_code)

if __name__=="__main__":main()
