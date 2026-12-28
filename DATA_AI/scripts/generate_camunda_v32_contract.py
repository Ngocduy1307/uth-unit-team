from pathlib import Path
import json
from camunda import v32_contract as c
BASE=Path(__file__).resolve().parents[1]
def generate():
    legacy=json.loads((BASE/"contracts/camunda-v31-job-contract.json").read_text(encoding="utf8"))
    jobs=[]
    # V31 catalog includes existing API paths; preserve entry as historical reference.
    old_jobs=legacy.get("jobs",{})
    for k,v in c.JOBS.items():
        old=old_jobs.get(k) if isinstance(old_jobs,dict) else next((r for r in old_jobs if r.get("job_type")==k),None)
        jobs.append({"job_type":k,"element_id":v.element,"owner":v.owner,"inputs":list(v.inputs),"outputs":list(v.outputs),
                     "deferred":v.deferred,"allowed_bpmn_errors":sorted(c.ERROR_BY_JOB.get(k,[])),
                     "endpoint":"/api/v1/workflow/v32/job" if v.owner=="DATA" else "/api/v1/camunda/v32/execute",
                     "v31_reference":old})
    out={"contract":c.CONTRACT,"flyway_schema_version":c.SCHEMA_VERSION,"process_id":c.PROCESS_ID,"jobs":jobs,
         "local_routes":["/api/v1/workflow/v32/job","/api/v1/workflow/v32/signal","/api/v1/workflow/v32/messages/claim","/api/v1/workflow/v32/messages/{event_id}/ack","/api/v1/workflow/v32/extraction/claim","/api/v1/workflow/v32/extraction/{event_id}/process","/api/v1/workflow/v32/extraction/{event_id}/finish","/api/v1/workflow/v32/provisional-input"],
         "bridge_requires_external_implementation":True,"g4_operational_enabled":False,
         "message_delivery_semantics":"Broker publication accepted; not proof of BPMN correlation or business delivery"}
    path=BASE/"contracts/camunda-v32-job-contract.json"
    path.write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
if __name__=="__main__":generate()
