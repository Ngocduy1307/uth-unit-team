"""Independent offline V32 graph/contract and immutable V1-V30 validation."""
import hashlib,json
from collections import Counter
from pathlib import Path
from lxml import etree as E
from camunda import v32_contract as c
from scripts.check_camunda_v31 import check as check_v31
BASE=Path(__file__).resolve().parents[1]
V=BASE/"camunda/v32"
def check():
    baseline=check_v31()
    t=E.parse(str(V/"income-affordability-analysis_v1.1_v32.bpmn"))
    p=t.xpath('//*[@id=$i]',i=c.PROCESS_ID)[0]
    assert len(t.xpath('//*[local-name()="process"][@isExecutable="true"]'))==1
    jobs=[(x.get("type"),x.getparent().getparent().get("id")) for x in p.xpath('.//*[local-name()="taskDefinition"]')]
    assert len(jobs)==len(c.JOBS)==33 and dict(jobs)=={k:v.element for k,v in c.JOBS.items()}
    ids=[x.get("id") for x in t.xpath('//*[@id]')]
    assert len(ids)==len(set(ids))
    flows=p.xpath('.//*[local-name()="sequenceFlow"]')
    assert len(flows)==119
    for f in flows:
        for attr,tag in (("sourceRef","outgoing"),("targetRef","incoming")):
            n=t.xpath('//*[@id=$i]',i=f.get(attr));assert len(n)==1
            assert n[0].xpath('./*[local-name()=$l]/text()',l=tag).count(f.get("id"))==1,(f.get("id"),tag)
        assert len(t.xpath('//*[@bpmnElement=$i]',i=f.get("id")))==1
    for n in p.xpath('.//*[@default]'):
        assert any(f.get("id")==n.get("default") and f.get("sourceRef")==n.get("id") for f in flows)
    old=E.parse(str(BASE/"camunda/v31/income-affordability-analysis_v1.1_v31.bpmn"))
    original_ids={f.get("id") for f in old.xpath('//*[@id=$i]//*[local-name()="sequenceFlow"]',i=c.PROCESS_ID)}
    assert original_ids<={f.get("id") for f in flows}
    assert len(p.xpath('.//*[local-name()="boundaryEvent"]'))==8
    for b in p.xpath('.//*[local-name()="boundaryEvent"]'):assert b.get("attachedToRef") in ids
    assert t.xpath('//*[@id="SF_16b"]')[0].get("targetRef")=="Task_V32VerifyExtractionResult"
    assert t.xpath('//*[@id="SF_15d"]')[0].get("targetRef")=="Task_V32ExtractionFallback"
    assert t.xpath('//*[@id="SF_31c"]')[0].get("targetRef")=="Task_V32VerifyIncidentResolution"
    assert t.xpath('//*[@id="Gw_DataComplete"]')[0].get("default")=="SF_V32_HOLD"
    for fid in ("SF_28c","SF_52c"):assert t.xpath('//*[@id=$i]',i=fid)[0].get("targetRef")=="Task_IntakeManifest"
    assert t.xpath('//*[@id="Catch_FreshnessExpired"]//*[local-name()="timeDate"]/text()')==["=freshnessDueAt"]
    d=E.parse(str(V/"unit_v32_routing.dmn"))
    decisions={x.get("id") for x in d.xpath('//*[local-name()="decision"]')}
    assert decisions=={x.get("decisionId") for x in p.xpath('.//*[local-name()="calledDecision"]')} and len(decisions)==3
    assert all(x.endswith("_v32") for x in decisions)
    assert sum(v.deferred for v in c.JOBS.values())==1 and c.JOBS["bank.handoff.operationalCreditDecision"].deferred
    # No missing/duplicated DI shapes or overlaps for the three new service tasks.
    for name in ("Task_V32VerifyExtractionResult","Task_V32ExtractionFallback","Task_V32VerifyIncidentResolution"):
        shapes=t.xpath('//*[@bpmnElement=$i]',i=name);assert len(shapes)==1
        b=shapes[0].xpath('./*[local-name()="Bounds"]')[0]
        x,y,w,h=[float(b.get(k)) for k in ("x","y","width","height")]
        for other in shapes[0].getparent().xpath('./*[local-name()="BPMNShape"]'):
            if other is shapes[0]:continue
            ob=other.xpath('./*[local-name()="Bounds"]')
            if not ob:continue
            a,z,d,e=[float(ob[0].get(k)) for k in ("x","y","width","height")]
            if x<a+d and x+w>a and y<z+e and y+h>z:
                assert x>=a and x+w<=a+d and y>=z and y+h<=z+e,(name,other.get("bpmnElement"))
    return {"contract":c.CONTRACT,"original_job_types":30,"job_types":len(jobs),"local_jobs":sum(v.owner=="DATA" for v in c.JOBS.values()),
        "bridge_jobs":sum(v.owner=="BRIDGE" and not v.deferred for v in c.JOBS.values()),"release_blocked_jobs":1,
        "sequence_flows":len(flows),"boundaries":8,"decisions":3,"original_migration_hashes_verified":baseline["migration_hashes_verified"]}
if __name__=="__main__":print(json.dumps(check(),indent=2))
