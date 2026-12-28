"""Dedicated DATA_AI_SERVICE consumer: claims durable OCR commands, calls actual
existing OCR pipeline through scoped endpoints, emits checked result to relay.
Separate identity from orchestration worker; no Camunda credentials needed.
"""
import argparse, os, secrets, logging, time
from uuid import UUID
import httpx
from camunda.v32_worker import Worker, JobBlocked
from camunda.v31_worker import endpoint
from camunda.v31_contract import safe_value
LOG=logging.getLogger("data-ai-v32-extraction")
class ExtractionWorker(Worker):
    def __init__(self,client,*,data,definition,scope,token,kid,secret,issuer="spring-boot-backend",audience="data-ai"):
        self.client=client;self.data=endpoint(data);self.definition=definition;self.scope=scope
        self.data_token=token;self.kid=kid;self.secret=secret;self.issuer=issuer;self.audience=audience
        self.worker_id="v32-ocr-"+secrets.token_hex(12)
        if not all((definition,scope,token,kid,secret)) or not definition.isascii() or not definition.isdigit():raise ValueError("Bad configuration")
    def call(self,path,body,timeout=20):
        return self.signed("/api/v1/workflow/v32/extraction/"+path,body,self.scope,role="DATA_AI_SERVICE",timeout=timeout)
    def consume_once(self):
        result=self.call("claim",{"definition_key":self.definition,"worker_id":self.worker_id,"limit":1})
        events=result.get("events")
        if not isinstance(events,list) or len(events)>1:raise JobBlocked("V32_BAD_EXTRACTION_CLAIM")
        for row in events:
            try:
                event_id=str(UUID(row["event_id"]));case_id=safe_value("caseId",row["case_id"])
                if row["definition_key"]!=self.definition:raise ValueError()
                process_key=row["process_key"];attempt=row["attempt"];docs=row["document_ids"]
                if not isinstance(process_key,str) or not process_key.isascii() or not process_key.isdigit() or type(attempt) is not int or not 1<=attempt<=8 or not isinstance(docs,list) or not 1<=len(docs)<=1000:raise ValueError()
                docs=[str(UUID(d)) for d in docs]
                if len(set(docs))!=len(docs):raise ValueError()
            except (KeyError,ValueError,TypeError):raise JobBlocked("V32_BAD_EXTRACTION_CLAIM") from None
            base={"case_id":case_id,"process_key":process_key,"definition_key":self.definition,"attempt":attempt,"worker_id":self.worker_id}
            decision="COMPLETED"
            for doc in docs:
                try:
                    r=self.call(event_id+"/process",{**base,"document_id":doc},timeout=900)
                    if r.get("document_id")!=doc or r.get("status")!="PROCESSED":raise JobBlocked("V32_OCR_RESULT_INVALID")
                except JobBlocked as exc:
                    decision="INTEGRITY_FAILURE" if exc.code=="EVIDENCE_INTEGRITY_FAILURE" else "RETRY"
                    break
            self.call(event_id+"/finish",{**base,"decision":decision})

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument("--run",action="store_true");ap.add_argument("--check",action="store_true");args=ap.parse_args()
    if args.check:print("V32 OCR consumer: signed DATA_AI_SERVICE claim/process/finish; no remote calls");return 0
    if not args.run or os.getenv("V32_EXTRACTION_ENABLE")!="YES":ap.error("Enable only on isolated approved test environment")
    logging.basicConfig(level=logging.INFO)
    with httpx.Client(follow_redirects=False,trust_env=False) as client:
        try:w=ExtractionWorker(client,data=os.environ["DATA_AI_ORIGIN"],definition=os.environ["CAMUNDA_DEFINITION_KEY"],scope=os.environ["V32_RELAY_BANK_ID"],
            token=os.environ["INTERNAL_SERVICE_TOKEN"],kid=os.environ["V32_EXTRACTION_SIGNING_KID"],secret=os.environ["V32_EXTRACTION_SIGNING_SECRET"],
            issuer=os.getenv("SERVICE_ASSERTION_ISSUER","spring-boot-backend"),audience=os.getenv("SERVICE_ASSERTION_AUDIENCE","data-ai"))
        except (KeyError,ValueError):ap.error("Extraction worker configuration invalid")
        while True:
            try:w.consume_once()
            except JobBlocked:LOG.warning("Extraction command unavailable or uncertain; retry via lease recovery")
            time.sleep(2)
if __name__=="__main__":raise SystemExit(main())
