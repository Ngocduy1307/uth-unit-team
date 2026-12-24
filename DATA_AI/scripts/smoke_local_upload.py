"""Creates one separate synthetic API intake test case, only in isolated *_test DB.
Do not run on the user's local100 dataset or any production data.
"""
import secrets, json, hashlib
from uuid import uuid4
from sqlalchemy.engine import make_url
from app.database import get_session_factory
from app import models as m
from app.main import app
from app.config import settings
from app.security import create_service_assertion
from fastapi.testclient import TestClient
from scripts.seed_local_demo import fixture
def main():
    url=make_url(settings.database_url)
    assert settings.app_env=="test" and url.host in {"localhost","127.0.0.1","::1"} and url.database.endswith("_test")
    bank="DEMO-UPLOAD-E2E"
    with get_session_factory()() as db:
        if not db.query(m.BankOrganization).filter_by(bank_code=bank).first():
            db.add(m.BankOrganization(bank_code=bank,bank_name="Synthetic API smoke bank"));db.commit()
    settings.internal_service_token=secrets.token_hex(32);key=secrets.token_hex(32)
    settings.service_assertion_keys=json.dumps({"test":key})
    suffix=uuid4().hex[:8]
    with TestClient(app) as client:
        def call(method,path,idem=None,tamper=False,**kwargs):
            request=client.build_request(method,path,**kwargs)
            actor="local-upload-smoke";roles="BANK_ADMIN"
            if idem: request.headers["Idempotency-Key"]=idem
            request.headers.update({"X-Internal-Service-Token":settings.internal_service_token,"X-Actor-Id":actor,"X-Actor-Roles":roles,"X-Bank-Id":bank,
                "X-Service-Assertion":create_service_assertion(key_id="test",secret=key,method=method,path=path,body=request.read()+(b"x" if tamper else b""),nonce=secrets.token_hex(16),actor_id=actor,actor_roles=roles,bank_id=bank,idempotency_key=idem,
                    issuer=settings.service_assertion_issuer,audience=settings.service_assertion_audience)})
            return client.send(request)
        r=call("POST","/api/v1/customers",json={"customer_code":"DEMO-API-"+suffix,"full_name":"Nguyễn Minh Anh","phone":"0000000000","email":"api@example.invalid","date_of_birth":"1998-06-12",
           "address":{"province_name":"TP. Hồ Chí Minh","ward_name":"Phường mô phỏng","street_address":"Đường Demo"},
           "employment":{"employment_type":"SALARIED","employer_name":"DEMO Company","job_title":"Nhân viên","monthly_income_declared":"18000000","income_basis":"NET"}})
        assert r.status_code==201,r.text
        cid=r.json()["id"]
        r=call("POST",f"/api/v1/customers/{cid}/applications",json={"external_case_id":"DEMO-API-"+suffix,"bank_id":bank,"requested_amount":"35000000","requested_term_months":12,
           "loan_purpose":"Thử nghiệm","product_code":"PERSONAL_UNSECURED","form_version":"1.1","form_data":{"residency_declaration":True,"salary_paid_to_bank":True,"consent":True},"consent_reference":"SIMULATION-NOT-LEGAL-CONSENT"})
        assert r.status_code==201,r.text
        case=r.json()["case_id"]; path=f"/api/v1/cases/{case}/documents"
        docs=fixture(1,"DEMO-LOCAL100")[4]
        content=docs["phiếu_lương.pdf"]
        r=call("POST",path,files={"file":("demo.pdf",content,"application/pdf")})
        assert r.status_code==201,r.text
        assert r.json()["sha256"]==hashlib.sha256(content).hexdigest()
        r=call("POST",path,files={"file":("tamper.pdf",docs["sao_kê.pdf"],"application/pdf")},tamper=True)
        assert r.status_code==401,r.text
        r=call("POST",path,idem="upload-"+suffix,files={"file":("statement.pdf",docs["sao_kê.pdf"],"application/pdf")})
        assert r.status_code==201,r.text
        r=call("GET",f"/api/v1/cases/{case}/detail")
        assert r.status_code==200,r.text
        d=r.json()
        assert d["case"]["customer_id"]==cid and d["customer"]["full_name"]=="Nguyễn Minh Anh" and d["application"]["case_id"]==case and d["counts"]["documents"]==2
        assert all(x["malware_scan_status"]=="NOT_SCANNED" for x in d["documents"])
        print("PASS signed customer -> application -> multipart upload (with/without key), tamper rejected -> staff detail and SHA256")
if __name__=="__main__": main()
