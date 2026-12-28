"""Generate V32 from immutable V31 candidate. Original 30 task IDs retained."""
from pathlib import Path
from lxml import etree as E
from camunda.generate_v31 import B,D,X,node,write
BASE=Path(__file__).with_name("v32")
V31=BASE.parent/"v31"
Z="http://camunda.org/schema/zeebe/1.0"
DI="http://www.omg.org/spec/BPMN/20100524/DI"
DC="http://www.omg.org/spec/DD/20100524/DC"
DD="http://www.omg.org/spec/DD/20100524/DI"

def generate():
    BASE.mkdir(exist_ok=True)
    t=E.parse(str(V31/"income-affordability-analysis_v1.1_v31.bpmn"))
    def el(i): return t.xpath('//*[@id=$i]',i=i)[0]
    def diagram(i): return t.xpath('//*[@bpmnElement=$i]',i=i)[0]
    def ports(i):
        b=diagram(i).find(f"{{{DC}}}Bounds")
        x,y,w,h=[float(b.get(k)) for k in ("x","y","width","height")]
        return {"l":(x,y+h/2),"r":(x+w,y+h/2),"t":(x+w/2,y),"b":(x+w/2,y+h)}
    def edge(flow, points):
        rows=t.xpath('//*[@bpmnElement=$i]',i=flow)
        if rows: e=rows[0]
        else: e=node(diagram(el(flow).get("sourceRef")).getparent(),DI,"BPMNEdge",id=flow+"_di",bpmnElement=flow)
        for child in list(e): e.remove(child)
        for x,y in points:node(e,DD,"waypoint",x=str(x),y=str(y))
    def link(elm,tag,flow):
        e=E.Element(f"{{{B}}}{tag}");e.text=flow
        if tag=="incoming":
            out=elm.find(f"{{{B}}}outgoing");elm.insert(list(elm).index(out) if out is not None else len(elm),e)
        else:elm.append(e)
    def unlink(i,tag,flow):
        e=el(i)
        for x in e.findall(f"{{{B}}}{tag}"):
            if x.text==flow:e.remove(x);return
        raise ValueError((i,flow))
    def reroute(flow,new_target,points):
        f=el(flow);old=f.get("targetRef")
        unlink(old,"incoming",flow);f.set("targetRef",new_target);link(el(new_target),"incoming",flow);edge(flow,points)
    def split(flow,task,kind,label,x,y,w=100,h=65, first=None,second=None):
        f=el(flow);src,dst=f.get("sourceRef"),f.get("targetRef");p=f.getparent()
        n=node(p,B,"serviceTask",id=task,name=label)
        ext=node(n,B,"extensionElements");node(ext,Z,"taskDefinition",type=kind,retries="3")
        fid=flow+"_V32"
        link(n,"incoming",flow);link(n,"outgoing",fid)
        sh=node(diagram(src).getparent(),DI,"BPMNShape",id=task+"_di",bpmnElement=task)
        node(sh,DC,"Bounds",x=str(x),y=str(y),width=str(w),height=str(h))
        reroute(flow,task,first or [ports(src)["r"],ports(task)["l"]])
        # reroute() already wrote incoming once
        ins=n.findall(f"{{{B}}}incoming");n.remove(ins[0])
        node(p,B,"sequenceFlow",id=fid,sourceRef=task,targetRef=dst);link(el(dst),"incoming",fid)
        edge(fid,second or [ports(task)["r"],ports(dst)["l"]])
    # A completed message alone is never proof of actual OCR.
    split("SF_16b","Task_V32VerifyExtractionResult","ops.extraction.verifyResult","Kiểm tra kết quả OCR trong DB",2180,1360,w=100,h=58,
          first=[(2220,1328),(2220,1360)],second=[(2280,1389),(2285,1389),(2285,1310)])
    # Both timeout and outage converge before manual extraction.
    split("SF_15d","Task_V32ExtractionFallback","ops.extraction.recordFallback","Ghi nhận fallback OCR",2540,1035,
          first=[(2570,1145),(2570,1100)],second=[(2640,1067.5),(2690,1067.5),(2690,1130)])
    split("SF_31c","Task_V32VerifyIncidentResolution","ops.incident.verifyResolution","Xác minh incident đã xử lý",4320,1215,w=120,h=60,
          first=[(4482,1250),(4440,1250)],second=[(4440,1245),(4460,1245),(4460,1310),(4475,1310)])
    # HOLD routes to Maker, not to calculation or an unhandled FEEL branch.
    p=el("Gw_DataComplete").getparent(); f="SF_V32_HOLD"
    node(p,B,"sequenceFlow",id=f,sourceRef="Gw_DataComplete",targetRef="Gw_MergeBeforeMakerEdit")
    link(el("Gw_DataComplete"),"outgoing",f);link(el("Gw_MergeBeforeMakerEdit"),"incoming",f);el("Gw_DataComplete").set("default",f)
    edge(f,[(4335,1310),(4270,1310),(4270,970),(5220,970),(5220,935)])
    # Re-intake after any changed evidence; don't reuse old manifest/request.
    reroute("SF_28c","Task_IntakeManifest",[(920,2000),(920,1940),(690,1940),(690,1350)])
    reroute("SF_52c","Task_IntakeManifest",[(7480,2230),(7480,2320),(690,2320),(690,1350)])
    # Use a dedicated persisted deadline for snapshot expiry.
    timer=el("Catch_FreshnessExpired").find(f"{{{B}}}timerEventDefinition")[0]
    timer.tag=f"{{{B}}}timeDate";timer.text="=freshnessDueAt"
    # Re-intake must discard process variables from the preceding evidence cycle.
    intake=el("Task_IntakeManifest").find(f"{{{B}}}extensionElements")
    reset=node(intake,Z,"ioMapping")
    for key in ("scopeStatus","consentStatus","evidenceManifestRef"):
        node(reset,Z,"output",source="="+key,target=key)
    for key in ("verifyValid","scheduleValid","reviewExported","checkerApproved","overrideApproved","hasOverride"):
        node(reset,Z,"output",source="=false",target=key)
    for key in ("fileStatus","completenessDecision","evidenceRequestRoute","scheduleRef","calculationResultRef",
                "stressResultRef","businessEngineReceiptId","analysisVersionId","exportPackageRef","extractionOperationKey","freshnessDueAt"):
        node(reset,Z,"output",source="=null",target=key)
    # Reset scoped output and propagate authenticated new deadline.
    review=el("SubProcess_ReviewApproval").find(f"{{{B}}}extensionElements").find(f"{{{Z}}}ioMapping")
    review.insert(0,E.Element(f"{{{Z}}}input",source="=null",target="freshnessDueAt"))
    node(review,Z,"output",source="=freshnessDueAt",target="freshnessDueAt")
    # Separate message names from V31 to prevent cross-version correlation.
    for mid in ("Message_ExtractionResult","Message_IncidentResolved","Message_EvidenceResubmitted","Message_PolicyOrScheduleChanged","Message_EvidenceChanged","Message_MakerCaseSubmitted"):
        msg=el(mid);msg.set("name",msg.get("name")+"_V32")
        # Case-wide events keyed to pinned per-process identifier, not reusable case ID.
        if mid=="Message_MakerCaseSubmitted":
            msg.find(f"{{{B}}}extensionElements").find(f"{{{Z}}}subscription").set("correlationKey","=workflowCorrelationKey")
        elif mid in ("Message_PolicyOrScheduleChanged","Message_EvidenceChanged"):
            msg.find(f"{{{B}}}extensionElements").find(f"{{{Z}}}subscription").set("correlationKey",'=workflowCorrelationKey + ":" + businessEngineReceiptId')
    el("Event_NotifyManualProcess").set("name","Xếp hàng chuyển xử lý thủ công")
    # V32 excludes accidental G4 handoff without explicit production release.
    el("Process_IncomeAffordabilityOrchestrator").set("name","UNIT Income and Affordability Analysis — V32 resilient lifecycle")
    write(t,BASE/"income-affordability-analysis_v1.1_v32.bpmn")
    d=E.parse(str(V31/"unit_v31_routing.dmn"))
    # Unique deployment IDs, no chance of V31 resolving a V32 decision by latest ID.
    for dec in d.xpath('//*[local-name()="decision"]'):
        old=dec.get("id");new=old+"_v32";dec.set("id",new)
        for c in t.xpath('//*[local-name()="calledDecision"][@decisionId=$i]',i=old):c.set("decisionId",new)
    d.getroot().set("id","UNITV32DecisionDefinitions")
    d.getroot().set("name","UNIT V32 routing")
    d.getroot().set("namespace","urn:unit:camunda:v32")
    write(d,BASE/"unit_v32_routing.dmn")
    write(t,BASE/"income-affordability-analysis_v1.1_v32.bpmn")
if __name__=="__main__":generate()
