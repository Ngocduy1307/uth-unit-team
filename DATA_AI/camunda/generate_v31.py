"""Reproducibly generate V31 deployable candidate from supplied source; preserve layout/IDs."""
from pathlib import Path
from lxml import etree as E
BASE=Path(__file__).with_name("v31")
B="http://www.omg.org/spec/BPMN/20100524/MODEL"
D="https://www.omg.org/spec/DMN/20191111/MODEL/"
X="http://www.w3.org/2001/XMLSchema-instance"
def node(p,ns,tag,**kw): return E.SubElement(p,f"{{{ns}}}{tag}",**kw)
def write(tree,path): tree.write(str(path),encoding="UTF-8",xml_declaration=True,pretty_print=True)
def generate():
    t=E.parse(str(BASE/"original_income-affordability-analysis_v1.1.bpmn"))
    def el(i):
        matches=t.xpath("//*[@id=$i]",i=i)
        if len(matches)!=1: raise ValueError(i)
        return matches[0]
    def condition(i,expr):
        e=el(i); old=e.find(f"{{{B}}}conditionExpression")
        if old is not None:e.remove(old)
        if expr is not None:
            c=node(e,B,"conditionExpression");c.set(f"{{{X}}}type","bpmn:tFormalExpression");c.text=expr
    # Never treat arbitrary extraction status as success. Unknown statuses fail.
    el("Gw_ExtractionStatus").set("default","SF_16d")
    condition("SF_16c",'=extractionStatus = "COMPLETED"')
    condition("SF_16d",None)
    # A missing decision must not turn into the success default.
    el("Gw_ReviewOutcome").set("default","SF_39e")
    condition("SF_39e",None)
    condition("SF_45c",'=reviewExported = true and checkerApproved = true and (hasOverride = false or (hasOverride = true and overrideApproved = true))')
    # Reset review flag on each review entry using Zeebe input mapping local to subprocess.
    # Explicit export worker sets it in the scope; output mapping propagates on finish.
    p=el("SubProcess_ReviewApproval")
    Z="http://camunda.org/schema/zeebe/1.0"
    ext=p.find(f"{{{B}}}extensionElements")
    if ext is None:
        ext=E.Element(f"{{{B}}}extensionElements");p.insert(0,ext)
    io=node(ext,Z,"ioMapping")
    node(io,Z,"input",source="=false",target="reviewExported")
    # Map variables needed by downstream route/export; preserve original semantics for
    # other variables (input-only mappings would keep local reviewExported).
    for name in ("reviewExported","checkerApproved","hasOverride","overrideApproved","analysisVersionId","exportPackageRef"):
        node(io,Z,"output",source="="+name,target=name)
    # Initialize nullable fields so return branches remain evaluable.
    for name,src in (("checkerApproved","=false"),("hasOverride","=false"),("overrideApproved","=false"),("analysisVersionId","=null"),("exportPackageRef","=null")):
        child=E.Element(f"{{{Z}}}input",source=src,target=name);io.insert(0,child)
    # Maker corrections must revalidate the proposal and re-read readiness.
    # Preserve flow ID and all shape positions; reroute only the returning edge.
    f=el("SF_39c")
    f.set("targetRef","Gw_MergeBeforeValidateSchedule")
    old=el("Gw_MergeBeforeCompleteness")
    old.remove(next(x for x in old.findall(f"{{{B}}}incoming") if x.text=="SF_39c"))
    dst=el("Gw_MergeBeforeValidateSchedule")
    incoming=E.Element(f"{{{B}}}incoming");incoming.text="SF_39c"
    dst.insert(list(dst).index(dst.find(f"{{{B}}}outgoing")),incoming)
    edge=t.xpath('//*[@bpmnElement="SF_39c"]')[0]
    points=edge.xpath('./*[local-name()="waypoint"]')
    shape=t.xpath('//*[@bpmnElement="Gw_MergeBeforeValidateSchedule"]/*[local-name()="Bounds"]')[0]
    center=str(int(float(shape.get("x"))+float(shape.get("width"))/2))
    # Keep first waypoint, shift elbow and destination to upper vertex of new gateway.
    points[-2].set("x",center);points[-1].set("x",center);points[-1].set("y",shape.get("y"))
    # Bind evidence timer to the stored absolute due_at, not a fresh duration after retry.
    timer=el("TimerDef_Catch_EvidenceTimeout")
    duration=timer.find(f"{{{B}}}timeDuration")
    duration.tag=f"{{{B}}}timeDate";duration.text="=evidenceDueAt"
    # Do not change model ID/diagram. Explicit V31 name makes visual version clear.
    el("Process_IncomeAffordabilityOrchestrator").set("name","UNIT Income and Affordability Analysis — V31 integration candidate")
    write(t,BASE/"income-affordability-analysis_v1.1_v31.bpmn")
    d=E.Element(f"{{{D}}}definitions",nsmap={None:D},id="UNITV31DecisionDefinitions",name="UNIT V31 routing",namespace="urn:unit:camunda:v31")
    def decision(id,inputs,out,rules):
        dec=node(d,D,"decision",id=id,name=id)
        tab=node(dec,D,"decisionTable",id=id+"_table",hitPolicy="FIRST")
        for idx,(expr,typ) in enumerate(inputs):
            inp=node(tab,D,"input",id=f"{id}_input{idx}",label=expr)
            node(node(inp,D,"inputExpression",id=f"{id}_expr{idx}",typeRef=typ),D,"text").text=expr
        node(tab,D,"output",id=id+"_out",name=out,typeRef="string")
        for i,(values,result) in enumerate(rules):
            rule=node(tab,D,"rule",id=f"{id}_rule{i}")
            for j,v in enumerate(values):node(node(rule,D,"inputEntry",id=f"{id}_r{i}_i{j}"),D,"text").text=v
            node(node(rule,D,"outputEntry",id=f"{id}_r{i}_o"),D,"text").text='"'+result+'"'
    decision("dmn_scope_and_consent_check",[("scopeStatus","string"),("consentStatus","string")],"scopeConsentDecision",[
        (['"OUT_OF_SCOPE"','-'],"OUT_OF_SCOPE"),(['"IN_SCOPE"','"GRANTED"'],"VALID"),(['-','-'],"NO_CONSENT")])
    decision("dmn_input_completeness_check",[("readinessStatus","string"),("historyStatus","string"),("scheduleValid","boolean"),("supplementable","boolean")],"completenessDecision",[
        (['-','"SHORT"','-','-'],"SHORT_HISTORY"),(['"READY_FOR_BUSINESS_ENGINE"','"COMPLETE"','true','-'],"COMPLETE"),
        (['"INSUFFICIENT_EVIDENCE"','"COMPLETE", "UNKNOWN"','-','true'],"MISSING_CAN_SUPPLEMENT"),(['-','-','-','-'],"HOLD")])
    decision("dmn_evidence_request_routing",[("fileStatus","string"),("verifyValid","boolean"),("completenessDecision","string")],"evidenceRequestRoute",[
        (['"QUARANTINE"','-','-'],"REPLACE_UNSAFE"),(['"REJECTED"','-','-'],"REPLACE_REJECTED"),(['-','false','-'],"VERIFY_OWNERSHIP"),
        (['-','-','"MISSING_CAN_SUPPLEMENT"'],"SUPPLEMENT"),(['-','-','-'],"MANUAL_REVIEW")])
    write(E.ElementTree(d),BASE/"unit_v31_routing.dmn")
if __name__=="__main__":generate()
