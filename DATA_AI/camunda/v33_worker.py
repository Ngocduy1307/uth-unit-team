"""Bounded V33 runner for the unchanged V32 wire contract.
Deployment is explicit; only pinned V33 BPMN and non-deferred jobs are accepted.
"""
from __future__ import annotations
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import logging
import os
from pathlib import Path
import random
import secrets
import threading
import time
import httpx
from camunda import v32_contract as c
from camunda.v32_worker import from_env, JobBlocked

LOG = logging.getLogger("camunda-v33")
ROOT = Path(__file__).resolve().parents[1]
BPMN = ROOT / "camunda/v33/income-affordability-analysis_v1.1_v33.bpmn"
ACTIVE_JOBS = tuple(sorted(k for k,v in c.JOBS.items() if not v.deferred))


def validate_jobs(jobs, concurrency):
    if not jobs or len(set(jobs)) != len(jobs) or any(j not in ACTIVE_JOBS for j in jobs):
        raise ValueError("Only distinct non-deferred V32 job types may be activated")
    if type(concurrency) is not int or not 1 <= concurrency <= 8:
        raise ValueError("Concurrency must be in 1..8")


def verify_deployed(worker):
    """Read-only GET; require exact bytes, pinned tenant and definition ID.
    Camunda's secondary storage may lag deployment. Fail closed and retry later.
    """
    path = "/v2/process-definitions/" + worker.definition
    headers = {"Authorization":"Bearer "+worker.camunda_token}
    try:
        r=worker.client.get(worker.cluster+path,headers=headers,timeout=10)
        if r.status_code != 200 or len(r.content)>1024*1024:
            raise JobBlocked("V33_DEFINITION_UNVERIFIED")
        d=r.json()
        if (not isinstance(d,dict) or str(d.get("processDefinitionKey")) != worker.definition
                or d.get("processDefinitionId") != c.PROCESS_ID or d.get("tenantId") != worker.tenant):
            raise JobBlocked("V33_DEFINITION_IDENTITY_MISMATCH")
        r=worker.client.get(worker.cluster+path+"/xml",headers={**headers,"Accept":"text/xml"},timeout=10)
        if r.status_code != 200 or len(r.content)>4*1024*1024:
            raise JobBlocked("V33_DEFINITION_XML_UNVERIFIED")
        if hashlib.sha256(r.content).digest() != hashlib.sha256(BPMN.read_bytes()).digest():
            raise JobBlocked("V33_DEPLOYED_BPMN_HASH_MISMATCH")
    except (httpx.HTTPError, ValueError, OSError):
        raise JobBlocked("V33_DEFINITION_UNVERIFIED") from None
    return {"definition_key":worker.definition,"tenant":worker.tenant,
            "bpmn_sha256":hashlib.sha256(BPMN.read_bytes()).hexdigest()}


def run_pool(worker, jobs, concurrency, stop, *, pause=0.25):
    """At most concurrency active polling lanes, one submitted task per lane.
    Round-robin through all types even if another type is idle or unavailable.
    Exceptions in one lane do not terminate others. No concurrent same-type polls.
    """
    validate_jobs(jobs, concurrency)
    groups=[list(jobs)[i::min(concurrency,len(jobs))] for i in range(min(concurrency,len(jobs)))]
    def lane(group):
        failures=0
        while not stop.is_set():
            for kind in group:
                if stop.is_set(): return
                try:
                    worker.poll_once(kind)
                    failures=0
                except JobBlocked:
                    failures=min(5,failures+1)
                    LOG.warning("Poll dependency rejected/unavailable; type=%s",kind)
                    stop.wait(min(10,0.5*2**failures)+random.random()*0.25)
            stop.wait(pause)
    with ThreadPoolExecutor(max_workers=len(groups),thread_name_prefix="v33-poll") as pool:
        futures=[pool.submit(lane,group) for group in groups]
        try:
            for future in as_completed(futures):
                future.result()
        finally:
            stop.set()


def main():
    p=argparse.ArgumentParser(description=__doc__)
    mode=p.add_mutually_exclusive_group(required=True)
    for m in ("check","run","relay"): mode.add_argument("--"+m,action="store_true")
    p.add_argument("--jobs",nargs="+",choices=ACTIVE_JOBS,default=list(ACTIVE_JOBS))
    p.add_argument("--concurrency",type=int,default=4)
    a=p.parse_args()
    try:validate_jobs(a.jobs,a.concurrency)
    except ValueError as exc:p.error(str(exc))
    if a.check:
        print(f"{len(a.jobs)} enabled job types, max {a.concurrency} lanes; G4 is blocked; V32 wire contract retained")
        return 0
    if os.getenv("V33_WORKER_ENABLE")!="YES" or os.getenv("V33_TEST_CLUSTER_CONFIRMED")!="YES":
        p.error("Explicit isolated test-cluster confirmation required")
    logging.basicConfig(level=logging.INFO,format="%(levelname)s %(message)s")
    stop=threading.Event()
    import signal
    signal.signal(signal.SIGINT, lambda *_:stop.set())
    if hasattr(signal,"SIGTERM"):signal.signal(signal.SIGTERM,lambda *_:stop.set())
    with httpx.Client(follow_redirects=False,trust_env=False,
                      limits=httpx.Limits(max_connections=a.concurrency+2,max_keepalive_connections=a.concurrency+2)) as client:
        try:
            worker=from_env(client)
            if not a.relay and any(c.JOBS[k].owner=="BRIDGE" for k in a.jobs) and not worker.bridge:
                raise ValueError("Missing bridge")
            from scripts.v33_preflight import validate_data_health, validate_bridge_readiness, json_get
            validate_data_health(json_get(client,worker.data+"/health"),json_get(client,worker.data+"/ready"))
            if not a.relay and any(c.JOBS[k].owner=="BRIDGE" for k in a.jobs):
                validate_bridge_readiness(json_get(client,worker.bridge+"/api/v1/camunda/v33/readiness",
                                                   {"Authorization":"Bearer "+worker.bridge_token}))
            pinned=verify_deployed(worker)
            LOG.info("Pinned BPMN definition verified")
        except (KeyError,ValueError,JobBlocked,httpx.HTTPError):
            p.error("Worker configuration or actual deployed BPMN failed verification")
        if a.relay:
            scope=os.getenv("V32_RELAY_BANK_ID")
            if not scope:p.error("V32_RELAY_BANK_ID required for separate relay")
            worker_id="v33-relay-"+secrets.token_hex(12)
            while not stop.is_set():
                try:worker.relay_once(scope,worker_id)
                except JobBlocked:stop.wait(2)
                stop.wait(.25)
        else:run_pool(worker,a.jobs,a.concurrency,stop)
    return 0

if __name__=="__main__":raise SystemExit(main())
