"""In-process signed HTTP smoke: run only against local seeded dev database.
Uses ephemeral credentials in this process, doesn't modify service config or .env.
"""
import argparse, json, secrets
from sqlalchemy.engine import make_url
from fastapi.testclient import TestClient
from app.main import app
from app.config import settings
from app.security import create_service_assertion

def main():
    p=argparse.ArgumentParser();p.add_argument("--confirm-local-db",required=True);args=p.parse_args()
    url=make_url(settings.database_url)
    if url.host not in {"localhost","127.0.0.1","::1"} or url.database!=args.confirm_local_db or settings.app_env not in {"development","test"}:
        p.error("Must be a local development/test DB with matching name")
    settings.internal_service_token=secrets.token_hex(32)
    key=secrets.token_hex(32)
    settings.service_assertion_keys=json.dumps({"local-smoke":key})
    with TestClient(app) as client:
        def get(path,bank="DEMO-LOCAL100",roles="MAKER",query=""):
            actor="local100-test"
            h={"X-Actor-Id":actor,"X-Actor-Roles":roles,"X-Bank-Id":bank,"X-Internal-Service-Token":settings.internal_service_token,
               "X-Service-Assertion":create_service_assertion(key_id="local-smoke",secret=key,method="GET",path=path,query=query,nonce=secrets.token_hex(16),actor_id=actor,actor_roles=roles,bank_id=bank,
                 issuer=settings.service_assertion_issuer,audience=settings.service_assertion_audience)}
            return client.get(path+("?" + query if query else ""),headers=h)
        r=get("/api/v1/case-summaries",query="limit=100&offset=0")
        print("List:",r.status_code,r.json().get("total"))
        assert r.status_code==200 and r.json()["total"]==100
        assert len(r.json()["items"])==100
        item=r.json()["items"][0];path="/api/v1/cases/"+item["id"]+"/detail"
        r=get(path);print("Detail:",r.status_code)
        assert r.status_code==200
        d=r.json()
        assert d["case"]["customer_id"]==d["customer"]["id"]==d["application"]["customer_id"]
        assert d["case"]["id"]==d["application"]["case_id"]
        assert isinstance(d["case"]["requested_amount"],str)
        assert len(d["declarations"])==5 and d["counts"]["transactions"]==300 and len(d["income_ledger"])==6
        assert all("stored_path" not in doc for doc in d["documents"])
        assert d["synthetic_demo"] and all(row["accepted_amount"] is None for row in d["income_ledger"])
        tx_path=path.replace("/detail","/transaction-details")
        tr=get(tx_path,query="limit=500&offset=0")
        assert tr.status_code==200 and tr.json()["total"]==300
        assert len(tr.json()["items"])==300 and all(isinstance(x["amount_vnd"],str) and not x["is_income_eligible"] for x in tr.json()["items"])
        docs=get(path.replace("/detail","/documents"))
        assert docs.status_code==200 and len(docs.json())==5
        assert all(not {"stored_path","storage_object_key","encryption_key_reference"}.intersection(doc) for doc in docs.json())
        legacy_tx=get(path.replace("/detail","/transactions"))
        assert legacy_tx.status_code==200 and len(legacy_tx.json())==300
        assert all(isinstance(row["amount_vnd"],str) for row in legacy_tx.json())
        assert get(tx_path,bank="OTHER-BANK").status_code==404
        assert get(path,bank="OTHER-BANK").status_code==404
        assert get(path,roles="CUSTOMER").status_code==403
        assert get("/api/v1/case-summaries",bank="OTHER-BANK").json()["total"]==0
        assert client.get(path).status_code==401
        print("PASS: signed staff list/detail, precision, FK, preview, cross-bank isolation, denied customer and unauthenticated")
if __name__=="__main__":main()
