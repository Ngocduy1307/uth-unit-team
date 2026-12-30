import { apiRequest, formatApiError, submitCheckerDecision } from "../services/api.js";
import { getCurrentUser } from "../services/checker-api.js";
import { requireRole } from "../services/auth-guard.js?v=20261214c";


const $ = id => document.getElementById(id);
const EMPTY = "—";
const value = v => v == null || v === "" ? EMPTY : String(v);
function put(id, v) { $(id).textContent = value(v); }
function message(text, kind = "") {
    const el = $("pageMessage");
    el.hidden = !text;
    el.textContent = text || "";
    el.className = "wf-message" + (kind ? " " + kind : "");
}
async function ready() {
    try {
        if (!(await requireRole("checker"))) return false;
        try {
            const user = await getCurrentUser();
            put("checkerName", user?.employeeId || "Checker");
        } catch (error) { console.warn("Cannot load current user", error); }
        return true;
    } catch (error) {
        message("Unable to verify session. Sign in again.", "error");
        return false;
    }
}
function status(d) { return String(d?.status || "").trim().toUpperCase(); }
function group(d) {
    const s = status(d);
    if (["PENDING_APPROVAL","PENDING_REVIEW","SUBMITTED"].includes(s)) return "pending";
    if (s === "IN_REVIEW") return "review";
    if (s === "APPROVED") return "approved";
    if (s === "REJECTED") return "rejected";
    if (["RETURNED","CHANGES_REQUESTED"].includes(s)) return "returned";
    if (s === "DRAFT") return "draft";
    return "other";
}
function statusLabel(d) {
    const s = status(d);
    return s ? s.toLowerCase().replaceAll("_", " ").replace(/\b\w/g, c => c.toUpperCase()) : EMPTY;
}
function badge(d) {
    const el = document.createElement("span");
    el.className = "wf-badge " + group(d);
    el.textContent = statusLabel(d);
    return el;
}
function caseId(d) { return d?.externalCaseId || d?.id || EMPTY; }
function version(d) { return d?.version == null ? EMPTY : "V" + d.version; }
function date(v) {
    if (!v || Number.isNaN(new Date(v).getTime())) return EMPTY;
    return new Intl.DateTimeFormat("en-GB", { timeZone:"Asia/Ho_Chi_Minh", dateStyle:"short", timeStyle:"short" }).format(new Date(v));
}
function dateKey(v) {
    if (!v || Number.isNaN(new Date(v).getTime())) return "";
    const parts = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Ho_Chi_Minh",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(v));
    const part = name => parts.find(p => p.type === name)?.value || "";
    return part("year")+"-"+part("month")+"-"+part("day");
}
function query(d) {
    const p = new URLSearchParams({id:d.id});
    if (d.version != null) p.set("version", String(d.version));
    return p.toString();
}
function selected() {
    const p = new URLSearchParams(location.search);
    if (p.has("id")) return { id:p.get("id"), version:p.get("version") };
    try { return JSON.parse(sessionStorage.getItem("checkerSelectedCase")) || {}; }
    catch { return {}; }
}
function selectContext(d) {
    try {
        const u = new URL(location.href);
        u.searchParams.delete("id"); u.searchParams.delete("version");
        if (d) {
            u.searchParams.set("id",d.id);
            if (d.version != null) u.searchParams.set("version",String(d.version));
            sessionStorage.setItem("checkerSelectedCase", JSON.stringify({id:d.id,version:d.version == null ? null : String(d.version)}));
        } else sessionStorage.removeItem("checkerSelectedCase");
        history.replaceState(null,"",u);
    } catch (error) { console.warn("Case context not saved",error); }
}
const sameVersion = (a,b) => a != null && b != null && String(a).replace(/^v/i,"") === String(b).replace(/^v/i,"");
async function dossiers() {
    const data = await apiRequest("/dossiers");
    if (!Array.isArray(data)) throw new Error("Invalid dossier list response");
    return data.filter(d => d && typeof d.id === "string" && d.id);
}
function isRecorded(d) {
    return Boolean(d?.reviewedAt) || ["approved","rejected","returned"].includes(group(d));
}
function sortReviewed(list) {
    return [...list].sort((a,b) => (Date.parse(b.reviewedAt)||0)-(Date.parse(a.reviewedAt)||0));
}
function countGroups(list) {
    const out = { pending:0,review:0,approved:0,rejected:0,returned:0,draft:0,other:0 };
    for (const d of list) out[group(d)]++;
    return out;
}
function emptyRow(tbody, span, text) {
    const tr = document.createElement("tr");
    const td = document.createElement("td"); td.colSpan = span; td.className = "wf-empty"; td.textContent = text;
    tr.append(td); tbody.replaceChildren(tr);
}
function appendRow(tbody, cells) {
    const tr = document.createElement("tr");
    for (const cell of cells) {
        const td = document.createElement("td");
        if (cell instanceof Node) td.append(cell); else td.textContent = value(cell);
        tr.append(td);
    }
    tbody.append(tr);
}
function caseCell(d) {
    const el = document.createElement("div");
    const first = document.createElement("strong"); first.textContent = caseId(d);
    const second = document.createElement("div"); second.className = "wf-note"; second.textContent = value(d.applicantName);
    el.append(first,second); return el;
}
function caseLink(d, page="review-decision.html", label="View") {
    const a = document.createElement("a"); a.href = "./"+page+"?"+query(d); a.textContent = label; return a;
}
window.lucide?.createIcons();


// Page-specific logic
let list = [], current = null, revision = 0, busy = false, pendingAction = null, loadingReferences = false;
const dropdown = $("caseSelect");
const refresh = $("refreshBtn");
const comment = $("decisionComment");
const checked = $("confirmReviewed");
const dialog = $("decisionDialog");
const ids = ["caseId","customerName","makerId","assignedChecker","version","caseStatus","submittedAt","reviewedAt","recordedComment","documentCount"];

// Only known workflow states are offered. The backend must authorize and validate any decision.
const actionable = d => Boolean(d && d.version != null && ["PENDING_APPROVAL","PENDING_REVIEW","IN_REVIEW","SUBMITTED"].includes(status(d)));

function buttons() {
    const allow = actionable(current) && !busy && !loadingReferences;
    const validComment=comment.value.length<=1000;
    put("commentCount",comment.value.length+" / 1000");
    checked.disabled = !allow; comment.disabled = !allow;
    $("approveBtn").disabled = !allow || !checked.checked || !validComment;
    $("rejectBtn").disabled = !allow || !checked.checked || !validComment || !comment.value.trim();
    dropdown.disabled = busy || !list.length;
    refresh.disabled = busy;
    put("decisionHelp", !current ? "Select a case to view available actions." :
        loadingReferences ? "Loading supporting references..." :
        !actionable(current) ? "No decision action is available for the current status or version." :
        "Review all supporting information. A reason is required for Reject / Return.");
}
function clear() {
    current = null; loadingReferences=false; resetReferences(); ids.forEach(id=>put(id, EMPTY));
    $("caseStatus").className = "wf-badge";
    comment.value = ""; checked.checked = false;
    for (const a of document.querySelectorAll("[data-case-page]")) {
        a.removeAttribute("href"); a.setAttribute("aria-disabled","true"); a.tabIndex=-1;
    }
    buttons();
}
function render(d) {
    current = d;
    put("caseId",caseId(d)); put("customerName",d.applicantName); put("makerId",d.makerId);
    put("assignedChecker",d.checkerId); put("version",version(d)); put("caseStatus",statusLabel(d));
    $("caseStatus").className = "wf-badge "+group(d);
    put("submittedAt",date(d.submittedAt)); put("reviewedAt",date(d.reviewedAt)); put("recordedComment",d.checkerComment);
    for (const a of document.querySelectorAll("[data-case-page]")) {
        a.href="./"+a.dataset.casePage+"?"+query(d); a.removeAttribute("aria-disabled"); a.removeAttribute("tabindex");
    }
    buttons();
}
const refIds=["detailStatus","transactionCount","incomeGate","calcVersion","calcDossierVersion","calcPolicyVersion","calcStatus","calcOutcome","calcStale","v2Version","v2Lifecycle","v2Policy","gateDecision","gateRelease","gateProvisional","gateReasons","explanationStatus","explanationText"];
function resetReferences(){
    refIds.forEach(id=>put(id,EMPTY));
    put("calcMessage","Select a case.");put("v2Message","Select a case.");put("historyMessage","Select a case.");
    emptyRow($("caseHistoryRows"),5,"Select a case.");
}
const vlabel=n=>n==null?EMPTY:"V"+n;
const flag=(v,yes,no)=>v===true?yes:v===false?no:EMPTY;
const fulfilled=r=>r.status==="fulfilled"?r.value:null;
function sameSnapshot(r,s){
    return Boolean(s?.inputSnapshotId)&&r?.dossierId===s.dossierId&&sameVersion(r.analysisVersion,s.analysisVersion)&&r.inputSnapshotId===s.inputSnapshotId;
}
function renderHistory(response){
    const body=$("caseHistoryRows");
    if(!Array.isArray(response)){put("historyMessage","Review history unavailable.");emptyRow(body,5,"Unable to load recorded review history.");return;}
    put("historyMessage",response.length+" recorded event(s).");
    if(!response.length){emptyRow(body,5,"No recorded events.");return;}
    body.replaceChildren();
    for(const r of [...response].filter(Boolean).sort((a,b)=>(Date.parse(b.timestamp)||0)-(Date.parse(a.timestamp)||0))){
        appendRow(body,[r.action,r.actorId,r.actorRole,date(r.timestamp),r.note]);
    }
}
async function loadReferences(d,ticket){
    const path="/dossiers/"+encodeURIComponent(d.id);
    const v2="/financial/v2"+path+"/versions/latest";
    loadingReferences=true;buttons();
    put("calcMessage","Loading...");put("v2Message","Loading...");put("historyMessage","Loading...");
    const read=endpoint=>apiRequest(endpoint,{signal:AbortSignal.timeout(15000)});
    const [docs,detail,historyResult,calc,snapshot,gate,explanation]=await Promise.allSettled([
        read(path+"/documents"),
        read(path+"/review-detail"),
        read(path+"/review-history"),
        read(path+"/calculations/latest"),
        read(v2),
        read(v2+"/gate-status"),
        read(v2+"/explanation")
    ]);
    if(ticket!==revision||current?.id!==d.id)return;
    try{
        if(Array.isArray(fulfilled(docs)))put("documentCount",docs.value.length);
        const review=fulfilled(detail);
        if(review?.dossier?.id===d.id&&sameVersion(review.dossier.version,d.version)){
            put("detailStatus","Loaded for "+version(d));
            put("transactionCount",Array.isArray(review.transactions)?review.transactions.length:EMPTY);
            const income=review.incomeSummary;
            if(income?.dossierId===d.id)put("incomeGate",income.dmnGateStatus);
        }else put("detailStatus","Unavailable or version differs");
        renderHistory(fulfilled(historyResult));
        const c=fulfilled(calc);
        if(c?.dossierId===d.id&&c.analysisVersion!=null){
            put("calcVersion",vlabel(c.analysisVersion));put("calcDossierVersion",vlabel(c.dossierVersion));
            put("calcPolicyVersion",c.policyVersionCode||c.policyVersionId);put("calcStatus",c.status);
            put("calcOutcome",c.policyOutcome);put("calcStale",flag(c.stale,"Yes","No"));
            put("calcMessage",c.stale===true||!sameVersion(c.dossierVersion,d.version)?
                "Stored calculation is stale, has a different dossier version, or cannot be linked to this version.":"Stored calculation references the displayed dossier version.");
        }else put("calcMessage","Latest KAN-209 calculation unavailable.");
        const s=fulfilled(snapshot),g=fulfilled(gate),e=fulfilled(explanation);
        if(s?.dossierId===d.id&&s.analysisVersion!=null){
            put("v2Version",vlabel(s.analysisVersion));put("v2Lifecycle",s.lifecycleState);put("v2Policy",s.policyVersion);
            put("v2Message","Latest stored V2 analysis. Dossier version association is not supplied by this response.");
            if(sameSnapshot(g,s)){
                put("gateDecision",g.decision);put("gateRelease",flag(g.formalReleaseAllowed,"Allowed","Not allowed"));put("gateProvisional",flag(g.provisionalOnly,"Yes","No"));
                const reasons=Array.isArray(g.blockedReasons)?g.blockedReasons.filter(Boolean).map(r=>[r.domain,r.code,typeof r.period==="string"?r.period:null,r.description,r.requiredAction].filter(Boolean).join(" · ")):[];
                const warnings=Array.isArray(g.advisoryWarnings)?g.advisoryWarnings.filter(Boolean):[];
                put("gateReasons",[...reasons,...warnings].join("\n")||"No blocking reasons or warnings returned.");
            }else put("gateReasons","Gate unavailable or does not match latest V2 snapshot.");
            if(sameSnapshot(e,s)&&s.inputHash&&s.calculationRunId&&e.inputHash===s.inputHash&&e.calculationRunId===s.calculationRunId){
                put("explanationStatus","Template "+value(e.templateVersion)+" · "+vlabel(e.analysisVersion));
                put("explanationText",e.renderedNarrative||[e.incomeBridgeSection,e.excludedItemsSection,e.liabilityAndEvidenceGapsSection,e.scenarioNarrativeSection,e.complianceNotice].filter(Boolean).join("\n\n"));
            }else put("explanationStatus","Explanation unavailable or does not match latest V2 snapshot.");
        }else{
            put("v2Message","Latest V2 analysis unavailable.");
            put("gateReasons","No verified V2 snapshot.");put("explanationStatus","No verified V2 snapshot.");
        }
    }finally{
        loadingReferences=false;buttons();
    }
}
async function loadCase(id, expected = null) {
    const ticket = ++revision;
    clear(); selectContext(null);
    if (!id) { message(list.length ? "Select a case to review." : "No submitted cases available."); return; }
    message("Loading case...");
    try {
        const d = await apiRequest("/dossiers/"+encodeURIComponent(id));
        if (ticket!==revision) return;
        if (!d || d.id!==id || status(d)==="DRAFT") throw new Error("Case is unavailable.");
        if (expected!=null && !sameVersion(expected,d.version)) {
            dropdown.value=""; message("Case version has changed. Select the case again to view its current version.","error"); return;
        }
        loadingReferences=true; render(d); selectContext(d); message("");
        await loadReferences(d,ticket);
    } catch(err) {
        if(ticket===revision) message("Unable to load case: "+err.message,"error");
    }
}
async function loadList() {
    const previous = selected();
    ++revision; busy = true; clear(); buttons(); message("Loading cases...");
    try {
        list=(await dossiers()).filter(d=>status(d)!=="DRAFT");
        dropdown.replaceChildren(new Option("Select a case",""));
        for(const d of list) dropdown.add(new Option([caseId(d),d.applicantName,statusLabel(d)].filter(Boolean).join(" · "),d.id));
        busy=false; buttons();
        if(previous.id && list.some(d=>d.id===previous.id)) { dropdown.value=previous.id; await loadCase(previous.id,previous.version); }
        else { selectContext(null); message(list.length?"Select a case to review.":"No submitted cases available."); }
    } catch(err) {
        list=[]; dropdown.replaceChildren(new Option("Select a case","")); selectContext(null);
        message("Unable to load cases: "+err.message,"error");
    } finally { busy=false; buttons(); }
}
function ask(action) {
    if(busy || loadingReferences || !actionable(current) || !checked.checked || comment.value.length>1000 || !["approve","reject"].includes(action) || (action==="reject"&&!comment.value.trim())) return;
    pendingAction={action,id:current.id,version:current.version,comment:comment.value.trim()};
    put("dialogTitle",action==="approve"?"Confirm approval":"Confirm rejection / return");
    put("dialogMessage","Case: "+caseId(current)+" · "+version(current)+"\nThis submits your recorded decision to the backend.");
    dialog.showModal();
}
async function send() {
    const action=pendingAction; pendingAction=null; dialog.close();
    if (!action || !current || current.id!==action.id || busy || loadingReferences || !checked.checked || !sameVersion(current.version,action.version) || action.comment.length>1000 || (action.action==="reject"&&!action.comment)) return;
    busy=true; ++revision; buttons(); message("Checking current case version...");
    let attempted=false;
    try {
        const latest=await apiRequest("/dossiers/"+encodeURIComponent(action.id));
        if (!latest || latest.id!==action.id || !sameVersion(latest.version,action.version) || status(latest)!==status(current) || !actionable(latest)) {
            clear(); selectContext(null); dropdown.value="";
            message("Case has changed. Select it again and review the latest information.","error"); return;
        }
        message("Submitting decision...");
        attempted=true;
        const decision = action.action === "approve" ? "APPROVED" : "REJECTED";
        await submitCheckerDecision(action.id, decision, action.comment, action.version);
        // Always read authoritative status back; do not invent a local success status.
        const updated=await apiRequest("/dossiers/"+encodeURIComponent(action.id));
        if(!updated || updated.id!==action.id) throw new Error("Could not verify the saved case.");
        comment.value=""; checked.checked=false; render(updated); selectContext(updated);
        const option=[...dropdown.options].find(o=>o.value===updated.id);
        if(option) option.textContent=[caseId(updated),updated.applicantName,statusLabel(updated)].filter(Boolean).join(" · ");
        put("documentCount",EMPTY); resetReferences();
        message("Decision submitted. Current backend status: "+statusLabel(updated)+".","success");
        await loadReferences(updated,revision);
    } catch(err) {
        if (err.status === 409 || err.status === 412) {
            clear(); selectContext(null); dropdown.value="";
            message(formatApiError(err), "error");
        } else if (err.status === 403 || err.status === 400) {
            message(formatApiError(err), "error");
        } else {
            // A transport error can occur after the server commits. Reload before retrying.
            clear(); selectContext(null); dropdown.value="";
            message((attempted?"Unable to confirm the decision. Refresh and check the saved case before retrying. ":"Decision was not sent. ")+err.message,"error");
        }
    } finally { busy=false; buttons(); }
}
async function init() {
    if(!await ready()) return;
    dropdown.addEventListener("change",()=>loadCase(dropdown.value));
    refresh.addEventListener("click",loadList);
    checked.addEventListener("change",buttons);
    comment.addEventListener("input",buttons);
    $("approveBtn").addEventListener("click",()=>ask("approve"));
    $("rejectBtn").addEventListener("click",()=>ask("reject"));
    $("cancelDecision").addEventListener("click",()=>{pendingAction=null;dialog.close();});
    dialog.addEventListener("cancel",()=>{pendingAction=null;});
    $("submitDecision").addEventListener("click",send);
    await loadList();
}
init();
