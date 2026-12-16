// Admin Workflow Monitoring — real dossier references, not simulated Camunda data.
import { requireRole } from "../services/auth-guard.js?v=20261214c";
import { apiRequest } from "../services/api.js?v=20261214c";
const $=id=>document.getElementById(id);
const EMPTY="—";
const pageSize=5;
let instances=[],events=[],currentPage=1,loaded=false,loading=false,refreshButton;
const panels={instances:"instancesPanel",incidents:"incidentsPanel",events:"eventsPanel"};
const STATUS_CLASSES={
    "APPROVED":"wm-status-completed","REJECTED":"wm-status-unknown",
    "PENDING_APPROVAL":"wm-status-waiting","PENDING_REVIEW":"wm-status-waiting",
    "SUBMITTED":"wm-status-waiting","IN_REVIEW":"wm-status-active"
};
function put(id,v){const el=$(id);if(el)el.textContent=v==null||v===""?EMPTY:String(v);}
function date(v){
    if(!v||Number.isNaN(Date.parse(v)))return EMPTY;
    return new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Ho_Chi_Minh"}).format(new Date(v));
}
function caseId(d){return d.externalCaseId||d.id||EMPTY;}
function state(d){return String(d.status||"").toUpperCase();}
function statusLabel(s){return s?s.toLowerCase().replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase()):"Unknown";}
function normalize(v){return String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/gi,"d").toLowerCase().trim();}
function key(d){
    const k=d.workflowInstanceKey;
    if(typeof k==="number"&&Number.isSafeInteger(k)&&k>0)return String(k);
    if(typeof k==="string"&&/^[1-9]\d*$/.test(k))return k;
    return null;
}
function hasKey(d){return d.workflowInstanceKey!=null&&d.workflowInstanceKey!==""&&String(d.workflowInstanceKey)!=="0";}
function badge(s){
    const el=document.createElement("span");el.className="wm-badge "+(STATUS_CLASSES[s]||"wm-status-unknown");el.textContent=statusLabel(s);return el;
}
function empty(id,n,text){
    const body=$(id);body.replaceChildren();const cell=body.insertRow().insertCell();cell.colSpan=n;cell.className="wm-empty";cell.textContent=text;
}
function row(id,values){
    const tr=$(id).insertRow();
    values.forEach((value,i)=>{const td=tr.insertCell();if(value instanceof Node)td.append(value);else td.textContent=value==null||value===""?EMPTY:String(value);if(i===0&&id==="instanceTableBody")td.className="wm-id";});
}
function viewButton(d){
    const b=document.createElement("button");b.type="button";b.className="wm-view-btn";b.setAttribute("aria-label","View workflow reference for "+caseId(d));
    const icon=document.createElement("i");icon.dataset.lucide="eye";b.append(icon,"View");b.addEventListener("click",()=>showDetails(d));return b;
}
function stats(){
    // Count unique exact workflow IDs among accessible dossiers, not all Camunda instances.
    const keys=new Set(instances.map(key).filter(Boolean));
    put("totalInstances",loaded&&instances.every(d=>key(d)!=null)?String(keys.size).padStart(2,"0"):EMPTY);
    for(const id of ["activeInstances","completedInstances","openIncidents","incidentTabCount"])put(id,EMPTY);
    $("totalInstances").parentElement.title="Distinct workflow instance keys recorded on returned dossiers only.";
    $("activeInstances").parentElement.title="Camunda instance status API unavailable.";
}
function options(id,items){
    const el=$(id);el.replaceChildren(new Option("All","All"),...items.map(([v,l])=>new Option(l,v)));
}
function filtered(){
    const q=normalize($("instanceSearch").value),s=$("instanceStatusFilter").value;
    return instances.filter(d=>normalize([key(d),caseId(d),d.applicantName,d.makerId,d.checkerId].join(" ")).includes(q)&&(!s||s==="All"||(state(d)||"__UNKNOWN__")===s)).sort((a,b)=>(Date.parse(b.updatedAt)||0)-(Date.parse(a.updatedAt)||0));
}
function renderInstances(){
    if(!loaded)return;
    const list=filtered(),pages=Math.max(1,Math.ceil(list.length/pageSize));
    currentPage=Math.max(1,Math.min(currentPage,pages));const start=(currentPage-1)*pageSize;
    $("instanceTableBody").replaceChildren();
    if(!list.length)empty("instanceTableBody",6,instances.length?"No linked cases match your search.":"No workflow instance references recorded on dossiers.");
    else for(const d of list.slice(start,start+pageSize)){
        row("instanceTableBody",[key(d)||"Key unavailable",caseId(d),"Not available",EMPTY,badge(state(d)),viewButton(d)]);
    }
    put("instanceResultCount",list.length?"Showing "+(start+1)+"-"+Math.min(start+pageSize,list.length)+" of "+list.length+" linked case records":"Showing 0 linked case records");
    put("pageNumber",currentPage+" / "+pages);$("prevPage").disabled=currentPage===1;$("nextPage").disabled=currentPage>=pages;
    window.lucide?.createIcons();
}
function renderIncidents(){
    empty("incidentTableBody",7,"Incident monitoring API is not available. Incident count is unknown.");
    put("incidentResultCount","Incident data unavailable");
}
function buildEvents(list){
    const output=[];
    // Dossier timestamps are explicitly labelled as recorded milestones, not Camunda events.
    for(const d of list){
        for(const [field,type,description] of [
            ["createdAt","Case Created","Dossier creation recorded"],
            ["submittedAt","Case Submitted","Dossier submission recorded"],
            ["reviewedAt","Review Recorded","Dossier review timestamp recorded"]
        ]){
            if(d[field]&&Number.isFinite(Date.parse(d[field])))output.push({timestamp:d[field],id:key(d)||EMPTY,caseId:caseId(d),type,description});
        }
    }
    return output.sort((a,b)=>Date.parse(b.timestamp)-Date.parse(a.timestamp));
}
function renderEvents(){
    if(!loaded)return;
    const q=normalize($("eventSearch").value),type=$("eventTypeFilter").value;
    const list=events.filter(e=>normalize([e.id,e.caseId,e.type,e.description].join(" ")).includes(q)&&(!type||type==="All"||e.type===type));
    $("eventTableBody").replaceChildren();
    if(!list.length)empty("eventTableBody",6,"No recorded dossier milestones.");
    else for(const e of list.slice(0,100))row("eventTableBody",[date(e.timestamp),e.id,e.caseId,e.type,"Dossier record",e.description]);
    put("eventResultCount","Showing "+Math.min(list.length,100)+" of "+list.length+" dossier milestones (not Camunda events)");
}
function showDetails(d){
    put("dialogTitle","Linked Workflow Reference");put("dialogSubtitle",key(d)||"Key unavailable");
    $("dialogStatus").replaceChildren(document.createTextNode("Dossier Status: "),badge(state(d)));
    const fields=[
        ["Instance Key",key(d)],["Case ID",caseId(d)],["Customer",d.applicantName],
        ["Dossier Version",d.version==null?EMPTY:"V"+d.version],
        ["Maker",d.makerId],["Checker",d.checkerId],["Case Created",date(d.createdAt)],
        ["Case Submitted",date(d.submittedAt)],["Review Recorded",date(d.reviewedAt)],
        ["Case Last Updated",date(d.updatedAt)],["Camunda Current Task","Unavailable"],
        ["Camunda Status","Unavailable"],["Open Incidents","Unavailable"]
    ];
    const container=$("dialogDetails");container.replaceChildren();
    fields.forEach(([label,v])=>{
        const item=document.createElement("div");item.className="wm-detail-item";
        const span=document.createElement("span");span.textContent=label;
        const strong=document.createElement("strong");strong.textContent=v==null||v===""?EMPTY:String(v);item.append(span,strong);container.append(item);
    });
    const icon=document.createElement("i");icon.dataset.lucide="info";
    const note=document.createElement("span");note.textContent="This reference is stored on the dossier. Live Camunda tasks, process versions, incidents and execution state require a monitoring API.";
    $("dialogDescription").replaceChildren(icon,note);
    if(!$("workflowDialog").open)$("workflowDialog").showModal();window.lucide?.createIcons();
}
function tab(name){
    if(!Object.hasOwn(panels,name))return;
    for(const [n,id] of Object.entries(panels))$(id).hidden=n!==name;
    document.querySelectorAll(".wm-tab").forEach(b=>{const active=b.dataset.tab===name;b.classList.toggle("active",active);b.setAttribute("aria-pressed",String(active));});
    window.lucide?.createIcons();
}
function controls(off){
    for(const id of ["instanceSearch","instanceStatusFilter","resetInstances","eventSearch","eventTypeFilter"])$(id).disabled=off;
    $("incidentSearch").disabled=true;$("incidentStatusFilter").disabled=true;
    refreshButton.disabled=loading;
}
async function load(){
    if(loading)return;
    loading=true;loaded=false;instances=[];events=[];currentPage=1;controls(true);stats();
    empty("instanceTableBody",6,"Loading workflow references...");
    empty("eventTableBody",6,"Loading recorded dossier milestones...");
    put("instanceResultCount","Loading...");put("eventResultCount","Loading...");put("pageNumber",EMPTY);
    $("prevPage").disabled=true;$("nextPage").disabled=true;renderIncidents();
    try{
        const list=await apiRequest("/dossiers");
        if(!Array.isArray(list)||list.some(d=>!d||typeof d.id!=="string"||!d.id))throw new Error("Unexpected dossier list response");
        instances=list.filter(hasKey);
        events=buildEvents(instances);
        options("instanceStatusFilter",[...new Set(instances.map(state))].sort().map(s=>[s||"__UNKNOWN__",statusLabel(s)]));
        options("eventTypeFilter",[...new Set(events.map(e=>e.type))].map(s=>[s,s]));
        loaded=true;stats();renderInstances();renderEvents();
    }catch(error){
        console.error("Unable to load workflow references",error);
        empty("instanceTableBody",6,"Unable to load dossier references: "+error.message);
        empty("eventTableBody",6,"Dossier milestone data unavailable.");
        put("instanceResultCount","Use Refresh to retry.");put("eventResultCount","Data unavailable");
    }finally{loading=false;controls(!loaded);}
}
function changeLabel(root,oldText,newText){
    if(!root)return;
    for(const el of root.querySelectorAll("span,small,p,h2,h3,th,label")){
        if(!el.children.length&&el.textContent.trim().toLowerCase()===oldText.toLowerCase())el.textContent=newText;
    }
}
function bind(){
    document.querySelectorAll(".wm-tab").forEach(b=>b.addEventListener("click",()=>tab(b.dataset.tab)));
    for(const id of ["instanceSearch","instanceStatusFilter"])$(id).addEventListener(id==="instanceSearch"?"input":"change",()=>{currentPage=1;renderInstances();});
    $("resetInstances").addEventListener("click",()=>{$("instanceSearch").value="";$("instanceStatusFilter").value="All";currentPage=1;renderInstances();});
    $("prevPage").addEventListener("click",()=>{if(currentPage>1){currentPage--;renderInstances();}});
    $("nextPage").addEventListener("click",()=>{if(currentPage<Math.ceil(filtered().length/pageSize)){currentPage++;renderInstances();}});
    $("eventSearch").addEventListener("input",renderEvents);
    $("eventTypeFilter").addEventListener("change",renderEvents);
    for(const id of ["closeDialog","doneDialog"])$(id).addEventListener("click",()=>$("workflowDialog").close());
    refreshButton=$("refreshBtn")||$("refreshButton")||$("refreshWorkflow");
    if(!refreshButton){refreshButton=document.createElement("button");refreshButton.type="button";refreshButton.id="refreshWorkflow";refreshButton.className="wm-view-btn";refreshButton.textContent="Refresh";$("resetInstances").after(refreshButton);}
    refreshButton.addEventListener("click",load);
    const root=$("workflowWorkspace");
    for(const label of ["Demo data","Demo mode","Sample data"])changeLabel(root,label,"Dossier-based data");
    changeLabel(root,"Total Instances","Linked Instances");
    changeLabel($("instancesPanel"),"Status","Dossier Status");
    changeLabel($("instancesPanel"),"Process Instances","Linked Workflow References");
    changeLabel($("eventsPanel"),"Workflow Events","Recorded Dossier Milestones");
    const note=document.createElement("p");
    note.textContent="Dossier-linked workflow references only. Live Camunda status, incidents and event logs are unavailable.";
    note.setAttribute("role","status");note.style.fontSize="13px";note.style.color="#64748b";root.prepend(note);
}
async function init(){
    try{if(!await requireRole("admin"))return;}catch(error){console.error("Cannot verify Admin session",error);return;}
    $("workflowWorkspace").hidden=false;bind();tab("instances");
    await Promise.all([
        apiRequest("/auth/me").then(user=>put("adminName",user?.employeeId||"Admin")).catch(error=>console.warn("Cannot load profile",error)),
        load()
    ]);
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
