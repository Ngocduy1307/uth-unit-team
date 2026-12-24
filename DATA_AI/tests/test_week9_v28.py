import pytest
from uuid import uuid4
from cryptography.fernet import Fernet
from app import pii
from app.config import settings
from app.ai_explanation import EngineOutput, bind_output, render_explanation
from app.workflow_integration import sha256_json
from scripts.seed_week9 import fixture
from app.ocr import extract_words
from app.document_intelligence import extract_labeled_fields
import fitz
import csv,io

def test_name_encryption_and_wrong_key(monkeypatch):
    monkeypatch.setattr(settings,"customer_name_keys",Fernet.generate_key().decode())
    encrypted=pii.encrypt_name("Phạm Demo")
    assert "Phạm" not in encrypted and encrypted!=pii.encrypt_name("Phạm Demo")
    assert pii.decrypt_name(encrypted)=="Phạm Demo"
    assert pii.ApplicantFormJSON().process_result_value(pii.ApplicantFormJSON().process_bind_param({"full_name":"Phạm Demo"},None),None)["full_name"]=="Phạm Demo"
    monkeypatch.setattr(settings,"customer_name_keys",Fernet.generate_key().decode())
    with pytest.raises(RuntimeError):pii.decrypt_name(encrypted)
    with pytest.raises(RuntimeError):pii.decrypt_name("legacy name")

def test_synthetic_dossier_dimensions_and_anchors(tmp_path):
    name,_,_,_,docs,truth,_=fixture(1,"DEMO-WEEK9")
    assert len(docs)==5
    assert sum(len(fitz.open(stream=b,filetype="pdf")) for n,b in docs.items() if n.endswith(".pdf"))==10
    assert len(list(csv.DictReader(io.StringIO(docs["sao_kê.csv"].decode("utf-8-sig")))))==300
    p=tmp_path/"payroll.pdf";p.write_bytes(docs["phiếu_lương.pdf"])
    words,pages=extract_words(p)
    fields=extract_labeled_fields(words)
    assert pages==6 and any(f["field_name"]=="net_salary" and f["bbox"] and f["page_number"] for f in fields)
    assert all(x["expected_exact_match"] for x in truth)

def make_output():
    doc=str(uuid4())
    bridge=[{"month":f"2026-{m:02d}","observed_vnd":"100","excluded_vnd":"0","eligible_vnd":"100","document_ids":[doc]} for m in range(6,12)]
    months=[{"month":f"2027-{m:02d}","eligible_income_vnd":"100","living_expenses_vnd":"40","existing_debt_vnd":"10",
             "proposed_payment_vnd":"20","residual_vnd":"30","debt_service_ratio":"0.3","policy_indicator":"MET","document_ids":[doc]} for m in range(1,7)]
    refs={k:k+"-ref" for k in ("BASELINE","STRESS_1","STRESS_2")}
    out=EngineOutput(schema_version="ENGINE_OUTPUT_V1",income_bridge=bridge,liability_gap_codes=[],limitation_codes=[],
                     scenarios={k:{"reference":ref,"months":months} for k,ref in refs.items()})
    bundle={"readiness":{"window_months":[r["month"] for r in bridge]},"evidence_documents":[{"document_id":doc}]}
    return out,bundle,refs

def test_explanation_exact_origin_hash_and_cross_case():
    out,bundle,refs=make_output()
    data=out.model_dump(mode="json");digest=sha256_json(data)
    assert bind_output(out,bundle,6,refs,digest)==data
    assert render_explanation(data,digest)["credit_decision_made"] is False
    with pytest.raises(ValueError):bind_output(out,{**bundle,"evidence_documents":[]},6,refs,digest)
    with pytest.raises(ValueError):render_explanation(data,"0"*64)
    modified=out.model_dump(mode="json");modified["scenarios"]["STRESS_1"]["months"][0]["proposed_payment_vnd"]="21"
    with pytest.raises(ValueError):EngineOutput.model_validate(modified)

def test_missing_income_cannot_produce_favorable_result():
    out,_,_=make_output()
    data=out.model_dump(mode="json")
    data["scenarios"]["BASELINE"]["months"][0]["eligible_income_vnd"]=None
    with pytest.raises(ValueError):EngineOutput.model_validate(data)
