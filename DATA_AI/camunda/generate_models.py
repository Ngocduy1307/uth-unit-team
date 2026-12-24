"""Generate editable Camunda 8 candidate BPMN/DMN. Runtime acceptance required."""
import xml.etree.ElementTree as E
from pathlib import Path
B="http://www.omg.org/spec/BPMN/20100524/MODEL";Z="http://camunda.org/schema/zeebe/1.0"
D="https://www.omg.org/spec/DMN/20191111/MODEL/"
for k,v in [("bpmn",B),("zeebe",Z),("dmn",D)]: E.register_namespace(k,v)
def node(parent,ns,tag,**attrs):return E.SubElement(parent,f"{{{ns}}}{tag}",attrs)
def write(root,path):
    E.indent(root);E.ElementTree(root).write(path,encoding="utf-8",xml_declaration=True)
def main():
    root=E.Element(f"{{{B}}}definitions",{"id":"UNIT_Week9","targetNamespace":"urn:unit:week9"})
    p=node(root,B,"process",id="unit_income_review_week9",name="UNIT income review - Shadow",isExecutable="true")
    def event(id,kind):return node(p,B,kind,id=id,name=id)
    def task(id,name,job):
        t=node(p,B,"serviceTask",id=id,name=name); ex=node(t,B,"extensionElements")
        node(ex,Z,"taskDefinition",type=job,retries="3");return t
    def user(id,name,role):
        t=node(p,B,"userTask",id=id,name=name);ex=node(t,B,"extensionElements")
        node(ex,Z,"userTask");node(ex,Z,"assignmentDefinition",candidateGroups=f'=["{role}"]');return t
    def decision(id,name,decisionid):
        t=node(p,B,"businessRuleTask",id=id,name=name);ex=node(t,B,"extensionElements")
        node(ex,Z,"calledDecision",decisionId=decisionid,resultVariable="route");return t
    def gate(id,default):return node(p,B,"exclusiveGateway",id=id,default=default)
    def flow(id,src,dst,expr=None):
        f=node(p,B,"sequenceFlow",id=id,sourceRef=src,targetRef=dst)
        if expr is not None:
            c=node(f,B,"conditionExpression");c.set("{http://www.w3.org/2001/XMLSchema-instance}type","bpmn:tFormalExpression");c.text=expr
    event("Start","startEvent")
    task("Intake","Intake and consent check","unit-intake-scope")
    gate("Scope","scope_hold")
    task("Scan","Scan and process evidence","unit-scan-extract")
    gate("ScanGate","scan_hold")
    user("MakerInputs","Maker reviews evidence, I/E/D inputs","MAKER")
    task("Readiness","Evaluate data readiness","unit-readiness")
    decision("Route","Route readiness","unit_readiness_route")
    gate("ReadinessGate","route_hold")
    task("Request","Persist evidence request","unit-evidence-request")
    user("EvidenceWait","Re-submit or close evidence request","MAKER")
    timer=node(p,B,"boundaryEvent",id="EvidenceTimer",attachedToRef="EvidenceWait",cancelActivity="true")
    t=node(timer,B,"timerEventDefinition");node(t,B,"timeDuration").text="= evidenceWaitDuration"
    task("Expire","Persist expiry","unit-expire")
    event("Expired","endEvent")
    task("Reopen","Validate new evidence and reopen","unit-reopen-evidence")
    task("Engine","Request exact Financial Engine output","unit-financial-engine")
    gate("EngineGate","engine_hold")
    task("Explain","Generate hash-bound explanation","unit-explanation")
    user("MakerResults","Maker review result and freeze proposal","MAKER")
    task("Freeze","Verify maker freeze in domain service","unit-freeze")
    gate("FreezeGate","freeze_hold")
    user("Checker","Independent Checker review","CHECKER")
    task("VerifyChecker","Read domain checker decision","unit-checker-state")
    gate("CheckerGate","checker_hold")
    task("Rework","Governed reopen after return","unit-reopen-review")
    user("Authority","Named authority override","NAMED_AUTHORITY")
    task("VerifyAuthority","Validate approved override receipt","unit-override-state")
    gate("AuthorityGate","authority_hold")
    task("Export","Export exact confirmed Shadow version","unit-export-shadow")
    event("Shadow","endEvent");event("Hold","endEvent");event("OutOfScope","endEvent")
    for src,dst in [("Start","Intake"),("Intake","Scope"),("Scan","ScanGate"),("MakerInputs","Readiness"),("Readiness","Route"),("Route","ReadinessGate"),("Request","EvidenceWait"),("EvidenceWait","Reopen"),("Reopen","Scan"),("EvidenceTimer","Expire"),("Expire","Expired"),("Engine","EngineGate"),("Explain","MakerResults"),("MakerResults","Freeze"),("Freeze","FreezeGate"),("Checker","VerifyChecker"),("VerifyChecker","CheckerGate"),("Rework","MakerInputs"),("Authority","VerifyAuthority"),("VerifyAuthority","AuthorityGate"),("Export","Shadow")]:
        flow(f"f_{src}_{dst}",src,dst)
    for id,src,dst,expr in [
        ("scope_ok","Scope","Scan",'= status = "IN_SCOPE_GRANTED"'),("scope_out","Scope","OutOfScope",'= status = "OUT_OF_SCOPE"'),("scope_hold","Scope","Hold",None),
        ("scan_ok","ScanGate","MakerInputs",'= status = "PROCESSED"'),("scan_hold","ScanGate","Hold",None),
        ("route_ready","ReadinessGate","Engine",'= route = "ENGINE"'),("route_evidence","ReadinessGate","Request",'= route = "EVIDENCE"'),("route_review","ReadinessGate","MakerInputs",'= route = "REVIEW"'),("route_hold","ReadinessGate","Hold",None),
        ("engine_ok","EngineGate","Explain",'= status = "ENGINE_COMPLETED"'),("engine_hold","EngineGate","Hold",None),
        ("freeze_ok","FreezeGate","Checker",'= status = "FROZEN"'),("freeze_hold","FreezeGate","Hold",None),
        ("checker_return","CheckerGate","Rework",'= status = "RETURNED"'),("checker_override","CheckerGate","Authority",'= status = "OVERRIDE_REQUIRED"'),("checker_ok","CheckerGate","Export",'= status = "CHECKER_CONFIRMED"'),("checker_hold","CheckerGate","Hold",None),
        ("authority_ok","AuthorityGate","Export",'= status = "OVERRIDE_APPLIED"'),("authority_hold","AuthorityGate","Hold",None)]:
        flow(id,src,dst,expr)
    write(root,Path(__file__).with_name("week9_shadow.bpmn"))
    d=E.Element(f"{{{D}}}definitions",dict(id="UNITReadiness",name="UNIT Readiness",namespace="urn:unit:week9"))
    dec=node(d,D,"decision",id="unit_readiness_route",name="Readiness route")
    table=node(dec,D,"decisionTable",id="RoutingTable",hitPolicy="FIRST")
    inp=node(table,D,"input",id="InputStatus");exp=node(inp,D,"inputExpression",id="ReadinessStatus",typeRef="string");node(exp,D,"text").text="status"
    node(table,D,"output",id="RouteOutput",name="route",typeRef="string")
    for i,(status,route) in enumerate([("READY_FOR_BUSINESS_ENGINE","ENGINE"),("AWAITING_EVIDENCE","EVIDENCE"),("NEEDS_MAKER_REVIEW","REVIEW"),("-","HOLD")]):
        rule=node(table,D,"rule",id=f"Rule_{i}")
        node(node(rule,D,"inputEntry",id=f"In_{i}"),D,"text").text="-" if status=="-" else f'"{status}"'
        node(node(rule,D,"outputEntry",id=f"Out_{i}"),D,"text").text=f'"{route}"'
    write(d,Path(__file__).with_name("week9_readiness.dmn"))
if __name__=="__main__":main()
