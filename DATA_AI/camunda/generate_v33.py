"""Pin all three unchanged V32 routing decisions to the same V33 deployment."""
from pathlib import Path
from hashlib import sha256

ROOT=Path(__file__).resolve().parent
OLD=ROOT/"v32"/"income-affordability-analysis_v1.1_v32.bpmn"
NEW=ROOT/"v33"/"income-affordability-analysis_v1.1_v33.bpmn"
OLD_DMN=ROOT/"v32"/"unit_v32_routing.dmn"
NEW_DMN=ROOT/"v33"/"unit_v33_routing.dmn"

def expected_bpmn():
    original=OLD.read_bytes()
    needle=b'<zeebe:calledDecision decisionId='
    if original.count(needle)!=3:raise ValueError("Expected exactly three routing decisions")
    return original.replace(needle,b'<zeebe:calledDecision bindingType="deployment" decisionId=')

def generate():
    NEW.parent.mkdir(exist_ok=True)
    NEW.write_bytes(expected_bpmn())
    NEW_DMN.write_bytes(OLD_DMN.read_bytes())

if __name__=="__main__":generate()
