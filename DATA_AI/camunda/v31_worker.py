"""Opt-in Camunda 8.9 REST worker with an explicit bridge boundary.
Run from DATA_AI: python -m camunda.v31_worker --check / --run.
Never completes jobs based on arbitrary process-variable assertions.
"""
from __future__ import annotations
import argparse
import json
import logging
import os
import secrets
import time
from urllib.parse import urlsplit
from dataclasses import dataclass
import httpx
from app.security import create_service_assertion
from camunda.v31_contract import (CONTRACT, PROCESS_ID, JOBS, ERROR_BY_JOB,
    checked_inputs, checked_outputs, operation_key, safe_value)
LOG=logging.getLogger("camunda-v31")

class JobBlocked(Exception):
    def __init__(self,code="INTEGRATION_BLOCKED",*,retry=False,bpmn=False):
        self.code=code;self.retry=retry;self.bpmn=bpmn
        super().__init__(code)

@dataclass(frozen=True)
class Job:
    job_key:str
    process_key:str
    definition_key:str
    element:str
    job_type:str
    case_id:str
    scope:str
    retries:int
    variables:dict
    @property
    def op(self):return operation_key(self.process_key,self.job_key,self.job_type)
    def envelope(self,phase,outputs=None):
        return {"contract":CONTRACT,"case_id":self.case_id,"process_id":PROCESS_ID,
            "process_key":self.process_key,"definition_key":self.definition_key,
            "job_key":self.job_key,"job_type":self.job_type,"element_id":self.element,
            "operation_key":self.op,"phase":phase,"inputs":self.variables,"outputs":outputs or {}}

def parse_job(raw,expected_type,definition,tenant):
    spec=JOBS[expected_type]
    try:
        if raw.get("type")!=expected_type or raw.get("processDefinitionId")!=PROCESS_ID or str(raw.get("processDefinitionKey"))!=definition or raw.get("elementId")!=spec.element or raw.get("tenantId")!=tenant:
            raise ValueError()
        if raw.get("kind","BPMN_ELEMENT")!="BPMN_ELEMENT":raise ValueError()
        keys=[str(raw[k]) for k in ("jobKey","processInstanceKey","processDefinitionKey")]
        if not all(x.isascii() and x.isdigit() and 1<=len(x)<=20 for x in keys):raise ValueError()
        v=raw["variables"]
        case=safe_value("caseId",v["caseId"]);scope=safe_value("bankId",v["bankId"])
        inputs=checked_inputs(spec,v)
        retries=raw["retries"]
        if type(retries) is not int or retries<=0:raise ValueError()
        return Job(*keys,spec.element,expected_type,case,scope,retries,inputs)
    except (ValueError,KeyError,TypeError,AttributeError):raise JobBlocked("JOB_CONTEXT_INVALID") from None

def endpoint(raw):
    u=urlsplit(raw)
    if u.scheme not in {"http","https"} or not u.hostname or u.username or u.password or u.query or u.fragment or u.path not in ("","/"):
        raise ValueError("Use an origin URL without credentials/path/query")
    if u.scheme=="http" and u.hostname not in {"127.0.0.1","localhost","::1"}:
        raise ValueError("HTTPS required except local loopback")
    return raw.rstrip("/")

class Worker:
    def __init__(self,client,*,cluster,data,bridge,definition,tenant,camunda_token,
                 bridge_token,data_token,signing_kid,signing_secret,issuer="spring-boot-backend",audience="data-ai"):
        self.client=client; self.cluster=endpoint(cluster); self.data=endpoint(data)
        self.bridge=endpoint(bridge) if bridge else None
        self.definition=definition; self.tenant=tenant; self.camunda_token=camunda_token
        self.bridge_token=bridge_token;self.data_token=data_token;self.kid=signing_kid;self.secret=signing_secret
        self.issuer=issuer;self.audience=audience
        if not all((definition,tenant,camunda_token,data_token,signing_kid,signing_secret)):
            raise ValueError("Missing required credentials or pinned process definition")
        if not definition.isascii() or not definition.isdigit():raise ValueError("Invalid definition key")
        if self.bridge and not bridge_token:raise ValueError("Bridge requires its own credential")
    def http(self,origin,path,body,headers,timeout=20):
        try:
            response=self.client.post(origin+path,content=body,headers=headers,timeout=timeout)
        except httpx.HTTPError:raise JobBlocked("DEPENDENCY_UNAVAILABLE",retry=True) from None
        if response.status_code>=500 or response.status_code==429:raise JobBlocked("DEPENDENCY_UNAVAILABLE",retry=True)
        if not 200<=response.status_code<300:
            # Do not log arbitrary remote response bodies or propagate PII.
            detail=None
            try:detail=response.json().get("detail")
            except (ValueError,AttributeError):pass
            if detail in ("STALE_VERSION","EVIDENCE_INTEGRITY_FAILURE"):raise JobBlocked(detail,bpmn=True)
            raise JobBlocked("DEPENDENCY_REJECTED")
        if len(response.content)>1024*1024:raise JobBlocked("DEPENDENCY_RESPONSE_TOO_LARGE")
        if not response.content:return {}
        try:
            obj=response.json()
            if not isinstance(obj,dict):raise ValueError()
            return obj
        except ValueError:raise JobBlocked("INVALID_DEPENDENCY_RESPONSE") from None
    @staticmethod
    def encode(obj):return json.dumps(obj,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
    def camunda(self,path,body,timeout=20):
        return self.http(self.cluster,path,self.encode(body),{"Authorization":"Bearer "+self.camunda_token,"Content-Type":"application/json"},timeout)
    def projection(self,j,phase,outputs=None):
        path="/api/v1/workflow/v31/job-projection"; body=self.encode(j.envelope(phase,outputs))
        assertion=create_service_assertion(key_id=self.kid,secret=self.secret,method="POST",path=path,
            body=body,nonce=secrets.token_hex(20),actor_id="camunda-v31-worker",actor_roles="WORKFLOW_ORCHESTRATOR",
            bank_id=j.scope,issuer=self.issuer,audience=self.audience)
        obj=self.http(self.data,path,body,{"Content-Type":"application/json","X-Internal-Service-Token":self.data_token,
            "X-Service-Assertion":assertion,"X-Actor-Id":"camunda-v31-worker","X-Actor-Roles":"WORKFLOW_ORCHESTRATOR","X-Bank-Id":j.scope})
        if obj.get("contract")!=CONTRACT or obj.get("operation_key")!=j.op:raise JobBlocked("PROJECTION_CORRELATION_MISMATCH")
        return obj
    def execute(self,j):
        spec=JOBS[j.job_type]
        if spec.deferred:raise JobBlocked("V32_OR_RELEASE_REQUIRED")
        authorized=self.projection(j,"authorize")
        if authorized.get("authorized") is not True:raise JobBlocked("DOMAIN_AUTHORIZATION_FAILED")
        if spec.owner=="DATA":
            out=self.projection(j,"project").get("variables")
        else:
            if not self.bridge:raise JobBlocked("BACKEND_BRIDGE_NOT_CONFIGURED")
            body=j.envelope("authorize")
            body["scope"]=j.scope
            result=self.http(self.bridge,"/api/v1/camunda/v31/execute", self.encode(body),{
                "Authorization":"Bearer "+self.bridge_token,"Content-Type":"application/json","Idempotency-Key":j.op},timeout=35)
            if result.get("contract")!=CONTRACT or result.get("operation_key")!=j.op:raise JobBlocked("BRIDGE_CORRELATION_MISMATCH")
            if result.get("status")=="BPMN_ERROR":
                error=result.get("error_code")
                if not isinstance(error,str) or error not in ERROR_BY_JOB.get(j.job_type,set()):raise JobBlocked("UNEXPECTED_BPMN_ERROR")
                raise JobBlocked(error,bpmn=True)
            if result.get("status")!="COMPLETED":raise JobBlocked("BRIDGE_RESULT_NOT_COMPLETED",retry=result.get("status")=="RETRY")
            try:verified=checked_outputs(spec,result.get("variables"))
            except (ValueError,TypeError,KeyError):raise JobBlocked("BRIDGE_OUTPUT_INVALID") from None
            out=self.projection(j,"verify",verified).get("variables")
        try:return checked_outputs(spec,out)
        except (ValueError,TypeError,KeyError):raise JobBlocked("DOMAIN_OUTPUT_INVALID") from None
    def run_job(self,raw,job_type):
        try:j=parse_job(raw,job_type,self.definition,self.tenant)
        except JobBlocked:
            # Wrong model or tenant must not be completed/failed by this worker.
            LOG.error("Rejected activated job context; lease will expire")
            return
        try:out=self.execute(j)
        except JobBlocked as exc:
            try:
                if exc.bpmn and exc.code in ERROR_BY_JOB.get(j.job_type,set()):
                    self.camunda("/v2/jobs/"+j.job_key+"/error",{"errorCode":exc.code,"errorMessage":exc.code})
                else:
                    retries=max(0,j.retries-1) if exc.retry else 0
                    self.camunda("/v2/jobs/"+j.job_key+"/failure",{"retries":retries,"errorMessage":exc.code,"retryBackOff":5000 if retries else 0})
            except JobBlocked:LOG.warning("Failure response uncertain; lease recovery required")
            return
        # Do NOT fail/re-execute a domain mutation after uncertain Camunda completion.
        # Stable operation key ensures bridge replay returns the exact committed receipt.
        try:self.camunda("/v2/jobs/"+j.job_key+"/completion",{"variables":out})
        except JobBlocked:LOG.warning("Completion response uncertain; reconcile after lease expiry")
    def poll_once(self,job_type):
        spec=JOBS[job_type]
        result=self.camunda("/v2/jobs/activation",{"type":job_type,"worker":"data-ai-v31",
            "timeout":120000,"maxJobsToActivate":1,"requestTimeout":500,
            "fetchVariable":["caseId","bankId",*spec.inputs],"tenantIds":[self.tenant]},timeout=5)
        jobs=result.get("jobs",[])
        if not isinstance(jobs,list) or len(jobs)>1:raise JobBlocked("INVALID_ACTIVATION_RESPONSE")
        for raw in jobs:self.run_job(raw,job_type)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    mode=parser.add_mutually_exclusive_group(required=True);mode.add_argument("--check",action="store_true");mode.add_argument("--run",action="store_true")
    parser.add_argument("--jobs",nargs="+",choices=sorted(JOBS),default=list(JOBS))
    args=parser.parse_args()
    if args.check:
        for k in args.jobs:print(k,JOBS[k].element,"V32/RELEASE" if JOBS[k].deferred else JOBS[k].owner)
        return 0
    if os.getenv("V31_WORKER_ENABLE")!="YES":parser.error("Set V31_WORKER_ENABLE=YES after isolated cluster approval")
    logging.basicConfig(level=logging.INFO,format="%(levelname)s %(message)s")
    with httpx.Client(follow_redirects=False,trust_env=False) as client:
        try:w=Worker(client,cluster=os.environ["CAMUNDA_ORIGIN"],data=os.environ["DATA_AI_ORIGIN"],bridge=os.getenv("V31_BRIDGE_ORIGIN"),
            definition=os.environ["CAMUNDA_DEFINITION_KEY"],tenant=os.getenv("CAMUNDA_TENANT_ID","<default>"),camunda_token=os.environ["CAMUNDA_ACCESS_TOKEN"],
            bridge_token=os.getenv("V31_BRIDGE_TOKEN"),data_token=os.environ["INTERNAL_SERVICE_TOKEN"],signing_kid=os.environ["V31_SIGNING_KID"],
            signing_secret=os.environ["V31_SIGNING_SECRET"],issuer=os.getenv("SERVICE_ASSERTION_ISSUER","spring-boot-backend"),audience=os.getenv("SERVICE_ASSERTION_AUDIENCE","data-ai"))
        except (KeyError,ValueError):parser.error("Worker configuration invalid. See V31 deployment runbook.")
        while True:
            for k in args.jobs:
                try:w.poll_once(k)
                except JobBlocked:LOG.warning("Activation unavailable; waiting before retry");time.sleep(2)
            time.sleep(.2)
if __name__=="__main__":raise SystemExit(main())
