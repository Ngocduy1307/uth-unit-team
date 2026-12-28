"""Camunda 8.9 worker + dedicated message relay. Offline --check by default is safe."""
from __future__ import annotations
import argparse, logging, os, secrets, time
from dataclasses import dataclass
import httpx
from app.security import create_service_assertion
from camunda import v32_contract as c, v31_contract as old
from camunda.v31_worker import Worker as Rest, JobBlocked, Job as OldJob
LOG=logging.getLogger("camunda-v32")

@dataclass(frozen=True)
class Job(OldJob):
    correlation_key:str
    @property
    def op(self):return c.operation_key(self.process_key,self.job_key,self.job_type)
    def envelope(self,phase,outputs=None,error_code=None):
        return {"contract":c.CONTRACT,"case_id":self.case_id,"process_id":c.PROCESS_ID,
          "process_key":self.process_key,"definition_key":self.definition_key,"job_key":self.job_key,"correlation_key":self.correlation_key,
          "job_type":self.job_type,"element_id":self.element,"operation_key":self.op,
          "phase":phase,"inputs":self.variables,"outputs":outputs or {},"error_code":error_code}

def parse_job(raw,kind,definition,tenant):
    spec=c.JOBS[kind]
    try:
        if raw.get("type")!=kind or raw.get("processDefinitionId")!=c.PROCESS_ID or str(raw.get("processDefinitionKey"))!=definition or raw.get("tenantId")!=tenant or raw.get("elementId")!=spec.element or raw.get("kind","BPMN_ELEMENT")!="BPMN_ELEMENT":raise ValueError()
        keys=[str(raw[k]) for k in ("jobKey","processInstanceKey","processDefinitionKey")]
        if not all(k.isascii() and k.isdigit() and 1<=len(k)<=20 for k in keys):raise ValueError()
        v=raw["variables"];retries=raw["retries"]
        if type(retries) is not int or retries<=0:raise ValueError()
        return Job(*keys,spec.element,kind,c.safe_value("caseId",v["caseId"]),c.safe_value("bankId",v["bankId"]),retries,c.checked_inputs(spec,v),c.safe_value("workflowCorrelationKey",v["workflowCorrelationKey"]))
    except (ValueError,TypeError,KeyError,AttributeError):raise JobBlocked("V32_JOB_CONTEXT_INVALID") from None

class Worker(Rest):
    def http(self,origin,path,body,headers,timeout=20):
        # Keep V31 transport behavior while translating only trusted DATA
        # domain failures, never arbitrary remote response messages.
        try:r=self.client.post(origin+path,content=body,headers=headers,timeout=timeout)
        except httpx.HTTPError:raise JobBlocked("DEPENDENCY_UNAVAILABLE",retry=True) from None
        if r.status_code>=500 or r.status_code==429:raise JobBlocked("DEPENDENCY_UNAVAILABLE",retry=True)
        if len(r.content)>1024*1024:raise JobBlocked("DEPENDENCY_RESPONSE_TOO_LARGE")
        if not 200<=r.status_code<300:
            detail=None
            try:detail=r.json().get("detail")
            except (ValueError,AttributeError):pass
            if origin==self.data and path.startswith("/api/v1/workflow/v32/"):
                if detail in ("STALE_VERSION","EVIDENCE_INTEGRITY_FAILURE"):raise JobBlocked(detail,bpmn=True)
                if detail in ("V32_SCHEDULE_STALE","V32_INPUT_BUNDLE_STALE","V32_RECEIPT_SCHEDULE_MISMATCH","V32_CALC_RECEIPT_STALE"):
                    raise JobBlocked("CALC_INPUT_REJECTED",bpmn=True)
            raise JobBlocked("DEPENDENCY_REJECTED")
        if not r.content:return {}
        try:
            obj=r.json()
            if not isinstance(obj,dict):raise ValueError()
            return obj
        except ValueError:raise JobBlocked("INVALID_DEPENDENCY_RESPONSE") from None
    def signed(self,path,body,scope,role="WORKFLOW_ORCHESTRATOR",timeout=20):
        actor="camunda-v32-worker" if role=="WORKFLOW_ORCHESTRATOR" else "data-ai-v32-extractor"
        body=self.encode(body)
        assertion=create_service_assertion(key_id=self.kid,secret=self.secret,method="POST",path=path,body=body,
            nonce=secrets.token_hex(20),actor_id=actor,actor_roles=role,bank_id=scope,issuer=self.issuer,audience=self.audience)
        return self.http(self.data,path,body,{"Content-Type":"application/json","X-Internal-Service-Token":self.data_token,
            "X-Service-Assertion":assertion,"X-Actor-Id":actor,"X-Actor-Roles":role,"X-Bank-Id":scope},timeout)
    def projection(self,j,phase,outputs=None,error_code=None):
        obj=self.signed("/api/v1/workflow/v32/job",j.envelope(phase,outputs,error_code),j.scope)
        if obj.get("contract")!=c.CONTRACT or obj.get("operation_key")!=j.op:raise JobBlocked("V32_PROJECTION_CORRELATION_MISMATCH")
        return obj
    def execute(self,j):
        spec=c.JOBS[j.job_type]
        if spec.deferred:raise JobBlocked("V33_RELEASE_REQUIRED")
        auth=self.projection(j,"authorize")
        if auth.get("authorized") is not True:raise JobBlocked("V32_AUTHORIZATION_REQUIRED")
        if spec.owner=="DATA":out=self.projection(j,"project").get("variables")
        else:
            if not self.bridge:raise JobBlocked("V32_BACKEND_BRIDGE_NOT_CONFIGURED")
            body=j.envelope("authorize");body["scope"]=j.scope
            r=self.http(self.bridge,"/api/v1/camunda/v32/execute",self.encode(body),{"Content-Type":"application/json",
                "Authorization":"Bearer "+self.bridge_token,"Idempotency-Key":j.op},timeout=35)
            if r.get("contract")!=c.CONTRACT or r.get("operation_key")!=j.op:raise JobBlocked("V32_BRIDGE_CORRELATION_MISMATCH")
            if r.get("status")=="BPMN_ERROR":
                error=r.get("error_code")
                if not isinstance(error,str) or error not in c.ERROR_BY_JOB.get(j.job_type,set()):raise JobBlocked("V32_UNEXPECTED_BPMN_ERROR")
                raise JobBlocked(error,bpmn=True)
            if r.get("status")!="COMPLETED":raise JobBlocked("V32_BRIDGE_NOT_COMPLETED",retry=r.get("status")=="RETRY")
            try:
                # Deadline is generated by DATA only, never accepted from bridge.
                if j.job_type=="domain.export.analysisPackage":candidate=old.checked_outputs(old.JOBS[j.job_type],r.get("variables"))
                else:candidate=c.checked_outputs(spec,r.get("variables"))
            except (KeyError,TypeError,ValueError):raise JobBlocked("V32_BRIDGE_OUTPUT_INVALID") from None
            out=self.projection(j,"verify",candidate).get("variables")
        try:return c.checked_outputs(spec,out)
        except (ValueError,KeyError,TypeError):raise JobBlocked("V32_DOMAIN_OUTPUT_INVALID") from None
    def run_job(self,raw,kind):
        try:j=parse_job(raw,kind,self.definition,self.tenant)
        except JobBlocked:
            LOG.warning("V32 activation context rejected; no effect; lease will expire");return
        try: out=self.execute(j)
        except JobBlocked as e:
            try:
                if e.bpmn and e.code in c.ERROR_BY_JOB.get(kind,set()):
                    # A BPMN boundary is entered only after the error receipt is committed.
                    receipt=self.projection(j,"failure",error_code=e.code)
                    if not receipt.get("failure_ref"):raise JobBlocked("V32_FAILURE_NOT_DURABLE")
                    self.camunda("/v2/jobs/"+j.job_key+"/error",{"errorCode":e.code,"errorMessage":e.code})
                else:
                    retries=max(0,j.retries-1) if e.retry else 0
                    backoff=min(120000,5000*2**min(4,max(0,3-j.retries))) if retries else 0
                    self.camunda("/v2/jobs/"+j.job_key+"/failure",{"retries":retries,"errorMessage":e.code,"retryBackOff":backoff})
            except JobBlocked:LOG.warning("V32 failure acknowledgement uncertain; reconcile after lease")
            return
        try:self.camunda("/v2/jobs/"+j.job_key+"/completion",{"variables":out})
        except JobBlocked:LOG.warning("V32 completion uncertain; stable operation receipt supports replay")
    def poll_once(self,kind):
        result=self.camunda("/v2/jobs/activation",{"type":kind,"worker":"data-ai-v32","timeout":180000,"maxJobsToActivate":1,
            "requestTimeout":500,"fetchVariable":["caseId","bankId","workflowCorrelationKey",*c.JOBS[kind].inputs],"tenantIds":[self.tenant]},timeout=5)
        jobs=result.get("jobs",[])
        if not isinstance(jobs,list) or len(jobs)>1:raise JobBlocked("V32_INVALID_ACTIVATION_RESPONSE")
        for raw in jobs:self.run_job(raw,kind)
    def relay_once(self,scope,worker_id):
        result=self.signed("/api/v1/workflow/v32/messages/claim",{"definition_key":self.definition,"worker_id":worker_id,"limit":1},scope)
        events=result.get("events")
        if not isinstance(events,list) or len(events)>1:raise JobBlocked("V32_INVALID_CLAIM_RESPONSE")
        for event in events:
            try:
                from uuid import UUID
                eid=str(UUID(event["event_id"]));attempt=event["attempt"]
                msg=event["message"]
                if set(msg)!={"name","correlationKey","messageId","timeToLive","variables"} or msg["messageId"]!=eid or msg["variables"]!={} or msg["timeToLive"]!=3600000 or type(attempt) is not int or not 1<=attempt<=8:raise ValueError()
                if msg["name"] not in {"Msg_ExtractionResult_V32","Msg_IncidentResolved_V32","Msg_EvidenceResubmitted_V32","Msg_EvidenceChanged_V32","Msg_PolicyOrScheduleChanged_V32","Msg_MakerCaseSubmitted_V32"}:raise ValueError()
                old.safe_value("opaque",msg["correlationKey"])
            except (ValueError,KeyError,TypeError):raise JobBlocked("V32_INVALID_MESSAGE_PLAN") from None
            decision="DELIVERED"
            try:self.camunda("/v2/messages/publication",{**msg,"tenantId":self.tenant})
            except JobBlocked:decision="RETRY" # broker duplicate/conflict is reconciled, not false success
            self.signed("/api/v1/workflow/v32/messages/"+eid+"/ack",{"worker_id":worker_id,"attempt":attempt,"decision":decision},scope)

def from_env(client):
    return Worker(client,cluster=os.environ["CAMUNDA_ORIGIN"],data=os.environ["DATA_AI_ORIGIN"],bridge=os.getenv("V32_BRIDGE_ORIGIN"),
        definition=os.environ["CAMUNDA_DEFINITION_KEY"],tenant=os.getenv("CAMUNDA_TENANT_ID","<default>"),camunda_token=os.environ["CAMUNDA_ACCESS_TOKEN"],
        bridge_token=os.getenv("V32_BRIDGE_TOKEN"),data_token=os.environ["INTERNAL_SERVICE_TOKEN"],signing_kid=os.environ["V32_SIGNING_KID"],
        signing_secret=os.environ["V32_SIGNING_SECRET"],issuer=os.getenv("SERVICE_ASSERTION_ISSUER","spring-boot-backend"),audience=os.getenv("SERVICE_ASSERTION_AUDIENCE","data-ai"))

def main():
    ap=argparse.ArgumentParser(description=__doc__);mode=ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check",action="store_true");mode.add_argument("--run",action="store_true");mode.add_argument("--relay",action="store_true")
    ap.add_argument("--jobs",nargs="+",choices=sorted(c.JOBS),default=[k for k,v in c.JOBS.items() if not v.deferred])
    args=ap.parse_args()
    if args.check:
        for k in args.jobs:print(k,c.JOBS[k].element,c.JOBS[k].owner)
        print("G4 operational job remains release-blocked")
        return 0
    if os.getenv("V32_WORKER_ENABLE")!="YES":ap.error("Isolated test cluster approval required; set V32_WORKER_ENABLE=YES")
    logging.basicConfig(level=logging.INFO,format="%(levelname)s %(message)s")
    with httpx.Client(follow_redirects=False,trust_env=False) as client:
        try:
            worker=from_env(client);scope=os.environ["V32_RELAY_BANK_ID"] if args.relay else None
        except (KeyError,ValueError):ap.error("V32 worker configuration invalid")
        worker_id="v32-relay-"+secrets.token_hex(12)
        while True:
            try:
                if args.relay:worker.relay_once(scope,worker_id)
                else:
                    for k in args.jobs:worker.poll_once(k)
            except JobBlocked:LOG.warning("V32 dependency unavailable; retrying after bounded delay");time.sleep(2)
            time.sleep(.25)
if __name__=="__main__":raise SystemExit(main())
