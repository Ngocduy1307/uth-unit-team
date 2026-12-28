"""Offline acceptance: exact BPMN task/decision mapping, references, model diff and migration manifest."""
from pathlib import Path
import json
import hashlib
from collections import Counter
from lxml import etree as E
from camunda.v31_contract import JOBS, PROCESS_ID, CONTRACT
BASE=Path(__file__).resolve().parents[1]
MODELS=BASE/"camunda"/"v31"
def check():
    root=E.parse(str(MODELS/"income-affordability-analysis_v1.1_v31.bpmn"))
    original=E.parse(str(MODELS/"original_income-affordability-analysis_v1.1.bpmn"))
    proc=root.xpath('//*[local-name()="process"][@id=$p]',p=PROCESS_ID)[0]
    jobs={x.get("type"):x.getparent().getparent().get("id") for x in proc.xpath('.//*[local-name()="taskDefinition"]')}
    assert jobs=={k:v.element for k,v in JOBS.items()},(jobs,JOBS)
    assert len(jobs)==30
    decisions={x.get("decisionId") for x in proc.xpath('.//*[local-name()="calledDecision"]')}
    d=E.parse(str(MODELS/"unit_v31_routing.dmn"))
    assert decisions=={x.get("id") for x in d.xpath('//*[local-name()="decision"]')}
    assert len(decisions)==3
    ids=[x.get("id") for x in root.xpath('//*[@id]')]
    assert not [k for k,v in Counter(ids).items() if v>1]
    flow=proc.xpath('.//*[local-name()="sequenceFlow"]')
    assert len(flow)==115
    for f in flow:
        assert f.get("sourceRef") in ids and f.get("targetRef") in ids
        for attr,field in (("sourceRef","outgoing"),("targetRef","incoming")):
            nodes=proc.xpath('.//*[@id=$i]',i=f.get(attr))
            assert len(nodes)==1 and f.get("id") in nodes[0].xpath('./*[local-name()=$l]/text()',l=field)
    for elem in proc.xpath('.//*[@default]'):
        assert any(f.get("id")==elem.get("default") and f.get("sourceRef")==elem.get("id") for f in flow)
    for b in proc.xpath('.//*[local-name()="boundaryEvent"]'):assert b.get("attachedToRef") in ids
    assert len(proc.xpath('.//*[local-name()="boundaryEvent"]'))==8
    def diagrams(t):
        copy=E.fromstring(E.tostring(t.getroot()))
        for edge in copy.xpath('//*[@bpmnElement="SF_39c"]'):
            edge.getparent().remove(edge)
        return [E.tostring(x,method="c14n") for x in copy.xpath('//*[local-name()="BPMNDiagram"]')]
    assert diagrams(root)==diagrams(original),"Unexpected diagram change"
    assert root.xpath('//*[@id="SF_39c"]')[0].get("targetRef")=="Gw_MergeBeforeValidateSchedule"
    assert root.xpath('//*[@id="Gw_MergeBeforeValidateSchedule"]/*[local-name()="incoming"]/text()').count("SF_39c")==1
    # Only one executable process; Evidence Domain pool deliberately descriptive.
    assert len(root.xpath('//*[local-name()="process"][@isExecutable="true"]'))==1
    manifests={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((BASE/"db"/"migration").glob("V*.sql"))}
    expected=json.loads((MODELS/"flyway_v1_v30_sha256.json").read_text())
    assert manifests==expected and len(manifests)==30
    return {"contract":CONTRACT,"job_types":len(jobs),"data_projections":sum(v.owner=="DATA" for v in JOBS.values()),
          "bridge_jobs_v31":sum(v.owner=="BRIDGE" and not v.deferred for v in JOBS.values()),"deferred_jobs":sum(v.deferred for v in JOBS.values()),
          "decisions":len(decisions),"sequence_flows":len(flow),"boundaries":8,
          "shape_layout_preserved":True,"rerouted_edge":"SF_39c","migration_hashes_verified":30}
if __name__=="__main__":print(json.dumps(check(),indent=2))
