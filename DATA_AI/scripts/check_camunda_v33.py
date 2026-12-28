"""Static V33 BPMN/DMN pin; unchanged graph, job contracts, migrations."""
from hashlib import sha256
import json
from lxml import etree
from camunda.generate_v33 import NEW,NEW_DMN,OLD_DMN,expected_bpmn
from scripts.check_camunda_v32 import check as v32_check

def check():
    result=v32_check()
    if NEW.read_bytes()!=expected_bpmn() or NEW_DMN.read_bytes()!=OLD_DMN.read_bytes():
        raise ValueError("V33 XML or DMN diverges from the reviewed V32 model/pinning patch")
    tree=etree.parse(str(NEW))
    links=tree.xpath('//*[local-name()="calledDecision"]')
    decisions=etree.parse(str(NEW_DMN)).xpath('//*[local-name()="decision"]')
    if (len(links)!=3 or any(x.get("bindingType")!="deployment" for x in links)
        or {x.get("decisionId") for x in links}!={x.get("id") for x in decisions}):
        raise ValueError("Deployment binding missing or inconsistent")
    return {**result,"decision_binding":"deployment","pinned_decisions":3,
            "bpmn_sha256":sha256(NEW.read_bytes()).hexdigest(),
            "dmn_sha256":sha256(NEW_DMN.read_bytes()).hexdigest()}
if __name__=="__main__":print(json.dumps(check(),indent=2))
